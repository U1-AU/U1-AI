import { ownerReleaseRequest } from './ownerReleaseAuth.js';
import { locateMacDmg } from './releaseDownload.js';
import { checkRelease, installedRelease } from './releaseCheck.js';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { PackageProblem, SystemTelemetry, UpkeepChange, UpkeepKind, UpkeepReport } from '../shared/types.js';
import { BLOCKED_MESSAGE, commandAccess, recordConnection } from './connections.js';
import { createWorktree, runGit, gitProgram } from './git.js';
import { sandboxAvailable } from './sandbox.js';
import { DATA_DIR, store } from './store.js';
import { executeCommand } from './workspace.js';
import { evaluateAutoUpdate, isCanonicalUpdateOrigin, readAutoUpdateDiff } from './autoUpdatePolicy.js';

/**
 * How U1 updates, repairs and improves itself.
 *
 * Every change is built and tested in a separate worktree. Only explicit installation or an
 * opt-in cosmetic update on native quit can apply a candidate.
 */

const FILE = path.join(DATA_DIR, 'upkeep.json');
const RESULT = path.join(DATA_DIR, 'upkeep-result.txt');
const LOG = path.join(DATA_DIR, 'upkeep.log');
const DAY = 24 * 60 * 60 * 1000;
const AUTO_INTERVAL = 15 * 60 * 1000;
let idleCheck: () => boolean = () => false;
export const setUpdateIdleCheck = (check: () => boolean) => { idleCheck = check; };
const KEEP_LOG = 4000;
// An app that is opened from the Dock does not get the PATH of a terminal.
const TOOLS = 'unset PORT; export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"; ';
const STEPS = [
  { name: 'Installing packages', command: 'npm ci --no-audit --no-fund', network: true, share: 35 },
  { name: 'Checking the code', command: 'npm run typecheck', network: false, share: 15 },
  // The tests start servers on this computer, which counts as network use.
  { name: 'Running every test', command: 'npm test', network: true, share: 35 },
  { name: 'Building the app', command: 'npm run build', network: false, share: 15 },
];

interface Saved {
  checkedAt?: number;
  autoCheckedAt?: number;
  news: string[];
  packages: PackageProblem[];
  missed: string[];
  changes: UpkeepChange[];
}

let saved: Saved | undefined;
let job: { id: string; stop: AbortController } | undefined;

function load(): Saved {
  if (!saved) {
    saved = { news: [], packages: [], missed: [], changes: [] };
    try {
      saved = { ...saved, ...(JSON.parse(fs.readFileSync(FILE, 'utf8')) as Saved) };
    } catch {
      // Nothing has been checked yet.
    }
    for (const change of saved.changes) {
      if (change.state === 'testing') fail(change, 'U1 closed before the tests finished. Test it again.');
    }
  }
  readResult(saved);
  return saved;
}

function save(): void {
  if (!saved) return;
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(saved), { mode: 0o600 });
  fs.renameSync(FILE + '.tmp', FILE);
}

function fail(change: UpkeepChange, problem: string, log?: string): void {
  change.state = 'failed';
  change.step = undefined;
  change.problem = problem;
  change.log = log?.slice(-KEEP_LOG);
}

/** The project that this copy of U1 was built from, or why there is none. */
export function findSource(root = store.getProjectRoot()): { folder: string; installed: boolean } | { problem: string } {
  const installed = !fs.existsSync(path.join(root, '.git'));
  let folder = root;
  if (installed) {
    try {
      folder = fs.readFileSync(path.join(root, '..', 'source-path.txt'), 'utf8').trim();
    } catch {
      return { problem: 'This copy of U1 does not know which project it was built from, so it cannot update itself.' };
    }
  }
  try {
    folder = fs.realpathSync(folder);
    const { name } = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')) as { name?: string };
    if (name !== 'u1-ai' || runGit(folder, ['rev-parse', '--show-toplevel']).trim() !== folder) throw new Error('Not U1');
  } catch {
    return { problem: `U1 was built from ${folder}, and that project is not there any more. Run install-app.sh from a new copy.` };
  }
  return { folder, installed };
}

