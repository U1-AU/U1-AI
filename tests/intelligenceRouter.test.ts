import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  applyMeasuredBenchmarks,
  computeCostPerSuccessfulTask,
  estimatePreflightCostUsd,
  predictTaskDifficulty,
  recommendModel,
  ROUTING_POLICY_NAMES,
  type ModelCapabilities,
  type ModelCapabilityProfile,
} from '../shared/intelligenceRouter.js';
import {
  createRouterBenchmarkStore,
  createRouterRoutes,
  routerRoutes,
} from '../server/routes/router.js';

function caps(overrides: Partial<ModelCapabilities> = {}): ModelCapabilities {
  return {
    text: true,
    reasoning: false,
    code: false,
    structuredOutput: false,
    tools: false,
    embeddings: false,
    vision: false,
    audio: false,
    imageGen: false,
    ...overrides,
  };
}

function makeModel(
  id: string,
  overrides: Partial<ModelCapabilityProfile> & { capabilities?: Partial<ModelCapabilities> } = {},
): ModelCapabilityProfile {
  const { capabilities, ...rest } = overrides;
  return {
    id,
    provider: 'ollama',
    local: true,
    capabilities: caps(capabilities),
    contextWindow: 32_768,
    memoryRequiredBytes: 6_000_000_000,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
    measuredLatencyMs: 600,
    measuredSuccessRate: 0.9,
    measuredConfidenceCalibration: 0.85,
    measured: true,
    sampleCount: 12,
    ...rest,
  };
}

const LOCAL_SMALL = makeModel('qwen3:8b', {
  provider: 'ollama',
  local: true,
  memoryRequiredBytes: 5_500_000_000,
  contextWindow: 32_768,
  measuredLatencyMs: 320,
  measuredSuccessRate: 0.88,
  measuredConfidenceCalibration: 0.84,
  capabilities: { text: true, code: true, tools: true, structuredOutput: true },
});

const LOCAL_LARGE_VISION = makeModel('qwen3-vl:32b', {
  provider: 'ollama',
  local: true,
  memoryRequiredBytes: 24_000_000_000,
  contextWindow: 65_536,
  measuredLatencyMs: 1_800,
  measuredSuccessRate: 0.93,
  measuredConfidenceCalibration: 0.9,
  capabilities: { text: true, reasoning: true, code: true, tools: true, structuredOutput: true, vision: true },
});

const LOCAL_TEXT_ONLY = makeModel('llama3.2:3b', {
  provider: 'ollama',
  local: true,
  memoryRequiredBytes: 2_500_000_000,
  contextWindow: 16_384,
  measuredLatencyMs: 180,
  measuredSuccessRate: 0.82,
  measuredConfidenceCalibration: 0.78,
  capabilities: { text: true },
});

const CLOUD_CHEAP = makeModel('openai:gpt-6-luna', {
  provider: 'openai',
  local: false,
  memoryRequiredBytes: 0,
  contextWindow: 128_000,
  inputCostPer1M: 0.1,
  outputCostPer1M: 0.5,
  measuredLatencyMs: 420,
  measuredSuccessRate: 0.9,
  measuredConfidenceCalibration: 0.88,
  capabilities: { text: true, code: true, tools: true, structuredOutput: true, vision: true },
});

const CLOUD_FRONTIER = makeModel('anthropic:claude-opus-5-6', {
  provider: 'anthropic',
  local: false,
  memoryRequiredBytes: 0,
  contextWindow: 200_000,
  inputCostPer1M: 4,
  outputCostPer1M: 20,
  measuredLatencyMs: 2_400,
  measuredSuccessRate: 0.98,
  measuredConfidenceCalibration: 0.95,
  capabilities: { text: true, reasoning: true, code: true, tools: true, structuredOutput: true, vision: true },
});

const CLOUD_RESEARCH = makeModel('gemini:gemini-3.1-pro', {
  provider: 'gemini',
  local: false,
  memoryRequiredBytes: 0,
  contextWindow: 1_000_000,
  inputCostPer1M: 2,
  outputCostPer1M: 12,
  measuredLatencyMs: 1_900,
  measuredSuccessRate: 0.94,
  measuredConfidenceCalibration: 0.91,
  capabilities: { text: true, reasoning: true, tools: true, structuredOutput: true, vision: true, audio: true },
});

