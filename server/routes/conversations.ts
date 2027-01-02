import { canRequestLocalSuggestion, sameSuggestion, type SuggestionIdentity } from '../../shared/suggestionPolicy.js';
import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import type {
    Conversation
} from '../../shared/types.js';
import { assertMayUse, isLocalOnly, isMemoryIsolated, settingsFor, leavesComputer } from '../limits.js';
import { assessCommandRisk } from '../risk.js';
import { learnFrom } from '../memory.js';
import { store } from '../store.js';
import {
    streamProviderChat
} from '../providers.js';
import { isFtsAvailable, rebuildSearchIndex, runSearch } from '../search.js';
import {
    validateWorkspaceRoot
} from '../workspace.js';
import { turns } from '../answers.js';
import { knownProjectError, projectMoveError } from '../projectPrivacy.js';
import { REACTIONS } from '../../shared/types.js';

export const conversationsRoutes = express.Router();
const router = conversationsRoutes;


router.post('/api/messages/:convId/:msgId/feedback', (req, res) => {
  const conv = store.getConversation(req.params.convId);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  const msg = conv.messages.find((m) => m.id === req.params.msgId);
  if (!msg) {
    res.status(404).json({ error: 'Message not found' });
    return;
  }
  const schema = z.object({ feedback: z.enum(['up', 'down']).nullable().optional(), reaction: z.enum(REACTIONS).nullable().optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || (parsed.data.feedback === undefined && parsed.data.reaction === undefined)) {
    res.status(400).json({ error: 'Invalid feedback' });
    return;
  }
  const previous = msg.feedback;
  if (parsed.data.reaction !== undefined) msg.reaction = parsed.data.reaction ?? undefined;
  if (parsed.data.feedback !== undefined) msg.feedback = parsed.data.feedback ?? undefined;
  store.saveConversation(conv);
  if (parsed.data.feedback) {
    store.recordModelFeedback(msg.metrics?.model || conv.model, parsed.data.feedback, previous);
  }
  res.json({ ok: true, modelStats: store.getModelStats() });
});

// SQLite FTS5 instant search across chats & uploaded Knowledge Base docs
router.get('/api/search', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const convs = store.listConversations();
  const docs = store.getKnowledgeDocs();
  if (isFtsAvailable()) {
    rebuildSearchIndex(convs, docs);
  }
  res.json(runSearch(q, convs, docs, 20));
});

router.get('/api/conversations', (_req, res) => {
  res.json(store.listConversations());
});

router.get('/api/conversations/:id', (req, res) => {
  const chat = store.getConversation(req.params.id);
  if (!chat) res.status(404).json({ error: 'This chat was deleted.' });
  else res.json(chat);
});

router.post('/api/conversations', (req, res) => {
  const settings = store.getSettings();
  const schema = z.object({
    projectId: z.string().uuid().nullable().optional(),
    botId: z.string().trim().min(1).max(240).optional(),
    title: z.string().max(120).optional(),
    model: z.string().max(160).optional(),
    mode: z.enum(['chat', 'agent','plan']).optional(),
    workspacePath: z.string().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid payload' });
    return;
  }
  const unknown = knownProjectError(parsed.data.projectId, settings.projects ?? []);
  if (unknown) { res.status(unknown.status).json({ error: unknown.error }); return; }
  if (parsed.data.botId && !store.getExtras().bots.some((bot) => bot.id === parsed.data.botId)) {
    res.status(404).json({ error: 'This bot is unavailable or disabled.' });
    return;
  }
  let validWorkspace: string | null = null;
  if (parsed.data.workspacePath) {
    try {
      validWorkspace = validateWorkspaceRoot(parsed.data.workspacePath);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
      return;
    }
  }
  const now = Date.now();
  const conv: Conversation = {
    id: crypto.randomUUID(),
    projectId: parsed.data.projectId,
    botId: parsed.data.botId,
    title: parsed.data.title?.trim() || 'New Conversation',
    pinned: false,
    model: parsed.data.model || settings.defaultModel,
    mode: parsed.data.mode || settings.defaultMode,
    workspacePath: parsed.data.workspacePath === undefined ? settings.workspacePath : validWorkspace,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
  store.saveConversation(conv);
  res.status(201).json(conv);
});

/** Adds chats that the person had in another app. One that is already here stays as it is. */
router.post('/api/conversations/import', (req, res) => {
  const time = z.number().int().min(0).max(4102444800000);
  const parsed = z
    .object({
      chats: z
        .array(
          z.object({
            id: z.string().uuid(),
            title: z.string().max(120),
            createdAt: time,
            updatedAt: time,
            messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(2_000_000), createdAt: time })).min(1).max(5000),
          }),
        )
        .min(1)
        .max(50),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'These chats could not be read.' });
    return;
  }
  const chats = parsed.data.chats
    .filter((chat) => !store.getConversation(chat.id))
    .map((chat) =>
      store.saveConversation({
        id: chat.id,
        title: chat.title.trim() || 'Untitled chat',
        pinned: false,
        model: store.getSettings().defaultModel,
        mode: 'chat',
        workspacePath: null,
        messages: chat.messages.map((message) => ({ ...message, id: crypto.randomUUID() })),
        createdAt: chat.createdAt,
        updatedAt: chat.updatedAt,
      }),
    );
  res.json({ chats, skipped: parsed.data.chats.length - chats.length });
});

