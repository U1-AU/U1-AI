import { passport } from './passport.js';
import { sandboxAvailable } from './sandbox.js';
import { verificationPaths } from '../shared/raceEvidence.js';
import { runsOnline } from '../shared/models.js';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Router } from 'express';
import { z } from 'zod';
import type { ChatMessage, Conversation, Race, RaceEntry } from '../shared/types.js';
import { runAssistantTurn } from './agent.js';
import { getProjectChanges } from './changes.js';
import { commandAccess } from './connections.js';
import { runGit, gitProgram } from './git.js';
import { plainFailure } from './providers.js';
import { DATA_DIR, store } from './store.js';
import type { TurnManager } from './turns.js';
import {
  applyFileDelete,
  applyFileWrite,
  executeCommand,
  resolveSafePath,
  suggestTestCommand,
  validateWorkspaceRoot,
} from './workspace.js';

const FILE = path.join(DATA_DIR, 'races.json');
const KEEP = 20;
const ACTIVE = new Set<RaceEntry['state']>(['waiting', 'answering', 'testing']);

/** The new text of each changed file. `null` means that the model deleted it. */
type Contents = Record<string, string | null>;
interface SavedRace extends Race {
  contents: Contents[];
}

let saved: SavedRace[] | undefined;

function races(): SavedRace[] {
  if (saved) return saved;
  try {
    saved = JSON.parse(fs.readFileSync(FILE, 'utf8')) as SavedRace[];
  } catch {
    saved = [];
  }
  for (const race of saved) {
    for (const entry of race.entries) {
      if (!ACTIVE.has(entry.state)) continue;
      entry.state = 'failed';
      entry.error = 'U1 closed before this model finished.';
    }
  }
  return saved;
}

function persist(): void {
  const list = races();
  let finished = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i].entries.some((entry) => ACTIVE.has(entry.state))) continue;
    if (++finished > KEEP) list.splice(i--, 1);
  }
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(list), { mode: 0o600 });
  fs.renameSync(FILE + '.tmp', FILE);
}

const visible = ({ contents: _contents, ...race }: SavedRace): Race => race;

/** Find a locally saved result for task recovery without restarting its work. */
export function findRace(id: string): Race | undefined {
  const race = races().find((item) => item.id === id);
  return race && visible(race);
}

/** A scheduled run may correct its own work this many times after a failed test. */
const CORRECTIONS = 2;
const SCHEDULED_MS = 3 * 60 * 60 * 1000;

/** Keeps a Mac from going to sleep by itself until the work ends. */
function stayAwake(): () => void {
  if (process.platform !== 'darwin') return () => {};
  const child = spawn('/usr/bin/caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' });
  child.on('error', () => {});
  return () => void child.kill();
}

async function runEntry(race: SavedRace, index: number, stop: AbortSignal): Promise<void> {
  const entry = race.entries[index];
  const signal = race.scheduled ? AbortSignal.any([stop, AbortSignal.timeout(SCHEDULED_MS)]) : stop;
  try {
    signal.throwIfAborted();
    await runInCopy(race, index, signal);
    signal.throwIfAborted();
    entry.state = 'done';
  } catch (error) {
    entry.state = stop.aborted ? 'stopped' : 'failed';
    if (!stop.aborted) entry.error = signal.aborted ? 'It took longer than three hours.' : plainFailure(error, entry.model);
  } finally {
    persist();
  }
}

