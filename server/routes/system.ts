import { diskEncrypted } from '../secrets.js';
import os from 'node:os';
import type { Server } from 'node:http';
import express from 'express';
import { z } from 'zod';
import { notice } from '../upkeep.js';
import { spending } from '../limits.js';
import { store } from '../store.js';
import { buildTelemetrySnapshot, getHardwareProfile, getMemory, measure } from '../system.js';
import { turnProgress } from '../../shared/progress.js';
import type { Conversation, Overview, SystemTelemetry } from '../../shared/types.js';
import { turns } from '../answers.js';
import { projectSettingsChangeError } from '../projectPrivacy.js';
import { answerTo } from '../door.js';
import { downloadManager } from '../downloads.js';
import {
    checkEngineHealth
} from '../providers.js';
import { getBuildInfo } from '../updates.js';
import { ensureFirstBenchmark, readFirstBenchmark } from '../firstBenchmark.js';
import {configureLaunchHealth,disconnectLaunchHealth,launchHealthConnection,readLaunchHealth,recordRendererHealth} from '../launchHealth.js';
import {
    getSecurityPosture
} from '../security.js';
import { getVoiceStatus, listLocalVoices, synthesizeLocalSpeech, transcribeAudioBuffer } from '../voice.js';
import { revokeHands } from '../hands.js';
import { clearConnections, cutConnections, listConnections } from '../connections.js';
import { closeConnectors } from '../connectors.js';

/** Enough of a chat for a list. The window reads the rest when the chat is opened. */
export function lightChat(chat: Conversation): Conversation {
  if (chat.messages.length < 2) return chat;
  const { thinking: _thinking, versions: _versions, image: _image, attachments: _attachments, ...last } = chat.messages.at(-1)!;
  return { ...chat, compacted: undefined, partial: true, messages: [{ ...last, content: last.content.slice(0, 200) }] };
}

export const systemRoutes = express.Router();
const router = systemRoutes;


router.get('/api/model-stats', (_req, res) => {
  res.json({ modelStats: store.getModelStats() });
});

router.get('/api/connections', (_req, res) => {
  res.json({ connections: listConnections() });
});

router.delete('/api/connections', (_req, res) => {
  clearConnections();
  res.json({ ok: true });
});

/** Says that the server runs, and nothing else, so that asking often costs nothing. */
router.get('/api/health', (req, res) => {
  const challenge = String(req.query.challenge ?? '').slice(0, 100);
  res.json({ ok: true, ...(challenge && { answer: answerTo(challenge) }) });
});

router.get('/api/audit', (_req, res) => {
  res.json({ auditLog: store.getAuditLog() });
});

router.get('/api/state', (_req, res) => {
  const busy = new Set([...turns.list().map((turn) => turn.conversationId), ...store.getPendingApprovals().map((call) => call.conversationId)]);
  res.json({
    notice: store.notice,
    settings: { ...store.getSettings(), localApiKey: '' },
    conversations: store.listConversations().map((chat) => (busy.has(chat.id) ? chat : lightChat(chat))),
    auditLog: store.getAuditLog(),
    pendingApprovals: store.getPendingApprovals(),
    speedSamples: store.getSpeedSamples(),
    memories: store.getMemories(),
    modelStats: store.getModelStats(),
    ...store.getDiscoveries(),
    playbooks: store.getPlaybooks(),
    knowledgeDocs: store.getKnowledgeDocs(),
    plugins: store.getPlugins(),
    mcpServers: store.getMcpServers(),
    extras: store.getExtras(),
    hardware: getHardwareProfile(),
  });
});

router.get('/api/system/launch-health',(req,res)=>{
  const saved=readLaunchHealth();
  res.setHeader('Cache-Control','no-store');
  if(req.query.download==='1'){
    if(!saved){res.status(404).json({error:'Launch health diagnostics are not ready yet.'});return;}
    // Manual support exports contain only the existing allowlisted numeric/build fields.
    res.attachment('u1-launch-health.json').json(saved.report);return;
  }
  try{res.json({report:saved,connection:launchHealthConnection()});}
  catch{res.json({report:saved,connection:{configured:false,repository:'U1-AU/U1-AI',public:true,unavailable:true}});}
});
router.put('/api/system/launch-health/connection',(req,res)=>{
  try{res.json(configureLaunchHealth(typeof req.body?.token==='string'?req.body.token.trim():'',req.body?.consent===true));}
  catch(error){res.status(400).json({error:(error as Error).message});}
});
router.delete('/api/system/launch-health/connection',(_req,res)=>res.json(disconnectLaunchHealth()));
router.post('/api/system/launch-health/event',(req,res)=>{
  const parsed=z.object({type:z.enum(['ready','error','longtask']),amount:z.number().int().min(0).max(50).optional()}).strict().safeParse(req.body);
  if(!parsed.success){res.status(400).json({error:'Only aggregate health events are accepted.'});return;}
  recordRendererHealth(parsed.data.type,parsed.data.amount);res.json({ok:true});
});

