import type { BotDomain } from './botDomains.js';
import type { BriefingSubscriptions } from './briefingPreferences.js';
import type { PulledFrom } from './pulls.js';
import type { Computer } from './recommended.js';
export type WorkloadProfile = 'adaptive' | 'custom' | 'quiet' | 'balanced' | 'focused';
export type EngineProvider = 'ollama' | 'local_api';

export type AssistantMode = 'chat' | 'agent' | 'plan';

export type AccentTheme = 'aurora' | 'emerald' | 'amber' | 'violet';

/** Tokens. 0 fits the size to the model and this computer. */
export type ContextLimit = 0 | 4096 | 8192 | 16384 | 32768 | 65536 | 131072;

export interface AttachmentItem {
  id: string;
  name: string;
  kind: 'image' | 'text';
  mimeType: string;
  size: number;
  /** Base64 without data URL prefix for images, or raw text content for text files */
  data: string;
  previewUrl?: string;
  /** A picture of the screen. It goes to a cloud model only when the person allowed that. */
  screen?: boolean;
}

export type ToolName =
  | 'list_files'
  | 'read_file'
  | 'search_files'
  | 'web_search'
  | 'fetch_url'
  | 'mcp_call'
  | 'edit_file'
  | 'write_file'
  | 'delete_file'
  | 'run_command'
  | 'check_command'
  | 'stop_command'
  | 'update_plan'
  | 'use_skill'
  | 'ask_helpers'
  /** U1's own browser, and the apps of this Mac */
  | 'browser'
  | 'computer';

/** How far a model may go with the browser or the Mac */
export type HandsUse = 'off' | 'ask' | 'full';

export interface HandsStatus {
  /** The app is open, and not only the server */
  ready: boolean;
  /** This is a Mac */
  supported: boolean;
  accessibility: boolean;
  screen: boolean;
}

export interface FileCheckpointMeta {
  id: string;
  createdAt: number;
  workspaceRoot: string;
  relPath: string;
  action: 'write' | 'delete';
  existed: boolean;
  bytesAfter: number;
  summary: string;
  restored?: boolean;
}

export interface VoiceStatus {
  available: boolean;
  whisperPath: string | null;
  ffmpegPath: string | null;
  modelName: string | null;
  modelSizeBytes: number;
  engine: 'whisper-cli' | 'none';
  missing: string[];
  ttsAvailable: boolean;
  ttsEngine: 'macos-say' | 'none';
  ttsEncoder: 'afconvert' | 'ffmpeg' | 'none';
}

export type ToolCallStatus =
  | 'pending_approval'
  | 'running'
  | 'completed'
  | 'rejected'
  | 'failed';

/** One line of the agent's own list of steps */
export interface PlanStep {
  title: string;
  state: 'todo' | 'doing' | 'done';
}

export interface ToolCallRecord {
  id: string;
  conversationId: string;
  messageId: string;
  name: ToolName;
  args: Record<string, unknown>;
  status: ToolCallStatus;
  requiresApproval: boolean;
  riskLevel: 'safe' | 'modify' | 'danger';
  riskReasons?: string[];
  summary: string;
  /** Unified diff for write_file / delete_file */
  diff?: string;
  /** Relative target path inside workspace */
  targetPath?: string;
  /** Previous content length / existence info */
  isNewFile?: boolean;
  /** Shell command preview */
  command?: string;
  /** The running command, for the panel that shows its output */
  jobId?: string;
  /** The command asked for internet access */
  network?: boolean;
  /** The person may let this exact command run without asking in this project */
  canAlways?: boolean;
  cwd?: string;
  connectorScopeDigest?: string;
  connectorTarget?: string;
  result?: string;
  error?: string;
  exitCode?: number;
  durationMs?: number;
  createdAt: number;
  resolvedAt?: number;
}

export type SpeedBasis = 'engine' | 'observed' | 'estimated' | 'unknown';

export interface MessageMetrics {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  evalDurationMs?: number;
  promptDurationMs?: number;
  totalDurationMs?: number;
  tokensPerSecond?: number;
  speedBasis?: SpeedBasis;
  model?: string;
  /** What a cloud model cost, in US dollars, from the list prices */
  cost?: number;
  contextLimit?: number;
  /** Tokens in the last request and its answer: how full the context is */
  contextTokens?: number;
}

export interface WebSource {
  title: string;
  url: string;
  snippet: string;
  domain: string;
}

export interface DiscoveryItem {
  id: string;
  kind: 'model' | 'web';
  title: string;
  summary: string;
  url: string;
  pullRef?: string;
  score?: number;
  source: string;
  discoveredAt: number;
}

