import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { createTwoFilesPatch } from 'diff';
import type { ChangedFile, ProjectChanges } from '../shared/types.js';
import { originalContents } from './checkpoints.js';
import { runGit, gitProgram } from './git.js';
import { applyFileDelete, applyFileWrite, isSensitiveFile, resolveSafePath } from './workspace.js';

const MAX_FILES = 300;
const MAX_PATCH_CHARS = 120_000;
const MAX_FILE_BYTES = 1_000_000;
/** Git's name for "nothing", used before the first commit. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

function tryGit(root: string, args: string[]): string | undefined {
  try {
    return runGit(root, args);
  } catch {
    return undefined;
  }
}

function describe(path: string, status: ChangedFile['status'], patch: string, binary = false): ChangedFile {
  const file = { path, status, added: 0, removed: 0, patch: '' };
  if (isSensitiveFile(path)) return { ...file, secret: true, note: 'Hidden because this file often holds secrets.' };
  if (binary) return { ...file, note: 'Binary file' };
  let inHunk = false;
  for (const line of patch.split('\n')) {
    if (line.startsWith('@@')) inHunk = true;
    else if (inHunk && line.startsWith('+')) file.added += 1;
    else if (inHunk && line.startsWith('-')) file.removed += 1;
  }
  if (patch.length > MAX_PATCH_CHARS) {
    const note = `Only the first part is shown. ${patch.length - MAX_PATCH_CHARS} more characters changed.`;
    return { ...file, patch: patch.slice(0, patch.lastIndexOf('\n', MAX_PATCH_CHARS)), note };
  }
  return { ...file, patch };
}

/** Compares the text of one file before and after. `undefined` means that the file does not exist. */
function compare(path: string, before: string | undefined, after: string | undefined): ChangedFile {
  const status = before === undefined ? 'added' : after === undefined ? 'deleted' : 'modified';
  if (before?.includes('\0') || after?.includes('\0')) return describe(path, status, '', true);
  return describe(path, status, createTwoFilesPatch(path, path, before ?? '', after ?? '', '', '', { context: 3 }));
}

function readText(root: string, path: string): string | undefined {
  try {
    const { absPath } = resolveSafePath(root, path, { allowMissing: true });
    const stat = fs.lstatSync(absPath);
    if (!stat.isFile()) return undefined;
    // Report a very large file as binary so that it is listed without its content.
    return stat.size > MAX_FILE_BYTES ? '\0' : fs.readFileSync(absPath, 'utf8');
  } catch {
    return undefined;
  }
}

function baseCommit(root: string): string {
  return tryGit(root, ['rev-parse', '--verify', '-q', 'HEAD'])?.trim() || EMPTY_TREE;
}

function isRepo(root: string): boolean {
  return tryGit(root, ['rev-parse', '--is-inside-work-tree'])?.trim() === 'true';
}

/** Everything that differs from the last commit, or from U1's first snapshots outside Git. */
export function getProjectChanges(root: string): ProjectChanges {
  if (!isRepo(root)) {
    const files = [...originalContents(root)]
      .filter(([path, before]) => readText(root, path) !== before)
      .map(([path, before]) => compare(path, before, readText(root, path)));
    return { source: 'snapshots', branch: null, files: files.slice(0, MAX_FILES), omitted: Math.max(0, files.length - MAX_FILES) };
  }
  const range = [baseCommit(root), '--relative', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color'];
  const names = runGit(root, ['diff', '--name-status', '-z', ...range]).split('\0');
  // With renames off, Git lists names and patches in the same order.
  const patches = runGit(root, ['diff', ...range]).split(/^(?=diff --git )/m);
  const files: ChangedFile[] = [];
  for (let i = 0; i + 1 < names.length; i += 2) {
    const status = names[i] === 'A' ? 'added' : names[i] === 'D' ? 'deleted' : 'modified';
    const patch = patches[i / 2] ?? '';
    files.push(describe(names[i + 1], status, patch, /^Binary files /m.test(patch.split('\n@@')[0])));
  }
  const untracked = runGit(root, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean);
  for (const path of untracked.slice(0, MAX_FILES)) files.push(compare(path, undefined, readText(root, path) ?? '\0'));
  const total = files.length + Math.max(0, untracked.length - MAX_FILES);
  return {
    source: 'git',
    branch: tryGit(root, ['symbolic-ref', '--short', '-q', 'HEAD'])?.trim() || 'detached HEAD',
    files: files.slice(0, MAX_FILES),
    omitted: Math.max(0, total - MAX_FILES),
  };
}

/** Puts one file back to its last commit, or to U1's first snapshot. The current text stays in History. */
export function revertFile(root: string, path: string): void {
  const { relPath } = resolveSafePath(root, path, { allowMissing: true });
  let before: string | undefined;
  if (isRepo(root)) {
    const base = baseCommit(root);
    // Ask Git first, so that a failed read is never mistaken for a file that is new.
    if (runGit(root, ['ls-tree', '--name-only', '-z', base, '--', relPath])) {
      before = runGit(root, ['show', `${base}:./${relPath}`]);
    }
  } else {
    const originals = originalContents(root);
    if (!originals.has(relPath)) throw new Error('U1 has no earlier version of this file.');
    before = originals.get(relPath);
  }
  const current = readText(root, relPath);
  if (before?.includes('\0') || current?.includes('\0')) {
    throw new Error('This file is binary or too large to revert here. Use Git to restore it.');
  }
  if (before !== undefined) applyFileWrite(root, relPath, before);
  else if (current !== undefined) applyFileDelete(root, relPath);
}

/** Commits the listed files only. Anything else that was already staged stays staged. */
export async function commitFiles(root: string, message: string, paths: string[]): Promise<string> {
  const files = paths.map((path) => resolveSafePath(root, path, { allowMissing: true }).relPath);
  const git = (args: string[]) =>
    promisify(execFile)(gitProgram(), ['--literal-pathspecs', '-c', 'core.fsmonitor=false', ...args], {
      cwd: root,
      timeout: 120_000,
      maxBuffer: 4 * 1024 * 1024,
    }).catch((error: Error & { stderr?: string; stdout?: string }) => {
      throw new Error((error.stderr?.trim() || error.stdout?.trim() || error.message).slice(-1500));
    });
  await git(['add', '-A', '--', ...files]);
  await git(['commit', '-m', message, '--only', '--', ...files]);
  return runGit(root, ['rev-parse', '--short', 'HEAD']).trim();
}