/** A separate chat with the messages up to `end`. */
function copyOf(source: Conversation, end: number, title: string): Conversation {
  const kept = source.messages.slice(0, end).map((message) => ({ ...message, id: crypto.randomUUID(), toolCalls: undefined, feedback: undefined, reaction: undefined }));
  // The summary only applies when the copy contains everything that it covers.
  const through = source.messages.findIndex((message) => message.id === source.compacted?.throughId);
  const now = Date.now();
  return {
    ...source,
    id: crypto.randomUUID(),
    title: title.slice(0, 120),
    pinned: false,
    // Working by itself is a choice for one chat.
    autoRun: false,
    createdAt: now,
    updatedAt: now,
    // Pending tool approvals belong exclusively to their originating conversation.
    messages: kept,
    compacted: source.compacted && kept[through] ? { ...source.compacted, throughId: kept[through].id } : undefined,
  };
}

router.post('/api/conversations/:id/branch', (req, res) => {
  const source = store.getConversation(req.params.id);
  const end = source?.messages.findIndex((message) => message.id === req.body?.messageId) ?? -1;
  if (!source || end < 0 || source.messages[end].streaming) {
    res.status(400).json({ error: 'Choose a completed message to branch from' });
    return;
  }
  const branch = copyOf(source, req.body?.before === true ? end : end + 1, `Branch · ${source.title}`);
  store.saveConversation(branch);
  res.status(201).json(branch);
});

/** Goes back to just before a message, so that it can be asked in another way. The chat as it was stays as a copy. */
router.post('/api/conversations/:id/rewind', (req, res) => {
  const chat = store.getConversation(req.params.id);
  const at = chat?.messages.findIndex((message) => message.id === req.body?.messageId) ?? -1;
  if (!chat || at < 0 || chat.messages[at].role !== 'user') {
    res.status(400).json({ error: 'That message is not there any more.' });
    return;
  }
  if (turns.has(chat.id) || store.getPendingApprovals().some((item) => item.conversationId === chat.id)) {
    res.status(409).json({ error: 'Wait for the answer, or decide what waits for you, before you change an earlier message.' });
    return;
  }
  const copy = copyOf(chat, chat.messages.length, `Before the change · ${chat.title}`);
  copy.updatedAt = chat.updatedAt;
  store.saveConversation(copy);
  const through = chat.messages.findIndex((message) => message.id === chat.compacted?.throughId);
  const next = { ...chat, messages: chat.messages.slice(0, at), compacted: through >= 0 && through < at ? chat.compacted : undefined, updatedAt: Date.now() };
  store.saveConversation(next);
  res.json({ conversation: next, copy });
});