router.get('/api/system/first-benchmark', (req,res) => {
  const report=readFirstBenchmark();
  if (!report) {res.status(404).json({error:'The first-launch benchmark is not ready yet.'});return;}
  if (req.query.download==='1') res.attachment('u1-first-launch-benchmark.json');
  res.setHeader('Cache-Control','no-store').json(report);
});
router.post('/api/system/first-benchmark', (_req,res) => {
  try {res.json(ensureFirstBenchmark());}
  catch {res.status(503).json({error:'The benchmark could not be saved.'});}
});

router.get('/api/build-info', (_req, res) => {
  res.json(getBuildInfo(store.getProjectRoot()));
});

router.get('/api/telemetry', async (_req, res) => {
  const settings = store.getSettings();
  const [health] = await Promise.all([checkEngineHealth(settings), measure()]);
  res.json({
    ...buildTelemetrySnapshot({
      online: health.online,
      provider: settings.provider,
      version: health.version,
      runningModels: health.runningModels,
      lastOutside: listConnections().find((entry) => entry.result === 'ok'),
    }),
    upkeep: notice(),
    firstBenchmark:readFirstBenchmark()??undefined,
  } satisfies SystemTelemetry);
});

router.get('/api/spending', (_req, res) => {
  res.json(spending());
});

/** What the desktop widget and the menu bar show. */
router.get('/api/overview', async (_req, res) => {
  const [health] = await Promise.all([checkEngineHealth(store.getSettings()), measure()]);
  const running = turns.list().flatMap((turn) => {
    const conversation = store.getConversation(turn.conversationId);
    if (!conversation) return [];
    const { steps: _steps, ...progress } = turnProgress(conversation, turn);
    return [progress];
  });
  const waitingIds = new Set(store.getPendingApprovals().map((call) => call.conversationId));
  const overview: Overview = {
    running,
    waiting: [...waitingIds].flatMap((id) => {
      const conversation = store.getConversation(id);
      return conversation ? [{ id, title: conversation.title }] : [];
    }),
    downloads: downloadManager.list().filter((job) => job.state === 'downloading'),
    memoryUsed: getMemory().used,
    memoryTotal: os.totalmem(),
    engineOnline: health.online,
  };
  res.json(overview);
});

// Offline Whisper + ffmpeg voice status, local voices, transcription & TTS
router.get('/api/security/status', async (req, res) => {
  const address = (req.app.locals.server as Server).address();
  const posture = getSecurityPosture(typeof address === 'object' ? address?.address : undefined);
  res.json({ ...posture, fileVault: (await diskEncrypted()) ?? null, chatsEncrypted: store.chatsEncrypted });
});

router.get('/api/voice/status', (_req, res) => {
  res.json(getVoiceStatus());
});

router.get('/api/voice/voices', async (_req, res) => {
  const voices = await listLocalVoices(true);
  res.json({ voices });
});

