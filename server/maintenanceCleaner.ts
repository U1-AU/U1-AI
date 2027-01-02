import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const BENCHMARK = 'first-launch-benchmark.json';
const CANDIDATE = /^first-launch-benchmark\.json\.[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.tmp$/;
const STALE = 24 * 60 * 60 * 1000;
const LIMIT = 8192;
type Identity = { dev: number; ino: number; uid: number; mode: number; size: number; mtimeMs: number; ctimeMs: number };
type Entry = { name: string; identity: Identity; digest: string };
type Plan = { id: string; dir: Identity; canonical: Entry; files: Entry[]; expiresAt: number };
export type CleanerPreview = { id: string | null; files: number; bytes: number; expiresAt?: number };
const identity = (s: fs.Stats): Identity => ({ dev: s.dev, ino: s.ino, uid: s.uid, mode: s.mode, size: s.size, mtimeMs: s.mtimeMs, ctimeMs: s.ctimeMs });
const same = (a: Identity, b: Identity) => a.dev === b.dev && a.ino === b.ino && a.uid === b.uid && a.mode === b.mode && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
const sameDir = (a: Identity, b: Identity) => a.dev === b.dev && a.ino === b.ino && a.uid === b.uid && a.mode === b.mode;
const digest = (buffer: Buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

/** Deliberately narrow: only redundant, exact copies of a validated benchmark report
 * left in U1's own UUID-named staging files. Never cleans models, downloads, chats,
 * backups, logs, a user-selected path, system caches, or the report itself. */
export class MaintenanceCleaner {
  private plan?: Plan;

  constructor(private readonly dataDir: string, private readonly validBenchmark: (bytes: Buffer) => boolean, private readonly now = Date.now) {}

  private root(): Identity {
    const st = fs.lstatSync(this.dataDir);
    if (!st.isDirectory() || st.isSymbolicLink() || fs.realpathSync(this.dataDir) !== path.resolve(this.dataDir)) throw new Error('The U1 data directory is not a verified local directory.');
    if (process.getuid && (st.uid !== process.getuid() || (st.mode & 0o077) !== 0)) throw new Error('The U1 data directory is not private.');
    return identity(st);
  }

  private read(name: string, validate = false): Entry {
    const target = path.join(this.dataDir, name);
    const prior = fs.lstatSync(target);
    if (!prior.isFile() || prior.isSymbolicLink() || prior.nlink !== 1 || prior.size <= 0 || prior.size > LIMIT ||
      (process.getuid && (prior.uid !== process.getuid() || (prior.mode & 0o077) !== 0))) throw new Error('Not a private disposable file.');
    const fd = fs.openSync(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    try {
      const start = fs.fstatSync(fd);
      if (!same(identity(prior), identity(start)) || start.nlink !== 1) throw new Error('File changed while checking.');
      const buffer = Buffer.alloc(start.size);
      if (fs.readSync(fd, buffer, 0, buffer.length, 0) !== buffer.length) throw new Error('File changed while checking.');
      const finish = fs.fstatSync(fd);
      const linked = fs.lstatSync(target);
      if (finish.nlink !== 1 || linked.nlink !== 1 || !same(identity(start), identity(finish)) || !same(identity(finish), identity(linked))) throw new Error('File changed while checking.');
      if (validate && !this.validBenchmark(buffer)) throw new Error('Completed benchmark is not valid.');
      return { name, identity: identity(finish), digest: digest(buffer) };
    } finally { fs.closeSync(fd); }
  }

  preview(): CleanerPreview {
    this.plan = undefined;
    const dir = this.root();
    let canonical: Entry;
    try { canonical = this.read(BENCHMARK, true); }
    catch { return { id: null, files: 0, bytes: 0 }; }
    const files: Entry[] = [];
    let scanned = 0;
    const iterator = fs.opendirSync(this.dataDir);
    try {
      let item: fs.Dirent | null;
      while ((item = iterator.readSync()) !== null && scanned++ < 10000 && files.length < 100) {
        if (!CANDIDATE.test(item.name) || !item.isFile()) continue;
        try {
          const entry = this.read(item.name);
          if (entry.identity.mtimeMs <= this.now() - STALE && entry.digest === canonical.digest) files.push(entry);
        } catch { /* Leave unsafe or inaccessible files untouched. */ }
      }
    } finally { iterator.closeSync(); }
    if (!sameDir(dir, this.root())) throw new Error('Data directory changed. Preview again.');
    if (!files.length) return { id: null, files: 0, bytes: 0 };
    this.plan = { id: crypto.randomUUID(), dir, canonical, files, expiresAt: this.now() + 5 * 60_000 };
    return { id: this.plan.id, files: files.length, bytes: files.reduce((n, x) => n + x.identity.size, 0), expiresAt: this.plan.expiresAt };
  }

  apply(id: string, confirmed: boolean): { removed: number; bytes: number; skipped: number } {
    const plan = this.plan;
    if (!confirmed || !plan || plan.id !== id || plan.expiresAt <= this.now()) throw new Error('Review and explicitly confirm a current cleanup preview.');
    this.plan = undefined; // single-use even if it fails
    if (!sameDir(plan.dir, this.root())) throw new Error('Data directory changed. Preview again.');
    const unchanged = (entry: Entry) => {
      const current = this.read(entry.name, entry.name === BENCHMARK);
      return same(entry.identity, current.identity) && entry.digest === current.digest;
    };
    if (!unchanged(plan.canonical)) throw new Error('Completed report changed. Preview again.');
    let removed = 0, bytes = 0, skipped = 0;
    for (const entry of plan.files) {
      try {
        if (!sameDir(plan.dir, this.root()) || !unchanged(plan.canonical) || !unchanged(entry)) { skipped++; continue; }
        // Move the exact candidate to a private random quarantine name, then reopen and
        // validate the moved file. A changed candidate is never unlinked. No recursion.
        const quarantine = '.u1-cleaner-' + crypto.randomUUID();
        const original = path.join(this.dataDir, entry.name);
        const target = path.join(this.dataDir, quarantine);
        if (fs.existsSync(target)) { skipped++; continue; }
        fs.renameSync(original, target);
        const moved = this.read(quarantine);
        if (!sameDir(plan.dir, this.root()) || moved.identity.dev !== entry.identity.dev || moved.identity.ino !== entry.identity.ino ||
          moved.identity.uid !== entry.identity.uid || moved.identity.mode !== entry.identity.mode || moved.identity.size !== entry.identity.size ||
          moved.identity.mtimeMs !== entry.identity.mtimeMs || moved.digest !== entry.digest || !unchanged(plan.canonical)) {
          // Never overwrite or delete an unexpected file; retain the quarantined file.
          skipped++; continue;
        }
        if (!unchanged(moved) || !sameDir(plan.dir, this.root())) { skipped++; continue; }
        fs.unlinkSync(target);
        removed++; bytes += entry.identity.size;
      } catch { skipped++; }
    }
    return { removed, bytes, skipped };
  }
}