function sourceFolder(): { folder: string; installed: boolean } {
  const source = findSource();
  if ('problem' in source) throw new Error(source.problem);
  return source;
}

const head = (folder: string) => runGit(folder, ['rev-parse', 'HEAD']).trim();
const edited = (folder: string) => runGit(folder, ['status', '--porcelain']).trim() !== '';

function origin(folder: string): { host: string; from: string } {
  try {
    const address = runGit(folder, ['remote', 'get-url', 'origin']).trim();
    // Both "https://github.com/a/b.git" and "git@github.com:a/b.git". Any user name or key is left out.
    const [, host, name] = address.match(/^(?:\w+:\/\/)?(?:[^@/]+@)?([^:/]+)(?::\d+)?[:/](.+?)(?:\.git)?\/?$/) ?? [];
    return host ? { host, from: `${host}/${name}` } : { host: '', from: '' };
  } catch {
    return { host: '', from: '' };
  }
}

/** The branch that everyone else gets, such as "origin/main" */
function newest(folder: string): string {
  for (const name of ['origin/HEAD', 'origin/main', 'origin/master']) {
    try {
      runGit(folder, ['rev-parse', '--verify', '--quiet', `${name}^{commit}`]);
      return name;
    } catch {
      // Try the next one.
    }
  }
  throw new Error('The repository has no main branch.');
}

async function fetchNews(folder: string): Promise<string[]> {
  const { host } = origin(folder);
  if (!host) throw new Error('The project has no online repository to get updates from.');
  const entry = { host, purpose: 'Check for a newer U1' };
  if (store.getSettings().blockOutside) {
    recordConnection({ ...entry, result: 'blocked' });
    throw new Error(BLOCKED_MESSAGE);
  }
  try {
    await promisify(execFile)(gitProgram(), ['-c', 'core.hooksPath=/dev/null', 'fetch', '--quiet', 'origin'], {
      cwd: folder,
      timeout: 90_000,
      // Without this, Git can wait for a password that nobody can type.
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -oBatchMode=yes' },
    });
    recordConnection({ ...entry, result: 'ok' });
  } catch {
    recordConnection({ ...entry, result: 'failed' });
    throw new Error('The repository could not be reached.');
  }
  return runGit(folder, ['log', '--no-merges', '--format=%s', '-n', '30', `HEAD..${newest(folder)}`]).split('\n').filter(Boolean);
}

/** Reads the answer of `npm audit --json`. */
export function readAudit(text: string): PackageProblem[] {
  const { vulnerabilities, error } = JSON.parse(text.slice(text.indexOf('{'))) as {
    vulnerabilities?: Record<
      string,
      { severity: PackageProblem['severity']; via: Array<string | { title?: string; url?: string }>; fixAvailable: boolean | { isSemVerMajor?: boolean } }
    >;
    error?: { summary?: string };
  };
  if (!vulnerabilities) throw new Error(error?.summary || 'npm gave no answer.');
  const order = ['critical', 'high', 'moderate', 'low', 'info'];
  return Object.entries(vulnerabilities)
    .flatMap(([name, { severity, via, fixAvailable }]) => {
      const cause = via.find((item) => typeof item === 'object');
      // Without a cause of its own, it only depends on another package in this list.
      if (!cause) return [];
      const fixable = typeof fixAvailable === 'object' ? !fixAvailable.isSemVerMajor : fixAvailable;
      return [{ name, severity, title: cause.title ?? 'Known security problem', url: cause.url, fixable }];
    })
    .sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
}

function run(folder: string, command: string, network: boolean, signal: AbortSignal) {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(15 * 60_000)]);
  return executeCommand(folder, TOOLS + command, null, commandAccess(store.getSettings(), { command, network, by: 'Looking after U1', always: true, signal: limit }));
}

async function audit(folder: string): Promise<PackageProblem[]> {
  if (store.getSettings().blockOutside) throw new Error(BLOCKED_MESSAGE);
  const { output } = await run(folder, 'npm audit --json', true, new AbortController().signal);
  try {
    return readAudit(output.split('\n\n[stderr]')[0]);
  } catch {
    throw new Error('npm could not check the packages.');
  }
}