export interface PlaybookItem {
  id: string;
  title: string;
  prompt: string;
  tags: string[];
  uses: number;
  source: 'manual' | 'upvoted';
  createdAt: number;
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  content: string;
  sizeChars: number;
  createdAt: number;
}

export interface GitStatusInfo {
  isRepo: boolean;
  branch: string;
  dirtyCount: number;
  files: Array<{ code: string; path: string; status: string }>;
  commits: Array<{ hash: string; subject: string; author: string; relativeDate: string }>;
}

export interface ChangedFile {
  path: string;
  status: 'added' | 'modified' | 'deleted';
  added: number;
  removed: number;
  /** Unified diff, or empty when `note` explains why the content is not shown */
  patch: string;
  note?: string;
  /** The file may hold secrets, so its content is not shown and it is not committed here */
  secret?: boolean;
}

export interface ProjectChanges {
  source: 'git' | 'snapshots';
  branch: string | null;
  files: ChangedFile[];
  /** Changed files beyond the display limit */
  omitted: number;
  /** AGENTS.md, CLAUDE.md and the files that they include */
  guides?: ProjectGuide[];
  /** Commits that could go to GitHub */
  publish?: Publishable;
}

/** The commits of a folder that GitHub does not have in its main branch. */
export interface Publishable {
  /** Owner and name on GitHub */
  repo: string;
  /** The main branch */
  base: string;
  /** The current branch, unless that is the main one */
  branch?: string;
  /** What the commits say, newest first */
  titles: string[];
  /** Commits that GitHub has on no branch */
  waiting: number;
  /** Files in these commits that often hold secrets */
  secrets: string[];
}

/** A file with instructions that a project keeps for coding assistants. */
export interface ProjectGuide {
  path: string;
}

export interface PluginItem {
  id: string;
  name: string;
  description: string;
  category: 'research' | 'coding' | 'design' | 'data' | 'security' | 'productivity' | 'custom';
  enabled: boolean;
  builtin?: boolean;
  /** Optional instruction injected automatically into system prompt while enabled */
  instruction?: string;
  /** Maps directly to an AppSettings flag when it's a built-in core plugin */
  settingKey?: 'webResearchEnabled' | 'autoLearnMemory' | 'selfCritiqueEnabled' | 'voiceAutoSpeak' | 'autoDiscoveryEnabled';
  createdAt: number;
}

/** A way of working that can be chosen for a chat */
export interface Skill {
  id: string;
  name: string;
  description: string;
  instructions: string;
  /** Set when it was pulled from GitHub */
  from?: PulledFrom;
  /** The installed plugin that it is part of. It changes only with that plugin. */
  plugin?: string;
}

/** An assistant with its own instructions, and its own model if it has one */
export interface Bot extends Skill {
  /** Presentation only: no change to permissions or execution policy. */
  category?: BotDomain;
  jobTitle?: string;
  /** Editable profile biography, presentation only. */
  bio?: string;
  /** Local procedural artwork seed, not an external image or SVG payload. */
  artworkSeed?: string;
  model?: string;
  /** Its colour, in degrees */
  hue: number;
}

export interface Extras {
  bots: Bot[];
  skills: Skill[];
}

/** A connector: another app whose tools a model can use, through the Model Context Protocol */
export interface McpServerConfig {
  id: string;
  name: string;
  /** Where it answers, or the command that starts it on this computer */
  url?: string;
  command?: string;
  args?: string[];
  /** The installed plugin that it came with */
  pluginId?: string;
  /** Names of its keys. Their values are kept in a separate file. */
  keyNames?: string[];
  enabled: boolean;
  status?: 'untested' | 'online' | 'error';
  toolCount?: number;
  tools?: ConnectorTool[];
  /** Tools that U1 may use without asking */
  allowed?: string[];
  lastError?: string;
  /** It refused, and may have a page to sign in on */
  needsSignIn?: boolean;
  signedIn?: boolean;
  lastCheckedAt?: number;
  createdAt: number;
}

export interface ConnectorTool {
  name: string;
  title?: string;
  description?: string;
  /** The connector says that it only reads */
  readOnly?: boolean;
}

