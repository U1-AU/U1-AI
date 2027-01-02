import fs from 'node:fs';
import path from 'node:path';
import { isSensitiveFile, resolveSafePath } from './workspace.js';

const GENERATED = new Set(['node_modules', 'dist', 'dist-server', 'dist-client', 'dist-app', 'build', 'target', 'venv', '__pycache__', 'vendor', 'coverage']);
const MAX_ENTRIES = 1_500;
const MAX_DEPTH = 6;
const MAX_TIME_MS = 180;
const MAX_RESULTS = 8;
const PREVIEW_BYTES = 48_000;

type Selection = { id: string; workspacePath: string | null };

/** A selected chat owns its attached folder. Detached chats cannot fall back to the global folder. */
export function attachedPaletteRoot(requested: string, defaultRoot: string | null, conversationId: string | undefined, conversation: Selection | undefined): string {
  const attached = conversationId ? (conversation?.id === conversationId ? conversation.workspacePath : null) : defaultRoot;
  if (!attached || requested !== attached) throw new Error('Choose the attached folder again.');
  return attached;
}

function visiblePath(relative: string): boolean {
  return relative.split(/[\\/]/).every(segment => segment.length > 0 && !segment.startsWith('.') && !GENERATED.has(segment.toLowerCase())) && !isSensitiveFile(relative);
}

function exactRoot(root: string) {
  if (fs.realpathSync(root) !== root || !fs.lstatSync(root).isDirectory() || isSensitiveFile(root)) throw new Error('The attached folder changed. Reattach it before searching.');
}

/** Refuse all aliases, including symlinked parents, before considering a file or directory. */
function inspect(root: string, relative: string) {
  exactRoot(root);
  if (!visiblePath(relative) || path.win32.isAbsolute(relative) || path.posix.isAbsolute(relative)) throw new Error('This path is not available in search.');
  const parts = relative.split(/[\\/]/);
  const normalized = path.join(...parts);
  let abs = root;
  let stat: fs.Stats | undefined;
  for (let i = 0; i < parts.length; i++) {
    abs = path.join(abs, parts[i]);
    stat = fs.lstatSync(abs);
    if (stat.isSymbolicLink() || (i < parts.length - 1 && !stat.isDirectory())) throw new Error('This path is not available in search.');
  }
  const checked = resolveSafePath(root, normalized);
  if (checked.absPath !== abs || checked.relPath !== normalized || !stat || (stat.isFile() && stat.nlink !== 1)) throw new Error('This path is not available in search.');
  return { abs, stat };
}

/** Bounded streaming directory enumeration: count every visited entry, never read file bodies. */
export function scanPaletteFileNames(root: string, raw: string, limits?: { maxEntries?: number }): { paths: string[]; incomplete: boolean } {
  exactRoot(root);
  const query = raw.trim().toLowerCase().slice(0, 160);
  if (query.length < 2) return { paths: [], incomplete: false };
  const words = query.split(/\s+/).filter(Boolean).slice(0, 8);
  const cap = Math.min(MAX_ENTRIES, Math.max(1, limits?.maxEntries ?? MAX_ENTRIES));
  const stopAt = Date.now() + MAX_TIME_MS;
  const queue = [{ relative: '', depth: 0 }];
  const paths: string[] = [];
  let visited = 0;
  let incomplete = false;
  while (queue.length) {
    const { relative, depth } = queue.shift()!;
    if (visited >= cap || Date.now() >= stopAt || paths.length >= MAX_RESULTS) { incomplete = true; break; }
    let directory: fs.Dir | undefined;
    try {
      const abs = relative ? inspect(root, relative).abs : root;
      directory = fs.opendirSync(abs);
      for (;;) {
        if (visited >= cap || Date.now() >= stopAt || paths.length >= MAX_RESULTS) { incomplete = true; break; }
        const entry = directory.readSync();
        if (!entry) break;
        visited++;
        const child = relative ? path.join(relative, entry.name) : entry.name;
        if (!visiblePath(child) || entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          if (depth < MAX_DEPTH) queue.push({ relative: child, depth: depth + 1 });
          else incomplete = true;
          continue;
        }
        if (!entry.isFile() || !words.every(word => child.toLowerCase().includes(word))) continue;
        try {
          if (!inspect(root, child).stat.isFile()) continue;
          paths.push(child);
        } catch { /* A changed, sensitive, linked or unreadable file is never a result. */ }
      }
    } catch {
      // An unavailable project subfolder is not an excuse to enumerate another location.
      incomplete = true;
    } finally { directory?.closeSync(); }
    if (visited >= cap || Date.now() >= stopAt || paths.length >= MAX_RESULTS) { incomplete = true; break; }
  }
  exactRoot(root);
  return { paths: paths.sort((a, b) => a.localeCompare(b)), incomplete };
}

/** Explicitly selected text preview only. Refuse aliases, hardlinks and changed file identity. */
export function readPaletteFile(root: string, relative: string): { text: string; truncated: boolean } {
  const before = inspect(root, relative);
  if (!before.stat.isFile()) throw new Error('This is not a text file.');
  const fd = fs.openSync(before.abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  try {
    const opened = fs.fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== before.stat.dev || opened.ino !== before.stat.ino) throw new Error('The file changed; search again.');
    const length = Math.min(opened.size, PREVIEW_BYTES);
    const bytes = Buffer.alloc(length);
    const count = fs.readSync(fd, bytes, 0, length, 0);
    const after = inspect(root, relative).stat;
    const final = fs.fstatSync(fd);
    if (after.dev !== opened.dev || after.ino !== opened.ino || final.nlink !== 1 || final.size !== opened.size || final.mtimeMs !== opened.mtimeMs) throw new Error('The file changed; search again.');
    const result = bytes.subarray(0, count);
    if (result.includes(0)) throw new Error('Binary files cannot be previewed as text.');
    return { text: result.toString('utf8'), truncated: opened.size > count };
  } finally { fs.closeSync(fd); }
}