let checking: Promise<void> | undefined;
let releaseReport: UpkeepReport | undefined;

/** Looks for a newer version, and for known security problems in the packages that U1 uses. */
export function check(): Promise<void> {
  checking ??= (async () => {
    const local = installedRelease(store.getProjectRoot());
    if (local) {
      if (store.getSettings().blockOutside) throw new Error(BLOCKED_MESSAGE);
      releaseReport = undefined;
      const request=ownerReleaseRequest();
      const release = await checkRelease(local,request);
      // Only advertise a forward release if a matching DMG and ancestry can also be verified.
      if(release.latest&&release.latest!==local.installed)await locateMacDmg(local,release.latest,request);
      const news = release.latest === local.installed ? [] : [`Mac release ${release.latest!.slice(0, 7)} differs from your build.`];
      releaseReport = { release, checkedAt: Date.now(), news, packages: [], missed: [], changes: [] };
      return;
    }
    const state = load();
    const { folder } = sourceFolder();
    const [news, packages] = await Promise.allSettled([fetchNews(folder), audit(folder)]);
    const why = (result: PromiseSettledResult<unknown>) => (result.status === 'rejected' ? (result.reason as Error).message : '');
    state.missed = [why(news) && `Updates: ${why(news)}`, why(packages) && `Packages: ${why(packages)}`].filter(Boolean);
    if (news.status === 'fulfilled') state.news = news.value;
    if (packages.status === 'fulfilled') state.packages = packages.value;
    state.checkedAt = Date.now();
    save();
  })().finally(() => (checking = undefined));
  return checking;
}

export function report(): UpkeepReport {
  const release = installedRelease(store.getProjectRoot());
  if (release) return releaseReport ?? { release, news: [], packages: [], missed: [], changes: [] };
  const { checkedAt, news, packages, missed, changes } = load();
  const source = findSource();
  return {
    ...('problem' in source
      ? { problem: source.problem }
      : {
          source: {
            folder: source.folder,
            from: origin(source.folder).from,
            version: `${(JSON.parse(fs.readFileSync(path.join(source.folder, 'package.json'), 'utf8')) as { version: string }).version}, ${head(source.folder).slice(0, 7)}`,
            edited: edited(source.folder),
          },
        }),
    checkedAt,
    news,
    packages,
    missed,
    changes,
  };
}

function changeById(id: string): UpkeepChange {
  const change = load().changes.find((item) => item.id === id);
  if (!change) throw new Error('That change is not there any more.');
  return change;
}

const TITLES: Record<UpkeepKind, string> = {
  update: 'Newer version of U1',
  patch: 'Safer packages',
  improve: 'Improvement to U1',
  check: 'Full check of U1',
};

/** Makes a copy of the project for one change. An improvement waits there for a model to write it. */
export function prepare(kind: UpkeepKind, goal?: string): UpkeepChange {
  const state = load();
  if (job || state.changes.some((item) => item.state === 'installing')) throw new Error('U1 is already testing or installing a change. Wait for it, or stop it.');
  const { folder } = sourceFolder();
  if (kind === 'update' && edited(folder)) {
    throw new Error('The project has changes that are not saved in Git. Commit them first, so that an update cannot lose them.');
  }
  const base = head(folder);
  const copy = createWorktree(folder, `${kind}-${Date.now().toString(36)}`);
  const change: UpkeepChange = {
    id: crypto.randomUUID(),
    kind,
    title: goal ? goal.split('\n')[0].slice(0, 90) : TITLES[kind],
    goal,
    ...copy,
    base,
    state: 'draft',
    percent: 0,
    createdAt: Date.now(),
  };
  // One full check at a time is enough to keep.
  if (kind === 'check') state.changes.filter((item) => item.kind === 'check').forEach((item) => discard(item.id));
  state.changes.unshift(change);
  save();
  if (kind !== 'improve') void test(change.id).catch(() => {});
  return change;
}