test('predictTaskDifficulty classifies trivial, standard, complex, and frontier tasks with required capabilities', () => {
  const trivial = predictTaskDifficulty('What is the capital of Australia?', [], 'chat');
  assert.equal(trivial.difficulty, 'trivial');
  assert.deepEqual(trivial.requiredCapabilities, ['text']);
  assert.ok(trivial.estimatedInputTokens > 0);
  assert.equal(trivial.estimatedOutputTokens, 128);

  const standard = predictTaskDifficulty('Draft a short email summarizing our Friday team lunch.', [], 'chat');
  assert.equal(standard.difficulty, 'standard');
  assert.equal(standard.category, 'writing');

  const complexAgent = predictTaskDifficulty(
    'Debug this TypeScript Express middleware race condition and add unit tests.',
    [],
    'agent',
  );
  assert.equal(complexAgent.difficulty, 'complex');
  assert.ok(complexAgent.requiredCapabilities.includes('tools'));
  assert.ok(complexAgent.preferredCapabilities.includes('code'));

  const frontier = predictTaskDifficulty(
    'Design a formally verified Byzantine fault-tolerant distributed consensus architecture with a security audit, threat model, and multi-repo migration roadmap across 12 services.',
    [],
    'plan',
  );
  assert.equal(frontier.difficulty, 'frontier');
  assert.ok(frontier.preferredCapabilities.includes('reasoning'));
  assert.equal(frontier.estimatedOutputTokens, 4096);

  const visionTask = predictTaskDifficulty('Describe this diagram in strict JSON matching a JSON schema.', [
    { kind: 'image', name: 'arch.png', mimeType: 'image/png', size: 120_000 },
  ]);
  assert.ok(visionTask.requiredCapabilities.includes('vision'));
  assert.ok(visionTask.requiredCapabilities.includes('structuredOutput'));
});

test('estimatePreflightCostUsd and computeCostPerSuccessfulTask compute exact values safely', () => {
  assert.equal(estimatePreflightCostUsd(LOCAL_SMALL, 50_000, 10_000), 0);

  // 100k input @ $4/1M ($0.40) + 10k output @ $20/1M ($0.20) = $0.60
  const frontierCost = estimatePreflightCostUsd(CLOUD_FRONTIER, 100_000, 10_000);
  assert.equal(frontierCost, 0.6);

  // Fallback to shared/prices.ts when explicit rates are 0 on a known catalog cloud ID
  const catalogFallbackModel = makeModel('anthropic:claude-opus-5-6', {
    provider: 'anthropic',
    local: false,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
  });
  assert.equal(estimatePreflightCostUsd(catalogFallbackModel, 1_000_000, 1_000_000), 24);

  assert.equal(computeCostPerSuccessfulTask(1.5, 3), 0.5);
  assert.equal(computeCostPerSuccessfulTask(0, 10), 0);
  assert.equal(computeCostPerSuccessfulTask(2.5, 0), null);
  assert.equal(computeCostPerSuccessfulTask(2.5, -1), null);
  assert.equal(computeCostPerSuccessfulTask(Number.NaN, 5), null);
});

test('privacy-first policy and localOnlyContext NEVER select or fall back to cloud models', () => {
  const mislabeledCloud = makeModel('openai:gpt-6.3-astra', {
    provider: 'openai',
    local: true, // Even if misflagged local=true, cloud provider must be treated as remote
  });
  const ollamaCloudTag = makeModel('qwen3:cloud', {
    provider: 'ollama',
    local: true, // Ollama :cloud suffix must also be blocked
  });

  const decision = recommendModel({
    prompt: 'Analyze this confidential contract and summarize key risks.',
    models: [CLOUD_FRONTIER, CLOUD_CHEAP, mislabeledCloud, ollamaCloudTag, LOCAL_SMALL, LOCAL_TEXT_ONLY],
    policy: 'privacy-first',
  });

  assert.ok(decision.selected, 'should select a local model');
  assert.equal(decision.selected.local, true);
  assert.equal(decision.selected.provider, 'ollama');
  assert.notEqual(decision.selected.id, 'qwen3:cloud');
  assert.equal(decision.requiresApproval, false);
  assert.equal(decision.preflightCostUsd, 0);
  assert.ok(
    decision.fallbackChain.every((m) => m.local && m.provider === 'ollama' && !m.id.endsWith(':cloud')),
    'fallbackChain must contain zero cloud/remote models',
  );

  // When NO local model fits (e.g. vision required and only cloud models have vision), NEVER silently escalate
  const blockedLocalOnly = recommendModel({
    prompt: 'Inspect this confidential medical scan image.',
    attachments: [{ kind: 'image', name: 'scan.png', mimeType: 'image/png' }],
    models: [CLOUD_FRONTIER, CLOUD_CHEAP, LOCAL_SMALL],
    policy: 'balanced',
    localOnlyContext: true,
  });

  assert.equal(blockedLocalOnly.selected, null);
  assert.deepEqual(blockedLocalOnly.fallbackChain, []);
  assert.equal(blockedLocalOnly.requiresApproval, true);
  assert.ok(blockedLocalOnly.policyViolations.some((v) => v.code === 'PRIVACY_NO_LOCAL_CANDIDATE'));
  assert.ok(blockedLocalOnly.policyViolations.some((v) => v.code === 'PRIVACY_CLOUD_FORBIDDEN'));
  assert.match(blockedLocalOnly.explanation, /approval/i);
});