/** A connector in the settings of another AI app on this computer */
export interface FoundConnector {
  app: string;
  name: string;
  /** Its address, or the command that starts it */
  target: string;
  keyNames: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  thinking?: string;
  thinkingDurationMs?: number;
  attachments?: AttachmentItem[];
  toolCalls?: ToolCallRecord[];
  sources?: WebSource[];
  /** A report that searched the web in several rounds */
  research?: boolean;
  /** Turn-scoped permission for ordinary web tools, carried only through reviewed continuations. */
  webResearchAuthorized?: boolean;
  /** What U1 told the model about the person, from its memory */
  memories?: Array<Pick<MemoryItem, 'id' | 'text'>>;
  /** This question went to a stronger model on its own, without the rest of the chat */
  askedModel?: string;
  /** Automatic chat-to-code mode/model switch metadata for transparency */
  autoSwitch?: {
    intent: 'chat' | 'code';
    projectStack: string;
    fromMode: AssistantMode;
    toMode: AssistantMode;
    modeSwitched: boolean;
    fromModel: string;
    toModel: string;
    modelSwitched: boolean;
    recommendedModel: string;
    reason: string;
  };
  statusNote?: string;
  /** A local bot proposal. Only an explicit, authenticated decision may create it. */
  botProposal?: { goal: string; domain: import('./botDomains.js').BotDomain; model: string; webAllowed: boolean; status: 'pending' | 'dismissed' | 'created'; profile?: Required<Pick<Bot,'name'|'category'|'jobTitle'|'bio'|'artworkSeed'|'hue'>>; botId?: string };
  plan?: PlanStep[];
  metrics?: MessageMetrics;
  /** This answer is a picture, made in this way */
  image?: ImageRequest;
  images?: MadeImage[];
  /** A rough version of the picture, while it is being made */
  imagePreview?: string;
  createdAt: number;
  streaming?: boolean;
  error?: string;
  feedback?: 'up' | 'down';
  /** An emoji reaction to an answer. A glad one also counts as a good answer. */
  reaction?: Reaction;
  /** The answer ended early, so its text is incomplete */
  interrupted?: 'stopped' | 'restart';
  /** Every answer to the same prompt. The message fields mirror the selected one. */
  versions?: MessageVersion[];
  versionIndex?: number;
}

export type MessageVersion = Pick<
  ChatMessage,
  'content' | 'thinking' | 'thinkingDurationMs' | 'sources' | 'metrics' | 'error' | 'interrupted' | 'image' | 'images'
>;

export type ImageShape = 'auto' | 'square' | 'wide' | 'tall';
export type ImageQuality = 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface ImageRequest {
  /** `local`, or a model of OpenAI such as `openai:gpt-image-2.6-flare` */
  maker: string;
  shape: ImageShape;
  quality: ImageQuality;
  /** The picture to change */
  from?: string;
}

export interface MadeImage extends ImageRequest {
  id: string;
  prompt: string;
  /** In US dollars, for makers that charge */
  cost?: number;
  createdAt: number;
}

/** Something that can make pictures */
export interface ImageMaker {
  id: string;
  name: string;
  about: string;
}

/** Earlier turns are kept in the chat. Only the model receives this shorter version. */
export interface CompactedContext {
  summary: string;
  throughId: string;
  count: number;
}

export interface Project {
  isolated?:boolean;
  /** Chats in this project may only use models and tools on this computer */
  localOnly?: boolean;
  sources?:ProjectSource[];
  id: string;
  name: string;
  instructions: string;
}