/** Files that decide how U1 protects itself, or how it is tested and installed */
const SENSITIVE = /^(?:[^/]*\.sh|package(?:-lock)?\.json|electron\/.*|tests\/.*|server\/(?:sandbox|security|secrets|door|risk|connections|upkeep|workspace|chats|chatCipher|backup|restore|store)\.ts)$/;

const AUTHOR = ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=U1 AI', '-c', 'user.email=u1@localhost', '-c', 'commit.gpgsign=false'];

function merge(change: UpkeepChange): void {
  const { folder } = sourceFolder();
  try {
    runGit(change.folder, [...AUTHOR, 'merge', '--no-edit', newest(folder)]);
  } catch (error) {
    const files = runGit(change.folder, ['diff', '--name-only', '--diff-filter=U']).split('\n').filter(Boolean);
    if (!files.length) throw error;
    runGit(change.folder, ['merge', '--abort']);
    throw new Error(`Your project and the new version both changed ${files.slice(0, 4).join(', ')}${files.length > 4 ? ` and ${files.length - 4} more files` : ''}. They have to be combined by hand.`);
  }
}

function commitAll(change: UpkeepChange): void {
  runGit(change.folder, ['add', '--all']);
  if (edited(change.folder)) runGit(change.folder, [...AUTHOR, 'commit', '--quiet', '-m', change.title]);
}

/** Compatibility gate for accidental downgrades. Candidate code still needs review. */
export function requireChatStorageSupport(encrypted: boolean, manifest: string): void {
  if (!encrypted) return;
  const candidate = JSON.parse(manifest) as { u1ChatStorageFormat?: number } | null;
  if (candidate?.u1ChatStorageFormat !== 1) {
    throw new Error('This update cannot open encrypted chats. Keep the current build or choose a compatible update.');
  }
}

/** Runs every check on a change, in its own copy. Only what passes can be installed. */
export async function test(id: string): Promise<void> {
  const change = changeById(id);
  if (job) throw new Error('U1 is already testing a change. Wait for it, or stop it.');
  if (change.state === 'installing' || change.state === 'installed') throw new Error('This change was installed already.');
  const stop = new AbortController();
  job = { id, stop };
  Object.assign(change, { state: 'testing', percent: 0, step: 'Getting ready', problem: undefined, log: undefined, commit: undefined });
  save();
  try {
    if (change.kind === 'update' && head(change.folder) === change.base) merge(change);
    if (change.kind === 'patch' && head(change.folder) === change.base) {
      change.step = 'Finding safer packages';
      // Without --force, npm only takes versions that should not break anything. It ends with 1 while any problem is left.
      const fixed = await run(change.folder, 'npm audit fix --package-lock-only --no-fund', true, stop.signal);
      if (stop.signal.aborted) return fail(change, 'Stopped.');
      if (!edited(change.folder)) return fail(change, 'npm found no safer versions that are sure to work with U1.', fixed.output);
    }
    if (change.kind === 'improve' || change.kind === 'patch') commitAll(change);
    const commit = head(change.folder);
    if (change.kind !== 'check' && commit === change.base) {
      return fail(change, change.kind === 'update' ? 'U1 already has the newest version.' : 'Nothing has been changed yet.');
    }
    if (change.kind !== 'check') {
      requireChatStorageSupport(store.chatsEncrypted, fs.readFileSync(path.join(change.folder, 'package.json'), 'utf8'));
    }
    const totals = runGit(change.folder, ['diff', '--no-renames', '--numstat', change.base, commit]).split('\n').filter(Boolean).map((line) => line.split('\t'));
    change.files = totals.length;
    change.added = totals.reduce((sum, [added]) => sum + (Number(added) || 0), 0);
    change.removed = totals.reduce((sum, [, removed]) => sum + (Number(removed) || 0), 0);
    change.sensitive = totals.map(([, , file]) => file).filter((file) => SENSITIVE.test(file));

    for (const step of STEPS) {
      change.step = step.name;
      save();
      const start = change.percent;
      // Nobody knows how long a step takes, so its bar slows down as it goes.
      const timer = setInterval(() => (change.percent += (start + step.share * 0.95 - change.percent) * 0.02), 1000);
      const result = await run(change.folder, step.command, step.network, stop.signal).finally(() => clearInterval(timer));
      if (stop.signal.aborted) return fail(change, 'Stopped.');
      if (result.exitCode !== 0) return fail(change, `${step.name} failed, so this can't be installed.`, result.output);
      change.percent = start + step.share;
    }
    if (head(change.folder) !== commit || edited(change.folder)) return fail(change, 'Files changed while the tests ran. Test it again.');
    Object.assign(change, { state: 'ready', step: undefined, percent: 100, commit });
  } catch (error) {
    fail(change, error instanceof Error ? error.message : String(error));
  } finally {
    job = undefined;
    save();
  }
}

