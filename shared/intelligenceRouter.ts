import { runsOnline } from './models.js';
import { costOf } from './prices.js';

export const MODEL_PROVIDERS = [
  'ollama',
  'openai',
  'anthropic',
  'gemini',
  'openrouter',
  'custom',
] as const;

export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

export const CAPABILITY_KEYS = [
  'text',
  'reasoning',
  'code',
  'structuredOutput',
  'tools',
  'embeddings',
  'vision',
  'audio',
  'imageGen',
] as const;

export type CapabilityKey = (typeof CAPABILITY_KEYS)[number];

export type ModelCapabilities = Record<CapabilityKey, boolean>;

export interface ModelCapabilityProfile {
  id: string;
  name?: string;
  provider: ModelProvider;
  local: boolean;
  capabilities: ModelCapabilities;
  contextWindow: number;
  memoryRequiredBytes: number;
  inputCostPer1M: number;
  outputCostPer1M: number;
  /** Observed or inferred median/average latency in milliseconds. */
  measuredLatencyMs?: number;
  /** Observed or inferred task success rate in [0, 1]. */
  measuredSuccessRate?: number;
  /** Observed or inferred confidence calibration accuracy in [0, 1]. */
  measuredConfidenceCalibration?: number;
  /** Distinguishes real measured telemetry (true) from inferred priors (false). */
  measured: boolean;
  /** Optional number of real observations backing measured metrics. */
  sampleCount?: number;
  /** Optional hint for local models already warm in memory. */
  loaded?: boolean;
}

export const ROUTING_POLICY_NAMES = [
  'privacy-first',
  'balanced',
  'fast',
  'cost-aware',
  'coding',
  'research',
  'deep-reasoning',
  'custom',
] as const;

export type RoutingPolicyName = (typeof ROUTING_POLICY_NAMES)[number];

export const DEFAULT_ROUTING_POLICY: RoutingPolicyName = 'balanced';

export interface RoutingPolicyWeights {
  quality: number;
  reliability: number;
  latency: number;
  cost: number;
  privacy: number;
  specialization: number;
}

export interface RoutingPolicyDefinition {
  name: RoutingPolicyName;
  label: string;
  description: string;
  allowCloud: boolean;
  weights: RoutingPolicyWeights;
}

export const ROUTING_POLICIES: Record<RoutingPolicyName, RoutingPolicyDefinition> = {
  'privacy-first': {
    name: 'privacy-first',
    label: 'Privacy First',
    description: 'Strictly local execution only. Cloud and remote models are never selected or used as fallbacks.',
    allowCloud: false,
    weights: {
      quality: 0.28,
      reliability: 0.24,
      latency: 0.18,
      cost: 0.0,
      privacy: 0.18,
      specialization: 0.12,
    },
  },
  balanced: {
    name: 'balanced',
    label: 'Balanced',
    description: 'Balances capability, measured reliability, latency, cost, and local preference scaled to task difficulty.',
    allowCloud: true,
    weights: {
      quality: 0.26,
      reliability: 0.22,
      latency: 0.18,
      cost: 0.16,
      privacy: 0.08,
      specialization: 0.10,
    },
  },
  fast: {
    name: 'fast',
    label: 'Fast',
    description: 'Prioritizes lowest measured latency and warm models while maintaining reliability.',
    allowCloud: true,
    weights: {
      quality: 0.10,
      reliability: 0.20,
      latency: 0.48,
      cost: 0.12,
      privacy: 0.05,
      specialization: 0.05,
    },
  },
  'cost-aware': {
    name: 'cost-aware',
    label: 'Cost Aware',
    description: 'Minimizes preflight spend and cost per successful task while respecting capability requirements.',
    allowCloud: true,
    weights: {
      quality: 0.16,
      reliability: 0.20,
      latency: 0.10,
      cost: 0.44,
      privacy: 0.05,
      specialization: 0.05,
    },
  },
  coding: {
    name: 'coding',
    label: 'Coding',
    description: 'Prioritizes code generation, debugging, tool calling, structured output, and measured code reliability.',
    allowCloud: true,
    weights: {
      quality: 0.26,
      reliability: 0.22,
      latency: 0.10,
      cost: 0.06,
      privacy: 0.03,
      specialization: 0.33,
    },
  },
  research: {
    name: 'research',
    label: 'Research',
    description: 'Prioritizes long context windows, reasoning depth, tool usage, and calibrated reliability.',
    allowCloud: true,
    weights: {
      quality: 0.28,
      reliability: 0.22,
      latency: 0.06,
      cost: 0.10,
      privacy: 0.04,
      specialization: 0.30,
    },
  },
  'deep-reasoning': {
    name: 'deep-reasoning',
    label: 'Deep Reasoning',
    description: 'Maximizes reasoning capability, calibration accuracy, and complex problem solving.',
    allowCloud: true,
    weights: {
      quality: 0.32,
      reliability: 0.24,
      latency: 0.03,
      cost: 0.04,
      privacy: 0.02,
      specialization: 0.35,
    },
  },
  custom: {
    name: 'custom',
    label: 'Custom',
    description: 'Applies caller-defined policy weights over balanced defaults while enforcing all hard safety caps.',
    allowCloud: true,
    weights: {
      quality: 0.26,
      reliability: 0.22,
      latency: 0.18,
      cost: 0.16,
      privacy: 0.08,
      specialization: 0.10,
    },
  },
};