export interface Conversation {
  projectId?: string | null;
  /** The bot that answers in this chat */
  botId?: string;
  id: string;
  title: string;
  pinned: boolean;
  model: string;
  mode: AssistantMode;
  workspacePath: string | null;
  messages: ChatMessage[];
  /** Only the end of the last message is here. The rest is read when the chat is opened */
  partial?: boolean;
  compacted?: CompactedContext;
  /** Apply file edits without asking. Deletions, commands and hidden files still ask. */
  autoEdits?: boolean;
  /** Commands that stay in the folder, need no network and delete nothing run without asking */
  autoRun?: boolean;
  /** U1 keeps working until this command succeeds */
  goal?: ChatGoal;
  /** What the hooks of plugins gave when the chat began */
  pluginNotes?: string;
  archived?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type SearchService = 'free' | 'brave' | 'tavily' | 'searxng';
export interface SearchServiceState {
  service: SearchService;
  /** Where the person's own SearXNG answers */
  address: string;
  hasKey: { brave: boolean; tavily: boolean };
}

export interface ChatGoal {
  command: string;
  /** How often it was checked since the last message of the person */
  tries: number;
  limit: number;
  state: 'open' | 'met' | 'gave_up';
}

/** A command that runs without asking in one project */
export interface CommandRule {
  root: string;
  command: string;
  at: number;
}

/** A chat from an export of ChatGPT or Claude */
export interface ImportedChat {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Array<{ role: 'user' | 'assistant'; content: string; createdAt: number }>;
}

export interface ArtifactItem {
  id: string;
  title: string;
  language: string;
  kind: 'html' | 'svg' | 'markdown' | 'code';
  content: string;
  messageId?: string;
  createdAt: number;
  /** One of U1’s own tools, which may save files. A page from a model may not. */
  tool?: boolean;
}

export interface AppSettings {
  projects?: Project[];
  provider: EngineProvider;
  ollamaUrl: string;
  localApiUrl: string;
  localApiKey: string;
  defaultModel: string;
  defaultMode: AssistantMode;
  contextLimit: ContextLimit;
  temperature: number;
  enableThinking: boolean;
  /** How hard a model thinks. Each model uses the nearest level it has */
  effort: Effort;
  /** Pay more for faster answers, where a cloud model offers it */
  fastMode: boolean;
  /** Think of a likely next message after each answer */
  suggestNext: boolean;
  askBeforeRead: boolean;
  commandTimeoutSec: number;
  /** How many answers may run at once when they use the same model */
  maxParallelTurns: number;
  /** Reversible app-level limits, separate from the saved custom settings. */
  workloadProfile?: WorkloadProfile;
  /** Limit approved commands to the project folder (macOS) */
  commandSandbox: boolean;
  /** Refuse every connection to another computer */
  blockOutside: boolean;
  /** The most that cloud models may cost in a month, in US dollars. 0 is no limit */
  /** Paid or price-unknown model inference requires explicit opt-in. */
  allowPaidModels?: boolean;
  /** Authorized OpenRouter credentials alone do not enable inference. */
  openRouterEnabled?: boolean;
  openRouterAllowedModels?: string[];
  monthlyLimit: number;
  accent: AccentTheme;
  theme: 'system' | 'light' | 'dark';
  /** Reduce motion in addition to the operating system preference. */
  reduceMotion?: boolean;
  /** Increase contrast in addition to the operating system preference. */
  highContrast?: boolean;
  systemPrompt: string;
  workspacePath: string | null;
  recentWorkspaces: string[];
  autoUpdateModels: boolean;
  autoLearnMemory: boolean;
  webResearchEnabled: boolean;
  selfCritiqueEnabled: boolean;
  autoDiscoveryEnabled: boolean;
  /** Generates a local daily briefing at 11 am Australia/Melbourne. */
  morningSummary: boolean;
  briefingSubscriptions?: BriefingSubscriptions;
  /** The most to spend on cloud models in a day, in US dollars. 0 means no limit. */
  dailyLimit: number;
  /** Listen for "Hey U1" */
  wakeWord: boolean;
  /** Offer to share the screen with a message */
  screenLook: boolean;
  /** Pictures of the screen may go to cloud models */
  screenToCloud: boolean;
  /** U1's own browser: off, asking before each step, or acting alone */
  browserUse: HandsUse;
  /** The mouse, the keyboard and the apps of this Mac */
  macUse: HandsUse;
  voiceAutoSpeak: boolean;
  voiceAutoListen: boolean;
  /** Look for updates and problems once a day, and only tell the person */
  dailyChecks: boolean;
  /** Install eligible, tested cosmetic changes from canonical main when the desktop app quits. */
  autoInstallUpdates?: boolean;
  /** Automatically check GitHub for live updates whenever connected to the internet. */
  autoUpdateFromGithub?: boolean;
  /** Automatically switch between general chat models and project-suited coding models + Code mode. */
  autoSwitchModels?: boolean;
  /** Count answers, tokens and costs on this computer */
  analytics: boolean;
  /** The first start is finished */
  setupDone: boolean;
}

export interface MemoryItem {
  id: string;
  text: string;
  category: 'preference' | 'hardware' | 'project' | 'style';
  source: 'auto' | 'manual';
  createdAt: number;
  /** The chat that it came from */
  from?: { id: string; title: string };
  /** What it said before the last change */
  before?: string;
  changedAt?: number;
}

export interface ModelPerformanceStat {
  model: string;
  turns: number;
  avgTokPerSec: number;
  upVotes: number;
  downVotes: number;
  lastUsedAt: number;
  editsKept?: number;
  editsRejected?: number;
  testsPassed?: number;
  testsFailed?: number;
  racesWon?: number;
  racesLost?: number;
  /** The latest run of the small test job */
  trial?: ModelTrial;
}

/** How a model did on a small job with real files, which U1 checks itself. */
export interface ModelTrial {
  at: number;
  durationMs: number;
  steps: number;
  /** Each thing the job asked for, and whether it was done */
  parts: Array<{ name: string; done: boolean }>;
  error?: string;
}

/** What cloud models cost this month, in US dollars */
export interface Spending {
  month: string;
  cost: number;
  limit: number;
  /** The same for today */
  today: number;
  dailyLimit: number;
}

export interface InboxItem {
  id: string;
  kind: 'approval' | 'task' | 'work' | 'research';
  title: string;
  at: number;
  about: string;
  failed?: boolean;
  chatId?: string;
  taskId?: string;
}

export interface DailyBriefing {
  id: string;
  day: string;
  at: number;
  sections: Array<{ title: string; body: string }>;
}

export interface Inbox {
  briefing?: DailyBriefing;
  needs: InboxItem[];
  results: InboxItem[];
  running: Array<{ id: string; title: string; chatId?: string }>;
  next: Array<{ id: string; title: string; at: number }>;
  spending: Spending;
}

export type ModelResult = 'editsKept' | 'editsRejected' | 'testsPassed' | 'testsFailed' | 'racesWon' | 'racesLost';

/** One attempt to reach another computer */
export interface OutsideConnection {
  id: string;
  at: number;
  host: string;
  purpose: string;
  method?: string;
  path?: string;
  /** `possible`: a command was allowed online, and U1 cannot see what it did there */
  result: 'ok' | 'failed' | 'blocked' | 'possible';
  status?: number;
}

export interface TerminalRun {
  id: string;
  root: string;
  command: string;
  output: string;
  startedAt: number;
  /** Runs in the sandbox without a network */
  offline: boolean;
  /** Missing while the command runs */
  exitCode?: number;
  /** Ended by the user, or by blocking outside connections */
  stopped?: boolean;
  durationMs?: number;
  /** Who started it */
  by?: 'Terminal' | 'Agent';
  conversationId?: string;
}

export type TerminalEvent =
  | { type: 'snapshot'; runs: TerminalRun[] }
  | { type: 'run'; run: TerminalRun }
  | { type: 'output'; id: string; chunk: string };

export interface RaceTestResult {
  exitCode: number;
  durationMs: number;
  output: string;
  timedOut?: boolean;
}

export interface RaceEntry {
  model: string;
  state: 'waiting' | 'answering' | 'testing' | 'done' | 'failed' | 'stopped';
  startedAt?: number;
  /** Time the model took, without the tests */
  durationMs?: number;
  tokensPerSecond?: number;
  answer?: string;
  error?: string;
  files: ChangedFile[];
  attempts?: Array<{ durationMs: number; tokens?: number; estimatedUSD?: number }>;
  baselineTest?: RaceTestResult;
  test?: RaceTestResult;
  omittedFiles?: number;
  /** How many times the model corrected its work after a failed test */
  corrections?: number;
}

/** One or two models do a task, each in a separate copy of the project. */
export interface Race {
  id: string;
  root: string;
  task: string;
  testCommand: string;
  /** The commit that both copies start from */
  base: string;
  createdAt: number;
  environment?: {
    platform: string;
    arch: string;
    node: string;
    provider: string;
    isolation?: 'macos-seatbelt' | 'none';
  };
  entries: RaceEntry[];
  /** Index of the result that the user copied into the project */
  kept?: number;
  /** The scheduled task that this belongs to. It has one model, which may correct failed tests */
  scheduled?: string;
}

export interface ModelUpdateInfo {
  name: string;
  localDigest?: string;
  remoteDigest?: string;
  updateAvailable: boolean;
  checkedAt: number;
  note?: string;
}

export interface BuildInfo {
  buildId: string;
  updatedAt: string;
  kind?: string;
  autoSyncActive?: boolean;
}

export interface DownloadJob {
  id: string;
  model: string;
  status: string;
  state: 'downloading' | 'completed' | 'failed' | 'cancelled';
  completed: number;
  total: number;
  percent: number;
  bytesPerSec: number;
  error?: string;
  startedAt: number;
  updatedAt: number;
  /** Marks only the reviewed first-run pull, never a manual model download. */
  purpose?: 'starter';
  starterEngine?: string;
}

export interface BackupState {
  /** When the backup was made that waits for the next start */
  waiting?: number;
  /** When the last backup was put in place. What was there before is kept */
  before?: number;
}

export type CloudProviderId = 'anthropic' | 'openai' | 'google' | 'openrouter';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface CloudProvider {
  id: CloudProviderId;
  name: string;
  company: string;
  /** The last four characters of the saved key */
  keyEnding?: string;
  error?: string;
}

export interface InstalledModel {
  name: string;
  /** A readable name, for models whose name is a code */
  label?: string;
  /** Set when the model runs on another company's computers */
  cloud?: CloudProviderId;
  /** Live catalog cost classification, not an availability guarantee. */
  usageCost?: 'free' | 'paid' | 'zero-listed' | 'unknown';
  /** Model-declared license identifier from existing local inspection, if present. */
  licence?: string;
  /** The effort levels it accepts, lowest first */
  efforts?: Effort[];
  /** It has a faster mode that costs more */
  fast?: boolean;
  sizeBytes: number;
  modifiedAt: string;
  /** Manifest identity reported by the local engine. */
  digest?: string;
  family?: string;
  parameterSize?: string;
  quantization?: string;
  capabilities?: string[];
  loaded?: boolean;
  sizeVramBytes?: number;
  /** The context that it is loaded with now */
  contextLength?: number;
  /** The most that it can take */
  maxContext?: number;
  /** Listed by Ollama, but it runs on Ollama's servers */
  remote?: boolean;
  expiresAt?: string;
}

export interface ModelDetailsInfo {
  name: string;
  family?: string;
  parameterSize?: string;
  quantization?: string;
  format?: string;
  capabilities: string[];
  system: string;
  parametersRaw: string;
  temperature?: number;
  topP?: number;
  numCtx?: number;
  maxContext?: number;
  /** The licence's short name, such as "apache-2.0" */
  licence?: string;
  /** The model that this one was made from */
  madeFrom?: string;
  license?: string;
  template?: string;
  modifiedAt?: string;
}

export type HuggingFaceSort = 'trending' | 'downloads' | 'likes' | 'newest';

/** One size of a model that can be downloaded */
export interface HuggingFaceFile {
  quant: string;
  sizeBytes: number;
  pullRef: string;
}

export interface HuggingFaceModel {
  id: string;
  author: string;
  name: string;
  /** In the last 30 days */
  downloads: number;
  likes: number;
  trendingScore?: number;
  updatedAt?: string;
  /** What its maker says about it */
  tags: string[];
  pipelineTag?: string;
  gated?: boolean;
  /** What its files say it can do */
  capabilities: string[];
  /** Billions of parameters */
  sizeB?: number;
  maxContext?: number;
  licence?: string;
  madeFrom?: string;
  /** Codes such as "en" */
  languages: string[];
  pullRef: string;
}

/** Everything about one model on Hugging Face */
export interface HuggingFaceDetails {
  model: HuggingFaceModel;
  files: HuggingFaceFile[];
}

export type UsagePriority = 'balanced' | 'coding' | 'chat' | 'speed' | 'vision';

/** A model that U1 suggests */
export interface CatalogModel {
  id: string;
  sizeGb: number;
  /** Uses only a part of itself for each word, so it is quick for its size */
  mixture?: boolean;
  capabilities: string[];
  maxContext: number;
}

/** What U1 found on this computer, and what it suggests, for the first start */
export interface SetupReport {
  computer: { name: string; chip: string; memoryGb: number; graphics?: string; freeGb: number; fast: boolean };
  ollama: 'running' | 'stopped' | 'missing';
  canOpenOllama: boolean;
  voice: boolean;
  installed: string[];
  best: CatalogModel;
  quicker?: CatalogModel;
  parallel: number;
  starter: StarterSetup;
}

export interface StarterSetup {
  model: typeof import('./starterModel.js').STARTER_MODEL;
  state: 'available' | 'blocked' | 'downloading' | 'downloaded' | 'failed' | 'verification-failed' | 'cancelled';
  message: string;
  retry: boolean;
  job?: DownloadJob;
}

export interface HardwareProfile {
  hostname: string;
  modelIdentifier: string;
  modelName: string;
  arch: string;
  platform: string;
  osVersion: string;
  cpuModel: string;
  cpuCores: number;
  totalRamBytes: number;
  gpuSummary: Array<{
    name: string;
    vram: string;
    metal: string;
    note?: string;
  }>;
  diskTotalBytes: number;
  diskFreeBytes: number;
  /** Measured free bytes on the known local model storage volume, undefined when unknown. */
  modelStorageFreeBytes?: number;
  /** What decides which models run well here */
  computer: Computer;
}

export interface SystemTelemetry {
  firstBenchmark?: import('./firstBenchmark.js').FirstLaunchBenchmark;
  /** The latest outside connection that succeeded */
  lastOutside?: { host: string; purpose: string };
  /** News about U1 itself, such as a tested update */
  upkeep?: { id: string; text: string; bad?: boolean };
  timestamp: number;
  cpuPercent: number;
  loadAvg1m: number;
  loadAvg5m: number;
  ramTotalBytes: number;
  ramUsedBytes: number;
  ramFreeBytes: number;
  ramActiveBytes: number;
  ramWiredBytes: number;
  ramCompressedBytes: number;
  diskTotalBytes: number;
  diskFreeBytes: number;
  engineOnline: boolean;
  engineProvider: EngineProvider;
  engineVersion?: string;
  runningModels: Array<{
    name: string;
    sizeBytes: number;
    sizeVramBytes: number;
    contextLength?: number;
    expiresAt?: string;
  }>;
  thermal?: {
    cpuSpeedLimit?: number;
    cpuSchedulerLimit?: number;
    powerSource: 'AC' | 'Battery' | 'Unknown';
    batteryPercent?: number;
    thermalWarning: string | null;
  };
}

/** The short summary that the widget and the menu bar show */
export interface Overview {
  running: Array<{ id: string; title: string; now: string; startedAt: number; percent?: number }>;
  waiting: Array<{ id: string; title: string }>;
  downloads: DownloadJob[];
  memoryUsed: number;
  memoryTotal: number;
  engineOnline: boolean;
}

export interface WorkspaceNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size?: number;
  children?: WorkspaceNode[];
}