test('hardware RAM gating filters out local models exceeding availableRamBytes', () => {
  const decision = recommendModel({
    prompt: 'Inspect this screenshot and fix the CSS bug.',
    attachments: [{ kind: 'image', name: 'ui.png', mimeType: 'image/png' }],
    models: [LOCAL_LARGE_VISION, LOCAL_SMALL],
    policy: 'privacy-first',
    availableRamBytes: 16_000_000_000, // 16 GB; LOCAL_LARGE_VISION requires 24 GB
  });

  assert.equal(decision.selected, null);
  assert.equal(decision.requiresApproval, true);
  assert.ok(
    decision.policyViolations.some(
      (v) => v.code === 'HARDWARE_RAM_EXCEEDED' && v.modelId === LOCAL_LARGE_VISION.id,
    ),
  );
  assert.ok(
    decision.policyViolations.some(
      (v) => v.code === 'MISSING_CAPABILITY' && v.modelId === LOCAL_SMALL.id,
    ),
  );

  // When RAM is sufficient (32 GB), LOCAL_LARGE_VISION is selected cleanly
  const fits = recommendModel({
    prompt: 'Inspect this screenshot and fix the CSS bug.',
    attachments: [{ kind: 'image', name: 'ui.png', mimeType: 'image/png' }],
    models: [LOCAL_LARGE_VISION, LOCAL_SMALL],
    policy: 'privacy-first',
    availableRamBytes: 32_000_000_000,
  });

  assert.equal(fits.selected?.id, LOCAL_LARGE_VISION.id);
  assert.equal(fits.requiresApproval, false);
});

test('capability filtering enforces vision, tools (agent mode), audio, and context window', () => {
  const agentRoute = recommendModel({
    prompt: 'Update the failing route handler and run tests.',
    mode: 'agent',
    models: [LOCAL_TEXT_ONLY, LOCAL_SMALL],
    policy: 'fast',
  });

  // LOCAL_TEXT_ONLY is faster (180ms vs 320ms) but lacks tools required by agent mode
  assert.equal(agentRoute.selected?.id, LOCAL_SMALL.id);
  assert.deepEqual(agentRoute.fallbackChain, []);
  assert.ok(
    agentRoute.policyViolations.some(
      (v) => v.code === 'MISSING_CAPABILITY' && v.modelId === LOCAL_TEXT_ONLY.id,
    ),
  );

  const audioRoute = recommendModel({
    prompt: 'Transcribe this voice memo.',
    attachments: [{ kind: 'audio', name: 'memo.wav', mimeType: 'audio/wav' }],
    models: [LOCAL_SMALL, CLOUD_FRONTIER, CLOUD_RESEARCH],
    policy: 'balanced',
  });
  assert.equal(audioRoute.selected?.id, CLOUD_RESEARCH.id);

  // Context window gating
  const hugePromptRoute = recommendModel({
    prompt: 'Summarize this massive codebase.',
    models: [LOCAL_TEXT_ONLY, CLOUD_RESEARCH],
    policy: 'balanced',
    estimatedInputTokens: 50_000,
    estimatedOutputTokens: 2_000,
  });
  assert.equal(hugePromptRoute.selected?.id, CLOUD_RESEARCH.id);
  assert.ok(
    hugePromptRoute.policyViolations.some(
      (v) => v.code === 'CONTEXT_WINDOW_EXCEEDED' && v.modelId === LOCAL_TEXT_ONLY.id,
    ),
  );
});

