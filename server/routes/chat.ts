import { planAllows } from '../context.js';
import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import type {
    AttachmentItem,
    ChatMessage,
    Conversation,
    MessageVersion,
    StreamEvent,
    ToolCallRecord,
} from '../../shared/types.js';
import { allowCommand } from '../rules.js';
import { store } from '../store.js';
import {
    validateWorkspaceRoot
} from '../workspace.js';
import { executeToolRecord } from '../agent.js';
import { isLocalOnly, settingsFor } from '../limits.js';
import { answer, makeTitleFromPrompt, newAnswer, streamTurn, turns } from '../answers.js';

export const chatRoutes = express.Router();
const router = chatRoutes;


router.get('/api/turns', (_req, res) => {
  res.json({ turns: turns.list().filter((turn) => !/^(race|trial):/.test(turn.conversationId)) });
});

router.get('/api/turns/:id/events', async (req, res) => {
  const conversation = store.getConversation(req.params.id);
  if (!conversation) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  await streamTurn(res, conversation.id, { type: 'snapshot', conversation });
});

router.post('/api/chat/stop', (req, res) => {
  if (typeof req.body?.conversationId === 'string') void turns.stop(req.body.conversationId);
  res.json({ ok: true });
});

const chatStreamSchema = z.object({
  /** Answer the last prompt again and keep the earlier answer as a version */
  retry: z.boolean().optional(),
  conversationId: z.string().optional(),
  content: z.string().max(100_000),
  model: z.string().optional(),
  mode: z.enum(['chat', 'agent','plan']).optional(),
  workspacePath: z.string().nullable().optional(),
  superpowerPrompt: z.string().max(80_000).optional(),
  webResearch: z.boolean().optional(),
  /** Search the web in rounds and write a report */
  research: z.boolean().optional(),
  selfCritique: z.boolean().optional(),
  /** Send only this text to another model. The chat keeps its own model */
  askModel: z.string().min(1).max(160).optional(),
  /** Answer with a picture */
  image: z
    .object({
      maker: z.string().regex(/^(local|openai:gpt-image-[\w.-]{1,60})$/),
      shape: z.enum(['auto', 'square', 'wide', 'tall']),
      quality: z.enum(['auto', 'low', 'medium', 'high', 'xhigh', 'max']),
      from: z.string().uuid().optional(),
    })
    .optional(),
  attachments: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        kind: z.enum(['image', 'text']),
        mimeType: z.string(),
        size: z.number(),
        data: z.string(),
        previewUrl: z.string().optional(),
        screen: z.boolean().optional(),
      }),
    )
    .max(8)
    .optional(),
});

router.post('/api/chat/stream', async (req: Request, res: Response) => {
  const parsed = chatStreamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chat request' });
    return;
  }

  const settings = store.getSettings();
  let conv = parsed.data.conversationId
    ? store.getConversation(parsed.data.conversationId)
    : undefined;

  if (conv && turns.has(conv.id)) {
    res.status(409).json({ error: 'This chat is still answering. Stop it or wait for it to finish.' });
    return;
  }
  const now = Date.now();
  let titleUpdated: string | undefined;
  let requestedFolder: string | null | undefined;
  try {
    requestedFolder = parsed.data.workspacePath
      ? validateWorkspaceRoot(parsed.data.workspacePath)
      : parsed.data.workspacePath;
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    return;
  }
  const last = conv?.messages.at(-1);
  if (
    parsed.data.retry &&
    (last?.role !== 'assistant' || conv?.messages.at(-2)?.role !== 'user' || last.toolCalls?.length)
  ) {
    res.status(409).json({ error: 'Only the latest answer can be retried, before any tools have run.' });
    return;
  }

  if (!conv) {
    const wsPath = requestedFolder === undefined ? settings.workspacePath : requestedFolder;
    titleUpdated = makeTitleFromPrompt(parsed.data.content || 'Attachment');
    conv = {
      id: parsed.data.conversationId || crypto.randomUUID(),
      title: titleUpdated,
      pinned: false,
      model: parsed.data.model || settings.defaultModel,
      mode: parsed.data.mode || settings.defaultMode,
      workspacePath: wsPath,
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
  } else {
    if (parsed.data.model) conv.model = parsed.data.model;
    if (parsed.data.mode) conv.mode = parsed.data.mode;
    if (requestedFolder !== undefined && requestedFolder !== conv.workspacePath) {
      conv.workspacePath = requestedFolder;
      conv.autoEdits = conv.autoRun = false;
    }
    if (conv.messages.length === 0 || conv.title === 'New Conversation') {
      titleUpdated = makeTitleFromPrompt(parsed.data.content || 'Attachment');
      conv.title = titleUpdated;
    }
  }

  const { image, askModel: askedModel } = parsed.data;
  const research = parsed.data.research && !image ? true : undefined;
  let assistantMessage: ChatMessage;
  if (parsed.data.retry && last) {
    const earlier = last.versions ?? [versionOf(last)];
    assistantMessage = { ...newAnswer(), image, research: image ? undefined : (research ?? last.research), askedModel: last.askedModel, versions: earlier, versionIndex: earlier.length };
    conv.messages[conv.messages.length - 1] = assistantMessage;
  } else {
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: parsed.data.content,
      attachments: parsed.data.attachments as AttachmentItem[] | undefined,
      createdAt: now,
      askedModel,
    };
    assistantMessage = { ...newAnswer(), image, research, askedModel };
    conv.messages.push(userMessage, assistantMessage);
  }
  if (conv.goal) conv.goal = { ...conv.goal, tries: 0, state: 'open' };
  conv.archived = undefined;
  conv.updatedAt = now;
  store.saveConversation(conv);

  const conversation = conv;
  turns.start(conversation.id, image?.maker ?? assistantMessage.askedModel ?? conversation.model, async (emit, signal) => {
    await answer(conversation, assistantMessage, emit, signal, {
      titleUpdated,
      superpowerPrompt: parsed.data.superpowerPrompt,
      webResearch: parsed.data.webResearch ?? settings.webResearchEnabled,
      selfCritique: parsed.data.selfCritique ?? settings.selfCritiqueEnabled,
    });
    if (assistantMessage.versions) {
      assistantMessage.versions = [...assistantMessage.versions, versionOf(assistantMessage)];
      if (store.getConversation(conversation.id)) store.saveConversation(conversation);
      emit({ type: 'snapshot', conversation });
    }
  });
  await streamTurn(res, conversation.id, { type: 'snapshot', conversation });
});