export function stop(id: string): void {
  if (job?.id === id) job.stop.abort();
}

/** Native application destination and toolchain recorded at packaging. Never guess a Desktop or Applications path. */
function nativeInstall() {
  const root = store.getProjectRoot();
  const app = path.resolve(root, '../../..');
  if (process.platform !== 'darwin' || process.execPath !== path.join(app, 'Contents', 'MacOS', 'Electron') || !process.send || !process.connected) throw new Error('Open the installed desktop app to install this update.');
  if (path.basename(app) !== 'U1 Ai.app' || fs.lstatSync(app).isSymbolicLink()) throw new Error('The installed app path is not recognised.');
  if (process.env.HOME && fs.existsSync(path.join(process.env.HOME, 'Library', 'LaunchAgents', 'local.aether.autoupdate.plist'))) throw new Error('Remove the legacy watcher using the installer before applying updates.');
  const nodeBin = fs.readFileSync(path.join(root, '..', 'node-bin-path.txt'), 'utf8').trim();
  if (!path.isAbsolute(nodeBin) || !fs.existsSync(path.join(nodeBin, 'node')) || !fs.existsSync(path.join(nodeBin, 'npm'))) throw new Error('The original Node toolchain is missing. Run the installer in Terminal again.');
  return { app, nodeBin };
}

/** Installs a tested change; native installations wait for a normal quit. */
export function install(id: string, onQuit = false): void {
  const change = changeById(id);
  if (change.state !== 'ready' || !change.commit || change.kind === 'check') throw new Error('Only a change that passed every test can be installed.');
  const { folder, installed } = sourceFolder();
  if (load().changes.some((item) => item.state === 'installing')) throw new Error('An installation is already running.');
  const native = installed ? nativeInstall() : undefined;
  if (native && !idleCheck()) throw new Error('Wait for active work, approvals and downloads before installing an update.');
  if (head(change.folder) !== change.commit || edited(change.folder)) {
    change.state = 'draft';
    save();
    throw new Error('This change was edited after its tests. Test it again.');
  }
  requireChatStorageSupport(store.chatsEncrypted, runGit(change.folder, ['show', `${change.commit}:package.json`]));
  if (edited(folder)) throw new Error('The project has changes that are not saved in Git. Commit them first.');
  if (head(folder) !== change.base) {
    fail(change, 'The project moved on since this was tested. Discard it and prepare it again.');
    save();
    throw new Error(change.problem);
  }
  fs.rmSync(RESULT, { force: true });
  const log = fs.openSync(LOG, 'w', 0o600);
  const { HOME, USER, LOGNAME, LANG, TMPDIR, SHELL } = process.env;
  // The app closes during the installation, so this must not belong to it.
  const args = [path.join(folder, 'apply-update.sh'), folder, change.commit, RESULT, installed ? 'app' : 'project'];
  if (native) args.push(native.app, String(process.ppid), String(process.pid), onQuit ? 'quit' : 'reopen', change.base);
  const child = spawn('/bin/bash', args, {
    cwd: folder,
    detached: true,
    stdio: ['ignore', log, log],
    env: { HOME, USER, LOGNAME, LANG, TMPDIR, SHELL, U1_NODE_BIN: native?.nodeBin ?? path.dirname(process.execPath) },
  });
  child.on('error', (error) => {
    fail(change, `Installer could not start: ${error.message}`);
    save();
  });
  child.unref();
  fs.closeSync(log);
  Object.assign(change, { state: 'installing', step: 'Installing', percent: 0 });
  save();
  if (native && !onQuit && process.connected) process.send?.({ u1: 'upkeep-install' }, () => {});
}

