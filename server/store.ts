import { createChatCipher } from './chatCipher.js';
import { chatKeyHolder } from './secrets.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChatDatabase, type ChatRecord } from './chats.js';
import { applyRestore } from './restore.js';
import { writePrivate } from './secrets.js';
import type {
  AppSettings,
  AuditEntry,
  Conversation,
  DiscoveryItem,
  Extras,
  KnowledgeDoc,
  McpServerConfig,
  MemoryItem,
  ModelPerformanceStat,
  ModelResult,
  PlaybookItem,
  ModelTrial,
  PluginItem,
  SpeedSample,
  ToolCallRecord,
} from '../shared/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
// When running via tsx, __dirname is <root>/server; when running compiled, <root>/dist-server/server
const RESOLVED_ROOT = fs.existsSync(path.join(PROJECT_ROOT, 'package.json'))
  ? PROJECT_ROOT
  : path.resolve(__dirname, '..');

export const DATA_DIR = process.env.AETHER_DATA_DIR
  ? path.resolve(process.env.AETHER_DATA_DIR)
  : path.join(RESOLVED_ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const CHATS_FILE = path.join(DATA_DIR, 'chats.sqlite');
const MEMORY_LIMIT = 400;
/** What was in state.json before its chats moved to the database. */
const BEFORE_MOVE = 'state-before-database';

export const DEFAULT_SYSTEM_PROMPT =
  'You are U1 AI, a sharp, concise local AI assistant running privately on this computer. Give accurate, well-structured, practical answers. When generating web UIs, SVG graphics, or self-contained prototypes, wrap complete runnable code inside fenced code blocks (e.g. ```html) so the user can launch them straight into the live Canvas preview.';

const OLD_SYSTEM_PROMPTS = ['this computer', 'this MacBook Pro'].map((place) => DEFAULT_SYSTEM_PROMPT.replace('U1 AI', 'U1 Ai').replace('this computer', place));

export const DEFAULT_SETTINGS: AppSettings = {
  provider: 'ollama',
  ollamaUrl: 'http://127.0.0.1:11434',
  localApiUrl: 'http://127.0.0.1:8080',
  localApiKey: '',
  defaultModel: 'qwen3.5:4b',
  defaultMode: 'chat',
  contextLimit: 0,
  temperature: 0.4,
  enableThinking: true,
  effort: 'medium',
  fastMode: false,
  suggestNext: true,
  askBeforeRead: false,
  commandTimeoutSec: 30,
  maxParallelTurns: 2,
  workloadProfile: 'adaptive',
  commandSandbox: true,
  blockOutside: false,
  allowPaidModels: false,
  openRouterEnabled: false,
  openRouterAllowedModels: [],
  monthlyLimit: 0,
  dailyLimit: 0,
  accent: 'aurora',
  theme: 'dark',
  reduceMotion: false,
  highContrast: false,
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  workspacePath: null,
  recentWorkspaces: [],
  autoUpdateModels: false,
  autoLearnMemory: true,
  webResearchEnabled: false,
  selfCritiqueEnabled: false,
  autoDiscoveryEnabled: false,
  morningSummary: true,
  wakeWord: false,
  screenLook: false,
  screenToCloud: false,
  browserUse: 'off',
  macUse: 'off',
  voiceAutoSpeak: false,
  voiceAutoListen: false,
  dailyChecks: true,
  autoInstallUpdates: false,
  autoUpdateFromGithub: true,
  autoSwitchModels: true,
  analytics: true,
  setupDone: false,
};

export const BUILTIN_PLUGINS: PluginItem[] = [
  {
    id: 'plugin-web-research',
    name: 'Web research',
    description: 'Searches the web, reads the pages, and lists its sources under the answer.',
    category: 'research',
    enabled: true,
    builtin: true,
    settingKey: 'webResearchEnabled',
    createdAt: 1,
  },
  {
    id: 'plugin-adaptive-memory',
    name: 'Memory',
    description: 'Remembers how you like to work. What it learns stays on this computer, and you can delete it.',
    category: 'productivity',
    enabled: true,
    builtin: true,
    settingKey: 'autoLearnMemory',
    createdAt: 2,
  },
  {
    id: 'plugin-self-critique',
    name: 'Check its own work',
    description: 'Reads its first draft, looks for mistakes, then writes a better one. Answers take longer.',
    category: 'coding',
    enabled: true,
    builtin: true,
    settingKey: 'selfCritiqueEnabled',
    createdAt: 3,
  },
  {
    id: 'plugin-discovery-radar',
    name: 'New models',
    description: 'Looks for new models that fit this computer, every 6 hours.',
    category: 'research',
    enabled: true,
    builtin: true,
    settingKey: 'autoDiscoveryEnabled',
    createdAt: 4,
  },
  {
    id: 'plugin-canvas-designer',
    name: 'Page and app designer',
    description: 'Builds websites and small apps that you can open and use beside the chat.',
    category: 'design',
    enabled: true,
    builtin: true,
    instruction:
      'When asked to build websites, dashboards, visualizations, games, or animations, produce complete, self-contained single-file HTML/CSS/JS inside a ```html block using dark glassmorphic styling, crisp typography, smooth motion, and responsive layout so Canvas renders it immediately.',
    createdAt: 5,
  },
  {
    id: 'plugin-data-analyst',
    name: 'Data and charts',
    description: 'Finds the trends and odd values in your data, and draws charts of them.',
    category: 'data',
    enabled: true,
    builtin: true,
    instruction:
      'When analyzing CSV, JSON, SQL, or numeric datasets, summarize key trends in a crisp Markdown table, highlight outliers/caveats, and when visual charts help, emit a self-contained SVG or ```html interactive chart.',
    createdAt: 6,
  },
  {
    id: 'plugin-security-guard',
    name: 'Safer code',
    description: 'Adds common protections to code it writes, such as checking what people type in.',
    category: 'security',
    enabled: true,
    builtin: true,
    instruction:
      'When writing or reviewing code, proactively enforce input validation, parameterized queries, output escaping, path containment, secret hygiene, and safe error handling without leaking stack traces.',
    createdAt: 7,
  },
  {
    id: 'plugin-voice-studio',
    name: 'Read answers aloud',
    description: 'Speaks each answer when it is finished.',
    category: 'productivity',
    enabled: false,
    builtin: true,
    settingKey: 'voiceAutoSpeak',
    createdAt: 8,
  },
  {
    id: 'plugin-fullstack-web',
    name: 'Web app builder',
    description: 'Writes web apps that work on any screen size, load clearly and handle errors.',
    category: 'coding',
    enabled: true,
    builtin: true,
    instruction:
      'For web apps, use clean modular TypeScript, accessible semantic HTML, responsive layout, loading/empty/error states, and zero unnecessary dependencies.',
    createdAt: 9,
  },
  {
    id: 'plugin-game-dev',
    name: 'Games and animation',
    description: 'Makes smooth games and animations, with keyboard and touch controls.',
    category: 'design',
    enabled: true,
    builtin: true,
    instruction:
      'For games and interactive animations, use requestAnimationFrame with clamped delta time, crisp keyboard/touch controls, particle feedback, score/restart state, and clean DPR canvas scaling.',
    createdAt: 10,
  },
  {
    id: 'plugin-deep-research',
    name: 'Research reports',
    description: 'Writes a short report with the evidence, what sources disagree on, and what to do next.',
    category: 'research',
    enabled: true,
    builtin: true,
    instruction:
      'Structure research answers with: Executive Summary, Key Evidence (with [n] citations), Conflicting/Uncertain Points, and Actionable Next Steps. Distinguish verified facts from inference.',
    createdAt: 11,
  },
  {
    id: 'plugin-code-reviewer',
    name: 'Code review',
    description: 'Looks for bugs in code, puts the serious ones first, and suggests small fixes.',
    category: 'coding',
    enabled: true,
    builtin: true,
    instruction:
      'Review code rigorously by priority (Critical / High / Medium / Nit): flag correctness bugs, race conditions, missing validation, and unnecessary complexity, and give minimal drop-in fixes.',
    createdAt: 12,
  },
  {
    id: 'plugin-writing-polish',
    name: 'Clear writing',
    description: 'Writes in plain, natural English and matches your tone.',
    category: 'productivity',
    enabled: true,
    builtin: true,
    instruction:
      'Write with clear, active voice, varied sentence rhythm, concrete examples, and zero filler or buzzwords. Match the user tone naturally.',
    createdAt: 13,
  },
  {
    id: 'plugin-sql-schema',
    name: 'Databases',
    description: 'Plans tables and writes queries that are safe and quick.',
    category: 'data',
    enabled: true,
    builtin: true,
    instruction:
      'For database design and SQL, always use parameterized queries, proper primary/foreign keys, targeted indexes for read patterns, and note migration/locking trade-offs.',
    createdAt: 14,
  },
];

interface PersistedState {
  version: number;
  settings: AppSettings;
  conversations: Conversation[];
  auditLog: AuditEntry[];
  pendingApprovals: ToolCallRecord[];
  speedSamples: SpeedSample[];
  memories: MemoryItem[];
  modelStats: ModelPerformanceStat[];
  discoveries: DiscoveryItem[];
  playbooks: PlaybookItem[];
  knowledgeDocs: KnowledgeDoc[];
  plugins: PluginItem[];
  mcpServers: McpServerConfig[];
  extras: Extras;
  lastDiscoveryAt?: number;
}

function mergeBuiltinPlugins(existing: PluginItem[] | undefined): PluginItem[] {
  const list = Array.isArray(existing) ? existing : [];
  const byId = new Map(list.map((p) => [p.id, p]));
  const merged: PluginItem[] = BUILTIN_PLUGINS.map((bp) => {
    const saved = byId.get(bp.id);
    return saved ? { ...bp, enabled: saved.enabled } : { ...bp };
  });
  for (const p of list) {
    if (!p.builtin && !BUILTIN_PLUGINS.some((bp) => bp.id === p.id)) {
      merged.push(p);
    }
  }
  return merged;
}

function afterRestart(conversation: Conversation): Conversation {
  return {
    ...conversation,
    messages: (conversation.messages ?? []).map((m) => ({
      ...m,
      streaming: false,
      interrupted: m.streaming ? ('restart' as const) : m.interrupted,
      toolCalls: (m.toolCalls ?? []).map((tc) =>
        tc.status === 'running' ? { ...tc, status: 'failed' as const, error: 'Interrupted by server restart' } : tc,
      ),
    })),
  };
}

/** Copies state.json next to itself, and never over an earlier copy. */
function keepCopy(name: string): string {
  let copy = path.join(DATA_DIR, `${name}.json`);
  if (fs.existsSync(copy)) copy = path.join(DATA_DIR, `${name}-${Date.now()}.json`);
  fs.copyFileSync(STATE_FILE, copy, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(copy, 0o600);
  return copy;
}

function emptyState(): PersistedState {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    conversations: [],
    auditLog: [],
    pendingApprovals: [],
    speedSamples: [],
    memories: [],
    modelStats: [],
    discoveries: [],
    playbooks: [],
    knowledgeDocs: [],
    plugins: BUILTIN_PLUGINS.map((p) => ({ ...p })),
    mcpServers: [],
    extras: { bots: [], skills: [] },
  };
}

class LocalStore {
  private state: PersistedState;
  private chats: ChatDatabase;
  private readonly chatCipher = this.createChatProtection();

  private createChatProtection() {
    const holder = chatKeyHolder(CHATS_FILE);
    return holder && createChatCipher(holder);
  }

  get chatsEncrypted(): boolean {
    return Boolean(this.chatCipher);
  }

  portableChats(): Conversation[] {
    return this.chats.portableRows();
  }

  protectRestoredChats(file: string): void {
    if (!this.chatCipher) return;
    const database = new ChatDatabase(file, this.chatCipher);
    database.close();
  }

  writePortableChats(file: string, chats: ChatRecord[]): void {
    const database = new ChatDatabase(file, this.chatCipher);
    try {
      database.import(chats);
      database.checkpoint();
    } finally {
      database.close();
    }
  }
  /** Tells the person when saved data was damaged, and where the original is. */
  readonly notice?: string;

  constructor() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // No other user of this computer can open anything in here.
    fs.chmodSync(DATA_DIR, 0o700);
    applyRestore(DATA_DIR);
    this.chats = new ChatDatabase(CHATS_FILE, this.chatCipher);
    const { state, damagedCopy } = this.load();
    this.state = state;
    const notices = [];
    if (damagedCopy) notices.push(`The file with your settings and memories was damaged, so U1 started a new one. The original is kept at ${damagedCopy}.`);
    if (this.chats.damagedCopy) notices.push(`Your chat database was damaged, so U1 started a new one. The original is kept at ${this.chats.damagedCopy}.`);
    if (notices.length) this.notice = notices.join(' ');

    const moving = state.conversations.length > 0;
    if (moving) {
      // The copy comes first and state.json changes last, so stopping at any
      // point leaves every chat in at least one complete file.
      keepCopy(BEFORE_MOVE);
      this.chats.import(state.conversations);
    }
    this.state.conversations = this.chats.all().map(afterRestart);
    if (moving || damagedCopy) this.persist();
  }

  private load(): { state: PersistedState; damagedCopy?: string } {
    if (!fs.existsSync(STATE_FILE)) return { state: emptyState() };
    // A file that can't be opened stops the start: carrying on would replace it.
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    let parsed: Partial<PersistedState>;
    try {
      parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('state.json holds no settings');
    } catch (err) {
      const damagedCopy = keepCopy('state-damaged');
      console.error(`state.json could not be read. The original is kept at ${damagedCopy}.`, err);
      return { state: emptyState(), damagedCopy };
    }
    const mergedSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      // Somebody who already uses U1 has nothing to set up.
      setupDone: true,
      ...(parsed.settings ?? {}),
      // 8192 was the size that U1 used to set for everybody. It is too small for agents.
      ...(!parsed.extras && parsed.settings?.contextLimit === 8192 && { contextLimit: 0 }),
    };
    if (mergedSettings.provider !== 'ollama' && mergedSettings.provider !== 'local_api') {
      mergedSettings.provider = 'ollama';
    }
    if (OLD_SYSTEM_PROMPTS.includes(mergedSettings.systemPrompt)) mergedSettings.systemPrompt = DEFAULT_SYSTEM_PROMPT;
    return {
      state: {
        version: 1,
        settings: mergedSettings,
        conversations: Array.isArray(parsed.conversations)
          ? parsed.conversations.filter((c) => c && typeof c.id === 'string')
          : [],
        auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog.slice(0, 250) : [],
        pendingApprovals: Array.isArray(parsed.pendingApprovals) ? parsed.pendingApprovals : [],
        speedSamples: Array.isArray(parsed.speedSamples) ? parsed.speedSamples.slice(-40) : [],
        memories: Array.isArray(parsed.memories) ? parsed.memories.slice(0, MEMORY_LIMIT) : [],
        modelStats: Array.isArray(parsed.modelStats) ? parsed.modelStats : [],
        discoveries: Array.isArray(parsed.discoveries) ? parsed.discoveries.slice(0, 40) : [],
        playbooks: Array.isArray(parsed.playbooks) ? parsed.playbooks.slice(0, 40) : [],
        knowledgeDocs: Array.isArray(parsed.knowledgeDocs) ? parsed.knowledgeDocs.slice(0, 30) : [],
        plugins: mergeBuiltinPlugins(parsed.plugins),
        mcpServers: Array.isArray(parsed.mcpServers) ? parsed.mcpServers.slice(0, 30) : [],
        extras: { bots: parsed.extras?.bots ?? [], skills: parsed.extras?.skills ?? [] },
        lastDiscoveryAt: typeof parsed.lastDiscoveryAt === 'number' ? parsed.lastDiscoveryAt : undefined,
      },
    };
  }

  private later?: NodeJS.Timeout;

  private persist(): void {
    clearTimeout(this.later);
    this.later = undefined;
    writePrivate(STATE_FILE, JSON.stringify({ ...this.state, conversations: undefined }));
  }

  /** For notes about what happened. Many arrive at once during a task, so they are written together. */
  private persistSoon(): void {
    this.later ??= setTimeout(() => this.persist(), 400);
  }

  /** Writes what still waits. Called when U1 closes.
   *  `always` also writes settings that were never changed, so that a backup is complete. */
  flush(always = false): void {
    if (this.later || always) this.persist();
  }

  getSettings(): AppSettings {
    return { ...this.state.settings };
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const next = { ...this.state.settings, ...patch };
    if (next.workspacePath) {
      const dedup = [
        next.workspacePath,
        ...next.recentWorkspaces.filter((p) => p !== next.workspacePath),
      ].slice(0, 8);
      next.recentWorkspaces = dedup;
    }
    this.state.settings = next;
    this.persist();
    return { ...next };
  }

  listConversations(): Conversation[] {
    return [...this.state.conversations].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
  }

  getConversation(id: string): Conversation | undefined {
    return this.state.conversations.find((c) => c.id === id);
  }

  saveConversation(conv: Conversation): Conversation {
    const idx = this.state.conversations.findIndex((c) => c.id === conv.id);
    if (idx >= 0) {
      this.state.conversations[idx] = conv;
    } else {
      this.state.conversations.unshift(conv);
    }
    this.chats.save(conv);
    return conv;
  }

  deleteConversation(id: string): boolean {
    const before = this.state.conversations.length;
    this.state.conversations = this.state.conversations.filter((c) => c.id !== id);
    this.state.pendingApprovals = this.state.pendingApprovals.filter(
      (p) => p.conversationId !== id,
    );
    const changed = this.state.conversations.length !== before;
    if (changed) {
      this.chats.delete(id);
      this.persist();
    }
    return changed;
  }

  getAuditLog(): AuditEntry[] {
    return [...this.state.auditLog];
  }

  addAuditEntry(entry: AuditEntry): void {
    this.state.auditLog.unshift(entry);
    if (this.state.auditLog.length > 250) {
      this.state.auditLog = this.state.auditLog.slice(0, 250);
    }
    this.persistSoon();
  }

  clearAuditLog(): void {
    this.state.auditLog = [];
    this.persist();
  }

  getPendingApprovals(): ToolCallRecord[] {
    return [...this.state.pendingApprovals];
  }

  getPendingApproval(id: string): ToolCallRecord | undefined {
    return this.state.pendingApprovals.find((p) => p.id === id);
  }

  addPendingApproval(record: ToolCallRecord): void {
    const idx = this.state.pendingApprovals.findIndex((p) => p.id === record.id);
    if (idx >= 0) {
      this.state.pendingApprovals[idx] = record;
    } else {
      this.state.pendingApprovals.unshift(record);
    }
    this.persist();
  }

  removePendingApproval(id: string): void {
    this.state.pendingApprovals = this.state.pendingApprovals.filter((p) => p.id !== id);
    this.persist();
  }

  addSpeedSample(sample: SpeedSample): void {
    this.state.speedSamples.push(sample);
    if (this.state.speedSamples.length > 40) {
      this.state.speedSamples = this.state.speedSamples.slice(-40);
    }
    this.persistSoon();
  }

  getSpeedSamples(): SpeedSample[] {
    return [...this.state.speedSamples];
  }

  getMemories(): MemoryItem[] {
    return [...this.state.memories];
  }

  addMemory(item: MemoryItem): MemoryItem {
    const norm = item.text.trim().toLowerCase();
    const dup = this.state.memories.find((m) => m.text.trim().toLowerCase() === norm);
    if (dup) return dup;
    this.state.memories.unshift(item);
    if (this.state.memories.length > MEMORY_LIMIT) {
      this.state.memories = this.state.memories.slice(0, MEMORY_LIMIT);
    }
    this.persist();
    return item;
  }

  /** Keeps the words from before, so that a change can be undone. */
  changeMemory(id: string, text: string, from?: MemoryItem['from']): MemoryItem | undefined {
    const item = this.state.memories.find((entry) => entry.id === id);
    if (!item || item.text === text) return item;
    item.before = item.text;
    item.text = text;
    item.changedAt = Date.now();
    if (from) item.from = from;
    this.persist();
    return item;
  }

  /** Takes back the last thing that happened to a memory: a change, or that it was saved at all. */
  undoMemory(id: string): void {
    const item = this.state.memories.find((entry) => entry.id === id);
    if (!item) return;
    if (item.before === undefined) this.deleteMemory(id);
    else {
      item.text = item.before;
      delete item.before;
      this.persist();
    }
  }

  deleteMemory(id: string): boolean {
    const before = this.state.memories.length;
    this.state.memories = this.state.memories.filter((m) => m.id !== id);
    const changed = this.state.memories.length !== before;
    if (changed) this.persist();
    return changed;
  }

  clearMemories(): void {
    this.state.memories = [];
    this.persist();
  }

  getModelStats(): ModelPerformanceStat[] {
    return [...this.state.modelStats];
  }

  recordModelTurn(model: string, tokPerSec?: number): void {
    let entry = this.state.modelStats.find((s) => s.model === model);
    if (!entry) {
      entry = { model, turns: 0, avgTokPerSec: 0, upVotes: 0, downVotes: 0, lastUsedAt: Date.now() };
      this.state.modelStats.push(entry);
    }
    entry.turns += 1;
    entry.lastUsedAt = Date.now();
    if (tokPerSec && tokPerSec > 0) {
      entry.avgTokPerSec = entry.avgTokPerSec > 0
        ? Number(((entry.avgTokPerSec * 0.7) + (tokPerSec * 0.3)).toFixed(1))
        : tokPerSec;
    }
    this.persistSoon();
  }

  /** Counts what happened to a model's work on this computer. */
  recordModelResult(model: string, result: ModelResult): void {
    let entry = this.state.modelStats.find((s) => s.model === model);
    if (!entry) {
      entry = { model, turns: 0, avgTokPerSec: 0, upVotes: 0, downVotes: 0, lastUsedAt: Date.now() };
      this.state.modelStats.push(entry);
    }
    entry[result] = (entry[result] ?? 0) + 1;
    this.persist();
  }

  saveTrial(model: string, trial: ModelTrial): void {
    let entry = this.state.modelStats.find((s) => s.model === model);
    if (!entry) {
      entry = { model, turns: 0, avgTokPerSec: 0, upVotes: 0, downVotes: 0, lastUsedAt: Date.now() };
      this.state.modelStats.push(entry);
    }
    entry.trial = trial;
    this.persist();
  }

  recordModelFeedback(model: string, delta: 'up' | 'down', previous?: 'up' | 'down'): void {
    let entry = this.state.modelStats.find((s) => s.model === model);
    if (!entry) {
      entry = { model, turns: 1, avgTokPerSec: 0, upVotes: 0, downVotes: 0, lastUsedAt: Date.now() };
      this.state.modelStats.push(entry);
    }
    if (previous === 'up') entry.upVotes = Math.max(0, entry.upVotes - 1);
    if (previous === 'down') entry.downVotes = Math.max(0, entry.downVotes - 1);
    if (delta === 'up') entry.upVotes += 1;
    if (delta === 'down') entry.downVotes += 1;
    this.persist();
  }

  getDiscoveries(): { discoveries: DiscoveryItem[]; lastDiscoveryAt?: number } {
    return {
      discoveries: [...this.state.discoveries],
      lastDiscoveryAt: this.state.lastDiscoveryAt,
    };
  }

  setDiscoveries(items: DiscoveryItem[], scannedAt: number): void {
    this.state.discoveries = items.slice(0, 40);
    this.state.lastDiscoveryAt = scannedAt;
    this.persist();
  }

  getPlaybooks(): PlaybookItem[] {
    return [...this.state.playbooks];
  }

  addPlaybook(item: PlaybookItem): PlaybookItem {
    const norm = item.title.trim().toLowerCase();
    const dup = this.state.playbooks.find((p) => p.title.trim().toLowerCase() === norm);
    if (dup) return dup;
    this.state.playbooks.unshift(item);
    if (this.state.playbooks.length > 40) {
      this.state.playbooks = this.state.playbooks.slice(0, 40);
    }
    this.persist();
    return item;
  }

  deletePlaybook(id: string): boolean {
    const before = this.state.playbooks.length;
    this.state.playbooks = this.state.playbooks.filter((p) => p.id !== id);
    const changed = this.state.playbooks.length !== before;
    if (changed) this.persist();
    return changed;
  }

  incrementPlaybookUse(id: string): PlaybookItem | undefined {
    const item = this.state.playbooks.find((p) => p.id === id);
    if (!item) return undefined;
    item.uses += 1;
    this.persist();
    return item;
  }

  getPlugins(): PluginItem[] {
    return this.state.plugins.map((p) => {
      if (p.settingKey) {
        return { ...p, enabled: Boolean(this.state.settings[p.settingKey]) };
      }
      return { ...p };
    });
  }

  addPlugin(item: PluginItem): PluginItem {
    this.state.plugins.push(item);
    this.persist();
    return item;
  }

  toggleOrUpdatePlugin(id: string, patch: { enabled?: boolean; name?: string; description?: string; instruction?: string }): PluginItem | undefined {
    const p = this.state.plugins.find((x) => x.id === id);
    if (!p) return undefined;
    if (patch.enabled !== undefined) {
      p.enabled = patch.enabled;
      if (p.settingKey) {
        this.state.settings = { ...this.state.settings, [p.settingKey]: patch.enabled };
      }
    }
    if (!p.builtin) {
      if (patch.name !== undefined) p.name = patch.name.trim();
      if (patch.description !== undefined) p.description = patch.description.trim();
      if (patch.instruction !== undefined) p.instruction = patch.instruction.trim();
    }
    this.persist();
    return { ...p };
  }

  deletePlugin(id: string): boolean {
    const before = this.state.plugins.length;
    this.state.plugins = this.state.plugins.filter((p) => p.builtin || p.id !== id);
    const changed = this.state.plugins.length !== before;
    if (changed) this.persist();
    return changed;
  }

  /** What installed plugins add. Set by the part of U1 that reads them. */
  moreExtras: () => Extras = () => ({ bots: [], skills: [] });

  getExtras(): Extras {
    const more = this.moreExtras();
    return { bots: [...this.state.extras.bots, ...more.bots], skills: [...this.state.extras.skills, ...more.skills] };
  }

  /** Adds a bot or skill, or replaces the one with the same id. */
  saveExtra<K extends keyof Extras>(kind: K, item: Extras[K][number]): Extras {
    const list = this.state.extras[kind] as Array<Extras[K][number]>;
    const index = list.findIndex((other) => other.id === item.id);
    if (index >= 0) list[index] = item;
    else list.unshift(item);
    this.persist();
    return this.getExtras();
  }

  deleteExtra(kind: keyof Extras, id: string): Extras {
    this.state.extras = { ...this.state.extras, [kind]: this.state.extras[kind].filter((item) => item.id !== id) };
    this.persist();
    return this.getExtras();
  }

  getMcpServers(): McpServerConfig[] {
    return [...this.state.mcpServers];
  }

  addMcpServer(item: McpServerConfig): McpServerConfig {
    this.state.mcpServers.unshift(item);
    this.persist();
    return item;
  }

  updateMcpServer(id: string, patch: Partial<McpServerConfig>): McpServerConfig | undefined {
    const s = this.state.mcpServers.find((x) => x.id === id);
    if (!s) return undefined;
    Object.assign(s, patch);
    this.persist();
    return { ...s };
  }

  deleteMcpServer(id: string): boolean {
    const before = this.state.mcpServers.length;
    this.state.mcpServers = this.state.mcpServers.filter((x) => x.id !== id);
    const changed = this.state.mcpServers.length !== before;
    if (changed) this.persist();
    return changed;
  }

  getKnowledgeDocs(): KnowledgeDoc[] {
    return [...this.state.knowledgeDocs];
  }

  addKnowledgeDoc(doc: KnowledgeDoc): KnowledgeDoc {
    this.state.knowledgeDocs.unshift(doc);
    if (this.state.knowledgeDocs.length > 30) {
      this.state.knowledgeDocs = this.state.knowledgeDocs.slice(0, 30);
    }
    this.persist();
    return doc;
  }

  deleteKnowledgeDoc(id: string): boolean {
    const before = this.state.knowledgeDocs.length;
    this.state.knowledgeDocs = this.state.knowledgeDocs.filter((d) => d.id !== id);
    const changed = this.state.knowledgeDocs.length !== before;
    if (changed) this.persist();
    return changed;
  }

  searchKnowledgeChunks(query: string, maxChunks = 3): Array<{ title: string; snippet: string; score: number }> {
    if (!this.state.knowledgeDocs.length || !query.trim()) return [];
    const tokens = query
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    if (tokens.length === 0) return [];
    const scored: Array<{ title: string; snippet: string; score: number }> = [];
    for (const doc of this.state.knowledgeDocs) {
      const titleLow = doc.title.toLowerCase();
      // Split into ~750-char overlapping chunks
      const step = 650;
      const chunkLen = 820;
      for (let i = 0; i < Math.min(doc.content.length, 40_000); i += step) {
        const snippet = doc.content.slice(i, i + chunkLen).trim();
        if (!snippet) continue;
        const low = snippet.toLowerCase();
        let score = 0;
        for (const tok of tokens) {
          if (titleLow.includes(tok)) score += 2;
          if (low.includes(tok)) score += 1;
        }
        if (score > 0) scored.push({ title: doc.title, snippet, score });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, maxChunks);
  }

  getProjectRoot(): string {
    return RESOLVED_ROOT;
  }
}

export const store = new LocalStore();
