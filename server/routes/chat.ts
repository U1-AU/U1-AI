import { planAllows } from '../context.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import type {
    AppSettings,
    AttachmentItem,
    ChatMessage,
    Conversation,
    MessageVersion,
    StreamEvent,
    ToolCallRecord,
} from '../../shared/types.js';
import { allowCommand, mayAlwaysRun } from '../rules.js';
import { approvalWorkspaceMatches, canRememberConnector, orderApprovalDecisions, successfulApproval } from '../../shared/approvalPolicy.js';
import { connectorScopeMatches } from '../approvalScope.js';
import { outsideReason } from '../outside.js';
import { store } from '../store.js';
import {
    validateWorkspaceRoot
} from '../workspace.js';
import { executeToolRecord } from '../agent.js';
import { isLocalOnly, settingsFor } from '../limits.js';
import { answer, makeTitleFromPrompt, newAnswer, streamTurn, turns } from '../answers.js';
import { decideAutoSwitch, summarizeBrainLearning } from '../autoSwitch.js';
import { NO_PICTURE_MAKER, pickPictureMaker, wantsPicture, WEBSITE_BRIEF, wantsWebsite, websiteFolderName } from '../everydayIntent.js';
import { imageMakers } from '../images.js';
import { buildCustomBotFromPrompt, detectBotCreationIntent } from '../botBuilder.js';
import { botDomain, BOT_DOMAINS } from '../../shared/botDomains.js';
import { createBotIdentity } from '../../shared/botIdentity.js';
import { listInstalledModels } from '../providers.js';
import type { TurnReservation } from '../turns.js';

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

router.post('/api/chat/auto-switch/preview', async (req, res) => {
  const settings = store.getSettings();
  const content = typeof req.body?.content === 'string' ? req.body.content : '';
  const currentModel = typeof req.body?.model === 'string' && req.body.model ? req.body.model : settings.defaultModel;
  const currentMode = req.body?.mode === 'agent' || req.body?.mode === 'plan' ? req.body.mode : 'chat';
  const workspacePath = typeof req.body?.workspacePath === 'string' ? req.body.workspacePath : settings.workspacePath;
  const availableModels = Array.isArray(req.body?.availableModels)
    ? req.body.availableModels
    : await Promise.race([
        listInstalledModels(settings).catch(() => []),
        new Promise<Array<{ name: string }>>((resolve) => setTimeout(() => resolve([]), 1000)),
      ]);
  const decision = decideAutoSwitch({
    content,
    currentModel,
    currentMode,
    workspacePath,
    availableModels,
    modelStats: store.getModelStats(),
    enabled: settings.autoSwitchModels !== false,
  });
  res.json(decision);
});

router.get('/api/chat/brain/insights', (_req, res) => {
  const settings = store.getSettings();
  const summary = summarizeBrainLearning(
    store.getModelStats(),
    settings.autoSwitchModels !== false && settings.dailyChecks !== false,
  );
  res.json({
    ...summary,
    autoSwitchModels: settings.autoSwitchModels !== false,
    dailyChecks: settings.dailyChecks !== false,
    autoUpdateFromGithub: settings.autoUpdateFromGithub !== false,
  });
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
      maker: z.string().regex(/^(local|openai:gpt-image-[\w.-]{1,60}|google:gemini-nano-banana-3)$/),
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
  const conversationId = parsed.data.conversationId || crypto.randomUUID();
  const conv = store.getConversation(conversationId);

  if (turns.has(conversationId)) {
    res.status(409).json({ error: 'This chat is still answering. Stop it or wait for it to finish.' });
    return;
  }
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
    (last?.role !== 'assistant' || conv?.messages.at(-2)?.role !== 'user' || last.toolCalls?.length || last.botProposal)
  ) {
    res.status(409).json({ error: 'Only the latest answer can be retried, before any tools have run.' });
    return;
  }

  const reservation = turns.reserve(conversationId, parsed.data.image?.maker ?? parsed.data.askModel ?? parsed.data.model ?? conv?.model ?? settings.defaultModel);
  try {
    await prepareChat(res, parsed, conv, settings, conversationId, requestedFolder, reservation);
  } finally {
    reservation.release();
  }
});

