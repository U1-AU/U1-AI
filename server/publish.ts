import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Publishable } from '../shared/types.js';
import { BLOCKED_MESSAGE, recordConnection } from './connections.js';
import { runGit, gitProgram } from './git.js';
import { isLocalOnlyFolder } from './limits.js';
import { store } from './store.js';
import { isSensitiveFile } from './workspace.js';

/** Sends finished commits to GitHub on a branch of their own, and gives the page that makes a pull request of them. */

const tryGit = (root: string, args: string[]): string | undefined => {
  try {
    return runGit(root, args).trim() || undefined;
  } catch {
    return undefined;
  }
};

const inPath = (branch: string) => encodeURIComponent(branch).replace(/%2F/g, '/');

/** The owner and name in the address of a GitHub repository */
export function gitHubRepo(address: string): string | undefined {
  return address.trim().match(/^(?:https:\/\/(?:[^/@\s]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];
}

/** What could be sent from this folder, or undefined when it does not belong to a GitHub repository. */
export function publishable(root: string): Publishable | undefined {
  const repo = gitHubRepo(tryGit(root, ['remote', 'get-url', '--push', 'origin']) ?? '');
  if (!repo) return undefined;
  const base = (
    tryGit(root, ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD']) ??
    ['origin/main', 'origin/master'].find((name) => tryGit(root, ['rev-parse', '--verify', '-q', `refs/remotes/${name}`]))
  )?.replace(/^origin\//, '');
  if (!base) return undefined;
  const range = `refs/remotes/origin/${base}..HEAD`;
  const titles = tryGit(root, ['log', '--format=%s', '-n', '50', range])?.split('\n') ?? [];
  const branch = tryGit(root, ['symbolic-ref', '--short', '-q', 'HEAD']);
  // Every file that any of the commits touched, so also one that a later commit removed again.
  const touched = tryGit(root, ['log', '--format=', '--name-only', '-z', range])?.split('\0').map((name) => name.trim()).filter(Boolean) ?? [];
  return {
    repo,
    base,
    branch: branch === base ? undefined : branch,
    titles,
    waiting: Number(tryGit(root, ['rev-list', '--count', 'HEAD', '--not', '--remotes=origin']) ?? 0),
    secrets: [...new Set(touched)].filter(isSensitiveFile).slice(0, 10),
  };
}

export async function publish(root: string, input: { branch: string; title: string; text: string }): Promise<{ url: string }> {
  const { branch } = input;
  const state = publishable(root);
  if (!state) throw new Error('This folder does not belong to a repository on GitHub.');
  if (store.getSettings().blockOutside) throw new Error(BLOCKED_MESSAGE);
  if (isLocalOnlyFolder(root)) throw new Error('This project never leaves this computer, so it cannot be sent to GitHub.');
  if (!state.titles.length) throw new Error('There are no commits to send yet.');
  if (branch === state.base) throw new Error(`Choose another name. U1 never sends work straight to ${state.base}.`);
  if (branch.startsWith('-') || tryGit(root, ['check-ref-format', '--branch', branch]) !== branch) throw new Error('This branch name cannot be used. Use letters, numbers, dashes and slashes.');
  const git = (args: string[]) =>
    promisify(execFile)(gitProgram(), ['-c', 'core.fsmonitor=false', ...args], {
      cwd: root,
      timeout: 180_000,
      maxBuffer: 4 * 1024 * 1024,
      // Without a terminal, a question for a password would wait forever.
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
  if (state.branch !== branch) {
    if (tryGit(root, ['rev-parse', '--verify', '-q', `refs/heads/${branch}`])) throw new Error(`There is already a branch named ${branch} here. Choose another name.`);
    await git(['switch', '-c', branch]);
  }
  const entry = { host: 'github.com', purpose: `Sent commits to ${state.repo}`, method: 'git push' };
  try {
    // Never forced, so work of others on GitHub cannot be overwritten.
    await git(['push', '-u', 'origin', `refs/heads/${branch}:refs/heads/${branch}`]);
    recordConnection({ ...entry, result: 'ok' });
  } catch (error) {
    recordConnection({ ...entry, result: 'failed' });
    const detail = String((error as { stderr?: string }).stderr || (error as Error).message).replace(/\/\/[^/@\s]+@/g, '//').trim().slice(-1200);
    if (/Authentication failed|could not read Username|Permission denied|terminal prompts disabled/i.test(detail)) {
      throw new Error('GitHub did not accept the sign-in of this computer. Sign in with GitHub Desktop, or run "gh auth login" in a terminal, then try again.');
    }
    if (/non-fast-forward|fetch first/i.test(detail)) throw new Error('The branch on GitHub has newer work. Bring it in with "git pull" first.');
    throw new Error(detail);
  }
  const query = new URLSearchParams({ expand: '1', title: input.title, body: input.text });
  return { url: `https://github.com/${state.repo}/compare/${inPath(state.base)}...${inPath(branch)}?${query}` };
}