async function runInCopy(race: SavedRace, index: number, signal: AbortSignal): Promise<void> {
  const entry = race.entries[index];
  const top = runGit(race.root, ['rev-parse', '--show-toplevel']).trim();
  const inside = path.relative(top, race.root);
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'u1-race-')));
  const tree = path.join(parent, 'project');
  const root = path.join(tree, inside);
  const sleep = race.scheduled ? stayAwake() : () => {};

  /** Reads what the model changed. Before the tests, because tests can write files too. */
  const collect = () => {
    const changes = getProjectChanges(root);
    entry.files = changes.files;
    entry.omittedFiles = changes.omitted;
    if (changes.omitted) throw new Error('Too many changed files to preserve this result safely. Reduce the task size.');
    race.contents[index] = {};
    for (const { path: file, status } of entry.files) {
      race.contents[index][file] = status === 'deleted' ? null : fs.readFileSync(resolveSafePath(root, file).absPath, 'utf8');
    }
  };
  /** Puts the copy back to what the model left, without the files that the tests made. */
  const undoTests = () => {
    fs.rmSync(path.join(root, 'node_modules'), { force: true, recursive: true });
    runGit(tree, ['reset', '--hard', '--quiet', race.base]);
    runGit(tree, ['clean', '-fdxq']);
    for (const [file, content] of Object.entries(race.contents[index])) {
      if (content === null) applyFileDelete(root, file);
      else applyFileWrite(root, file, content);
    }
  };
  const test = async (baseline = false) => {
    entry.state = 'testing';
    if (!sandboxAvailable()) throw new Error('Automatic checks require the macOS command sandbox.');
    persist();
    const modules = path.join(race.root, 'node_modules');
    if (fs.existsSync(modules) && !fs.existsSync(path.join(root, 'node_modules'))) {
      fs.symlinkSync(modules, path.join(root, 'node_modules'));
    }
    const result = await executeCommand(root, race.testCommand, 300, {
      ...commandAccess(store.getSettings(), {
        command: race.testCommand,
        network: false,
        by: race.scheduled ? 'Scheduled task tests' : 'Race tests',
        always: true,
        signal,
      }),
    });
    if (signal.aborted) throw new Error('Stopped');
    const evidence = { exitCode: result.exitCode, durationMs: result.durationMs, output: result.output.slice(-8000), timedOut: result.timedOut };
    if (baseline) entry.baselineTest = evidence;
    else entry.test = evidence;
    return result.exitCode === 0 && !result.timedOut;
  };

  try {
    if (signal.aborted) throw new Error('Stopped');
    // A large project takes a while to copy, so this must not block the server.
    await promisify(execFile)(
      gitProgram(),
      ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--detach', tree, race.base],
      { cwd: top, timeout: 300_000, signal },
    );
    // Establish evidence before the model touches files. Remove test-created files
    // (including ignored build artifacts) from this disposable worktree before editing.
    if (race.testCommand) {
      await test(true);
      undoTests();
    }
    const now = Date.now();
    const conversation: Conversation = {
      id: `race:${race.id}:${index}`,
      title: race.task.slice(0, 60),
      pinned: false,
      model: entry.model,
      mode: 'agent',
      workspacePath: root,
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    entry.startedAt = now;
    const work = async (content: string) => {
      const message: ChatMessage = { id: crypto.randomUUID(), role: 'assistant', content: '', createdAt: Date.now(), streaming: true };
      conversation.messages.push({ id: crypto.randomUUID(), role: 'user', content, createdAt: Date.now() }, message);
      entry.state = 'answering';
      persist();
      const attemptStart = Date.now();
      try {
        await runAssistantTurn({
          conversation,
          assistantMessage: message,
          settings: { ...store.getSettings(), autoLearnMemory: false },
          signal,
          emit: () => {},
          unattended: true,
          maxSteps: race.scheduled ? 40 : undefined,
        });
        signal.throwIfAborted();
      } finally {
        const durationMs = Date.now() - attemptStart;
        (entry.attempts ??= []).push({ durationMs, tokens: message.metrics?.totalTokens, estimatedUSD: message.metrics?.cost });
        entry.durationMs = (entry.durationMs ?? 0) + durationMs;
        entry.answer = message.content.trim().slice(0, 20_000);
        entry.tokensPerSecond = message.metrics?.tokensPerSecond;
      }
    };

    // Without this, a model says that nothing was tested, although U1 tests the work right after it.
    const check = race.testCommand ? `When you finish, U1 runs \`${race.testCommand}\` by itself and shows the result beside your answer. So do not write that it could not be run.` : 'No command runs after your work, so say that it is not tested.';
    await work(`${race.task}\n\n(${check})`);
    collect();
    if (race.testCommand && entry.files.length) {
      let passed = await test();
      while (!passed && race.scheduled && (entry.corrections ?? 0) < CORRECTIONS) {
        undoTests();
        entry.corrections = (entry.corrections ?? 0) + 1;
        await work(
          `The tests failed. This is the end of what \`${race.testCommand}\` printed:\n\n${entry.test!.output.slice(-6000)}\n\nFind the cause and correct your work. Do not change or remove a test only to make it pass.`,
        );
        collect();
        // Everything was taken back, so there is nothing to test.
        if (!entry.files.length) {
          entry.test = undefined;
          break;
        }
        passed = await test();
      }
      if (entry.test && !verificationPaths(entry.files).length) store.recordModelResult(entry.model, passed ? 'testsPassed' : 'testsFailed');
    }
  } finally {
    sleep();
    fs.rmSync(parent, { recursive: true, force: true });
    try {
      runGit(top, ['worktree', 'prune']);
    } catch {
      // Git removes the leftover entry by itself later.
    }
  }
}