/** Picks up what the installer wrote, also after U1 was closed and opened again. */
function readResult(state: Saved): void {
  const change = state.changes.find((item) => item.state === 'installing');
  if (!change) return;
  let result = '';
  let log = '';
  try {
    log = fs.readFileSync(LOG, 'utf8');
    result = fs.readFileSync(RESULT, 'utf8').trim();
  } catch {
    // It is still running, unless it has been silent for a long time.
    const quiet = Date.now() - (fs.statSync(LOG, { throwIfNoEntry: false })?.mtimeMs ?? 0);
    if (quiet > 20 * 60_000) result = 'The installation stopped before it finished. Run install-app.sh in the project folder to repair it.';
  }
  if (!result) {
    change.step = log.match(/^.*\.\.\.$/gm)?.at(-1)?.replace(/^\d\/\d /, '') ?? change.step;
    return;
  }
  fs.rmSync(RESULT, { force: true });
  if (result === 'ok') {
    Object.assign(change, { state: 'installed', step: undefined, percent: 100, installedAt: Date.now() });
    if (change.kind === 'update') state.news = [];
    if (change.kind === 'patch') state.packages = state.packages.filter((item) => !item.fixable);
    removeCopy(change);
  } else {
    fail(change, result, log);
  }
  save();
}

/** What a change does to the project, as a patch. */
export function patchOf(id: string): string {
  const change = changeById(id);
  if (change.state === 'installed') return '';
  // An improvement that is still being written has edits and new files that are not in Git yet.
  if (!change.commit) runGit(change.folder, ['add', '--all', '--intent-to-add']);
  const target = change.commit ? [change.commit] : [];
  return runGit(change.folder, ['diff', '--no-color', '--no-ext-diff', change.base, ...target]).slice(0, 400_000);
}

/** One line for the warnings above the chat, when there is something to decide. */
export function notice(): SystemTelemetry['upkeep'] {
  if (releaseReport?.news.length) return { id: `release:${releaseReport.release?.latest}`, text: releaseReport.news[0] };
  const { changes, news, packages, checkedAt } = load();
  const done = changes.find((item) => item.installedAt && Date.now() - item.installedAt < 10 * 60_000);
  if (done) return { id: `done:${done.id}`, text: `Installed: ${done.title}.` };
  const ready = changes.find((item) => item.state === 'ready' && item.kind !== 'check');
  if (ready) return { id: `ready:${ready.id}`, text: `${ready.title}: every test passed, and it is ready to install.` };
  if (packages.some((item) => ['high', 'critical'].includes(item.severity))) {
    return { id: `packages:${checkedAt}`, text: 'A package inside U1 has a known security problem.', bad: true };
  }
  return news.length ? { id: `news:${news[0]}`, text: 'There is a newer version of U1.' } : undefined;
}

function removeCopy(change: UpkeepChange): void {
  const source = findSource();
  // Only folders and branches that U1 made for a change.
  if ('problem' in source || !change.folder.startsWith(`${source.folder}.u1-`) || !change.branch.startsWith('u1/')) return;
  for (const args of [['worktree', 'remove', '--force', change.folder], ['branch', '-D', change.branch]]) {
    try {
      runGit(source.folder, args);
    } catch {
      // It was removed by hand.
    }
  }
}

export function discard(id: string): void {
  const state = load();
  const change = changeById(id);
  if (change.state === 'installing') throw new Error('Wait until the installation ends.');
  if (job?.id === id) throw new Error('Stop the tests first.');
  if (change.state !== 'installed') removeCopy(change);
  state.changes = state.changes.filter((item) => item !== change);
  save();
}

/** Once a day, if enabled, discover available updates. Running downloaded code requires a deliberate Prepare action. */
export async function dailyCheck(): Promise<void> {
  const settings = store.getSettings();
  const state = load();
  if (!settings.dailyChecks || settings.blockOutside || 'problem' in findSource()) return;
  if (state.checkedAt && Date.now() - state.checkedAt < DAY) return;
  await check();
  // A candidate can contain lifecycle scripts and tests. Do not execute it on a background check.
}

