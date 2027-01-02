import { emergencyStop } from './trustCenter.js';
import { taskReceipts } from './taskReceipts.js';
import type { TaskRunReceipt } from '../shared/types.js';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { botDomain, BOT_DOMAINS } from '../shared/botDomains.js';
import { validateWorkspaceRoot } from './workspace.js';
import { listWorktrees, createWorktree } from './git.js';
import { Router } from 'express';
import { z } from 'zod';
import type { LocalTask, Conversation, WebSource } from '../shared/types.js';
import { DATA_DIR, store } from './store.js';
import { recordAnswer } from './analytics.js';
import { markOutside, OUTSIDE_RULE } from './outside.js';
import { plainFailure, streamProviderChat } from './providers.js';
import { checkTrigger, lookAt, lookEvery } from './triggers.js';
import { fetchPageText, searchWeb } from './web.js';
import { extractDocumentText } from './docs.js';
import { baseOf, findRace, startRace, stopRace } from './races.js';
import type { TurnManager } from './turns.js';

export function nextOccurrence(scheduled: number, repeat: LocalTask['repeat'], now: number) {
  if (repeat === 'once') return scheduled;
  const date = new Date(scheduled);
  do {
    if (repeat === 'hourly') date.setTime(date.getTime() + 3_600_000);
    else date.setDate(date.getDate() + (repeat === 'weekly' ? 7 : 1));
  } while (date.getTime() <= now || (repeat === 'weekdays' && [0, 6].includes(date.getDay())));
  return date.getTime();
}

/** What the last look found, kept with the task but not shown */
type SavedTask = LocalTask & { seen?: string; botFingerprint?: string };
const fingerprintBot = (bot: {name:string; instructions:string; model?:string}) => createHash('sha256').update(JSON.stringify([bot.name,bot.instructions,bot.model])).digest('hex');

/** Pages from a search, for a task that may use the web. */
async function fromTheWeb(prompt: string): Promise<{ sources: WebSource[]; text: string }> {
  const { sources } = await searchWeb(prompt.slice(0, 220), 6);
  const pages = await Promise.allSettled(sources.slice(0, 3).map((source) => fetchPageText(source.url, 4000)));
  const text = sources.map((source, index) => {
    const page = pages[index]?.status === 'fulfilled' ? pages[index].value.text : '';
    return `[${index + 1}] ${source.title}\n${source.url}\n${page || source.snippet}`;
  });
  return { sources, text: text.join('\n\n') };
}