function versionOf(message: ChatMessage): MessageVersion {
  const { content, thinking, thinkingDurationMs, sources, metrics, error, interrupted, image, images } = message;
  return { content, thinking, thinkingDurationMs, sources, metrics, error, interrupted, image, images };
}

router.post('/api/messages/:convId/:msgId/version', (req, res) => {
  const conv = store.getConversation(req.params.convId);
  const message = conv?.messages.find((m) => m.id === req.params.msgId);
  const version = message?.versions?.[Number(req.body?.index)];
  if (!conv || !message || !version || turns.has(conv.id)) {
    res.status(409).json({ error: 'That version is not available right now.' });
    return;
  }
  Object.assign(message, version, { versionIndex: Number(req.body.index) });
  store.saveConversation(conv);
  res.json(conv);
});

interface Decision {
  id: string;
  approved: boolean;
  /** Stop asking about this tool of a connector */
  always?: boolean;
}

/**
 * Applies the user's decisions in the order the agent proposed them. If an approved action fails,
 * later approvals stay pending, because they usually depend on it.
 */
async function applyDecisions(
  conv: Conversation,
  decisions: Decision[],
  emit: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<ToolCallRecord[]> {
  const settings = settingsFor(conv);
  const localOnly = isLocalOnly(conv);
  const applied: ToolCallRecord[] = [];
  let failed = false;
  for (const decision of decisions) {
    const pending = store.getPendingApproval(decision.id);
    if (!pending || pending.conversationId !== conv.id) continue;
    if (decision.approved && (failed || signal?.aborted)) continue;
    // Claim before running so that a second click cannot run the same action twice.
    store.removePendingApproval(decision.id);
    const message = conv.messages.find((m) => m.id === pending.messageId);
    const update = (record: ToolCallRecord) => {
      const index = message?.toolCalls?.findIndex((call) => call.id === record.id) ?? -1;
      if (message?.toolCalls && index >= 0) message.toolCalls[index] = record;
      emit({ type: 'tool_update', toolCall: record });
    };
    let record: ToolCallRecord;
    if (!decision.approved) {
      record = { ...pending, status: 'rejected', resolvedAt: Date.now(), result: 'Action rejected by user.' };
    } else if (localOnly && ['mcp_call', 'web_search', 'fetch_url', 'browser'].includes(pending.name)) {
      record = { ...pending, status: 'failed', resolvedAt: Date.now(), error: 'This project stays on this computer, so nothing can be sent elsewhere.' };
    } else if (!conv.workspacePath && !['mcp_call', 'browser', 'computer'].includes(pending.name)) {
      record = {
        ...pending,
        status: 'failed',
        resolvedAt: Date.now(),
        error: 'Workspace folder is no longer attached.',
      };
    } else {
      if (decision.always && pending.name === 'mcp_call') allowTool(pending);
      if (decision.always && pending.canAlways && pending.command && conv.workspacePath) allowCommand(conv.workspacePath, pending.command);
      update({ ...pending, status: 'running' });
      // Saved first, so a restart in the middle shows it as interrupted.
      store.saveConversation(conv);
      record = await executeToolRecord(pending, conv.workspacePath ?? '', settings, signal);
    }
    failed ||= record.status === 'failed';
    update(record);
    applied.push(record);
    recordOutcome(conv, message, record);
    store.addAuditEntry({
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      conversationId: conv.id,
      toolName: record.name,
      summary: record.summary,
      targetPath: record.targetPath,
      command: record.command,
      status: record.status === 'completed' ? 'completed' : record.status === 'rejected' ? 'rejected' : 'failed',
      durationMs: record.durationMs,
    });
    conv.updatedAt = Date.now();
    store.saveConversation(conv);
  }
  return applied;
}

function allowTool({ args }: ToolCallRecord): void {
  const server = store.getMcpServers().find((item) => item.id === args.serverId);
  if (server) store.updateMcpServer(server.id, { allowed: [...new Set([...(server.allowed ?? []), String(args.toolName)])] });
}

const TEST_COMMAND = /\b(test|tests|vitest|jest|pytest|rspec|phpunit|tsc|typecheck|lint)\b/;

/** Counts approvals and test results for the model that proposed the work. */
function recordOutcome(conv: Conversation, message: ChatMessage | undefined, record: ToolCallRecord): void {
  const model = message?.metrics?.model ?? conv.model;
  const isEdit = record.name === 'write_file' || record.name === 'edit_file' || record.name === 'delete_file';
  if (isEdit && record.status === 'completed') store.recordModelResult(model, 'editsKept');
  if (isEdit && record.status === 'rejected') store.recordModelResult(model, 'editsRejected');
  // Tests say something about the model only once it has changed a file.
  const edited = conv.messages.some((item) =>
    item.toolCalls?.some((call) => call.diff && call.status === 'completed' && (item.metrics?.model ?? conv.model) === model),
  );
  if (record.name === 'run_command' && record.exitCode !== undefined && edited && TEST_COMMAND.test(record.command ?? '')) {
    store.recordModelResult(model, record.exitCode === 0 ? 'testsPassed' : 'testsFailed');
  }
}

async function handleDecisions(
  res: Response,
  decisions: Decision[],
  continueTurn: boolean,
  /** The user's reply to the proposals, such as review comments */
  reply?: string,
): Promise<void> {
  const pending = decisions.map((decision) => store.getPendingApproval(decision.id));
  const first = pending[0];
  const conv = first && store.getConversation(first.conversationId);
  if (!first || pending.some((item) => item?.messageId !== first.messageId)) {
    res.status(404).json({ error: 'Pending approval not found or already resolved' });
    return;
  }
  if (!conv) {
    for (const decision of decisions) store.removePendingApproval(decision.id);
    res.status(404).json({ error: 'Conversation no longer exists' });
    return;
  }
  if (turns.has(conv.id)) {
    res.status(409).json({ error: 'This chat is still answering. Stop it or wait for it to finish.' });
    return;
  }
  if (
    conv.mode === 'plan' &&
    decisions.some((decision, index) => decision.approved && !planAllows(pending[index]!.name))
  ) {
    res.status(409).json({ error: 'Plan mode only allows file inspection.' });
    return;
  }
  const stillPending = () =>
    store.getPendingApprovals().some((p) => p.conversationId === conv.id && p.messageId === first.messageId);

  if (reply && decisions.length !== store.getPendingApprovals().filter((p) => p.messageId === first.messageId).length) {
    res.status(400).json({ error: 'Decide on every waiting action before sending a reply.' });
    return;
  }

  turns.start(conv.id, conv.model, async (emit, signal) => {
    await applyDecisions(conv, decisions, emit, signal);
    if (signal.aborted || !continueTurn || stillPending()) {
      emit({ type: 'snapshot', conversation: conv });
      return;
    }
    // Continue with the results so the agent can take its next step.
    const followUp = newAnswer();
    if (reply) {
      conv.messages.push({ id: crypto.randomUUID(), role: 'user', content: reply, createdAt: Date.now() });
    }
    conv.messages.push(followUp);
    store.saveConversation(conv);
    emit({ type: 'snapshot', conversation: conv });
    await answer(conv, followUp, emit, signal);
  });

  if (continueTurn && decisions.length === store.getPendingApprovals().filter((p) => p.messageId === first.messageId).length) {
    await streamTurn(res, conv.id);
    return;
  }
  await turns.subscribe(conv.id, () => {})?.finished;
  const toolCall = conv.messages.flatMap((m) => m.toolCalls ?? []).find((call) => call.id === first.id);
  res.json({ toolCall, conversation: conv, resumed: false });
}

router.post('/api/approvals/batch', async (req: Request, res: Response) => {
  const parsed = z
    .object({
      decisions: z.array(z.object({ id: z.string().min(1), approved: z.boolean(), always: z.boolean().optional() })).min(1).max(60),
      reply: z.string().trim().max(60_000).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid approval decision' });
    return;
  }
  await handleDecisions(res, parsed.data.decisions, true, parsed.data.reply);
});

router.post('/api/approvals/:id', async (req: Request, res: Response) => {
  const parsed = z
    .object({ approved: z.boolean(), continueTurn: z.boolean().optional().default(true) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid approval decision' });
    return;
  }
  await handleDecisions(
    res,
    [{ id: String(req.params.id), approved: parsed.data.approved }],
    parsed.data.continueTurn,
  );
});
