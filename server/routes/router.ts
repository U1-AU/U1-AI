import express, { type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  applyMeasuredBenchmarks,
  CAPABILITY_KEYS,
  computeCostPerSuccessfulTask,
  DEFAULT_ROUTING_POLICY,
  listRoutingPolicies,
  MODEL_PROVIDERS,
  recommendModel,
  ROUTING_POLICY_NAMES,
  type ModelBenchmarkOutcome,
  type ModelBenchmarkSummary,
  type RoutingPolicyName,
} from '../../shared/intelligenceRouter.js';
import { costOf } from '../../shared/prices.js';

const capabilitiesSchema = z.object({
  text: z.boolean().default(false),
  reasoning: z.boolean().default(false),
  code: z.boolean().default(false),
  structuredOutput: z.boolean().default(false),
  tools: z.boolean().default(false),
  embeddings: z.boolean().default(false),
  vision: z.boolean().default(false),
  audio: z.boolean().default(false),
  imageGen: z.boolean().default(false),
});

const modelProfileSchema = z.object({
  id: z.string().trim().min(1).max(200),
  name: z.string().trim().min(1).max(200).optional(),
  provider: z.enum(MODEL_PROVIDERS),
  local: z.boolean(),
  capabilities: capabilitiesSchema,
  contextWindow: z.number().int().nonnegative(),
  memoryRequiredBytes: z.number().finite().nonnegative().default(0),
  inputCostPer1M: z.number().finite().nonnegative().default(0),
  outputCostPer1M: z.number().finite().nonnegative().default(0),
  measuredLatencyMs: z.number().finite().positive().optional(),
  measuredSuccessRate: z.number().finite().min(0).max(1).optional(),
  measuredConfidenceCalibration: z.number().finite().min(0).max(1).optional(),
  measured: z.boolean().default(false),
  sampleCount: z.number().int().nonnegative().optional(),
  loaded: z.boolean().optional(),
});

const customWeightsSchema = z
  .object({
    quality: z.number().finite().nonnegative().optional(),
    reliability: z.number().finite().nonnegative().optional(),
    latency: z.number().finite().nonnegative().optional(),
    cost: z.number().finite().nonnegative().optional(),
    privacy: z.number().finite().nonnegative().optional(),
    specialization: z.number().finite().nonnegative().optional(),
  })
  .optional();

const attachmentSchema = z.object({
  kind: z.enum(['image', 'text', 'audio']),
  name: z.string().max(260).optional(),
  mimeType: z.string().max(120).optional(),
  size: z.number().finite().nonnegative().optional(),
  data: z.string().max(5_000_000).optional(),
  screen: z.boolean().optional(),
});

const spendLimitsSchema = z
  .object({
    perTaskUsd: z.number().finite().nonnegative().optional(),
    perProjectUsd: z.number().finite().nonnegative().optional(),
    globalDailyUsd: z.number().finite().nonnegative().optional(),
    currentProjectSpendUsd: z.number().finite().nonnegative().optional(),
    currentDailySpendUsd: z.number().finite().nonnegative().optional(),
  })
  .optional();

const recommendRequestSchema = z
  .object({
    prompt: z.string().max(200_000),
    models: z.array(modelProfileSchema).max(500),
    policy: z.enum(ROUTING_POLICY_NAMES).optional(),
    customWeights: customWeightsSchema,
    attachments: z.array(attachmentSchema).max(50).optional(),
    mode: z.enum(['chat', 'agent', 'plan', 'research', 'code']).optional(),
    localOnlyContext: z.boolean().optional(),
    availableRamBytes: z.number().finite().nonnegative().optional(),
    ramHeadroomMultiplier: z.number().finite().positive().max(4).optional(),
    requiredCapabilities: z.array(z.enum(CAPABILITY_KEYS)).max(20).optional(),
    spendLimits: spendLimitsSchema,
    currentModelId: z.string().trim().min(1).max(200).optional(),
    maxFallbacks: z.number().int().min(0).max(20).optional(),
    useRecordedBenchmarks: z.boolean().optional(),
    estimatedInputTokens: z.number().finite().nonnegative().optional(),
    estimatedOutputTokens: z.number().finite().nonnegative().optional(),
  })
  .refine((data) => data.prompt.trim().length > 0 || (data.attachments?.length ?? 0) > 0, {
    message: 'Either prompt text or at least one attachment is required.',
    path: ['prompt'],
  });

const benchmarkRecordSchema = z.object({
  modelId: z.string().trim().min(1).max(200),
  latencyMs: z.number().finite().nonnegative(),
  success: z.boolean(),
  inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
  costUsd: z.number().finite().nonnegative().optional(),
  confidenceScore: z.number().finite().min(0).max(1).optional(),
  taskCategory: z.string().trim().min(1).max(64).optional(),
  difficulty: z.enum(['trivial', 'standard', 'complex', 'frontier']).optional(),
  recordedAt: z.number().int().positive().optional(),
});