export interface AuditEntry {
  id: string;
  timestamp: number;
  conversationId?: string;
  toolName: ToolName;
  summary: string;
  targetPath?: string;
  command?: string;
  status: 'completed' | 'rejected' | 'failed';
  durationMs?: number;
}

export interface BrowseDirEntry {
  name: string;
  path: string;
}

export interface BrowseDirResponse {
  currentPath: string;
  parentPath: string | null;
  entries: BrowseDirEntry[];
  roots: string[];
}

export type AnalyticsRange = '7' | '30' | '90' | '365';

export interface AnalyticsTotals {
  answers: number;
  failed: number;
  /** Tokens the models read and wrote */
  read: number;
  written: number;
  /** How long models worked */
  ms: number;
  /** US dollars, an estimate from public prices */
  cost: number;
  edits: number;
  commands: number;
}

export interface AnalyticsReport {
  on: boolean;
  range: AnalyticsRange;
  step: 'day' | 'week' | 'month';
  /** When the first counted event happened */
  since?: number;
  total: AnalyticsTotals;
  /** The same length of time just before, when it was counted in full */
  before?: AnalyticsTotals;
  steps: Array<{ start: number; local: AnalyticsTotals; cloud: AnalyticsTotals }>;
  /** Answers by weekday, Monday first, and hour */
  hours: number[][];
  models: Array<{ model: string; cloud: boolean; answers: number; tokens: number; cost: number; speed?: number; engineSamples?: number; observedSpeed?: number; observedSamples?: number; unverifiedSamples?: number; firstOutputMs?: number; firstOutputSamples?: number }>;
  /** Cloud models whose price U1 does not know, so their cost is missing */
  unpriced: string[];
}