/** Explicit canonical-main fetch, never a PR or branch selected by an agent. */
async function fetchCanonicalMain(folder: string, timeout: number): Promise<boolean> {
  if (store.getSettings().blockOutside) return false;
  const remote = runGit(folder, ['remote', 'get-url', 'origin']).trim();
  if (!isCanonicalUpdateOrigin(remote) || runGit(folder, ['symbolic-ref', '--quiet', '--short', 'HEAD']).trim() !== 'main') return false;
  try {
    await promisify(execFile)(gitProgram(), ['-c', 'core.hooksPath=/dev/null', 'fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main'], {
      cwd: folder, timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -oBatchMode=yes' },
    });
    return true;
  } catch { return false; }
}

/** Discover main updates independently from the daily package audit; never execute a candidate in the background. */
export async function automaticCheck(): Promise<void> {
  const settings = store.getSettings();
  if (!settings.autoInstallUpdates || settings.blockOutside || job || !sandboxAvailable()) return;
  const source = findSource();
  if ('problem' in source || !source.installed || edited(source.folder)) return;
  const state = load();
  if (state.autoCheckedAt && Date.now() - state.autoCheckedAt < AUTO_INTERVAL) return;
  state.autoCheckedAt = Date.now();
  save();
  if (!await fetchCanonicalMain(source.folder, 90_000)) return;
  state.news = runGit(source.folder, ['log', '--no-merges', '--format=%s', '-n', '30', 'HEAD..refs/remotes/origin/main']).split('\n').filter(Boolean);
  save();
  // A manually prepared, verified cosmetic update may still install on quit under the existing policy.
}

/** Only trusted native quit IPC calls this. A fresh fetch and every policy gate must pass. */
export async function installOnQuit(): Promise<boolean> {
  try {
    const settings = store.getSettings();
    if (!settings.autoInstallUpdates || settings.blockOutside || job || !idleCheck()) return false;
    const source = findSource();
    if ('problem' in source || !source.installed || edited(source.folder)) return false;
    nativeInstall();
    const state = load();
    if (state.changes.some((change) => change.state === 'installing')) return false;
    const change = state.changes.find((item) => item.kind === 'update' && item.state === 'ready');
    if (!change || !await fetchCanonicalMain(source.folder, 3500)) return false;
    const folder = source.folder;
    const sourceHead = head(folder);
    const remoteHead = runGit(folder, ['rev-parse', 'refs/remotes/origin/main']).trim();
    const candidateHead = head(change.folder);
    let fastForward = false;
    try { runGit(folder, ['merge-base', '--is-ancestor', sourceHead, remoteHead]); fastForward = true; } catch { /* fail closed */ }
    const stamp = JSON.parse(fs.readFileSync(path.join(store.getProjectRoot(), 'build-stamp.json'), 'utf8')) as { sourceCommit?: string; sourceDirty?: boolean };
    const decision = evaluateAutoUpdate({
      optIn: store.getSettings().autoInstallUpdates, blockOutside: store.getSettings().blockOutside, installed: true,
      idle: idleCheck() && !job, sourceClean: !edited(folder), candidateClean: !edited(change.folder),
      originUrl: runGit(folder, ['remote', 'get-url', 'origin']).trim(),
      sourceBranch: runGit(folder, ['symbolic-ref', '--quiet', '--short', 'HEAD']).trim(),
      remoteRef: 'refs/remotes/origin/main', sourceHead, installedCommit: stamp.sourceDirty === false ? stamp.sourceCommit : undefined,
      remoteHead, candidateHead, fastForward, freshRemote: true, change,
      ...readAutoUpdateDiff(runGit(folder, ['diff', '--raw', '--no-abbrev', '--no-renames', '-z', sourceHead, remoteHead])),
    });
    if (!decision.allowed) return false;
    install(change.id, true);
    return true;
  } catch { return false; }
}