const storedOutcomeSchema = benchmarkRecordSchema.extend({
  recordedAt: z.number().int().positive(),
});

const MAX_OUTCOMES_PER_MODEL = 5000;

function roundNum(value: number, decimals = 6): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function computeP95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return roundNum(sorted[index], 2);
}

function summarizeOutcomes(modelId: string, outcomes: readonly ModelBenchmarkOutcome[]): ModelBenchmarkSummary {
  const sampleCount = outcomes.length;
  let successCount = 0;
  let latencySum = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCostUsd = 0;
  let calibrationErrorSum = 0;
  let calibrationCount = 0;
  let lastRecordedAt = 0;
  const latencies: number[] = [];

  for (const item of outcomes) {
    if (item.success) successCount += 1;
    latencySum += item.latencyMs;
    latencies.push(item.latencyMs);
    totalInputTokens += item.inputTokens ?? 0;
    totalOutputTokens += item.outputTokens ?? 0;
    totalCostUsd += item.costUsd ?? 0;
    if (item.confidenceScore !== undefined) {
      const target = item.success ? 1 : 0;
      calibrationErrorSum += Math.abs(item.confidenceScore - target);
      calibrationCount += 1;
    }
    if (item.recordedAt > lastRecordedAt) lastRecordedAt = item.recordedAt;
  }

  const failureCount = sampleCount - successCount;
  const measuredSuccessRate = sampleCount > 0 ? roundNum(successCount / sampleCount, 6) : 0;
  const measuredLatencyMs = sampleCount > 0 ? roundNum(latencySum / sampleCount, 2) : 0;
  const roundedTotalCost = roundNum(totalCostUsd, 10);

  return {
    modelId,
    sampleCount,
    successCount,
    failureCount,
    measuredSuccessRate,
    measuredLatencyMs,
    p95LatencyMs: computeP95(latencies),
    totalInputTokens,
    totalOutputTokens,
    totalCostUsd: roundedTotalCost,
    costPerSuccessfulTaskUsd: computeCostPerSuccessfulTask(roundedTotalCost, successCount),
    ...(calibrationCount > 0
      ? { measuredConfidenceCalibration: roundNum(Math.max(0, 1 - calibrationErrorSum / calibrationCount), 6) }
      : {}),
    measured: true,
    lastRecordedAt,
  };
}

/**
 * In-memory and optionally file-backed recorder of real measured model outcomes.
 * Never seeds synthetic/fake benchmark metrics.
 */
export class RouterBenchmarkStore {
  private readonly outcomesByModel = new Map<string, ModelBenchmarkOutcome[]>();
  private readonly filePath?: string;

  constructor(filePath?: string) {
    this.filePath = filePath?.trim() || undefined;
    if (this.filePath) {
      this.loadFromDisk();
    }
  }