router.post('/api/voice/speak', async (req, res) => {
  const schema = z.object({
    text: z.string().min(1).max(2500),
    voice: z.string().max(80).optional(),
    rate: z.number().int().min(120).max(260).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid text is required.' });
    return;
  }
  try {
    const out = await synthesizeLocalSpeech(parsed.data.text, parsed.data.voice, parsed.data.rate);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('X-U1-Voice', encodeURIComponent(out.voice));
    res.send(out.audio);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/api/voice/transcribe', async (req, res) => {
  const schema = z.object({
    audioBase64: z.string().min(10),
    mimeType: z.string().max(80).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid audio payload.' });
    return;
  }
  try {
    const clean = parsed.data.audioBase64.replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(clean, 'base64');
    const result = await transcribeAudioBuffer(buf, parsed.data.mimeType || 'audio/webm');
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

const settingsPatchSchema = z.object({
  provider: z.enum(['ollama', 'local_api']).optional(),
  ollamaUrl: z.string().url().optional(),
  localApiUrl: z.string().url().optional(),
  localApiKey: z.string().max(400).optional(),
  defaultModel: z.string().min(1).max(160).optional(),
  defaultMode: z.enum(['chat', 'agent','plan']).optional(),
  contextLimit: z
    .union([
      z.literal(0),
      z.literal(4096),
      z.literal(8192),
      z.literal(16384),
      z.literal(32768),
      z.literal(65536),
      z.literal(131072),
    ])
    .optional(),
  temperature: z.number().min(0).max(2).optional(),
  enableThinking: z.boolean().optional(),
  effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
  fastMode: z.boolean().optional(),
  suggestNext: z.boolean().optional(),
  askBeforeRead: z.boolean().optional(),
  commandTimeoutSec: z.number().int().min(5).max(300).optional(),
  maxParallelTurns: z.number().int().min(1).max(4).optional(),
  workloadProfile: z.enum(['adaptive', 'custom', 'quiet', 'balanced', 'focused']).optional(),
  dailyChecks: z.boolean().optional(),
  autoInstallUpdates: z.boolean().optional(),
  autoUpdateFromGithub: z.boolean().optional(),
  autoSwitchModels: z.boolean().optional(),
  analytics: z.boolean().optional(),
  setupDone: z.boolean().optional(),
  commandSandbox: z.boolean().optional(),
  blockOutside: z.boolean().optional(),
  allowPaidModels: z.boolean().optional(),
  openRouterEnabled: z.boolean().optional(),
  openRouterAllowedModels: z.array(z.string().max(240).regex(/^openrouter:[A-Za-z0-9_./:-]+$/)).max(500).optional(),
  monthlyLimit: z.number().min(0).max(10_000).optional(),
  dailyLimit: z.number().min(0).max(10_000).optional(),
  accent: z.enum(['aurora', 'emerald', 'amber', 'violet']).optional(),
  theme: z.enum(['system', 'light', 'dark']).optional(),
  reduceMotion: z.boolean().optional(),
  highContrast: z.boolean().optional(),
  projects: z.array(z.object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(80),
    isolated:z.boolean().optional(),
    localOnly: z.boolean().optional(),
    sources:z.array(z.object({name:z.string().trim().min(1).max(255),text:z.string().max(75000)})).max(10).optional(),
    instructions: z.string().max(4000),
  })).max(100).optional(),
  systemPrompt: z.string().max(4000).optional(),
  autoUpdateModels: z.boolean().optional(),
  autoLearnMemory: z.boolean().optional(),
  webResearchEnabled: z.boolean().optional(),
  selfCritiqueEnabled: z.boolean().optional(),
  autoDiscoveryEnabled: z.boolean().optional(),
  morningSummary: z.boolean().optional(),
  briefingSubscriptions: z.object({categories:z.array(z.enum(['projects','tasks','inbox','system','trading','github'])).max(6),projectIds:z.array(z.string().uuid()).max(100),botIds:z.array(z.string().min(1).max(250)).max(100)}).optional(),
  wakeWord: z.boolean().optional(),
  screenLook: z.boolean().optional(),
  screenToCloud: z.boolean().optional(),
  browserUse: z.enum(['off', 'ask', 'full']).optional(),
  macUse: z.enum(['off', 'ask', 'full']).optional(),
  voiceAutoSpeak: z.boolean().optional(),
  voiceAutoListen: z.boolean().optional(),
});

router.patch('/api/settings', (req, res) => {
  const parsed = settingsPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings' });
    return;
  }
  if (parsed.data.projects !== undefined) {
    const pending = new Set(store.getPendingApprovals().map((call) => call.conversationId));
    const reject = projectSettingsChangeError(store.getSettings().projects ?? [], parsed.data.projects, store.listConversations(), (id) => turns.has(id) || pending.has(id));
    if (reject) { res.status(reject.status).json({ error: reject.error }); return; }
  }
  const before=store.getSettings();
  const updated = store.updateSettings(parsed.data);
  if(before.browserUse!==updated.browserUse||before.macUse!==updated.macUse||(!before.blockOutside&&updated.blockOutside)||(before.screenToCloud&&!updated.screenToCloud))revokeHands();
  if (parsed.data.blockOutside) {
    cutConnections();
    closeConnectors('programs');
  }
  res.json(updated);
});