export function listRoutingPolicies(): RoutingPolicyDefinition[] {
  return ROUTING_POLICY_NAMES.map((name) => ROUTING_POLICIES[name]);
}

export interface SpendLimits {
  perTaskUsd?: number;
  perProjectUsd?: number;
  globalDailyUsd?: number;
  currentProjectSpendUsd?: number;
  currentDailySpendUsd?: number;
}

export type TaskDifficulty = 'trivial' | 'standard' | 'complex' | 'frontier';

export type TaskCategory =
  | 'quick'
  | 'general'
  | 'writing'
  | 'coding'
  | 'vision'
  | 'audio'
  | 'research'
  | 'deep-reasoning'
  | 'image-gen'
  | 'embeddings';

export type RouterMode = 'chat' | 'agent' | 'plan' | 'research' | 'code';

export interface RouterAttachment {
  kind: 'image' | 'text' | 'audio';
  name?: string;
  mimeType?: string;
  size?: number;
  data?: string;
  screen?: boolean;
}

export interface TaskDifficultyPrediction {
  difficulty: TaskDifficulty;
  category: TaskCategory;
  requiredCapabilities: CapabilityKey[];
  preferredCapabilities: CapabilityKey[];
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  signals: string[];
}

export type PolicyViolationCode =
  | 'PRIVACY_CLOUD_FORBIDDEN'
  | 'PRIVACY_NO_LOCAL_CANDIDATE'
  | 'HARDWARE_RAM_EXCEEDED'
  | 'CONTEXT_WINDOW_EXCEEDED'
  | 'MISSING_CAPABILITY'
  | 'SPEND_LIMIT_PER_TASK'
  | 'SPEND_LIMIT_PER_PROJECT'
  | 'SPEND_LIMIT_GLOBAL_DAILY'
  | 'NO_ELIGIBLE_MODEL';