async function prepareChat(
  res: Response,
  parsed: { data: z.infer<typeof chatStreamSchema> },
  conv: Conversation | undefined,
  settings: AppSettings,
  conversationId: string,
  requestedFolder: string | null | undefined,
  reservation: TurnReservation,
): Promise<void> {
  const original = conv;
  const originalUpdatedAt = original?.updatedAt;
  const originalProjectId = original?.projectId;
  const last = conv?.messages.at(-1);
  const now = Date.now();
  let titleUpdated: string | undefined;
  if (!conv) {
    const wsPath = requestedFolder === undefined ? settings.workspacePath : requestedFolder;
    titleUpdated = makeTitleFromPrompt(parsed.data.content || 'Attachment');
    conv = {
      id: conversationId,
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
    // Keep preparation changes off the live chat until the lease is committed.
    conv = { ...conv, messages: [...conv.messages] };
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

  const { askModel: askedModel } = parsed.data;
  const botIntent = detectBotCreationIntent(parsed.data.content);
  const createBot = !askedModel && !parsed.data.image && !parsed.data.retry && !parsed.data.attachments?.length && botIntent.isBotRequest;
  let image = parsed.data.image;
  // "Make me a website for ..." with no project folder gets its own new folder, so the coding agent can build it.
  let websiteNote: string | undefined;
  if (!createBot && !conv.workspacePath && !askedModel && !parsed.data.image && !parsed.data.retry && parsed.data.content && wantsWebsite(parsed.data.content) && !wantsPicture(parsed.data.content)) {
    try {
      const dir = path.join(os.homedir(), 'Documents', 'U1 Projects', websiteFolderName(parsed.data.content));
      fs.mkdirSync(dir, { recursive: true });
      conv.workspacePath = validateWorkspaceRoot(dir);
      conv.autoEdits = conv.autoRun = false;
      if (conv.mode === 'chat') conv.mode = 'agent';
      websiteNote = `Building your website in Documents › U1 Projects › ${path.basename(dir)}`;
    } catch {
      // Without a folder, the chat still answers with the code.
    }
  }
  // "Make me a photo of ..." typed in the chat box answers with a picture, as in ChatGPT and Claude.
  let pictureNote: string | undefined;
  if (!createBot && !image && !askedModel && !parsed.data.retry && parsed.data.content && wantsPicture(parsed.data.content, Boolean(parsed.data.attachments?.some((a) => a.kind === 'image')))) {
    const picked = pickPictureMaker(await imageMakers().catch(() => []));
    if (picked) image = picked;
    else pictureNote = NO_PICTURE_MAKER;
  }
  const research = !createBot && !pictureNote && parsed.data.research && !image ? true : undefined;

  let autoSwitchDecision: ReturnType<typeof decideAutoSwitch> | undefined;
  if (!createBot && !pictureNote && settings.autoSwitchModels !== false && !askedModel && !image && !parsed.data.retry) {
    // The chat UI sends the exact selected/approved model. No need to wait
    // for an inventory request before streaming; legacy callers still use bounded discovery.
    const availableModels = parsed.data.model ? [] : await Promise.race([
      listInstalledModels(settings).catch(() => []),
      new Promise<Array<{ name: string }>>((resolve) => setTimeout(() => resolve([]), 1200)),
    ]);
    autoSwitchDecision = decideAutoSwitch({
      content: parsed.data.content,
      currentModel: conv.model,
      currentMode: conv.mode,
      workspacePath: conv.workspacePath,
      availableModels,
      modelStats: store.getModelStats(),
      enabled: true,
      // The approved selection is part of the request; no server-side silent model change.
      explicitModelOverride: true,
      explicitModeOverride: Boolean(parsed.data.mode && parsed.data.mode === 'plan'),
    });
    conv.mode = autoSwitchDecision.toMode;
    conv.model = autoSwitchDecision.toModel;
  }

  // Stop/Delete can release this preparation while discovery awaits. A stale request
  // must not persist its draft or replace a newer conversation with the same id.
  const current = store.getConversation(conversationId);
  if (reservation.signal.aborted || current !== original || current?.updatedAt !== originalUpdatedAt || current?.projectId !== originalProjectId) {
    res.status(409).json({ error: reservation.signal.aborted ? 'This chat was stopped before answering.' : 'This chat changed while preparing. Try again.' });
    return;
  }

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
    const statusParts: string[] = [];
    if (pictureNote) statusParts.push(pictureNote);
    if (websiteNote) statusParts.push(websiteNote);
    if (autoSwitchDecision && (autoSwitchDecision.modeSwitched || autoSwitchDecision.modelSwitched)) {
      statusParts.push(autoSwitchDecision.reason);
    }
    assistantMessage = {
      ...newAnswer(),
      image,
      research,
      askedModel,
      ...(autoSwitchDecision && (autoSwitchDecision.modeSwitched || autoSwitchDecision.modelSwitched)
        ? { autoSwitch: autoSwitchDecision }
        : {}),
      ...(statusParts.length ? { statusNote: statusParts.join(' · ') } : {}),
    };
    conv.messages.push(userMessage, assistantMessage);
  }
  // Save scope with the turn so approval continuations can only inherit an actual grant.
  assistantMessage.webResearchAuthorized = settings.webResearchEnabled && parsed.data.webResearch !== false &&
    !settings.blockOutside && !isLocalOnly(conv) && conv.mode !== 'plan';
  if (conv.goal) conv.goal = { ...conv.goal, tries: 0, state: 'open' };
  conv.archived = undefined;
  conv.updatedAt = now;
  store.saveConversation(conv);

  const conversation = conv;
  reservation.start(image?.maker ?? assistantMessage.askedModel ?? conversation.model, async (emit, signal) => {
    const isCurrent = () => store.getConversation(conversation.id) === conversation;
    const deliver = emit;
    emit = event => { if (isCurrent()) deliver(event); };
    // Intent is only a proposal. No creation, model call or research before approval.
    if (createBot) {
      if (!isCurrent()) return;
      if (signal.aborted) {
        assistantMessage.interrupted = 'stopped';
        assistantMessage.streaming = false;
        conversation.updatedAt = Date.now();
        store.saveConversation(conversation);
        emit({ type: 'done', message: assistantMessage, conversation });
        return;
      }
      const goal = botIntent.goal.slice(0, 2500);
      const domain = botDomain(goal);
      assistantMessage.botProposal = { goal, domain, profile:createBotIdentity(domain,proposalBotId(conversation.id,assistantMessage.id)), model: conversation.model, webAllowed: parsed.data.webResearch === true && mayContinueWebResearch(conversation, assistantMessage), status: 'pending' };
      assistantMessage.content = `A ${BOT_DOMAINS[domain].label.toLowerCase()} bot could help with this. Review the proposal below. No bot has been created or started.`;
      assistantMessage.streaming = false;
      conversation.updatedAt = Date.now();
      store.saveConversation(conversation);
      emit({ type: 'done', message: assistantMessage, conversation });
      return;
    }
    if (pictureNote) {
      if (!isCurrent()) return;
      assistantMessage.streaming = false;
      assistantMessage.statusNote = undefined;
      if (signal.aborted) assistantMessage.interrupted = 'stopped';
      else assistantMessage.content = pictureNote;
      conversation.updatedAt = Date.now();
      store.saveConversation(conversation);
      emit({ type: 'done', message: assistantMessage, conversation });
      return;
    }
    await answer(conversation, assistantMessage, emit, signal, {
      titleUpdated,
      superpowerPrompt: websiteNote ? [parsed.data.superpowerPrompt, WEBSITE_BRIEF].filter(Boolean).join('\n\n') : parsed.data.superpowerPrompt,
      webResearch: assistantMessage.webResearchAuthorized,
      selfCritique: parsed.data.selfCritique ?? settings.selfCritiqueEnabled,
    });
    if (assistantMessage.versions) {
      assistantMessage.versions = [...assistantMessage.versions, versionOf(assistantMessage)];
      if (isCurrent()) store.saveConversation(conversation);
      emit({ type: 'snapshot', conversation });
    }
  }, { type: 'snapshot', conversation });
  await streamTurn(res, conversation.id, { type: 'snapshot', conversation });
}

function proposalBotId(conversationId:string,messageId:string){
  return 'proposal-' + crypto.createHash('sha256').update(JSON.stringify([conversationId,messageId])).digest('hex');
}

const botDecisionSchema = z.object({ decision: z.enum(['create', 'dismiss']), research: z.boolean().optional() }).strict();

router.post('/api/chat/:convId/bot-proposals/:msgId', async (req, res) => {
  const parsed = botDecisionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Choose whether to create or dismiss the bot.' });
  const conversation = store.getConversation(req.params.convId);
  const message = conversation?.messages.find(m => m.id === req.params.msgId && m.role === 'assistant');
  const proposal = message?.botProposal;
  if (!conversation || !message || !proposal) return res.status(404).json({ error: 'Bot proposal not found.' });
  if (turns.has(conversation.id)) return res.status(409).json({ error: 'Wait for the current work to finish.' });
  if (proposal.status !== 'pending') {
    const bot = proposal.botId ? store.getExtras().bots.find(item => item.id === proposal.botId) : undefined;
    return res.json({ conversation, bot });
  }
  if (parsed.data.decision === 'dismiss') {
    message.botProposal = { ...proposal, status: 'dismissed' };
    message.content = 'Bot proposal dismissed. Nothing was created or started.';
    conversation.updatedAt = Date.now();
    store.saveConversation(conversation);
    return res.json({ conversation });
  }
  // Use a stable ID tied to the stored proposal. A crash after saving the bot
  // but before saving the chat can be retried without making a second bot.
  const botId = proposalBotId(conversation.id,message.id);
  const lease = turns.reserve(conversation.id, proposal.model);
  try {
    let bot = store.getExtras().bots.find(item => item.id === botId);
    let summary = 'Already saved to Bots. No background work started.';
    let sources: ChatMessage['sources'];
    if (!bot) {
      const webAllowed = parsed.data.research === true && proposal.webAllowed === true && mayContinueWebResearch(conversation, message);
      const built = await buildCustomBotFromPrompt({ prompt: proposal.goal, blockOutside: !webAllowed, preferredModel: proposal.model, botId });
      lease.signal.throwIfAborted();
      if (store.getConversation(conversation.id) !== conversation || message.botProposal !== proposal) return res.status(409).json({error:'This proposal changed. No bot was created.'});
      bot = built.bot;
      summary = built.summary;
      sources = built.sources;
      store.saveExtra('bots', bot);
    }
    lease.signal.throwIfAborted();
    if (store.getConversation(conversation.id) !== conversation || message.botProposal !== proposal) return res.status(409).json({error:'This proposal is no longer current.'});
    message.botProposal = { ...proposal, status: 'created', botId };
    message.content = summary + '\n\nOpen **Bots** to review its instructions or chat.';
    if (sources?.length) message.sources = sources;
    conversation.updatedAt = Date.now();
    store.saveConversation(conversation);
    res.json({ conversation, bot });
  } catch (error) {
    res.status(409).json({error: lease.signal.aborted ? 'Bot creation was stopped.' : error instanceof Error ? error.message : 'Could not create the bot.'});
  } finally { lease.release(); }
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

/** A stored grant is necessary but never overrides a changed privacy setting. */
function mayContinueWebResearch(conv: Conversation, message: ChatMessage | undefined): boolean {
  const settings = store.getSettings();
  return message?.webResearchAuthorized === true && settings.webResearchEnabled &&
    !settings.blockOutside && !isLocalOnly(conv) && conv.mode !== 'plan';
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
  const applied: ToolCallRecord[] = [];
  let failed = false;
  for (const decision of decisions) {
    if (signal?.aborted || store.getConversation(conv.id) !== conv) break;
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
    } else if (isLocalOnly(conv) && ['mcp_call', 'web_search', 'fetch_url', 'browser'].includes(pending.name)) {
      record = { ...pending, status: 'failed', resolvedAt: Date.now(), error: 'This project stays on this computer, so nothing can be sent elsewhere.' };
    } else if (['web_search','fetch_url'].includes(pending.name) && !mayContinueWebResearch(conv,message)) {
      record = { ...pending, status:'failed', resolvedAt:Date.now(), error:'Web research permission is no longer available for this turn.' };
    } else if (!approvalWorkspaceMatches(pending, conv.workspacePath)) {
      record = {
        ...pending,
        status: 'failed',
        resolvedAt: Date.now(),
        error: 'The approved workspace changed or is no longer attached. Request a new action.',
      };
    } else {
      update({ ...pending, status: 'running' });
      // Saved first, so a restart in the middle shows it as interrupted.
      store.saveConversation(conv);
      record = await executeToolRecord(pending, conv.workspacePath ?? '', settingsFor(conv), signal);
      if (decision.always && store.getConversation(conv.id) === conv && successfulApproval(record, signal?.aborted)) {
        if (canRememberConnector(pending) && !outsideReason(conv, pending.name, pending.args)) allowTool(pending);
        if (pending.name === 'run_command' && pending.canAlways && pending.command && conv.workspacePath && approvalWorkspaceMatches(pending, store.getConversation(conv.id)?.workspacePath) && mayAlwaysRun(pending.command, pending.network === true, settingsFor(conv))) {
          allowCommand(conv.workspacePath, pending.command);
        }
      }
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
    if (store.getConversation(conv.id) !== conv) break;
    store.saveConversation(conv);
  }
  return applied;
}

function allowTool(call: ToolCallRecord): void {
  const server = store.getMcpServers().find(item => item.id === call.args.serverId);
  if (server && connectorScopeMatches(call, server) && server.tools?.some(tool => tool.name === call.args.toolName)) {
    store.updateMcpServer(server.id, { allowed: [...new Set([...(server.allowed ?? []), String(call.args.toolName)])] });
  }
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
  const first = store.getPendingApproval(decisions[0].id);
  const conv = first && store.getConversation(first.conversationId);
  const proposed = conv?.messages.find(m => m.id === first?.messageId)?.toolCalls ?? [];
  if (reply && decisions.length !== store.getPendingApprovals().filter(p => p.conversationId === first?.conversationId && p.messageId === first?.messageId).length) {
    res.status(400).json({ error: 'Decide on every waiting action before sending a reply.' });
    return;
  }
  const ordered = orderApprovalDecisions(decisions, store.getPendingApprovals(), proposed);
  if (!ordered.ok) {
    res.status(ordered.status).json({ error: ordered.error });
    return;
  }
  if (!first || !conv) {
    res.status(404).json({ error: 'Conversation no longer exists' });
    return;
  }
  decisions = ordered.decisions;
  if (turns.has(conv.id)) {
    res.status(409).json({ error: 'This chat is still answering. Stop it or wait for it to finish.' });
    return;
  }
  if (
    conv.mode === 'plan' &&
    decisions.some(decision => decision.approved && !planAllows(ordered.group.find(p => p.id === decision.id)!.name))
  ) {
    res.status(409).json({ error: 'Plan mode only allows file inspection.' });
    return;
  }
  const stillPending = () =>
    store.getPendingApprovals().some((p) => p.conversationId === conv.id && p.messageId === first.messageId);

  if (reply && decisions.length !== ordered.group.length) {
    res.status(400).json({ error: 'Decide on every waiting action before sending a reply.' });
    return;
  }

  turns.start(conv.id, conv.model, async (emit, signal) => {
    const deliver = emit;
    const isCurrent = () => store.getConversation(conv.id) === conv;
    emit = event => { if (isCurrent()) deliver(event); };
    await applyDecisions(conv, decisions, emit, signal);
    if (!isCurrent()) return;
    if (signal.aborted || !continueTurn || stillPending()) {
      emit({ type: 'snapshot', conversation: conv });
      return;
    }
    // Continue with the results so the agent can take its next step.
    const followUp = newAnswer();
    followUp.webResearchAuthorized = mayContinueWebResearch(conv,conv.messages.find(m=>m.id===first.messageId));
    if (reply) {
      conv.messages.push({ id: crypto.randomUUID(), role: 'user', content: reply, createdAt: Date.now() });
    }
    conv.messages.push(followUp);
    store.saveConversation(conv);
    emit({ type: 'snapshot', conversation: conv });
    await answer(conv, followUp, emit, signal, {webResearch:followUp.webResearchAuthorized, continuation:true});
  });

  if (continueTurn && decisions.length === ordered.group.length) {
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
