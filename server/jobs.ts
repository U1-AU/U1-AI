import crypto from 'node:crypto';
import type { AppSettings, TerminalEvent, TerminalRun } from '../shared/types.js';
import { commandAccess } from './connections.js';
import { executeCommand } from './workspace.js';

const MAX_OUTPUT = 200_000;
const MAX_JOBS = 30;

export interface Job extends TerminalRun {
  controller: AbortController;
  finished: Promise<void>;
  /** How much of the output the model has read */
  read: number;
}

const jobs: Job[] = [];
const listeners = new Set<(event: TerminalEvent) => void>();
const publish = (event: TerminalEvent) => {
  for (const listener of listeners) listener(event);
};

export const visible = ({ id, root, command, output, startedAt, offline, exitCode, stopped, durationMs, by, conversationId }: Job): TerminalRun => ({
  id, root, command, output, startedAt, offline, exitCode, stopped, durationMs, by, conversationId,
});
export const jobsIn = (root: string) => jobs.filter((job) => job.root === root).map(visible);
export const findJob = (id: string) => jobs.find((job) => job.id === id);
export const runningJobs = () => jobs.filter((job) => job.exitCode === undefined);

export function watchJobs(listener: (event: TerminalEvent) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Starts a command that belongs to the server. It goes on when its window closes or its answer ends. */
export function startJob(
  settings: Pick<AppSettings, 'commandSandbox' | 'blockOutside'>,
  request: { root: string; command: string; network: boolean; by: 'Terminal' | 'Agent'; conversationId?: string },
): Job {
  const { root, command, network, by, conversationId } = request;
  const controller = new AbortController();
  const access = commandAccess(settings, { command, network, by, signal: controller.signal });
  const job: Job = {
    id: crypto.randomUUID().slice(0, 8),
    root,
    command,
    output: '',
    startedAt: Date.now(),
    offline: Boolean(access.sandbox && !access.sandbox.network),
    by,
    conversationId,
    controller,
    finished: Promise.resolve(),
    read: 0,
  };
  jobs.push(job);
  const old = jobs.findIndex((item) => item.exitCode !== undefined);
  if (jobs.length > MAX_JOBS && old >= 0) jobs.splice(old, 1);
  job.finished = executeCommand(root, command, null, {
    ...access,
    onOutput: (chunk) => {
      const all = job.output + chunk;
      // What was cut off at the start no longer counts as read.
      job.read = Math.max(0, job.read - Math.max(0, all.length - MAX_OUTPUT));
      job.output = all.slice(-MAX_OUTPUT);
      publish({ type: 'output', id: job.id, chunk });
    },
  }).then((result) => {
    job.exitCode = result.exitCode;
    job.durationMs = result.durationMs;
    job.stopped = access.signal?.aborted;
    if (!job.output && result.exitCode !== 0) job.output = result.output;
    publish({ type: 'run', run: visible(job) });
  });
  publish({ type: 'run', run: visible(job) });
  return job;
}

/** Waits until the command ends or the time is up. Stopping the answer ends the wait, not the command. */
export async function waitForJob(job: Job, ms: number, signal?: AbortSignal): Promise<void> {
  if (job.exitCode !== undefined || signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
    void job.finished.then(done);
  });
}

/** Output that the model has not seen yet */
export function newOutput(job: Job): string {
  const text = job.output.slice(job.read).trimEnd();
  job.read = job.output.length;
  return text;
}

/** Stops the commands of one chat, or all that the assistant started. The person's own terminal is left alone. */
export function stopJobs(conversationId?: string): number {
  const found = runningJobs().filter((job) => job.by === 'Agent' && (!conversationId || job.conversationId === conversationId));
  for (const job of found) job.controller.abort();
  return found.length;
}

export function clearJobs(root: string): void {
  for (let i = jobs.length - 1; i >= 0; i -= 1) {
    if (jobs[i].root === root && jobs[i].exitCode !== undefined) jobs.splice(i, 1);
  }
  publish({ type: 'snapshot', runs: jobsIn(root) });
}