export interface SpeedSample {
  timestamp: number;
  tokPerSec: number;
  model: string;
  tokens: number;
}

export interface ServerStateSnapshot {
  settings: AppSettings;
  conversations: Conversation[];
  auditLog: AuditEntry[];
  pendingApprovals: ToolCallRecord[];
  speedSamples: SpeedSample[];
  memories: MemoryItem[];
  modelStats: ModelPerformanceStat[];
  discoveries?: DiscoveryItem[];
  playbooks?: PlaybookItem[];
  knowledgeDocs?: KnowledgeDoc[];
  plugins?: PluginItem[];
  mcpServers?: McpServerConfig[];
  lastDiscoveryAt?: number;
  hardware: HardwareProfile;
  catalog: CatalogModel[];
}

/** An answer that is running, or waiting for one that uses another model */
export interface TurnInfo {
  conversationId: string;
  model: string;
  state: 'queued' | 'running';
  startedAt: number;
}

export type StreamEvent =
  | { type: 'snapshot'; conversation: Conversation }
  | { type: 'meta'; messageId: string; model: string; conversationTitle?: string }
  | { type: 'status'; label: string }
  | { type: 'plan'; plan: PlanStep[] }
  | { type: 'sources'; sources: WebSource[] }
  | { type: 'thinking'; delta: string }
  | { type: 'thinking_done'; durationMs: number }
  | { type: 'token'; delta: string }
  | { type: 'image_preview'; data: string }
  | { type: 'tool_call'; toolCall: ToolCallRecord }
  | { type: 'tool_update'; toolCall: ToolCallRecord }
  | { type: 'done'; message: ChatMessage; conversation: Conversation; speedSample?: SpeedSample; createdBot?: Bot }
  | { type: 'error'; error: string };