test('SpendLimits enforce hard per-task, per-project, and global daily caps', () => {
  // 1. Per-task cap: frontier ($0.60) exceeds $0.05 cap; cheap cloud ($0.015) fits
  const perTaskFiltered = recommendModel({
    prompt: 'Design a formally verified distributed consensus architecture.',
    models: [CLOUD_FRONTIER, CLOUD_CHEAP],
    policy: 'deep-reasoning',
    estimatedInputTokens: 100_000,
    estimatedOutputTokens: 10_000,
    spendLimits: { perTaskUsd: 0.05 },
  });
  assert.equal(perTaskFiltered.selected?.id, CLOUD_CHEAP.id);
  assert.equal(perTaskFiltered.requiresApproval, false);
  assert.deepEqual(perTaskFiltered.fallbackChain, []);
  assert.ok(
    perTaskFiltered.policyViolations.some(
      (v) => v.code === 'SPEND_LIMIT_PER_TASK' && v.modelId === CLOUD_FRONTIER.id,
    ),
  );

  // 2. Hard block when ALL models exceed per-task cap
  const perTaskBlocked = recommendModel({
    prompt: 'Deep analysis task.',
    models: [CLOUD_FRONTIER],
    policy: 'deep-reasoning',
    estimatedInputTokens: 100_000,
    estimatedOutputTokens: 10_000,
    spendLimits: { perTaskUsd: 0.05 },
  });
  assert.equal(perTaskBlocked.selected, null);
  assert.equal(perTaskBlocked.requiresApproval, true);
  assert.equal(perTaskBlocked.preflightCostUsd, 0.6);
  assert.ok(perTaskBlocked.policyViolations.some((v) => v.code === 'SPEND_LIMIT_PER_TASK'));

  // 3. Per-project cap blocks cloud model when projected spend breaches limit
  const perProjectBlocked = recommendModel({
    prompt: 'Analyze logs.',
    models: [CLOUD_CHEAP],
    policy: 'balanced',
    estimatedInputTokens: 100_000,
    estimatedOutputTokens: 10_000, // cost = $0.015
    spendLimits: { perProjectUsd: 1.0, currentProjectSpendUsd: 0.99 },
  });
  assert.equal(perProjectBlocked.selected, null);
  assert.equal(perProjectBlocked.requiresApproval, true);
  assert.ok(perProjectBlocked.policyViolations.some((v) => v.code === 'SPEND_LIMIT_PER_PROJECT'));

  // 4. Global daily cap blocks cloud, while $0 local model remains eligible
  const dailyCapPrefersLocal = recommendModel({
    prompt: 'Write a regex for ISO dates.',
    models: [CLOUD_FRONTIER, LOCAL_SMALL],
    policy: 'balanced',
    estimatedInputTokens: 20_000,
    estimatedOutputTokens: 5_000, // fits LOCAL_SMALL 32K window; CLOUD_FRONTIER costs $0.18
    spendLimits: { globalDailyUsd: 5.0, currentDailySpendUsd: 4.9 },
  });
  assert.equal(dailyCapPrefersLocal.selected?.id, LOCAL_SMALL.id);
  assert.equal(dailyCapPrefersLocal.preflightCostUsd, 0);
  assert.equal(dailyCapPrefersLocal.requiresApproval, false);
  assert.ok(
    dailyCapPrefersLocal.policyViolations.some(
      (v) => v.code === 'SPEND_LIMIT_GLOBAL_DAILY' && v.modelId === CLOUD_FRONTIER.id,
    ),
  );
});