export interface PolicyViolation {
  code: PolicyViolationCode;
  severity: 'blocking' | 'filtered';
  modelId?: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ModelScoreBreakdown {
  quality: number;
  reliability: number;
  latency: number;
  cost: number;
  privacy: number;
  specialization: number;
  stickinessBonus: number;
  metricsSource: 'measured' | 'inferred';
}

export interface RankedModelCandidate {
  model: ModelCapabilityProfile;
  eligible: boolean;
  score: number;
  preflightCostUsd: number;
  breakdown: ModelScoreBreakdown;
  violations: PolicyViolation[];
  reasons: string[];
}

export interface RecommendModelRequest {
  prompt: string;
  models: ModelCapabilityProfile[];
  policy?: RoutingPolicyName;
  customWeights?: Partial<RoutingPolicyWeights>;
  attachments?: RouterAttachment[];
  mode?: RouterMode;
  localOnlyContext?: boolean;
  availableRamBytes?: number;
  /** Optional safety headroom multiplier applied to local memoryRequiredBytes (default 1.0). */
  ramHeadroomMultiplier?: number;
  requiredCapabilities?: CapabilityKey[];
  spendLimits?: SpendLimits;
  currentModelId?: string;
  maxFallbacks?: number;
  estimatedInputTokens?: number;
  estimatedOutputTokens?: number;
}

export interface ModelRecommendation {
  selected: ModelCapabilityProfile | null;
  ranked: RankedModelCandidate[];
  fallbackChain: ModelCapabilityProfile[];
  preflightCostUsd: number;
  policyViolations: PolicyViolation[];
  requiresApproval: boolean;
  explanation: string;
  policy: RoutingPolicyName;
  difficulty: TaskDifficultyPrediction;
}

export interface ModelBenchmarkOutcome {
  modelId: string;
  latencyMs: number;
  success: boolean;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  confidenceScore?: number;
  taskCategory?: string;
  difficulty?: TaskDifficulty;
  recordedAt: number;
}

export interface ModelBenchmarkSummary {
  modelId: string;
  sampleCount: number;
  successCount: number;
  failureCount: number;
  measuredSuccessRate: number;
  measuredLatencyMs: number;
  p95LatencyMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostUsd: number;
  costPerSuccessfulTaskUsd: number | null;
  measuredConfidenceCalibration?: number;
  measured: true;
  lastRecordedAt: number;
}

const CLOUD_PROVIDERS = new Set<ModelProvider>(['openai', 'anthropic', 'gemini', 'openrouter']);

const CODE_RE =
  /```|\b(code|bug|debug|refactor|typescript|javascript|python|rust|golang|react|html|css|svg|api|sql|regex|script|bash|terminal|git|exception|stack trace|npm|node|shader|unit tests?|middleware|compiler|ast|endpoint)\b/i;

const WRITING_RE =
  /\b(write|essay|email|letter|story|blog|article|rewrite|summari[sz]e|summary|proofread|poem|caption|proposal|pitch|tone|grammar|draft)\b/i;

const DEEP_RE =
  /\b(architecture|trade-?offs?|compare|strategy|maths?|prove|proof|calculate|derive|algorithm|complexity|plan|roadmap|analy[sz]e|research|step by step|diagnose|evaluate|synthesis|benchmark)\b/i;

const FRONTIER_RE =
  /\b(formally verif|byzantine|distributed consensus|zero-?day|cryptograph|theorem|multi-?repo|threat model|novel algorithm|formal proof|root cause analysis|cross-system migration|security audit|mathematical proof|np-hard|asymptotic)\b/i;

const STRUCTURED_OUTPUT_RE =
  /\b(strict json|json schema|structured output|valid json object|return only json|conform to schema)\b/i;

const IMAGE_GEN_RE =
  /\b(generate an? (?:image|picture|photo|illustration|icon|logo)|create an? (?:image|illustration|artwork)|draw an? (?:picture|illustration)|render an? (?:image|scene))\b/i;

const EMBEDDINGS_RE =
  /\b(generate embeddings?|compute embeddings?|vector embeddings?|embed (?:these|this) (?:texts?|documents?|chunks?))\b/i;

const RESEARCH_RE =
  /\b(literature review|systematic review|citations?|primary sources?|compare studies|market research|deep research|investigate|synthesize findings)\b/i;

const TOOL_HINT_RE =
  /\b(run tests?|search the codebase|edit the file|execute command|call tool|fetch url|browse the web)\b/i;

const EPSILON = 1e-12;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function roundMoney(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round(value * 1e10) / 1e10;
}

function roundScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * Determines whether a model executes off-device (cloud/remote).
 * Defense-in-depth: checks `local === false`, known cloud provider IDs, and online naming patterns.
 */
export function isRemoteModel(model: Pick<ModelCapabilityProfile, 'id' | 'provider' | 'local'>): boolean {
  if (!model.local) return true;
  if (CLOUD_PROVIDERS.has(model.provider)) return true;
  if (runsOnline(model.id)) return true;
  return false;
}

/**
 * Classifies task difficulty, required/preferred capabilities, and estimated token budget.
 */
export function predictTaskDifficulty(
  prompt: string,
  attachments: RouterAttachment[] = [],
  mode: RouterMode = 'chat',
): TaskDifficultyPrediction {
  const trimmed = prompt.trim();
  const signals: string[] = [];
  const required = new Set<CapabilityKey>();
  const preferred = new Set<CapabilityKey>();

  const hasImage = attachments.some((item) => item.kind === 'image' || Boolean(item.mimeType?.startsWith('image/')));
  const hasAudio = attachments.some((item) => item.kind === 'audio' || Boolean(item.mimeType?.startsWith('audio/')));
  const textAttachments = attachments.filter((item) => item.kind === 'text');

  const asksEmbeddings = EMBEDDINGS_RE.test(trimmed);
  const asksImageGen = IMAGE_GEN_RE.test(trimmed);
  const asksStructured = STRUCTURED_OUTPUT_RE.test(trimmed);
  const hasCodeSignals = CODE_RE.test(trimmed) || mode === 'code';
  const hasDeepSignals = DEEP_RE.test(trimmed) || mode === 'plan';
  const hasResearchSignals = RESEARCH_RE.test(trimmed) || mode === 'research';
  const hasFrontierSignals = FRONTIER_RE.test(trimmed);
  const hasWritingSignals = WRITING_RE.test(trimmed);

  if (asksEmbeddings) {
    required.add('embeddings');
    signals.push('embeddings-request');
  } else if (asksImageGen) {
    required.add('imageGen');
    signals.push('image-generation-request');
  } else {
    required.add('text');
  }

  if (hasImage) {
    required.add('vision');
    signals.push('image-attachment');
  }
  if (hasAudio) {
    required.add('audio');
    signals.push('audio-attachment');
  }
  if (mode === 'agent') {
    required.add('tools');
    preferred.add('code');
    signals.push('agent-mode');
  } else if (TOOL_HINT_RE.test(trimmed) && mode === 'plan') {
    preferred.add('tools');
  }

  if (asksStructured) {
    required.add('structuredOutput');
    signals.push('structured-output-request');
  }
  if (hasCodeSignals) {
    preferred.add('code');
    signals.push('code-signals');
  }
  if (hasDeepSignals || hasFrontierSignals || hasResearchSignals) {
    preferred.add('reasoning');
    if (hasDeepSignals) signals.push('deep-reasoning-signals');
    if (hasResearchSignals) signals.push('research-signals');
    if (hasFrontierSignals) signals.push('frontier-signals');
  }

  // Deterministic input token estimation
  const promptTokens = trimmed.length > 0 ? Math.max(1, Math.ceil(trimmed.length / 4)) : 0;
  const attachmentTextTokens = textAttachments.reduce((sum, item) => {
    const byteLen = item.data ? item.data.length : (item.size ?? 0);
    return sum + Math.ceil(byteLen / 4);
  }, 0);
  const imageCount = attachments.filter((item) => item.kind === 'image' || Boolean(item.mimeType?.startsWith('image/'))).length;
  const audioCount = attachments.filter((item) => item.kind === 'audio' || Boolean(item.mimeType?.startsWith('audio/'))).length;
  const overheadTokens = mode === 'agent' ? 800 : mode === 'plan' || mode === 'research' ? 400 : 120;
  const estimatedInputTokens = Math.max(
    1,
    promptTokens + attachmentTextTokens + imageCount * 1000 + audioCount * 1500 + overheadTokens,
  );

  // Compute deterministic complexity score
  let complexityScore = 0;

  if (hasFrontierSignals) complexityScore += 4;
  if (hasCodeSignals) complexityScore += 2;
  if (hasDeepSignals) complexityScore += 2;
  if (hasResearchSignals) complexityScore += 2;
  if (mode === 'agent') complexityScore += 2;
  if (mode === 'plan') complexityScore += 2;
  if (mode === 'research') complexityScore += 2;
  if (mode === 'code') complexityScore += 1;
  if (hasWritingSignals) complexityScore += 1;
  if (asksStructured) complexityScore += 1;

  if (hasImage) complexityScore += 1;
  if (hasAudio) complexityScore += 1;
  if (attachments.length >= 3) {
    complexityScore += 2;
    signals.push('multi-attachment');
  }

  const questionMarks = (trimmed.match(/\?/g) ?? []).length;
  const listItems = (trimmed.match(/(?:^|\n)\s*(?:[-*]|\d+[.)])\s+/g) ?? []).length;
  if (questionMarks >= 3 || listItems >= 3) {
    complexityScore += 2;
    signals.push('multi-part-prompt');
  }

  if (trimmed.length > 2400 || estimatedInputTokens > 4000) {
    complexityScore += 3;
    signals.push('very-long-context');
  } else if (trimmed.length > 400 || estimatedInputTokens > 1200) {
    complexityScore += 1;
    signals.push('long-prompt');
  } else if (trimmed.length < 80 && attachments.length === 0 && mode === 'chat' && complexityScore === 0) {
    signals.push('short-simple-prompt');
  }

  let difficulty: TaskDifficulty;
  if (complexityScore >= 6) {
    difficulty = 'frontier';
  } else if (complexityScore >= 3) {
    difficulty = 'complex';
  } else if (complexityScore >= 1) {
    difficulty = 'standard';
  } else {
    difficulty = 'trivial';
  }

  let category: TaskCategory;
  if (asksEmbeddings) category = 'embeddings';
  else if (asksImageGen) category = 'image-gen';
  else if (hasImage) category = 'vision';
  else if (hasAudio) category = 'audio';
  else if (hasCodeSignals || mode === 'agent') category = 'coding';
  else if (hasResearchSignals) category = 'research';
  else if (hasFrontierSignals || hasDeepSignals) category = 'deep-reasoning';
  else if (hasWritingSignals) category = 'writing';
  else if (difficulty === 'trivial') category = 'quick';
  else category = 'general';

  const outputByDifficulty: Record<TaskDifficulty, number> = {
    trivial: 128,
    standard: category === 'writing' || category === 'coding' ? 768 : 512,
    complex: category === 'coding' || category === 'research' || category === 'deep-reasoning' ? 2048 : 1536,
    frontier: 4096,
  };

  return {
    difficulty,
    category,
    requiredCapabilities: [...required],
    preferredCapabilities: [...preferred].filter((cap) => !required.has(cap)),
    estimatedInputTokens,
    estimatedOutputTokens: asksEmbeddings ? 0 : outputByDifficulty[difficulty],
    signals,
  };
}

/**
 * Estimates preflight request cost in US dollars.
 * Local models always have $0 marginal API cost.
 */
export function estimatePreflightCostUsd(
  model: Pick<ModelCapabilityProfile, 'id' | 'provider' | 'local' | 'inputCostPer1M' | 'outputCostPer1M'>,
  estInputTokens: number,
  estOutputTokens: number,
): number {
  if (!isRemoteModel(model)) return 0;
  const inTok = Math.max(0, Number.isFinite(estInputTokens) ? estInputTokens : 0);
  const outTok = Math.max(0, Number.isFinite(estOutputTokens) ? estOutputTokens : 0);

  const hasExplicitPrice =
    Number.isFinite(model.inputCostPer1M) &&
    Number.isFinite(model.outputCostPer1M) &&
    (model.inputCostPer1M > 0 || model.outputCostPer1M > 0);

  if (hasExplicitPrice) {
    return roundMoney((inTok * Math.max(0, model.inputCostPer1M) + outTok * Math.max(0, model.outputCostPer1M)) / 1_000_000);
  }

  // Fallback to known catalog pricing in shared/prices.ts when explicit rates are both 0 for a known cloud ID
  const catalogCost = costOf(model.id, { read: inTok, written: outTok });
  if (catalogCost !== undefined) return roundMoney(catalogCost);

  return 0;
}

/**
 * Computes USD cost per successful task.
 * Returns null when no tasks succeeded (avoiding Infinity/NaN).
 */
export function computeCostPerSuccessfulTask(totalCostUsd: number, successfulTasks: number): number | null {
  if (!Number.isFinite(totalCostUsd) || !Number.isFinite(successfulTasks) || successfulTasks <= 0) {
    return null;
  }
  return roundMoney(Math.max(0, totalCostUsd) / successfulTasks);
}

/**
 * Merges real measured benchmark summaries onto model capability profiles without fabricating metrics.
 */
export function applyMeasuredBenchmarks(
  models: ModelCapabilityProfile[],
  summaries: ReadonlyMap<string, ModelBenchmarkSummary> | readonly ModelBenchmarkSummary[],
): ModelCapabilityProfile[] {
  const byId: ReadonlyMap<string, ModelBenchmarkSummary> =
    'get' in summaries
      ? summaries
      : new Map(summaries.map((item) => [item.modelId, item] as const));

  return models.map((model) => {
    const stat = byId.get(model.id);
    if (!stat || stat.sampleCount <= 0) return model;
    return {
      ...model,
      measured: true,
      measuredLatencyMs: stat.measuredLatencyMs,
      measuredSuccessRate: stat.measuredSuccessRate,
      measuredConfidenceCalibration:
        stat.measuredConfidenceCalibration ?? model.measuredConfidenceCalibration,
      sampleCount: stat.sampleCount,
    };
  });
}

function normalizeWeights(weights: RoutingPolicyWeights): RoutingPolicyWeights {
  const safe: RoutingPolicyWeights = {
    quality: Math.max(0, Number.isFinite(weights.quality) ? weights.quality : 0),
    reliability: Math.max(0, Number.isFinite(weights.reliability) ? weights.reliability : 0),
    latency: Math.max(0, Number.isFinite(weights.latency) ? weights.latency : 0),
    cost: Math.max(0, Number.isFinite(weights.cost) ? weights.cost : 0),
    privacy: Math.max(0, Number.isFinite(weights.privacy) ? weights.privacy : 0),
    specialization: Math.max(0, Number.isFinite(weights.specialization) ? weights.specialization : 0),
  };
  const sum = safe.quality + safe.reliability + safe.latency + safe.cost + safe.privacy + safe.specialization;
  if (sum <= 0) return { ...ROUTING_POLICIES.balanced.weights };
  return {
    quality: safe.quality / sum,
    reliability: safe.reliability / sum,
    latency: safe.latency / sum,
    cost: safe.cost / sum,
    privacy: safe.privacy / sum,
    specialization: safe.specialization / sum,
  };
}

function resolveWeights(
  policy: RoutingPolicyName,
  difficulty: TaskDifficulty,
  customWeights?: Partial<RoutingPolicyWeights>,
): RoutingPolicyWeights {
  const base = { ...ROUTING_POLICIES[policy].weights };
  if (policy === 'custom' && customWeights) {
    Object.assign(base, customWeights);
    return normalizeWeights(base);
  }
  // Adjust balanced weights gently based on task difficulty
  if (policy === 'balanced') {
    if (difficulty === 'trivial') {
      base.latency += 0.14;
      base.cost += 0.10;
      base.quality = Math.max(0.08, base.quality - 0.14);
      base.specialization = Math.max(0.04, base.specialization - 0.05);
    } else if (difficulty === 'complex') {
      base.quality += 0.08;
      base.specialization += 0.08;
      base.latency = Math.max(0.06, base.latency - 0.08);
      base.cost = Math.max(0.06, base.cost - 0.05);
    } else if (difficulty === 'frontier') {
      base.quality += 0.14;
      base.specialization += 0.14;
      base.reliability += 0.06;
      base.latency = Math.max(0.04, base.latency - 0.12);
      base.cost = Math.max(0.04, base.cost - 0.10);
    }
  }
  return normalizeWeights(base);
}

function scoreModel(
  model: ModelCapabilityProfile,
  policy: RoutingPolicyName,
  prediction: TaskDifficultyPrediction,
  preflightCostUsd: number,
  estTotalTokens: number,
  weights: RoutingPolicyWeights,
  currentModelId?: string,
): { score: number; breakdown: ModelScoreBreakdown; reasons: string[] } {
  const reasons: string[] = [];
  const remote = isRemoteModel(model);

  // 1. Quality score (0..100): breadth of capabilities + context window + task difficulty fit
  const cap = model.capabilities;
  let quality = 38;
  if (cap.reasoning) quality += prediction.difficulty === 'frontier' ? 28 : prediction.difficulty === 'complex' ? 20 : 10;
  if (cap.code) quality += prediction.category === 'coding' ? 18 : 8;
  if (cap.tools) quality += 8;
  if (cap.structuredOutput) quality += 6;
  if (cap.vision) quality += 4;
  // Context window headroom contributes smoothly up to 16 points
  const contextRatio = model.contextWindow > 0 ? Math.min(1, Math.log2(Math.max(2048, model.contextWindow) / 2048) / 7) : 0;
  quality += contextRatio * 14;
  if (model.contextWindow >= estTotalTokens * 4) quality += 4;
  quality = clamp(quality, 0, 100);

  // 2. Reliability score (0..100): strictly distinguishes measured vs inferred metrics
  let reliability: number;
  if (model.measured) {
    const successRate = clamp(model.measuredSuccessRate ?? 0.8, 0, 1);
    const calibration = clamp(model.measuredConfidenceCalibration ?? successRate, 0, 1);
    const sampleBoost = model.sampleCount && model.sampleCount >= 5 ? 4 : 2;
    reliability = clamp((successRate * 0.72 + calibration * 0.28) * 100 + sampleBoost, 0, 100);
    reasons.push(
      `measured reliability (${Math.round(successRate * 100)}% success${
        model.measuredConfidenceCalibration !== undefined
          ? `, ${Math.round(calibration * 100)}% calibration`
          : ''
      })`,
    );
  } else {
    // Unmeasured profiles are shrunk conservatively toward neutral prior so real telemetry wins on merit
    const inferredSuccess = clamp(model.measuredSuccessRate ?? 0.74, 0, 1);
    const inferredCalibration = clamp(model.measuredConfidenceCalibration ?? 0.68, 0, 1);
    const shrunkSuccess = 0.70 * 0.5 + inferredSuccess * 0.5;
    const shrunkCalibration = 0.65 * 0.5 + inferredCalibration * 0.5;
    reliability = clamp((shrunkSuccess * 0.72 + shrunkCalibration * 0.28) * 100, 0, 100);
    reasons.push('inferred metrics (no measured runs yet)');
  }

  // 3. Latency score (0..100): lower latency is better (log-scaled so every 2x speedup counts equally)
  const effectiveLatencyMs =
    model.measuredLatencyMs !== undefined && Number.isFinite(model.measuredLatencyMs) && model.measuredLatencyMs > 0
      ? model.measuredLatencyMs
      : remote
        ? 1800
        : Math.max(400, Math.round((model.memoryRequiredBytes / 1e9) * 180));
  let latency = 100 - Math.log2(Math.max(50, effectiveLatencyMs) / 100) * 18;
  if (!remote && model.loaded) latency = Math.min(100, latency + 6);
  latency = clamp(latency, 0, 100);
  if (model.measured && model.measuredLatencyMs !== undefined) {
    reasons.push(`measured latency ${Math.round(model.measuredLatencyMs)}ms`);
  }

  // 4. Cost score (0..100): $0 is 100, decays smoothly with USD cost
  const cost = preflightCostUsd <= 0 ? 100 : clamp(100 / (1 + preflightCostUsd * 60), 0, 100);
  if (preflightCostUsd === 0) {
    reasons.push('zero API cost');
  } else {
    reasons.push(`estimated cost $${preflightCostUsd.toFixed(4)}`);
  }

  // 5. Privacy score (0..100): local execution scores 100, remote scores 20
  const privacy = remote ? 20 : 100;
  if (!remote) reasons.push('local execution');

  // 6. Specialization score (0..100): policy & task-category alignment
  let specialization = 40;
  if (policy === 'coding' || prediction.category === 'coding') {
    if (cap.code) specialization += 35;
    if (cap.tools) specialization += 12;
    if (cap.structuredOutput) specialization += 8;
    if (cap.reasoning && (prediction.difficulty === 'complex' || prediction.difficulty === 'frontier')) {
      specialization += 5;
    }
  } else if (policy === 'deep-reasoning' || prediction.category === 'deep-reasoning') {
    if (cap.reasoning) specialization += 42;
    if (cap.structuredOutput) specialization += 8;
    if (model.contextWindow >= 64_000) specialization += 10;
  } else if (policy === 'research' || prediction.category === 'research') {
    if (cap.reasoning) specialization += 24;
    if (cap.tools) specialization += 16;
    if (model.contextWindow >= 100_000) specialization += 20;
    else if (model.contextWindow >= 32_000) specialization += 10;
  } else if (policy === 'fast') {
    specialization = latency;
  } else if (policy === 'cost-aware') {
    specialization = cost * 0.6 + quality * 0.4;
  } else {
    // Preferred capabilities bonus
    const matchedPreferred = prediction.preferredCapabilities.filter((key) => cap[key]).length;
    if (prediction.preferredCapabilities.length > 0) {
      specialization += (matchedPreferred / prediction.preferredCapabilities.length) * 45;
    } else {
      specialization += 25;
    }
  }
  specialization = clamp(specialization, 0, 100);

  const stickinessBonus = currentModelId && model.id === currentModelId ? 1.5 : 0;

  const weighted =
    quality * weights.quality +
    reliability * weights.reliability +
    latency * weights.latency +
    cost * weights.cost +
    privacy * weights.privacy +
    specialization * weights.specialization +
    stickinessBonus;

  return {
    score: roundScore(weighted),
    breakdown: {
      quality: roundScore(quality),
      reliability: roundScore(reliability),
      latency: roundScore(latency),
      cost: roundScore(cost),
      privacy: roundScore(privacy),
      specialization: roundScore(specialization),
      stickinessBonus,
      metricsSource: model.measured ? 'measured' : 'inferred',
    },
    reasons,
  };
}

function formatBytesGb(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

/**
 * Deterministic, explainable model ranking & policy enforcement engine.
 */
export function recommendModel(request: RecommendModelRequest): ModelRecommendation {
  const policy: RoutingPolicyName = request.policy ?? DEFAULT_ROUTING_POLICY;
  const prediction = predictTaskDifficulty(request.prompt, request.attachments ?? [], request.mode ?? 'chat');

  const estInputTokens =
    request.estimatedInputTokens !== undefined && Number.isFinite(request.estimatedInputTokens)
      ? Math.max(0, request.estimatedInputTokens)
      : prediction.estimatedInputTokens;
  const estOutputTokens =
    request.estimatedOutputTokens !== undefined && Number.isFinite(request.estimatedOutputTokens)
      ? Math.max(0, request.estimatedOutputTokens)
      : prediction.estimatedOutputTokens;
  const estTotalTokens = estInputTokens + estOutputTokens;

  const requiredCapabilities = [
    ...new Set<CapabilityKey>([...prediction.requiredCapabilities, ...(request.requiredCapabilities ?? [])]),
  ];

  const isLocalOnly = request.localOnlyContext === true || policy === 'privacy-first';
  const headroom =
    request.ramHeadroomMultiplier !== undefined &&
    Number.isFinite(request.ramHeadroomMultiplier) &&
    request.ramHeadroomMultiplier > 0
      ? request.ramHeadroomMultiplier
      : 1;
  const maxFallbacks =
    request.maxFallbacks !== undefined && Number.isFinite(request.maxFallbacks)
      ? Math.max(0, Math.floor(request.maxFallbacks))
      : 3;

  const weights = resolveWeights(policy, prediction.difficulty, request.customWeights);
  const spendLimits = request.spendLimits;

  const ranked: RankedModelCandidate[] = [];
  const filteredViolations: PolicyViolation[] = [];

  for (const model of request.models) {
    const violations: PolicyViolation[] = [];
    const remote = isRemoteModel(model);
    const preflightCostUsd = estimatePreflightCostUsd(model, estInputTokens, estOutputTokens);

    // HARD RULE 1: Privacy-first / localOnlyContext never permits cloud/remote models
    if (isLocalOnly && remote) {
      violations.push({
        code: 'PRIVACY_CLOUD_FORBIDDEN',
        severity: 'filtered',
        modelId: model.id,
        message: `Model "${model.id}" is remote (${model.provider}) and forbidden under ${
          request.localOnlyContext ? 'local-only context' : 'privacy-first policy'
        }.`,
        details: { provider: model.provider, local: model.local },
      });
    }

    // HARD RULE 2: Hardware RAM gating for local models
    if (!remote && request.availableRamBytes !== undefined && Number.isFinite(request.availableRamBytes)) {
      const requiredRam = Math.max(0, model.memoryRequiredBytes) * headroom;
      if (requiredRam > request.availableRamBytes + EPSILON) {
        violations.push({
          code: 'HARDWARE_RAM_EXCEEDED',
          severity: 'filtered',
          modelId: model.id,
          message: `Model "${model.id}" requires ${formatBytesGb(requiredRam)} RAM, exceeding available ${formatBytesGb(
            request.availableRamBytes,
          )}.`,
          details: {
            memoryRequiredBytes: model.memoryRequiredBytes,
            effectiveRequiredBytes: requiredRam,
            availableRamBytes: request.availableRamBytes,
          },
        });
      }
    }

    // Context window check
    if (model.contextWindow > 0 && estTotalTokens > model.contextWindow) {
      violations.push({
        code: 'CONTEXT_WINDOW_EXCEEDED',
        severity: 'filtered',
        modelId: model.id,
        message: `Model "${model.id}" context window (${model.contextWindow} tokens) is smaller than estimated request (${estTotalTokens} tokens).`,
        details: { contextWindow: model.contextWindow, estimatedTotalTokens: estTotalTokens },
      });
    }

    // HARD RULE 3: Required capability filtering
    for (const capKey of requiredCapabilities) {
      if (!model.capabilities[capKey]) {
        violations.push({
          code: 'MISSING_CAPABILITY',
          severity: 'filtered',
          modelId: model.id,
          message: `Model "${model.id}" lacks required capability "${capKey}".`,
          details: { missingCapability: capKey },
        });
      }
    }

    // HARD RULE 4: SpendLimits hard caps
    if (spendLimits) {
      if (
        spendLimits.perTaskUsd !== undefined &&
        Number.isFinite(spendLimits.perTaskUsd) &&
        preflightCostUsd > spendLimits.perTaskUsd + EPSILON
      ) {
        violations.push({
          code: 'SPEND_LIMIT_PER_TASK',
          severity: 'filtered',
          modelId: model.id,
          message: `Model "${model.id}" preflight cost ($${preflightCostUsd.toFixed(
            4,
          )}) exceeds per-task cap ($${spendLimits.perTaskUsd.toFixed(4)}).`,
          details: { preflightCostUsd, perTaskUsd: spendLimits.perTaskUsd },
        });
      }

      if (
        spendLimits.perProjectUsd !== undefined &&
        Number.isFinite(spendLimits.perProjectUsd) &&
        preflightCostUsd > 0
      ) {
        const currentProject = Math.max(0, spendLimits.currentProjectSpendUsd ?? 0);
        const projectedProject = roundMoney(currentProject + preflightCostUsd);
        if (projectedProject > spendLimits.perProjectUsd + EPSILON) {
          violations.push({
            code: 'SPEND_LIMIT_PER_PROJECT',
            severity: 'filtered',
            modelId: model.id,
            message: `Model "${model.id}" would bring project spend to $${projectedProject.toFixed(
              4,
            )}, exceeding per-project cap ($${spendLimits.perProjectUsd.toFixed(4)}).`,
            details: {
              preflightCostUsd,
              currentProjectSpendUsd: currentProject,
              projectedProjectSpendUsd: projectedProject,
              perProjectUsd: spendLimits.perProjectUsd,
            },
          });
        }
      }

      if (
        spendLimits.globalDailyUsd !== undefined &&
        Number.isFinite(spendLimits.globalDailyUsd) &&
        preflightCostUsd > 0
      ) {
        const currentDaily = Math.max(0, spendLimits.currentDailySpendUsd ?? 0);
        const projectedDaily = roundMoney(currentDaily + preflightCostUsd);
        if (projectedDaily > spendLimits.globalDailyUsd + EPSILON) {
          violations.push({
            code: 'SPEND_LIMIT_GLOBAL_DAILY',
            severity: 'filtered',
            modelId: model.id,
            message: `Model "${model.id}" would bring global daily spend to $${projectedDaily.toFixed(
              4,
            )}, exceeding daily cap ($${spendLimits.globalDailyUsd.toFixed(4)}).`,
            details: {
              preflightCostUsd,
              currentDailySpendUsd: currentDaily,
              projectedDailySpendUsd: projectedDaily,
              globalDailyUsd: spendLimits.globalDailyUsd,
            },
          });
        }
      }
    }

    const { score, breakdown, reasons } = scoreModel(
      model,
      policy,
      prediction,
      preflightCostUsd,
      estTotalTokens,
      weights,
      request.currentModelId,
    );

    const eligible = violations.length === 0;
    if (!eligible) {
      filteredViolations.push(...violations);
    }

    ranked.push({
      model,
      eligible,
      score,
      preflightCostUsd,
      breakdown,
      violations,
      reasons: eligible ? reasons : [...reasons, ...violations.map((v) => v.message)],
    });
  }

  // Deterministic ranking: eligible first, then score desc, cost asc, latency asc, id asc
  ranked.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    if (a.preflightCostUsd !== b.preflightCostUsd) return a.preflightCostUsd - b.preflightCostUsd;
    const latA = a.model.measuredLatencyMs ?? Number.POSITIVE_INFINITY;
    const latB = b.model.measuredLatencyMs ?? Number.POSITIVE_INFINITY;
    if (latA !== latB) return latA - latB;
    return a.model.id.localeCompare(b.model.id);
  });

  const eligibleCandidates = ranked.filter((candidate) => candidate.eligible);

  // Defense-in-depth invariant check: under local-only/privacy-first, assert no remote model slipped through
  const safeEligible = isLocalOnly
    ? eligibleCandidates.filter((candidate) => !isRemoteModel(candidate.model))
    : eligibleCandidates;

  if (safeEligible.length > 0) {
    const winner = safeEligible[0];
    const fallbackChain = safeEligible.slice(1, 1 + maxFallbacks).map((item) => item.model);
    const explanation = [
      `Selected "${winner.model.id}" (${winner.model.provider}, ${winner.model.local ? 'local' : 'cloud'}) under "${policy}" policy`,
      `for ${prediction.difficulty} ${prediction.category} task`,
      `(score ${winner.score.toFixed(1)}, preflight $${winner.preflightCostUsd.toFixed(4)}, ${winner.breakdown.metricsSource} metrics).`,
      fallbackChain.length > 0
        ? `Fallback chain: ${fallbackChain.map((m) => m.id).join(' -> ')}.`
        : 'No additional eligible fallbacks available.',
    ].join(' ');

    return {
      selected: winner.model,
      ranked,
      fallbackChain,
      preflightCostUsd: winner.preflightCostUsd,
      policyViolations: filteredViolations,
      requiresApproval: false,
      explanation,
      policy,
      difficulty: {
        ...prediction,
        requiredCapabilities,
        estimatedInputTokens: estInputTokens,
        estimatedOutputTokens: estOutputTokens,
      },
    };
  }

  // No eligible model remains — explicit blocking result requiring approval (never silent escalation)
  const blockingViolations: PolicyViolation[] = filteredViolations.map((v) => ({
    ...v,
    severity: 'blocking',
  }));

  if (isLocalOnly) {
    blockingViolations.unshift({
      code: 'PRIVACY_NO_LOCAL_CANDIDATE',
      severity: 'blocking',
      message:
        'No local model meets the task requirements and hardware limits. Refusing to silently escalate local-only context to a cloud model; explicit user approval is required.',
      details: {
        policy,
        localOnlyContext: request.localOnlyContext === true,
        requiredCapabilities,
      },
    });
  } else if (blockingViolations.length === 0) {
    blockingViolations.push({
      code: 'NO_ELIGIBLE_MODEL',
      severity: 'blocking',
      message: 'No models were provided in the catalog to satisfy this request.',
    });
  }

  // Report lowest preflight cost among candidates that only failed spend limits (or 0 if none)
  const spendBlockedOnly = ranked.filter(
    (c) =>
      c.violations.length > 0 &&
      c.violations.every(
        (v) =>
          v.code === 'SPEND_LIMIT_PER_TASK' ||
          v.code === 'SPEND_LIMIT_PER_PROJECT' ||
          v.code === 'SPEND_LIMIT_GLOBAL_DAILY',
      ),
  );
  const blockedPreflightCostUsd =
    spendBlockedOnly.length > 0
      ? Math.min(...spendBlockedOnly.map((c) => c.preflightCostUsd))
      : 0;

  const uniqueReasons = [...new Set(blockingViolations.map((v) => v.message))];
  const explanation = [
    `No eligible model could be selected automatically under "${policy}" policy for ${prediction.difficulty} ${prediction.category} task.`,
    `Explicit approval is required.`,
    uniqueReasons.slice(0, 3).join(' '),
  ].join(' ');

  return {
    selected: null,
    ranked,
    fallbackChain: [],
    preflightCostUsd: roundMoney(blockedPreflightCostUsd),
    policyViolations: blockingViolations,
    requiresApproval: true,
    explanation,
    policy,
    difficulty: {
      ...prediction,
      requiredCapabilities,
      estimatedInputTokens: estInputTokens,
      estimatedOutputTokens: estOutputTokens,
    },
  };
}