/** What makes a task start by itself */
export type TaskTrigger =
  | { kind: 'file'; path: string }
  | { kind: 'page'; url: string }
  | { kind: 'price'; symbol: string; when: 'above' | 'below'; price: number };

export interface TaskRunReceipt {
  id: string;
  taskId: string;
  model: string;
  trigger: 'manual' | 'schedule' | 'watch';
  status: 'running' | 'succeeded' | 'failed' | 'stopped' | 'interrupted';
  startedAt: number;
  finishedAt?: number;
  resultId?: string;
  raceId?: string;
}

export interface LocalTask {
  /** A plain reminder is delivered locally without invoking any model or tools. */
  kind?: 'reminder';
  /** A scheduled, read-only run of a reviewed bot. */
  botId?: string;
  id:string;
  name:string;
  prompt:string;
  model:string;
  nextRun:number;
  /** A task with a trigger looks for a change instead, and `nextRun` is when it looks again */
  repeat:'once'|'hourly'|'daily'|'weekdays'|'weekly';
  trigger?:TaskTrigger;
  /** Searches the web first, and gives the model what it found */
  web?:boolean;
  enabled:boolean;
  running?:boolean;
  lastRun?:number;
  error?:string;
  resultId?:string;
  /** Works on this project, in a separate copy */
  folder?:string;
  testCommand?:string;
  /** The latest result, for a task that works on a project */
  raceId?:string;
  /** When the latest run ended */
  finishedAt?:number;
}