test('policies, measured-vs-inferred scoring, fallback chains, and determinism work cleanly', () => {
  const catalog = [CLOUD_FRONTIER, CLOUD_RESEARCH, CLOUD_CHEAP, LOCAL_SMALL, LOCAL_TEXT_ONLY];

  const fastRoute = recommendModel({
    prompt: 'Quick hello',
    models: catalog,
    policy: 'fast',
  });
  assert.equal(fastRoute.selected?.id, LOCAL_TEXT_ONLY.id);
  assert.equal(fastRoute.fallbackChain.length, 3);

  const costAware = recommendModel({
    prompt: 'Explain binary search in TypeScript',
    models: [CLOUD_FRONTIER, CLOUD_CHEAP, LOCAL_SMALL],
    policy: 'cost-aware',
  });
  assert.equal(costAware.selected?.id, LOCAL_SMALL.id);

  const deepReasoning = recommendModel({
    prompt: 'Prove correctness of Raft leader election under network partitions.',
    models: [LOCAL_TEXT_ONLY, CLOUD_CHEAP, CLOUD_FRONTIER],
    policy: 'deep-reasoning',
  });
  assert.equal(deepReasoning.selected?.id, CLOUD_FRONTIER.id);

  // Determinism: reversed catalog produces identical selected & fallback order
  const reversed = recommendModel({
    prompt: 'Prove correctness of Raft leader election under network partitions.',
    models: [CLOUD_FRONTIER, CLOUD_CHEAP, LOCAL_TEXT_ONLY],
    policy: 'deep-reasoning',
  });
  assert.equal(reversed.selected?.id, deepReasoning.selected?.id);
  assert.deepEqual(
    reversed.fallbackChain.map((m) => m.id),
    deepReasoning.fallbackChain.map((m) => m.id),
  );

  // Measured vs inferred metrics: a model with verified high success rate beats an unmeasured twin
  const measuredTwin = makeModel('twin-measured', {
    measured: true,
    measuredLatencyMs: 500,
    measuredSuccessRate: 0.96,
    measuredConfidenceCalibration: 0.94,
    sampleCount: 20,
    capabilities: { text: true, code: true },
  });
  const inferredTwin = makeModel('twin-inferred', {
    measured: false,
    measuredLatencyMs: 500,
    measuredSuccessRate: 0.96,
    measuredConfidenceCalibration: 0.94,
    capabilities: { text: true, code: true },
  });
  const measuredVsInferred = recommendModel({
    prompt: 'Write a TypeScript helper function.',
    models: [inferredTwin, measuredTwin],
    policy: 'coding',
  });
  assert.equal(measuredVsInferred.selected?.id, 'twin-measured');
  assert.equal(measuredVsInferred.ranked[0].breakdown.metricsSource, 'measured');
  assert.equal(measuredVsInferred.ranked[1].breakdown.metricsSource, 'inferred');

  // applyMeasuredBenchmarks updates profiles with real observations
  const updated = applyMeasuredBenchmarks([inferredTwin], [
    {
      modelId: 'twin-inferred',
      sampleCount: 5,
      successCount: 5,
      failureCount: 0,
      measuredSuccessRate: 1,
      measuredLatencyMs: 250,
      p95LatencyMs: 300,
      totalInputTokens: 1000,
      totalOutputTokens: 500,
      totalCostUsd: 0,
      costPerSuccessfulTaskUsd: 0,
      measuredConfidenceCalibration: 0.95,
      measured: true,
      lastRecordedAt: Date.now(),
    },
  ]);
  assert.equal(updated[0].measured, true);
  assert.equal(updated[0].measuredLatencyMs, 250);
  assert.equal(updated[0].sampleCount, 5);
});

