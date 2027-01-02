import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createTwoFilesPatch } from 'diff';
import type { BrowseDirResponse, WorkspaceNode } from '../shared/types.js';
import { recordCheckpoint } from './checkpoints.js';
import { assertCommandPlatform, INSIDE_SANDBOX, sandboxAvailable, seatbeltProfile, shellInvocation } from './sandbox.js';

const HOME_DIR = os.homedir();

const BLOCKED_ROOT_PREFIXES = [
  '/System',
  '/Library',
  '/usr',
  '/bin',
  '/sbin',
  '/etc',
  '/dev',
  '/private',
  '/var',
  '/cores',
  '/opt',
];

const SENSITIVE_HOME_DIRS = [
  path.join(HOME_DIR, '.ssh'),
  path.join(HOME_DIR, '.gnupg'),
  path.join(HOME_DIR, '.aws'),
  path.join(HOME_DIR, '.kube'),
  path.join(HOME_DIR, '.config', 'gcloud'),
  path.join(HOME_DIR, 'Library', 'Keychains'),
];

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-server',
  'dist-client',
  'dist-app',
  'build',
  '.next',
  '.nuxt',
  '.turbo',
  'target',
  '__pycache__',
  '.venv',
  'venv',
  '.DS_Store',
]);

const SENSITIVE_FILE_PATTERNS = [
  /^\.env($|\.)/i,
  /\.pem$/i,
  /\.key$/i,
  /^id_rsa/i,
  /^id_ed25519/i,
  /\.p12$/i,
  /\.pfx$/i,
  /\.keystore$/i,
  /^credentials\.json$/i,
  // Files that tools keep tokens and passwords in (U1-0127).
  /^\.npmrc$/i,
  /^\.netrc$/i,
  /^_netrc$/i,
  /^\.pgpass$/i,
  /^\.git-credentials$/i,
  /^\.htpasswd$/i,
  /^\.envrc$/i,
  /^kubeconfig$/i,
  /\.tfstate(\.backup)?$/i,
  /\.tfvars$/i,
];

/** Folders whose every file holds keys or cloud credentials, wherever they sit inside a project. */
const SENSITIVE_DIR_NAMES = new Set(['.ssh', '.gnupg', '.aws', '.kube', '.docker']);

export function isSensitiveFile(filePath: string): boolean {
  const base = path.basename(filePath);
  if (SENSITIVE_FILE_PATTERNS.some((re) => re.test(base))) return true;
  return filePath.split(/[\\/]/).some((part) => SENSITIVE_DIR_NAMES.has(part.toLowerCase()));
}