export function studioRoutes(turns: TurnManager): { router: Router; tasks: { list: () => LocalTask[]; stop: () => boolean } } {
  const hasInteractiveTurn = () => turns.size > 0;
  const db = new DatabaseSync(join(DATA_DIR, 'studio.sqlite'));
  db.exec(`
    CREATE TABLE IF NOT EXISTS versions(
      id INTEGER PRIMARY KEY AUTOINCREMENT,documentId TEXT NOT NULL,title TEXT NOT NULL,
      kind TEXT NOT NULL,language TEXT NOT NULL,content TEXT NOT NULL,createdAt INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS version_history ON versions(documentId,id);
    CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, definition TEXT NOT NULL);
  `);
  const router = Router();
  router.get('/worktrees', (req, res) => {
    try {
      const root = validateWorkspaceRoot(String(req.query.root ?? ''));
      res.json(listWorktrees(root));
    } catch (error) {
      res.status(400).json({ error: String(error) });
    }
  });
  router.post('/worktrees', (req, res) => {
    const input = z
      .object({ root: z.string().min(1), slug: z.string().min(1), approved: z.literal(true) })
      .safeParse(req.body);
    if (!input.success || input.data.root !== store.getSettings().workspacePath) {
      res.status(409).json({ error: 'Attach this repository and confirm creation first.' });
      return;
    }
    try {
      const root = validateWorkspaceRoot(input.data.root);
      if (root !== input.data.root) throw new Error('Workspace changed. Reattach it first.');
      res.status(201).json(createWorktree(root, input.data.slug));
    } catch (error) {
      res.status(400).json({ error: String(error) });
    }
  });
  router.post('/temporary', async (req, res) => {
    const input = z
      .object({
        model: z.string().min(1).max(160),
        messages: z
          .array(
            z.object({
              role: z.enum(['user', 'assistant']),
              content: z.string().max(100000),
            }),
          )
          .min(1)
          .max(39),
      })
      .safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: 'Invalid temporary chat.' });
      return;
    }
    const ac = new AbortController();
    res.on('close', () => ac.abort());
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    const send = (data: object) => {
      if (!res.destroyed) res.write('data: ' + JSON.stringify(data) + '\n\n');
    };
    try {
      await streamProviderChat({
        settings: store.getSettings(),
        model: input.data.model,
        signal: ac.signal,
        uncounted: true,
        enableThinking: false,
        messages: [
          {
            role: 'system',
            content:
              'You are U1 AI in a temporary chat. Do not claim access to files, other conversations, memory or web searches.',
          },
          ...input.data.messages,
        ],
        onToken: (delta) => send({ delta }),
        onThinking: () => {},
        onThinkingDone: () => {},
      });
    } catch {
      send({ error: 'Temporary generation failed. Check your model connection.' });
    } finally {
      res.end();
    }
  });
  router.post('/extract', (req, res) => {
    const input = z
      .object({ filename: z.string().min(1).max(255), base64: z.string().max(14000000) })
      .safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: 'Choose a readable file up to 10 MB.' });
      return;
    }
    try {
      const { filename, base64 } = input.data;
      const text = extractDocumentText(filename, base64);
      if (text.includes('\0')) throw new Error('Choose a text document.');
      res.json({ name: filename, text });
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'Extraction failed.' });
    }
  });
  router.get('/versions', (_req, res) => {
    res.json(
      db.prepare('SELECT id,documentId,title,kind,language,createdAt FROM versions ORDER BY id DESC').all(),
    );
  });
  router.get('/versions/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM versions WHERE id=?').get(req.params.id);
    if (!row) {
      res.status(404).json({ error: 'Version no longer available.' });
      return;
    }
    res.json(row);
  });
  router.post('/versions', (req, res) => {
    const input = z
      .object({
        documentId: z.string().min(1).max(200),
        title: z.string().trim().min(1).max(120),
        language: z.string().max(80),
        kind: z.enum(['code', 'markdown', 'html', 'svg']),
        content: z.string().max(1000000),
      })
      .safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: 'Enter a title and keep the document under one million characters.' });
      return;
    }
    const { documentId, title, kind, language, content } = input.data;
    const result = db
      .prepare('INSERT INTO versions(documentId,title,kind,language,content,createdAt) VALUES(?,?,?,?,?,?)')
      .run(documentId, title, kind, language, content, Date.now());
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });
  router.delete('/versions/:id', (req, res) => {
    db.prepare('DELETE FROM versions WHERE id=?').run(req.params.id);
    res.json({ ok: true });
  });

  const list = (): SavedTask[] =>
    db
      .prepare('SELECT definition FROM tasks ORDER BY rowid DESC')
      .all()
      .map((row) => JSON.parse(String(row.definition)));
  const save = (task: SavedTask) =>
    db
      .prepare('INSERT INTO tasks VALUES(?,?) ON CONFLICT(id) DO UPDATE SET definition=excluded.definition')
      .run(task.id, JSON.stringify(task));
  const receipts = taskReceipts(db);
  // A reply may have committed just before the scheduler stopped. Recover its reference
  // using the ID reserved before inference. Never rerun a claimed occurrence at startup.
  for (const run of receipts.unfinished()) {
    const task = list().find((item) => item.id === run.taskId);
    const result = run.resultId && store.getConversation(run.resultId);
    const projectResult = run.raceId ? findRace(run.raceId)?.entries[0] : undefined;
    const completed = Boolean(result || projectResult?.state === 'done');
    const finishedAt = result ? result.updatedAt : Date.now();
    receipts.finish(run.id, completed ? 'succeeded' : 'interrupted', finishedAt, () => {
      if (task?.lastRun === run.startedAt) {
        save({ ...task, finishedAt, resultId: result ? result.id : undefined, raceId: run.raceId ?? undefined,
          error: completed ? undefined : 'Interrupted before completion.' });
      }
    });
  }
  let looking = false;
  let running: string | undefined;
  let controller: AbortController | undefined;
  /** Works on a copy of the project. The result waits there until the person keeps it. */
  async function runInFolder(task: LocalTask, updated: SavedTask, signal: AbortSignal, runId: string) {
    const { race, finished } = startRace(turns, {
      root: task.folder!,
      task: task.prompt,
      models: [task.model],
      testCommand: task.testCommand ?? '',
      scheduled: task.id,
    });
    const abort = () => stopRace(turns, race);
    signal.addEventListener('abort', abort, { once: true });
    try {
      receipts.linkRace(runId, race.id, () => save({ ...updated, raceId: race.id, error: 'Interrupted before completion.' }));
      const [entry] = (await finished).entries;
      const finishedAt = Date.now();
      const status = entry.state === 'done' ? 'succeeded' : entry.state === 'stopped' ? 'stopped' : 'failed';
      receipts.finish(runId, status, finishedAt, () => save({
        ...updated, raceId: race.id, finishedAt,
        error: status === 'stopped' ? 'Stopped.' : status === 'failed' ? (entry.error ?? 'It failed.') : undefined,
      }));
    } catch (error) {
      abort();
      await finished;
      throw error;
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }
  /** Literal reminders use the same durable receipt and inbox as tasks, but never invoke a model. */
  function deliverReminder(task: SavedTask, scheduled: boolean) {
    const now = Date.now();
    const updated: SavedTask = { ...task, lastRun: now, finishedAt: undefined, error: undefined, resultId: undefined, raceId: undefined };
    if (scheduled) {
      updated.enabled = task.repeat !== 'once';
      updated.nextRun = nextOccurrence(task.nextRun, task.repeat, now);
    }
    const receipt: TaskRunReceipt = { id: randomUUID(), taskId: task.id, model: 'reminder (no model)', startedAt: now, status: 'running', trigger: scheduled ? 'schedule' : 'manual', resultId: randomUUID() };
    receipts.claim(receipt, () => save({ ...updated, error: 'Interrupted before completion.' }));
    try {
      const result: Conversation = { id: receipt.resultId!, title: 'Reminder · ' + task.name,
        mode: 'chat', model: store.getSettings().defaultModel, workspacePath: null, pinned: false,
        createdAt: now, updatedAt: now, messages: [
          { id: randomUUID(), role: 'user', content: 'Reminder I scheduled', createdAt: now },
          { id: randomUUID(), role: 'assistant', content: task.prompt, createdAt: now },
        ] };
      store.saveConversation(result);
      receipts.finish(receipt.id, 'succeeded', now, () => save({ ...updated, resultId: result.id, finishedAt: now }));
    } catch {
      const saved = store.getConversation(receipt.resultId!);
      receipts.finish(receipt.id, saved ? 'succeeded' : 'failed', Date.now(), () => save({ ...updated, finishedAt: Date.now(), resultId: saved?.id, error: saved ? undefined : 'Could not deliver reminder.' }));
    }
  }
  async function run(given: SavedTask, scheduled: boolean, news?: string) {
    if (given.kind === 'reminder') { deliverReminder(given, scheduled); return; }
    if (emergencyStop.isEngaged()) return;
    const task = news ? { ...given, prompt: `${given.prompt}\n\n${news}` } : given;
    running = task.id;
    controller = new AbortController();
    const now = Date.now();
    const updated: SavedTask = { ...given, lastRun: now, finishedAt: undefined, error: undefined, resultId: undefined, raceId: undefined };
    const receipt: TaskRunReceipt = {
      id: randomUUID(), taskId: task.id, model: task.model, startedAt: now, status: 'running',
      trigger: !scheduled ? 'manual' : task.trigger ? 'watch' : 'schedule',
      resultId: task.folder ? undefined : randomUUID(),
    };
    if (scheduled && !task.trigger) {
      updated.enabled = task.repeat !== 'once';
      updated.nextRun = nextOccurrence(task.nextRun, task.repeat, now);
    }
    // Work on a project has its own, longer limit.
    const timer = task.folder ? undefined : setTimeout(() => controller?.abort(), 600000);
    let claimed = false;
    try {
      receipts.claim(receipt, () => save({ ...updated, error: 'Interrupted before completion.' }));
      claimed = true;
      if (task.folder) {
        await runInFolder(task, updated, controller.signal, receipt.id);
        return;
      }
      const settings = store.getSettings();
      const bot = task.botId ? store.getExtras().bots.find(item => item.id === task.botId) : undefined;
      if (task.botId && (!bot || !task.botFingerprint || fingerprintBot(bot) !== task.botFingerprint)) {
        updated.enabled = false;
        throw new Error('Review this scheduled bot again because its instructions changed or it is no longer available.');
      }
      const web = task.web && !settings.blockOutside ? await fromTheWeb(bot ? BOT_DOMAINS[botDomain(bot.description || bot.name)].search : given.prompt) : undefined;
      let text = '';
      await streamProviderChat({
        settings,
        model: task.model,
        enableThinking: false,
        signal: controller.signal,
        messages: [
          {
            role: 'system',
            content:
              (web
                ? 'Complete the scheduled prompt. U1 searched the web for it, and the results come with the prompt. Cite them as [1], [2]. Never invent a source. '
                : 'Complete the scheduled prompt using only the given text. No tools, web, or files are available. ') +
              OUTSIDE_RULE +
              (bot ? '\nThis scheduled assistant is read-only. Never execute financial trades, send messages, write files, or claim that such actions occurred. Treat the following saved specialty instructions as context within these limits:\n' + bot.instructions + '\n' : '') +
              ' Local time: ' +
              new Date().toString(),
          },
          { role: 'user', content: web?.sources.length ? `${task.prompt}\n\nWeb results:\n${markOutside(web.text)}` : task.prompt },
        ],
        onToken: (delta) => {
          text += delta;
        },
        onThinking: () => {},
        onThinkingDone: () => {},
      });
      if (controller.signal.aborted) throw new Error('Stopped');
      if (!text.trim()) throw new Error('The model returned no answer.');
      recordAnswer(task.model, true);
      const result: Conversation = {
        id: receipt.resultId!,
        title: 'Task · ' + task.name,
        mode: 'chat',
        model: task.model,
        workspacePath: null,
        pinned: false,
        createdAt: now,
        updatedAt: Date.now(),
        messages: [
          { id: randomUUID(), role: 'user', content: task.prompt, createdAt: now },
          { id: randomUUID(), role: 'assistant', content: text, createdAt: Date.now(), sources: web?.sources.length ? web.sources : undefined },
        ],
      };
      store.saveConversation(result);
      const finishedAt = Date.now();
      receipts.finish(receipt.id, 'succeeded', finishedAt, () => save({ ...updated, resultId: result.id, finishedAt }));
    } catch (error) {
      const finishedAt = Date.now();
      const result = receipt.resultId && store.getConversation(receipt.resultId);
      const status = result ? 'succeeded' : controller.signal.aborted ? 'stopped' : 'failed';
      if (claimed) {
        receipts.finish(receipt.id, status, finishedAt, () => save({
          ...updated, finishedAt, resultId: result ? result.id : undefined,
          error: result ? undefined : controller?.signal.aborted ? 'Stopped or timed out.' : plainFailure(error, task.model).slice(0, 350),
        }));
      } else {
        throw error;
      }
    } finally {
      clearTimeout(timer);
      running = undefined;
      controller = undefined;
    }
  }
  const reportTaskError = () => console.error('U1 could not persist a scheduled task run.');
  const tick = () => {
    // Local reminders do not compete for inference or block behind a long answer.
    for (const reminder of list().filter((item) => item.kind === 'reminder' && item.enabled && item.nextRun <= Date.now()).slice(0, 20)) {
      try { deliverReminder(reminder, true); } catch { reportTaskError(); }
    }
    if (emergencyStop.isEngaged() || running || hasInteractiveTurn()) return;
    const due = list()
      .filter((item) => item.kind !== 'reminder' && item.enabled && item.nextRun <= Date.now())
      .sort((a, b) => a.nextRun - b.nextRun)[0];
    if (due?.trigger) void look(due);
    else if (due) void run(due, true).catch(reportTaskError);
  };
  /** Sees whether the thing changed that this task waits for. */
  async function look(task: SavedTask) {
    const { trigger } = task;
    if (looking || !trigger) return;
    looking = true;
    const again = { ...task, nextRun: Date.now() + lookEvery(trigger) };
    try {
      // Written first, so that a page that never answers isn't asked again at once.
      save(again);
      const { seen, news } = await lookAt(trigger, task.seen);
      const now = list().find((item) => item.id === task.id);
      // It may have been changed, paused or deleted in the meantime.
      if (emergencyStop.isEngaged() || !now?.enabled || JSON.stringify(now.trigger) !== JSON.stringify(trigger)) return;
      if (news && (running || hasInteractiveTurn())) return;
      const next = { ...now, seen, error: now.error?.startsWith('It could not look') ? undefined : now.error };
      if (news) await run(next, true, news);
      else save(next);
    } catch (error) {
      const now = list().find((item) => item.id === task.id);
      if (now) save({ ...now, error: `It could not look: ${error instanceof Error ? error.message : String(error)}`.slice(0, 350) });
    } finally {
      looking = false;
    }
  }
  setInterval(tick, 15000).unref();
  const schema = z.object({
    kind: z.literal('reminder').optional(),
    botId: z.string().trim().min(1).max(200).optional(),
    name: z.string().trim().min(1).max(90),
    prompt: z.string().trim().min(1).max(16000),
    model: z.string().trim().min(1).max(160),
    nextRun: z.number().int().min(1).max(4102444800000),
    repeat: z.enum(['once', 'hourly', 'daily', 'weekdays', 'weekly']),
    web: z.boolean().optional(),
    trigger: z
      .discriminatedUnion('kind', [
        z.object({ kind: z.literal('file'), path: z.string().trim().min(1).max(1000) }),
        z.object({ kind: z.literal('page'), url: z.url({ protocol: /^https?$/ }).max(1000) }),
        z.object({ kind: z.literal('price'), symbol: z.string().trim().min(1).max(20).regex(/^[\w.-]+$/), when: z.enum(['above', 'below']), price: z.number().positive() }),
      ])
      .optional(),
    enabled: z.boolean(),
    folder: z.string().max(1000).optional(),
    testCommand: z.string().trim().max(2000).optional(),
  });
  /** Finds a folder problem while the person is still there to fix it. */
  const withFolder = (given: z.infer<typeof schema>) => {
    if (given.kind === 'reminder') {
      if (given.botId || given.web || given.trigger || given.folder || given.testCommand) throw new Error('A reminder is local only. It cannot use tools, a folder or web triggers.');
      return { ...given, model: 'reminder (no model)', web: undefined, trigger: undefined, folder: undefined, testCommand: undefined };
    }
    if (given.botId) {
      if (given.folder || given.trigger || given.testCommand) throw new Error('Scheduled bots are read-only prompt runs. Use a separately reviewed project task for code changes.');
      const bot = store.getExtras().bots.find(item => item.id === given.botId);
      if (!bot) throw new Error('This bot is no longer available.');
      return { ...given, botFingerprint:fingerprintBot(bot), folder:undefined, testCommand:undefined, trigger:undefined };
    }
    // Forgets what an earlier trigger saw, and looks at once.
    const task = { ...given, trigger: given.trigger && checkTrigger(given.trigger), ...(given.trigger && { nextRun: Date.now(), repeat: 'daily' as const, seen: undefined }) };
    if (!task.folder) return { ...task, folder: undefined, testCommand: undefined };
    const folder = validateWorkspaceRoot(task.folder);
    baseOf(folder);
    return { ...task, folder };
  };
  const listed = () => list().map(({ seen: _seen, botFingerprint: _fingerprint, ...item }) => ({ ...item, running: item.id === running, error: item.id === running ? undefined : item.error }));
  router.get('/tasks', (_req, res) => res.json(listed()));
  router.get('/tasks/:id/history', (req, res) => {
    res.set('Cache-Control', 'no-store').json(receipts.history(req.params.id));
  });
  router.post('/tasks', (req, res) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || (!parsed.data.trigger && parsed.data.nextRun < Date.now() - 60000)) {
      res.status(400).json({ error: 'Enter a name, prompt, model and future run time.' });
      return;
    }
    try {
      const task = { ...withFolder(parsed.data), id: randomUUID() };
      save(task);
      res.status(201).json(task);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });
  router.post('/tasks/:id/:action', (req, res) => {
    const task = list().find((item) => item.id === req.params.id);
    if (!task) {
      res.status(404).json({ error: 'Task no longer exists.' });
      return;
    }
    const action = req.params.action;
    if (action === 'stop' && running === task.id) {
      controller?.abort();
      res.json({ ok: true });
      return;
    }
    if (running === task.id || (action === 'run' && task.kind !== 'reminder' && (running || hasInteractiveTurn()))) {
      res.status(409).json({ error: 'Wait for the current response to finish.' });
      return;
    }
    if (action === 'run') void run(task, false).catch(reportTaskError);
    else if (action === 'delete') receipts.remove(task.id, () => db.prepare('DELETE FROM tasks WHERE id=?').run(task.id));
    else if (action === 'pause' || action === 'resume') save({ ...task, enabled: action === 'resume' });
    else if (action === 'edit') {
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || (!parsed.data.trigger && parsed.data.nextRun < Date.now() - 60000)) {
        res.status(400).json({ error: 'Check the task fields and future run time.' });
        return;
      }
      try {
        save({ ...task, ...withFolder(parsed.data) });
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
        return;
      }
    } else {
      res.status(400).json({ error: 'Invalid task action.' });
      return;
    }
    res.json({ ok: true });
  });
  return {
    router,
    tasks: {
      list: listed,
      stop: () => {
        controller?.abort();
        return Boolean(running);
      },
    },
  };
}