test('Express routerRoutes serves policies, Zod-validated recommendations, and adaptive benchmarks', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-router-bench-'));
  const benchFile = path.join(tmpDir, 'benchmarks.json');
  const store = createRouterBenchmarkStore(benchFile);
  const routes = createRouterRoutes({ benchmarkStore: store });

  const app = express();
  app.use(express.json());
  app.use(routes);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Default exported routerRoutes is a valid Express Router
    assert.equal(typeof routerRoutes, 'function');

    // 2. GET /api/router/policies
    const policiesRes = await fetch(`${baseUrl}/api/router/policies`);
    assert.equal(policiesRes.status, 200);
    const policiesBody = (await policiesRes.json()) as {
      activeDefault: string;
      policies: Array<{ name: string; allowCloud: boolean }>;
    };
    assert.equal(policiesBody.activeDefault, 'balanced');
    assert.deepEqual(
      policiesBody.policies.map((p) => p.name),
      [...ROUTING_POLICY_NAMES],
    );
    assert.equal(policiesBody.policies.find((p) => p.name === 'privacy-first')?.allowCloud, false);

    // 3. GET /api/router/benchmarks starts empty (no fake data)
    const emptyBenchRes = await fetch(`${baseUrl}/api/router/benchmarks`);
    assert.equal(emptyBenchRes.status, 200);
    const emptyBench = (await emptyBenchRes.json()) as {
      benchmarks: unknown[];
      modelsTracked: number;
      totalSamples: number;
    };
    assert.deepEqual(emptyBench.benchmarks, []);
    assert.equal(emptyBench.modelsTracked, 0);
    assert.equal(emptyBench.totalSamples, 0);

    // 4. POST /api/router/recommend rejects invalid payload with 400
    const badRecommendRes = await fetch(`${baseUrl}/api/router/recommend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: '   ', models: [] }),
    });
    assert.equal(badRecommendRes.status, 400);

    // 5. POST /api/router/benchmarks rejects invalid payload with 400
    const badBenchRes = await fetch(`${baseUrl}/api/router/benchmarks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelId: '', latencyMs: -5, success: true }),
    });
    assert.equal(badBenchRes.status, 400);

    // 6. Record real benchmark outcomes: model-a fails slowly, model-b succeeds quickly
    for (const outcome of [
      { modelId: 'model-a', latencyMs: 4200, success: false, inputTokens: 1000, outputTokens: 500, costUsd: 0.02, confidenceScore: 0.9 },
      { modelId: 'model-a', latencyMs: 3800, success: false, inputTokens: 1000, outputTokens: 500, costUsd: 0.02, confidenceScore: 0.85 },
      { modelId: 'model-b', latencyMs: 350, success: true, inputTokens: 1000, outputTokens: 500, costUsd: 0.005, confidenceScore: 0.92 },
      { modelId: 'model-b', latencyMs: 450, success: true, inputTokens: 1000, outputTokens: 500, costUsd: 0.005, confidenceScore: 0.96 },
    ]) {
      const recRes = await fetch(`${baseUrl}/api/router/benchmarks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(outcome),
      });
      assert.equal(recRes.status, 201);
    }

    // 7. GET /api/router/benchmarks verifies real aggregated telemetry
    const benchRes = await fetch(`${baseUrl}/api/router/benchmarks`);
    assert.equal(benchRes.status, 200);
    const benchBody = (await benchRes.json()) as {
      benchmarks: Array<{
        modelId: string;
        sampleCount: number;
        measuredSuccessRate: number;
        measuredLatencyMs: number;
        costPerSuccessfulTaskUsd: number | null;
        measuredConfidenceCalibration?: number;
      }>;
      modelsTracked: number;
      totalSamples: number;
    };
    assert.equal(benchBody.modelsTracked, 2);
    assert.equal(benchBody.totalSamples, 4);

    const statA = benchBody.benchmarks.find((b) => b.modelId === 'model-a')!;
    const statB = benchBody.benchmarks.find((b) => b.modelId === 'model-b')!;
    assert.equal(statA.measuredSuccessRate, 0);
    assert.equal(statA.measuredLatencyMs, 4000);
    assert.equal(statA.costPerSuccessfulTaskUsd, null);
    assert.equal(statB.measuredSuccessRate, 1);
    assert.equal(statB.measuredLatencyMs, 400);
    assert.equal(statB.costPerSuccessfulTaskUsd, 0.005);
    assert.ok(statB.measuredConfidenceCalibration !== undefined && statB.measuredConfidenceCalibration > 0.9);

    // 8. POST /api/router/recommend adapts dynamically from recorded benchmarks
    const adaptRes = await fetch(`${baseUrl}/api/router/recommend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Refactor this helper function.',
        policy: 'balanced',
        models: [
          makeModel('model-a', { measured: false, measuredLatencyMs: 300, measuredSuccessRate: 0.99, capabilities: { text: true, code: true } }),
          makeModel('model-b', { measured: false, measuredLatencyMs: 900, measuredSuccessRate: 0.7, capabilities: { text: true, code: true } }),
        ],
      }),
    });
    assert.equal(adaptRes.status, 200);
    const adaptBody = (await adaptRes.json()) as {
      selected: ModelCapabilityProfile | null;
      ranked: Array<{ model: ModelCapabilityProfile; breakdown: { metricsSource: string } }>;
      requiresApproval: boolean;
    };
    assert.equal(adaptBody.requiresApproval, false);
    assert.equal(adaptBody.selected?.id, 'model-b');
    assert.equal(adaptBody.selected?.measured, true);
    assert.equal(adaptBody.selected?.measuredLatencyMs, 400);
    assert.equal(adaptBody.ranked[0].breakdown.metricsSource, 'measured');

    // 9. Optional file persistence reloads cleanly on a fresh store instance
    assert.equal(fs.statSync(benchFile).mode & 0o777, 0o600);
    const reloaded = createRouterBenchmarkStore(benchFile);
    assert.equal(reloaded.getTotalSamples(), 4);
    assert.equal(reloaded.getSummary('model-b')?.measuredSuccessRate, 1);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