router.patch('/api/conversations/:id', (req, res) => {
  const conv = store.getConversation(req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  const schema = z.object({
    title: z.string().min(1).max(120).optional(),
    projectId: z.string().uuid().nullable().optional(),
    pinned: z.boolean().optional(),
    model: z.string().min(1).max(160).optional(),
    mode: z.enum(['chat', 'agent','plan']).optional(),
    workspacePath: z.string().nullable().optional(),
    autoEdits: z.boolean().optional(),
    autoRun: z.boolean().optional(),
    archived: z.boolean().optional(),
    goal: z.object({ command: z.string().trim().min(1).max(500), limit: z.number().int().min(1).max(30).default(8) }).nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid update' });
    return;
  }
  if (
    turns.has(conv.id) &&
    (parsed.data.model !== undefined || parsed.data.mode !== undefined || parsed.data.workspacePath !== undefined)
  ) {
    res.status(409).json({ error: 'Wait for this answer to finish before changing its model, mode or folder.' });
    return;
  }
  const changingProject = parsed.data.projectId !== undefined && (parsed.data.projectId ?? null) !== (conv.projectId ?? null);
  if (changingProject) {
    const reject = projectMoveError(conv.projectId, parsed.data.projectId, store.getSettings().projects ?? [], turns.has(conv.id) || store.getPendingApprovals().some(call => call.conversationId === conv.id));
    if (reject) {res.status(reject.status).json({error:reject.error});return;}
  }
  const { goal, archived } = parsed.data;
  if (goal && assessCommandRisk(goal.command).riskLevel === 'danger') {
    res.status(400).json({ error: 'This command could do harm, and a goal runs its check without asking. Choose a test or a build.' });
    return;
  }
  if (goal !== undefined) conv.goal = goal ? { ...goal, tries: 0, state: 'open' } : undefined;
  if (archived !== undefined) conv.archived = archived || undefined;
  if (parsed.data.title !== undefined) conv.title = parsed.data.title.trim();
  if (parsed.data.projectId !== undefined) conv.projectId = parsed.data.projectId;
  if (parsed.data.pinned !== undefined) conv.pinned = parsed.data.pinned;
  if (parsed.data.model !== undefined) conv.model = parsed.data.model;
  if (parsed.data.mode !== undefined) conv.mode = parsed.data.mode;
  if (parsed.data.autoEdits !== undefined) conv.autoEdits = parsed.data.autoEdits;
  if (parsed.data.autoRun !== undefined) conv.autoRun = parsed.data.autoRun;
  if (parsed.data.workspacePath !== undefined) {
    // Permission to edit was given for the previous folder only.
    if (parsed.data.workspacePath !== conv.workspacePath) conv.autoEdits = conv.autoRun = false;
    if (parsed.data.workspacePath === null) {
      conv.workspacePath = null;
    } else {
      try {
        conv.workspacePath = validateWorkspaceRoot(parsed.data.workspacePath);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
        return;
      }
    }
  }
  if (changingProject) conv.autoEdits = conv.autoRun = false;
  // Putting a chat away, or getting it back, does not make it newer.
  if (Object.keys(parsed.data).some((key) => key !== 'archived')) conv.updatedAt = Date.now();
  store.saveConversation(conv);
  res.json(conv);
});

router.delete('/api/conversations/:id', (req, res) => {
  void turns.stop(req.params.id);
  const ok = store.deleteConversation(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  res.json({ ok: true });
});

router.post('/api/conversations/:id/compact', async (req, res) => {
  const conv = store.getConversation(req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  if (turns.has(conv.id)) {
    res.status(409).json({ error: 'Wait for the current answer to finish.' });
    return;
  }
  const keepRecent = 4;
  const previous = conv.compacted;
  const already = previous ? conv.messages.findIndex((m) => m.id === previous.throughId) + 1 : 0;
  const cutAt = conv.messages.length - keepRecent;
  if (cutAt <= already) {
    res.json({
      compacted: false,
      conversation: conv,
      beforeCount: conv.messages.length - already,
      afterCount: conv.messages.length - already,
    });
    return;
  }

  const older = conv.messages.slice(already, cutAt);
  const transcript = [
    already && previous ? `EARLIER SUMMARY: ${previous.summary}` : '',
    ...older.map((m) => `${m.role.toUpperCase()}: ${(m.content || '').slice(0, 1200)}`),
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 24000);

  const settings = settingsFor(conv);
  try {
    assertMayUse(conv, conv.model || settings.defaultModel);
  } catch (error) {
    res.status(409).json({ error: error instanceof Error ? error.message : String(error) });
    return;
  }
  let summary = '';
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 45_000);
  try {
    await streamProviderChat({
      settings,
      model: conv.model || settings.defaultModel,
      enableThinking: false,
      signal: ac.signal,
      messages: [
        {
          role: 'system',
          content:
            'Compact the earlier conversation into a tight, factual bullet-point recap preserving goals, key decisions, constraints, file paths, code signatures, and open next steps. Be concise and accurate. Do not invent facts.',
        },
        { role: 'user', content: transcript },
      ],
      onToken: (d) => { summary += d; },
      onThinking: () => {},
      onThinkingDone: () => {},
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    return;
  } finally {
    clearTimeout(timer);
  }

  if (!summary.trim()) {
    res.status(502).json({ error: 'The model returned no summary. Nothing was changed.' });
    return;
  }
  conv.compacted = { summary: summary.trim(), throughId: older[older.length - 1].id, count: cutAt };
  store.saveConversation(conv);
  res.json({
    compacted: true,
    conversation: conv,
    beforeCount: conv.messages.length - already,
    afterCount: keepRecent,
  });
});

/** Looks for something worth remembering in the last message. The page asks for this when an answer is finished. */
router.post('/api/conversations/:id/learn', async (req, res) => {
  const conv = store.getConversation(req.params.id);
  const learned = conv && !isMemoryIsolated(conv) && store.getSettings().autoLearnMemory && turns.size === 0 ? await learnFrom(conv) : [];
  res.json({ learned, memories: store.getMemories() });
});

/** A likely next message, for the message box to offer. It is not saved. */
let activeSuggestion: AbortController | undefined;
router.post('/api/conversations/:id/suggest', async (req, res) => {
  const expected = z.object({messageId:z.string().min(1).max(240),updatedAt:z.number().finite()}).safeParse(req.body);
  const conv = store.getConversation(req.params.id);
  const identity: SuggestionIdentity | undefined = expected.success ? {conversationId:req.params.id,...expected.data} : undefined;
  const last = conv?.messages.at(-1);
  if (!conv || !last || !identity || !sameSuggestion(identity,conv) || !store.getSettings().suggestNext
    || turns.size > 0 || activeSuggestion || leavesComputer(conv.model) || !canRequestLocalSuggestion(store.getSettings(),conv.model)) {
    res.json({ suggestion: '' });
    return;
  }
  const stop = new AbortController();
  activeSuggestion = stop;
  res.on('close', () => stop.abort());
  const monitor = setInterval(() => {
    if (turns.size > 0 || !store.getSettings().suggestNext || !canRequestLocalSuggestion(store.getSettings(),conv.model) || !sameSuggestion(identity,store.getConversation(conv.id))) stop.abort();
  }, 100);
  const question = conv.messages.findLast((message) => message.role === 'user')?.content ?? '';
  const since = conv.messages.slice(conv.messages.findLastIndex((message) => message.role === 'user') + 1).flatMap((message) => message.toolCalls ?? []);
  const done = since.filter((call) => call.status === 'completed' && !['read_file', 'list_files', 'search_files', 'use_skill'].includes(call.name)).map((call) => call.command ?? call.summary);
  let text = '';
  let completed = false;
  try {
    assertMayUse(conv, conv.model);
    await streamProviderChat({
      settings: { ...settingsFor(conv), effort: 'low', fastMode: false },
      model: conv.model,
      messages: [
        {
          role: 'system',
          content:
            'You predict the next message a person will send to their assistant. Reply with that message only, in their voice and language, as a request of 2 to 12 words, such as "Add tests for the login page". If the assistant asked a question, answer it the way the person most likely would. Never ask for something that was just done. If nothing useful comes next, reply NONE.',
        },
        { role: 'user', content: `The person wrote:\n${question.slice(-1500)}\n\nThe assistant answered:\n${last.content.slice(-2500)}\n\n${done.length ? `Already done, do not ask for it again: ${done.slice(-12).join('; ').slice(0, 800)}\n\n` : ''}The person's next message:` },
      ],
      enableThinking: false,
      signal: AbortSignal.any([stop.signal, AbortSignal.timeout(30_000)]),
      onToken: (delta) => {
        text += delta;
      },
      onThinking: () => {},
      onThinkingDone: () => {},
    });
    completed = true;
  } catch {
    // A missing suggestion is not worth an error.
  } finally {
    clearInterval(monitor);
    if (activeSuggestion === stop) activeSuggestion = undefined;
  }
  if (res.destroyed || res.writableEnded) return;
  const suggestion = !completed || stop.signal.aborted || turns.size > 0 || !store.getSettings().suggestNext
    || !canRequestLocalSuggestion(store.getSettings(),conv.model) || !sameSuggestion(identity,store.getConversation(conv.id)) ? '' : cleanSuggestion(text);
  res.json({ suggestion: repeatsWork(suggestion, question, done) ? '' : suggestion });
});

const SMALL_WORDS = new Set(['the', 'and', 'for', 'now', 'then', 'please', 'full', 'all', 'again', 'with', 'this', 'that', 'its', 'run', 'you', 'can', 'suite', 'command']);
const wordsOf = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((word) => !SMALL_WORDS.has(word)).map((word) => word.replace(/s$/, '')));

/** Whether a suggestion asks for what was just asked or just done, such as the tests that ran a moment ago. */
export function repeatsWork(suggestion: string, question: string, done: string[]): boolean {
  const wanted = wordsOf(suggestion);
  if (!wanted.size) return Boolean(suggestion) && done.length > 0;
  return [question, ...done].some((text) => {
    const known = wordsOf(text);
    return [...wanted].every((word) => known.has(word));
  });
}

function cleanSuggestion(text: string): string {
  // It goes into a plain message box, where marks for bold or code would show as they are.
  const line = text.trim().split('\n')[0].replace(/\*\*|__|`+/g, '').replace(/^["'“‘*#\s]+|["'”’*\s]+$/g, '');
  return /^none\.?$/i.test(line) || line.length < 3 || line.length > 120 ? '' : line;
}