export interface CanvasVersion {
  id:number;
  documentId:string;
  title:string;
  kind:ArtifactItem['kind'];
  language:string;
  createdAt:number;
}

export interface ProjectSource {name:string; text:string}

export type UpkeepKind =
  /** A newer version from the project's repository */
  | 'update'
  /** Safer versions of the packages that U1 uses */
  | 'patch'
  /** A change that a model made to U1 itself */
  | 'improve'
  /** All checks on the current version. Nothing to install. */
  | 'check';

/** A change to U1 that is kept in its own copy of the project until the person installs it */
export interface UpkeepChange {
  id: string;
  kind: UpkeepKind;
  title: string;
  /** What to do, for an improvement */
  goal?: string;
  folder: string;
  branch: string;
  /** The version that it started from */
  base: string;
  /** The exact version that passed the checks */
  commit?: string;
  state: 'draft' | 'testing' | 'ready' | 'failed' | 'installing' | 'installed';
  /** What is happening now */
  step?: string;
  percent: number;
  /** Why it failed, in plain words */
  problem?: string;
  /** The end of the output of the step that failed */
  log?: string;
  files?: number;
  added?: number;
  removed?: number;
  /** Changed files that decide how U1 protects itself, or how it is tested and installed */
  sensitive?: string[];
  createdAt: number;
  installedAt?: number;
}

export interface PackageProblem {
  name: string;
  severity: 'info' | 'low' | 'moderate' | 'high' | 'critical';
  title: string;
  url?: string;
  /** A safer version exists that should not break anything */
  fixable: boolean;
}

export interface UpkeepReport {
  release?: { installed: string; arch: 'x64' | 'arm64'; latest?: string; digest?: string };
  /** The project that U1 is built from. Without one it cannot change itself. */
  source?: { folder: string; from: string; version: string; edited: boolean };
  problem?: string;
  checkedAt?: number;
  /** What a newer version changes, newest first */
  news: string[];
  packages: PackageProblem[];
  /** Checks that could not be done, and why */
  missed: string[];
  changes: UpkeepChange[];
}

export type CompareSide = 'a' | 'b' | 'both';
export type CompareEvent = { side: CompareSide } & (
  | { type: 'start' }
  | { type: 'delta'; delta: string }
  | { type: 'done'; durationMs: number; tokensPerSecond?: number; cost?: number }
  | { type: 'error'; error: string }
);

/** The reactions an answer can get, in the order the bar shows them */
export const REACTIONS = ['👍', '❤️', '😂', '🤯', '🔥', '👀'] as const;
export type Reaction = (typeof REACTIONS)[number];