/** Checks the folder and starts one copy of the project for each model. `finished` never rejects. */
export function startRace(
  turns: TurnManager,
  input: { root: string; task: string; models: string[]; testCommand: string; scheduled?: string },
): { race: Race; finished: Promise<Race> } {
  const root = validateWorkspaceRoot(input.root);
  if (input.testCommand && !sandboxAvailable()) {
    throw new Error('Automatic checks require the macOS command sandbox. Clear the test command to compare edits only.');
  }
  if (!input.scheduled && input.models.some(runsOnline)) throw new Error('Choose two local models for a race.');
  if (races().some((race) => race.root === root && race.entries.some((entry) => ACTIVE.has(entry.state)))) {
    throw new BusyError('Models are already working on this folder.');
  }
  const race: SavedRace = {
    id: crypto.randomUUID(),
    root,
    task: input.task,
    testCommand: input.testCommand,
    base: baseOf(root),
    environment: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      provider: store.getSettings().provider,
      isolation: sandboxAvailable() ? 'macos-seatbelt' : 'none',
    },
    createdAt: Date.now(),
    scheduled: input.scheduled,
    entries: input.models.map((model) => ({ model, state: 'waiting', files: [] })),
    contents: input.models.map(() => ({})),
  };
  races().unshift(race);
  persist();
  const ends = race.entries.map((entry, index) => {
    const id = `race:${race.id}:${index}`;
    turns.start(id, entry.model, (_emit, signal) => runEntry(race, index, signal));
    return turns.subscribe(id, () => {})?.finished;
  });
  return { race: visible(race), finished: Promise.all(ends).then(() => visible(race)) };
}

export class BusyError extends Error {}

export function baseOf(root: string): string {
  try {
    return runGit(root, ['rev-parse', '--verify', 'HEAD']).trim();
  } catch {
    throw new Error('This needs a Git project with at least one commit, because the model works on a copy of the latest one.');
  }
}

export const stopRace = (turns: TurnManager, race: Race) => race.entries.forEach((_entry, index) => void turns.stop(`race:${race.id}:${index}`));

/** Copies one model's result into the project, unless that would overwrite newer work. */
export function keepResult(race: SavedRace, index: number): void {
  const files = Object.entries(race.contents[index]);
  const changed = files.filter(([file]) => {
    const { absPath } = resolveSafePath(race.root, file, { allowMissing: true });
    const current = fs.existsSync(absPath) ? fs.readFileSync(absPath, 'utf8') : null;
    const known = runGit(race.root, ['ls-tree', '--name-only', '-z', race.base, '--', file]);
    return current !== (known ? runGit(race.root, ['show', `${race.base}:./${file}`]) : null);
  });
  if (changed.length) {
    throw new Error(`These files changed since the race started: ${changed.map(([file]) => file).join(', ')}. Commit or revert them first.`);
  }
  for (const [file, content] of files) {
    if (content === null) applyFileDelete(race.root, file);
    else applyFileWrite(race.root, file, content);
  }
}

export function listAllRaces(): Race[] {
  return races().map(visible);
}

export function raceRoutes(turns: TurnManager): Router {
  const router = Router();
  router.get('/', (req, res) => {
    let root: string;
    try {
      root = validateWorkspaceRoot(String(req.query.root ?? ''));
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
    res.json({ races: races().filter((race) => race.root === root).map(visible), testCommand: suggestTestCommand(root) });
  });

  router.post('/', (req, res) => {
    const parsed = z
      .object({
        root: z.string().min(1),
        task: z.string().trim().min(4).max(20_000),
        models: z.tuple([z.string().min(1).max(160), z.string().min(1).max(160)]),
        testCommand: z.string().trim().max(2000).default(''),
      })
      .safeParse(req.body);
    if (!parsed.success || parsed.data.models[0] === parsed.data.models[1]) {
      res.status(400).json({ error: 'Describe the task and choose two different models.' });
      return;
    }
    try {
      res.status(201).json(startRace(turns, parsed.data).race);
    } catch (error) {
      res.status(error instanceof BusyError ? 409 : 400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  router.get('/:id/passport', (req, res) => {
    const race = races().find((item) => item.id === req.params.id);
    if (!race) return res.status(404).json({ error: 'Race not found.' });
    if (race.entries.some((entry) => ACTIVE.has(entry.state))) {
      return res.status(409).json({ error: 'Wait for both results before exporting.' });
    }
    res.set('Cache-Control', 'no-store').json(passport(race, race.contents));
  });

  router.post('/:id/:action', (req, res) => {
    const race = races().find((item) => item.id === req.params.id);
    if (!race) {
      res.status(404).json({ error: 'This race no longer exists.' });
      return;
    }
    if (req.params.action === 'stop') {
      stopRace(turns, race);
      res.json(visible(race));
      return;
    }
    const index = Number(req.body?.index);
    const entry = race.entries[index];
    const running = race.entries.some((item) => ACTIVE.has(item.state));
    if (req.params.action !== 'keep' || !entry?.files.length || entry.state !== 'done' || running || race.kept !== undefined) {
      res.status(409).json({ error: 'This result cannot be kept.' });
      return;
    }
    try {
      keepResult(race, index);
    } catch (error) {
      res.status(409).json({ error: error instanceof Error ? error.message : String(error) });
      return;
    }
    race.kept = index;
    // One model alone did not win anything.
    if (race.entries.length > 1) race.entries.forEach((item, i) => store.recordModelResult(item.model, i === index ? 'racesWon' : 'racesLost'));
    persist();
    res.json(visible(race));
  });
  return router;
}
