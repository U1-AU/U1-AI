import type { RequestHandler } from 'express';
import type { EmergencyStopController } from './trustCenter.js';

/**
 * Emergency stop (U1-0141) used to record that it was engaged without stopping anything.
 * This module connects it to the work that U1 actually runs: answers, agent commands and terminal jobs.
 * Engaging the stop ends that work at once, and while it stays engaged nothing new can start.
 */

export interface HaltTargets {
  /** Stops every running or queued answer. */
  stopTurns: () => Promise<void> | void;
  /** Stops every command started from the terminal or by the agent. */
  stopJobs: () => void;
  /** Ends every process group that still runs, including ones started outside jobs. */
  stopCommands: () => void;
  stopDownloads?: () => void;
  stopTasks?: () => void;
}

export interface HaltReport {
  reason: string;
  stoppedAt: string;
  failures: string[];
}

/** Subscribes to the stop. Returns a function that undoes the subscription. */
export function installEmergencyHalt(
  controller: EmergencyStopController,
  targets: HaltTargets,
  onHalted: (report: HaltReport) => void = () => {},
): () => void {
  return controller.onHalt((event) => {
    const failures: string[] = [];
    const attempt = (name: string, action: () => unknown) => {
      try {
        const result = action();
        if (result instanceof Promise) result.catch((error) => failures.push(`${name}: ${String(error)}`));
      } catch (error) {
        failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    };
    // Each target runs even if an earlier one throws, so one failure never leaves other work running.
    attempt('turns', targets.stopTurns);
    attempt('jobs', targets.stopJobs);
    attempt('commands', targets.stopCommands);
    if (targets.stopDownloads) attempt('downloads', targets.stopDownloads);
    if (targets.stopTasks) attempt('tasks', targets.stopTasks);
    onHalted({ reason: event.reason, stoppedAt: event.timestamp, failures });
  });
}

/** Requests that start new work. Stopping, reading and the trust centre itself always stay open. */
export const HALTED_REQUESTS: ReadonlyArray<{ method: string; pattern: RegExp }> = [
  { method: 'POST', pattern: /^\/api\/chat\/stream$/ },
  { method: 'POST', pattern: /^\/api\/approvals(\/[^/]+|\/batch)$/ },
  { method: 'POST', pattern: /^\/api\/terminal\/?$/ },
  { method: 'POST', pattern: /^\/api\/races\/?$/ },
  { method: 'POST', pattern: /^\/api\/compare(\/.*)?$/ },
  { method: 'POST', pattern: /^\/api\/models\/(trial|pull(\/start)?)$/ },
  { method: 'POST', pattern: /^\/api\/(bots\/build-from-prompt|skills\/discover-and-create|setup\/(open-ollama|probe-model)|voice\/(speak|transcribe))$/ },
  { method: 'POST', pattern: /^\/api\/workspace\/(edit|revert|commit|publish)$/ },
  { method: 'POST', pattern: /^\/api\/checkpoints\/[^/]+\/restore$/ },
  { method: 'POST', pattern: /^\/api\/studio(\/.*)?$/ },
];

export const HALTED_MESSAGE =
  'Emergency stop is on, so U1 is not starting new work. Release it in the Trust Centre with its confirmation code to carry on.';

export function isHaltedRequest(method: string, pathname: string): boolean {
  const upper = method.toUpperCase();
  pathname = pathname.toLowerCase().replace(/\/+$/, '');
  if (/\/stop$|\/cancel$/.test(pathname)) return false;
  return HALTED_REQUESTS.some((rule) => rule.method === upper && rule.pattern.test(pathname));
}

/** Refuses new work with 423 Locked while the stop is engaged. */
export function emergencyGate(controller: EmergencyStopController): RequestHandler {
  return (req, res, next) => {
    if (controller.isEngaged() && isHaltedRequest(req.method, req.path)) {
      res.status(423).json({ error: HALTED_MESSAGE, emergencyStop: true });
      return;
    }
    next();
  };
}