  private loadFromDisk(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = z.array(storedOutcomeSchema).safeParse(JSON.parse(raw));
      if (!parsed.success) return;
      for (const item of parsed.data) {
        const list = this.outcomesByModel.get(item.modelId) ?? [];
        list.push(item);
        if (list.length > MAX_OUTCOMES_PER_MODEL) list.shift();
        this.outcomesByModel.set(item.modelId, list);
      }
    } catch {
      // Ignore corrupt/unreadable optional cache file rather than crashing route startup
    }
  }

  private persistToDisk(): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const all: ModelBenchmarkOutcome[] = [];
    for (const list of this.outcomesByModel.values()) {
      all.push(...list);
    }
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(all, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
  }

  record(
    input: Omit<ModelBenchmarkOutcome, 'recordedAt'> & { recordedAt?: number },
  ): { recorded: ModelBenchmarkOutcome; summary: ModelBenchmarkSummary } {
    const resolvedCostUsd =
      input.costUsd !== undefined
        ? roundNum(Math.max(0, input.costUsd), 10)
        : input.inputTokens !== undefined || input.outputTokens !== undefined
          ? roundNum(
              costOf(input.modelId, {
                read: input.inputTokens ?? 0,
                written: input.outputTokens ?? 0,
              }) ?? 0,
              10,
            )
          : 0;

    const outcome: ModelBenchmarkOutcome = {
      modelId: input.modelId,
      latencyMs: roundNum(Math.max(0, input.latencyMs), 2),
      success: input.success,
      ...(input.inputTokens !== undefined ? { inputTokens: input.inputTokens } : {}),
      ...(input.outputTokens !== undefined ? { outputTokens: input.outputTokens } : {}),
      costUsd: resolvedCostUsd,
      ...(input.confidenceScore !== undefined ? { confidenceScore: input.confidenceScore } : {}),
      ...(input.taskCategory !== undefined ? { taskCategory: input.taskCategory } : {}),
      ...(input.difficulty !== undefined ? { difficulty: input.difficulty } : {}),
      recordedAt: input.recordedAt ?? Date.now(),
    };

    const list = this.outcomesByModel.get(outcome.modelId) ?? [];
    list.push(outcome);
    if (list.length > MAX_OUTCOMES_PER_MODEL) {
      list.shift();
    }
    this.outcomesByModel.set(outcome.modelId, list);
    this.persistToDisk();

    return {
      recorded: outcome,
      summary: summarizeOutcomes(outcome.modelId, list),
    };
  }

  getSummary(modelId: string): ModelBenchmarkSummary | undefined {
    const list = this.outcomesByModel.get(modelId);
    if (!list || list.length === 0) return undefined;
    return summarizeOutcomes(modelId, list);
  }

  listSummaries(modelId?: string): ModelBenchmarkSummary[] {
    if (modelId) {
      const one = this.getSummary(modelId);
      return one ? [one] : [];
    }
    const summaries: ModelBenchmarkSummary[] = [];
    for (const [id, list] of this.outcomesByModel.entries()) {
      if (list.length > 0) {
        summaries.push(summarizeOutcomes(id, list));
      }
    }
    summaries.sort((a, b) => a.modelId.localeCompare(b.modelId));
    return summaries;
  }

  getSummaryMap(): Map<string, ModelBenchmarkSummary> {
    const map = new Map<string, ModelBenchmarkSummary>();
    for (const [id, list] of this.outcomesByModel.entries()) {
      if (list.length > 0) {
        map.set(id, summarizeOutcomes(id, list));
      }
    }
    return map;
  }

  getTotalSamples(): number {
    let total = 0;
    for (const list of this.outcomesByModel.values()) {
      total += list.length;
    }
    return total;
  }

  clear(): void {
    this.outcomesByModel.clear();
    this.persistToDisk();
  }
}

export function createRouterBenchmarkStore(filePath?: string): RouterBenchmarkStore {
  return new RouterBenchmarkStore(filePath);
}

export interface CreateRouterRoutesOptions {
  benchmarkStore?: RouterBenchmarkStore;
  benchmarksFilePath?: string;
  defaultPolicy?: RoutingPolicyName;
}

function sendValidationError(res: Response, error: z.ZodError): void {
  res.status(400).json({
    error: error.issues[0]?.message ?? 'Invalid request payload',
    issues: error.issues,
  });
}

export function createRouterRoutes(options: CreateRouterRoutesOptions = {}): express.Router {
  const router = express.Router();
  const benchmarkStore =
    options.benchmarkStore ??
    new RouterBenchmarkStore(options.benchmarksFilePath ?? process.env.U1_ROUTER_BENCHMARKS_FILE);
  const activeDefault: RoutingPolicyName = options.defaultPolicy ?? DEFAULT_ROUTING_POLICY;

  router.get('/api/router/policies', (_req, res) => {
    res.json({
      activeDefault,
      policies: listRoutingPolicies(),
    });
  });

  router.post('/api/router/recommend', (req, res) => {
    const parsed = recommendRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const { useRecordedBenchmarks = true, policy, models, ...rest } = parsed.data;
    const effectiveModels = useRecordedBenchmarks
      ? applyMeasuredBenchmarks(models, benchmarkStore.getSummaryMap())
      : models;

    const recommendation = recommendModel({
      ...rest,
      models: effectiveModels,
      policy: policy ?? activeDefault,
    });

    res.json(recommendation);
  });

  router.post('/api/router/benchmarks', (req, res) => {
    const parsed = benchmarkRecordSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const result = benchmarkStore.record(parsed.data);
    res.status(201).json(result);
  });

  router.get('/api/router/benchmarks', (req, res) => {
    const modelIdQuery = typeof req.query.modelId === 'string' && req.query.modelId.trim()
      ? req.query.modelId.trim()
      : undefined;
    const benchmarks = benchmarkStore.listSummaries(modelIdQuery);
    res.json({
      benchmarks,
      modelsTracked: benchmarks.length,
      totalSamples: benchmarks.reduce((sum, item) => sum + item.sampleCount, 0),
    });
  });

  return router;
}

export const defaultRouterBenchmarkStore = new RouterBenchmarkStore(process.env.U1_ROUTER_BENCHMARKS_FILE);

export const routerRoutes = createRouterRoutes({
  benchmarkStore: defaultRouterBenchmarkStore,
  defaultPolicy: DEFAULT_ROUTING_POLICY,
});
