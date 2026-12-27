import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { GitStatusInfo } from '../shared/types.js';

const PLACES = ['/Library/Developer/CommandLineTools/usr/bin/git', '/Applications/Xcode.app/Contents/Developer/usr/bin/git', '/opt/homebrew/bin/git', '/usr/local/bin/git'];

/**
 * The Git of this computer. On a Mac, /usr/bin/git is only a stand-in: without Apple's tools behind it, each
 * use opens a window that asks to install them.
 */
export function gitProgram(platform: string = process.platform, exists: (file: string) => boolean = existsSync): string {
  if (platform !== 'darwin') return '/usr/bin/git';
  let chosen = '';
  try {
    chosen = path.join(realpathSync('/var/db/xcode_select_link'), 'usr/bin/git');
  } catch {
    // Nobody chose another place for Apple's tools.
  }
  const found = [chosen, ...PLACES].find((file) => file && exists(file));
  if (!found) throw new Error('Git is missing on this Mac. To add it, open Terminal and run: xcode-select --install');
  return found;
}

/** Looking at a project must not lock it: without this, `git status` can make a commit or an update fail that runs at the same moment. */
export const gitEnv = (): NodeJS.ProcessEnv => ({ ...process.env, GIT_OPTIONAL_LOCKS: '0' });

export function runGit(cwd: string, args: string[]): string {
  return execFileSync(gitProgram(), ['-c', 'core.fsmonitor=false', ...args], {
    cwd,
    env: gitEnv(),
    encoding: 'utf8',
    timeout: 8000,
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function getGitStatus(workspaceRoot: string): GitStatusInfo {
  try {
    const inside = runGit(workspaceRoot, ['rev-parse', '--is-inside-work-tree']).trim();
    if (inside !== 'true') {
      return { isRepo: false, branch: '', dirtyCount: 0, files: [], commits: [] };
    }
  } catch {
    return { isRepo: false, branch: '', dirtyCount: 0, files: [], commits: [] };
  }

  let branch = 'HEAD';
  try {
    branch = runGit(workspaceRoot, ['rev-parse', '--abbrev-ref', 'HEAD']).trim() || 'HEAD';
  } catch {
    // empty repo before first commit
  }

  let files: GitStatusInfo['files'] = [];
  try {
    const statusOut = runGit(workspaceRoot, ['status', '--porcelain=v1']);
    files = statusOut
      .split('\n')
      .filter((l) => l.length > 3)
      .slice(0, 80)
      .map((line) => {
        const code = line.slice(0, 2);
        const rel = line.slice(3).trim();
        let status = 'modified';
        if (code.includes('?')) status = 'untracked';
        else if (code.includes('A')) status = 'added';
        else if (code.includes('D')) status = 'deleted';
        else if (code.includes('R')) status = 'renamed';
        return { code: code.trim() || 'M', path: rel, status };
      });
  } catch {
    // ignore
  }

  let commits: GitStatusInfo['commits'] = [];
  try {
    const logOut = runGit(workspaceRoot, ['log', '-n', '10', '--pretty=format:%h%x1f%s%x1f%an%x1f%cr']);
    commits = logOut
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [hash = '', subject = '', author = '', relativeDate = ''] = line.split('\x1f');
        return { hash, subject, author, relativeDate };
      });
  } catch {
    // empty repo
  }

  return {
    isRepo: true,
    branch,
    dirtyCount: files.length,
    files,
    commits,
  };
}

export function getGitDiff(workspaceRoot: string, relPath?: string): string {
  const args = ['diff', '--no-color'];
  if (relPath) {
    const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
    if (!normalized || normalized.startsWith('/') || normalized.includes('..')) {
      throw new Error('Invalid relative path for diff.');
    }
    args.push('--', normalized);
  }
  const diff = runGit(workspaceRoot, args);
  if (diff.trim()) return diff.slice(0, 24_000);
  // Fall back to staged diff if unstaged is empty
  const stagedArgs = ['diff', '--cached', '--no-color'];
  if (relPath) {
    const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
    stagedArgs.push('--', normalized);
  }
  return (
    runGit(workspaceRoot, stagedArgs).slice(0, 24_000) || '(no line diff available — file may be untracked)'
  );
}

export function listWorktrees(root: string) {
  const result = runGit(root, ['worktree', 'list', '--porcelain', '-z']);
  return result.split('\0\0').flatMap((block) => {
    const fields = block.split('\0');
    const folder = fields[0]?.slice('worktree '.length);
    if (!folder || fields.includes('bare') || fields.some((f) => f.startsWith('prunable'))) return [];
    const branch = fields.find((f) => f.startsWith('branch refs/heads/'))?.slice('branch refs/heads/'.length);
    return [{ folder, branch: branch || 'Detached HEAD' }];
  });
}

export function createWorktree(root: string, slug: string) {
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(slug)) throw new Error('Use lowercase letters, numbers and hyphens.');
  if (runGit(root, ['rev-parse', '--show-toplevel']).trim() !== root)
    throw new Error('Attach the repository root to create a worktree.');
  const folder = root + '.u1-' + slug;
  const branch = 'u1/' + slug;
  runGit(root, ['-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '-b', branch, folder, 'HEAD']);
  return { folder, branch };
}