export function isInside(parentDir: string, candidate: string): boolean {
  const rel = path.relative(parentDir, candidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export function validateWorkspaceRoot(rawPath: string): string {
  if (!rawPath || typeof rawPath !== 'string') {
    throw new Error('Workspace path is required.');
  }
  const expanded = rawPath.startsWith('~/')
    ? path.join(HOME_DIR, rawPath.slice(2))
    : rawPath === '~'
      ? HOME_DIR
      : rawPath;
  const resolved = path.resolve(expanded);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Directory does not exist: ${resolved}`);
  }
  const real = fs.realpathSync(resolved);
  const stat = fs.statSync(real);
  if (!stat.isDirectory()) {
    throw new Error(`Path is not a directory: ${real}`);
  }
  if (real === '/' || real === HOME_DIR) {
    throw new Error('For safety, attach a specific project folder instead of / or your entire home directory.');
  }
  for (const prefix of BLOCKED_ROOT_PREFIXES) {
    if (real === prefix || real.startsWith(`${prefix}/`)) {
      throw new Error(`Refusing to attach system directory: ${real}`);
    }
  }
  for (const sens of SENSITIVE_HOME_DIRS) {
    if (isInside(sens, real)) {
      throw new Error(`Refusing to attach sensitive directory: ${real}`);
    }
  }
  return real;
}

export function browseDirectories(requestedPath?: string): BrowseDirResponse {
  const candidate = requestedPath && requestedPath.trim()
    ? requestedPath.startsWith('~/')
      ? path.join(HOME_DIR, requestedPath.slice(2))
      : requestedPath
    : path.join(HOME_DIR, 'Documents');

  let currentReal: string;
  try {
    currentReal = fs.realpathSync(path.resolve(candidate));
    if (!fs.statSync(currentReal).isDirectory()) {
      currentReal = fs.realpathSync(path.join(HOME_DIR, 'Documents'));
    }
  } catch {
    currentReal = fs.realpathSync(HOME_DIR);
  }

  if (!isInside(HOME_DIR, currentReal)) {
    currentReal = fs.realpathSync(HOME_DIR);
  }

  const entries: BrowseDirResponse['entries'] = [];
  try {
    const rawEntries = fs.readdirSync(currentReal, { withFileTypes: true });
    for (const ent of rawEntries) {
      if (!ent.isDirectory()) continue;
      if (ent.name.startsWith('.')) continue;
      if (ent.name === 'Library' && currentReal === HOME_DIR) continue;
      if (ent.name === 'Applications' && currentReal === HOME_DIR) continue;
      entries.push({
        name: ent.name,
        path: path.join(currentReal, ent.name),
      });
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    // ignore unreadable dir
  }

  const parent = path.dirname(currentReal);
  const parentPath = currentReal !== HOME_DIR && isInside(HOME_DIR, parent) ? parent : null;
  const candidateRoots = [
    path.join(HOME_DIR, 'Documents'),
    path.join(HOME_DIR, 'Desktop'),
    path.join(HOME_DIR, 'Downloads'),
    HOME_DIR,
  ].filter((d) => fs.existsSync(d));

  return {
    currentPath: currentReal,
    parentPath,
    entries,
    roots: candidateRoots,
  };
}

export function resolveSafePath(
  workspaceRoot: string,
  relPath: string,
  opts: { allowMissing?: boolean; allowSensitive?: boolean } = {},
): { absPath: string; relPath: string } {
  if (!relPath || typeof relPath !== 'string') {
    throw new Error('Relative file path is required.');
  }
  if (relPath.includes('\0')) {
    throw new Error('File paths cannot contain a null character.');
  }
  const cleanRel = relPath.replace(/^\/+/, '').trim();
  const realRoot = fs.realpathSync(workspaceRoot);
  const target = path.isAbsolute(relPath)
    ? path.resolve(relPath)
    : path.resolve(realRoot, cleanRel);

  if (!isInside(realRoot, target)) {
    throw new Error(`Path escapes attached workspace: ${relPath}`);
  }

  const assertAllowedRelative = (relative: string) => {
    const parts = relative.toLowerCase().split(/[\\/]/);
    if (!opts.allowSensitive && relative && (isSensitiveFile(relative) || parts.some((part) => SENSITIVE_DIR_NAMES.has(part)))) {
      throw new Error(`Access blocked for sensitive file: ${relative}`);
    }
    if (parts.includes('.git')) throw new Error('Access blocked inside .git directory.');
  };
  const normalizedRel = path.relative(realRoot, target);
  assertAllowedRelative(normalizedRel);

  // Resolve the target, or its deepest existing ancestor for a new file. Use
  // lstat rather than existsSync so a dangling symlink is not treated as an
  // ordinary missing file (a subsequent write would follow that link).
  let cursor = target;
  for (;;) {
    try {
      fs.lstatSync(cursor);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      if (!opts.allowMissing) throw new Error(`File or directory not found: ${normalizedRel || relPath}`);
      const parent = path.dirname(cursor);
      if (parent === cursor) throw error;
      cursor = parent;
    }
  }

  let realAncestor: string;
  try {
    realAncestor = fs.realpathSync(cursor);
  } catch {
    throw new Error(`Unresolvable symlink or path: ${relPath}`);
  }
  if (!isInside(realRoot, realAncestor)) throw new Error(`Symlink target escapes workspace: ${relPath}`);
  const resolved = path.join(realAncestor, path.relative(cursor, target));
  if (!isInside(realRoot, resolved)) throw new Error(`Resolved path escapes workspace: ${relPath}`);

  // The lexical name and the canonical destination must pass the same checks.
  // An alias like README.md -> .env or docs -> .git cannot grant access.
  const canonicalRel = path.relative(realRoot, resolved);
  assertAllowedRelative(canonicalRel);
  // A regular file with multiple hard links can alias bytes outside this tree
  // (or a sensitive sibling) without changing its canonical pathname.
  if (cursor === target) {
    const stats = fs.statSync(resolved);
    if (stats.isFile() && stats.nlink > 1) throw new Error('Access blocked for multiply linked file.');
  }
  return { absPath: resolved, relPath: canonicalRel };
}

export function listWorkspaceTree(
  workspaceRoot: string,
  subPath = '',
  maxDepth = 4,
  maxNodes = 450,
): WorkspaceNode[] {
  const realRoot = fs.realpathSync(workspaceRoot);
  const startDir = subPath
    ? resolveSafePath(realRoot, subPath).absPath
    : realRoot;

  let count = 0;

  function walk(dir: string, depth: number): WorkspaceNode[] {
    if (depth > maxDepth || count >= maxNodes) return [];
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    const nodes: WorkspaceNode[] = [];
    for (const ent of entries) {
      if (count >= maxNodes) break;
      if (IGNORED_DIRS.has(ent.name)) continue;
      if (ent.isSymbolicLink()) continue;
      const abs = path.join(dir, ent.name);
      const rel = path.relative(realRoot, abs);
      if (isSensitiveFile(rel)) continue;
      count += 1;
      if (ent.isDirectory()) {
        nodes.push({
          name: ent.name,
          path: rel,
          type: 'directory',
          children: depth < maxDepth ? walk(abs, depth + 1) : [],
        });
      } else if (ent.isFile()) {
        let size = 0;
        try {
          size = fs.statSync(abs).size;
        } catch {
          size = 0;
        }
        nodes.push({ name: ent.name, path: rel, type: 'file', size });
      }
    }
    return nodes;
  }

  return walk(startDir, 0);
}

export function readWorkspaceFile(
  workspaceRoot: string,
  relPath: string,
  maxBytes = 180_000,
): { path: string; content: string; truncated: boolean; size: number } {
  const { absPath, relPath: safeRel } = resolveSafePath(workspaceRoot, relPath);
  const stat = fs.statSync(absPath);
  if (!stat.isFile()) {
    throw new Error(`Not a file: ${safeRel}`);
  }
  const fd = fs.openSync(absPath, 'r');
  try {
    const readLen = Math.min(stat.size, maxBytes);
    const buf = Buffer.alloc(readLen);
    fs.readSync(fd, buf, 0, readLen, 0);
    const checkLen = Math.min(buf.length, 4096);
    for (let i = 0; i < checkLen; i += 1) {
      if (buf[i] === 0) {
        throw new Error(`Binary file cannot be read as text: ${safeRel}`);
      }
    }
    return {
      path: safeRel,
      content: buf.toString('utf8'),
      truncated: stat.size > maxBytes,
      size: stat.size,
    };
  } finally {
    fs.closeSync(fd);
  }
}

export const READ_CHUNK_CHARS = 12_000;

/** Reads whole lines up to a size limit and reports exactly which part was returned. */
export function readWorkspaceLines(
  workspaceRoot: string,
  relPath: string,
  startLine = 1,
  endLine?: number,
): { path: string; text: string; start: number; end: number; total: number; partial: boolean; note: string } {
  const file = readWorkspaceFile(workspaceRoot, relPath, 4_000_000);
  const lines = file.content.split('\n');
  const total = lines.length;
  const start = Math.min(total, Math.max(1, Math.floor(startLine) || 1));
  const wanted = Math.min(total, Math.max(start, Math.floor(endLine ?? total) || total));
  let text = lines[start - 1];
  let end = start;
  let cutLine = false;
  if (text.length > READ_CHUNK_CHARS) {
    text = text.slice(0, READ_CHUNK_CHARS);
    cutLine = true;
  }
  while (!cutLine && end < wanted && text.length + lines[end].length + 1 <= READ_CHUNK_CHARS) {
    text += '\n' + lines[end];
    end += 1;
  }
  const partial = start > 1 || end < total || cutLine || file.truncated;
  const note = !partial
    ? `all ${total} lines`
    : [
        `PARTIAL: lines ${start}-${end} of ${total}${file.truncated ? '+' : ''}.`,
        cutLine ? `Line ${start} is too long and was cut.` : '',
        end < total ? `Read more with startLine=${end + 1}.` : '',
        'Use edit_file for changes; do not rewrite the whole file from this part.',
      ]
        .filter(Boolean)
        .join(' ');
  return { path: file.path, text, start, end, total, partial, note };
}

/** Reads a whole text file for editing. Returns undefined when it does not exist yet. */
export function readEditableFile(workspaceRoot: string, relPath: string): string | undefined {
  const { absPath } = resolveSafePath(workspaceRoot, relPath, { allowMissing: true });
  if (!fs.existsSync(absPath)) return undefined;
  const file = readWorkspaceFile(workspaceRoot, relPath, 4_000_000);
  if (file.truncated) throw new Error('This file is too large to edit.');
  if (file.content.includes('\uFFFD')) throw new Error('This file is not valid UTF-8 text.');
  return file.content;
}

/** Replaces one exact passage, or explains why the passage is ambiguous. */
export function replaceExact(content: string, oldText: string, newText: string, replaceAll = false): string {
  if (!oldText) throw new Error('oldText must contain the exact text to replace.');
  if (oldText === newText) throw new Error('oldText and newText are the same.');
  const parts = content.split(oldText);
  if (parts.length === 1) throw new Error('oldText was not found. Read the file again and copy it exactly.');
  if (parts.length > 2 && !replaceAll) {
    throw new Error(`oldText appears ${parts.length - 1} times. Include more surrounding lines, or set replaceAll.`);
  }
  return parts.join(newText);
}

export interface SearchMatch {
  path: string;
  line: number;
  snippet: string;
}

/** Most files that one search opens, and the largest file it reads. */
const SEARCH_FILES = 20_000;
const SEARCH_BYTES = 2_000_000;
const SEARCH_MS = 8_000;

/** Looks through the whole project. `incomplete` says why something was left out, so that nobody takes silence for an answer. */
export function searchWorkspaceFiles(workspaceRoot: string, query: string, maxMatches = 60): { matches: SearchMatch[]; incomplete?: string } {
  const needle = query.trim().toLowerCase();
  if (!needle) return { matches: [] };
  const realRoot = fs.realpathSync(workspaceRoot);
  const matches: SearchMatch[] = [];
  const start = Date.now();
  let files = 0;
  let large = 0;
  let cut = '';
  // Folders close to the top come first, because that is where people keep what matters.
  const queue = [realRoot];
  for (let next = 0; next < queue.length && !cut; next += 1) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(queue[next], { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name) || entry.isSymbolicLink()) continue;
      const abs = path.join(queue[next], entry.name);
      if (isSensitiveFile(path.relative(realRoot, abs))) continue;
      if (entry.isDirectory()) {
        queue.push(abs);
        continue;
      }
      if (!entry.isFile() || isSensitiveFile(entry.name)) continue;
      if (files >= SEARCH_FILES) cut = `only the first ${SEARCH_FILES.toLocaleString('en')} files were searched`;
      else if (Date.now() - start > SEARCH_MS) cut = `the search stopped after ${SEARCH_MS / 1000} seconds and ${files.toLocaleString('en')} files`;
      if (cut) break;
      let text: string;
      try {
        const stats = fs.statSync(abs);
        if (stats.nlink > 1) continue;
        if (stats.size > SEARCH_BYTES) {
          large += 1;
          continue;
        }
        const bytes = fs.readFileSync(abs);
        files += 1;
        if (bytes.subarray(0, 1024).includes(0)) continue;
        text = bytes.toString('utf8');
      } catch {
        continue;
      }
      if (!text.toLowerCase().includes(needle)) continue;
      const lines = text.split('\n');
      for (let i = 0; i < lines.length && !cut; i += 1) {
        if (!lines[i].toLowerCase().includes(needle)) continue;
        matches.push({ path: path.relative(realRoot, abs), line: i + 1, snippet: lines[i].trim().slice(0, 220) });
        if (matches.length >= maxMatches) cut = `only the first ${maxMatches} matches are shown`;
      }
      if (cut) break;
    }
  }
  const incomplete = [cut, large && `${large} ${large === 1 ? 'file' : 'files'} over 2 MB ${large === 1 ? 'was' : 'were'} skipped`].filter(Boolean).join(', and ');
  return { matches, ...(incomplete && { incomplete }) };
}

export function previewFileWrite(
  workspaceRoot: string,
  relPath: string,
  newContent: string,
  current = readEditableFile(workspaceRoot, relPath),
): { relPath: string; diff: string; isNewFile: boolean } {
  const { relPath: safeRel } = resolveSafePath(workspaceRoot, relPath, { allowMissing: true });
  const exists = current !== undefined;
  const oldContent = current ?? '';
  const diff = createTwoFilesPatch(
    exists ? `a/${safeRel}` : '/dev/null',
    `b/${safeRel}`,
    oldContent,
    newContent,
    exists ? 'before' : 'new file',
    'proposed',
    { context: 3 },
  );
  return { relPath: safeRel, diff, isNewFile: !exists };
}

export function applyFileWrite(
  workspaceRoot: string,
  relPath: string,
  newContent: string,
): { relPath: string; bytesWritten: number } {
  const { absPath, relPath: safeRel } = resolveSafePath(workspaceRoot, relPath, {
    allowMissing: true,
  });
  const existed = fs.existsSync(absPath);
  const previousContent = existed ? fs.readFileSync(absPath, 'utf8') : undefined;
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, newContent, 'utf8');
  const bytesWritten = Buffer.byteLength(newContent, 'utf8');
  recordCheckpoint({
    workspaceRoot,
    relPath: safeRel,
    action: 'write',
    existed,
    previousContent,
    bytesAfter: bytesWritten,
  });
  return { relPath: safeRel, bytesWritten };
}

export function previewFileDelete(
  workspaceRoot: string,
  relPath: string,
): { relPath: string; diff: string } {
  const { absPath, relPath: safeRel } = resolveSafePath(workspaceRoot, relPath);
  if (!fs.statSync(absPath).isFile()) {
    throw new Error(`Only regular files can be deleted: ${safeRel}`);
  }
  const oldContent = fs.readFileSync(absPath, 'utf8').slice(0, 60_000);
  const diff = createTwoFilesPatch(`a/${safeRel}`, '/dev/null', oldContent, '', 'existing', 'deleted', {
    context: 2,
  });
  return { relPath: safeRel, diff };
}

export function applyFileDelete(workspaceRoot: string, relPath: string): { relPath: string } {
  const { absPath, relPath: safeRel } = resolveSafePath(workspaceRoot, relPath);
  const previousContent = fs.existsSync(absPath) ? fs.readFileSync(absPath, 'utf8') : undefined;
  fs.unlinkSync(absPath);
  recordCheckpoint({
    workspaceRoot,
    relPath: safeRel,
    action: 'delete',
    existed: true,
    previousContent,
    bytesAfter: 0,
  });
  return { relPath: safeRel };
}

/** Names of variables that often hold a password or key. */
const PRIVATE_VARIABLE = /key|token|secret|passw|credential|auth|cookie|session|^(?:ELECTRON|AETHER|U1)_/i;

/** U1's own environment, without what a command has no business knowing. */
export function plainEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !PRIVATE_VARIABLE.test(name) || name === 'SSH_AUTH_SOCK'));
}

const runningGroups = new Set<(signal: NodeJS.Signals) => void>();
export const hasRunningCommands = () => runningGroups.size > 0;

/** Ends every command that still runs. Call it before the server exits. */
export function stopAllCommands(): void {
  for (const kill of runningGroups) kill('SIGTERM');
}

export function executeCommand(
  workspaceRoot: string,
  command: string,
  /** `null` lets the command run until it ends or is stopped */
  timeoutSec: number | null = 30,
  options: {
    signal?: AbortSignal;
    sandbox?: { dataDir: string; network: boolean; ownPort: number };
    onOutput?: (chunk: string) => void;
    /** Given to the command on its standard input */
    input?: string;
    env?: Record<string, string>;
    /** Folders besides the project that it may change */
    writable?: string[];
  } = {},
): Promise<{ output: string; stdout: string; stderr: string; exitCode: number; durationMs: number; timedOut: boolean }> {
  assertCommandPlatform();
  const realRoot = fs.realpathSync(workspaceRoot);
  const start = Date.now();
  const maxOutput = 100_000;

  return new Promise((resolve) => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-command-'));
    const profile =
      options.sandbox && sandboxAvailable()
        ? seatbeltProfile({ root: realRoot, tempDir, writable: options.writable, ...options.sandbox })
        : undefined;
    const { file, args } = shellInvocation(command, profile);
    const child = spawn(file, args, {
      cwd: realRoot,
      env: {
        ...plainEnvironment(),
        NO_COLOR: '1',
        ...(profile && { [INSIDE_SANDBOX]: '1' }),
        TMPDIR: tempDir,
        npm_config_cache: path.join(tempDir, 'npm'),
        ...options.env,
      },
      stdio: [options.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      // A separate process group lets a timeout end everything the command started.
      detached: true,
    });
    if (child.stdin) {
      // A command may end without reading it.
      child.stdin.on('error', () => {});
      child.stdin.end(options.input);
    }
    const killGroup = (signal: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, signal);
      } catch {
        // The group already ended.
      }
    };
    const finish = () => {
      clearTimeout(timer);
      runningGroups.delete(killGroup);
      options.signal?.removeEventListener('abort', stop);
      fs.rmSync(tempDir, { recursive: true, force: true });
    };
    let stopped = false;
    const stop = () => {
      stopped = true;
      killGroup('SIGTERM');
      setTimeout(() => killGroup('SIGKILL'), 2000).unref();
    };
    if (options.signal?.aborted) queueMicrotask(stop);
    else options.signal?.addEventListener('abort', stop, { once: true });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const append = (text: string, target: 'out' | 'err') => {
      options.onOutput?.(text);
      if (target === 'out') {
        if (stdout.length < maxOutput) stdout += text.slice(0, maxOutput - stdout.length);
      } else {
        if (stderr.length < maxOutput) stderr += text.slice(0, maxOutput - stderr.length);
      }
    };

    // Decoding in the stream keeps characters whole when they are split across chunks.
    child.stdout!.setEncoding('utf8').on('data', (text: string) => append(text, 'out'));
    child.stderr!.setEncoding('utf8').on('data', (text: string) => append(text, 'err'));

    runningGroups.add(killGroup);
    const timer = timeoutSec === null ? undefined : setTimeout(() => {
      timedOut = true;
      killGroup('SIGTERM');
      setTimeout(() => killGroup('SIGKILL'), 2000).unref();
    }, Math.max(5, Math.min(timeoutSec, 300)) * 1000);

    child.on('error', (err) => {
      finish();
      resolve({
        output: `Failed to start command: ${err.message}`,
        stdout,
        stderr,
        exitCode: 1,
        durationMs: Date.now() - start,
        timedOut: false,
      });
    });

    child.on('close', (code) => {
      finish();
      const combined = [
        stdout.trimEnd(),
        stderr.trimEnd() ? `[stderr]\n${stderr.trimEnd()}` : '',
        timedOut ? `\n[Command timed out after ${timeoutSec}s]` : '',
        stopped ? '\n[Stopped]' : '',
      ]
        .filter(Boolean)
        .join('\n\n');
      resolve({
        output: combined || '(no output)',
        stdout,
        stderr,
        exitCode: code ?? (timedOut ? 124 : 1),
        durationMs: Date.now() - start,
        timedOut,
      });
    });
  });
}

/** The command that a project uses for its tests, when that is easy to tell. */
export function suggestTestCommand(root: string): string {
  const has = (name: string) => fs.existsSync(path.join(root, name));
  try {
    const scripts = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts as Record<string, string>;
    if (scripts?.test && !scripts.test.includes('no test specified')) return 'npm test';
  } catch {
    // Not a Node project.
  }
  if (has('Cargo.toml')) return 'cargo test';
  if (has('go.mod')) return 'go test ./...';
  if (has('pytest.ini') || has('pyproject.toml')) return 'python3 -m pytest';
  return '';
}
