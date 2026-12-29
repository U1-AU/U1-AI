import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { z } from 'zod';
import { ContextCache, optimizePromptForModel } from '../server/contextCache.js';
import {
  computeDynamicScalingPlan,
  recommendQuantization,
  verifyModelArtifact,
} from '../server/modelVerification.js';
import { createIntelligenceRoutes, intelligenceRoutes } from '../server/routes/intelligence.js';
import {
  decomposeTask,
  enforceStructuredOutput,
  extractJsonCandidate,
  verifyGroundedClaims,
  type GroundingSource,
} from '../server/structuredOutput.js';

const GIB = 1024 ** 3;

async function startTestServer(router: express.Router): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const app = express();
  app.use(express.json());
  app.use(router);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

// ---------------------------------------------------------------------------
// modelVerification.ts tests
// ---------------------------------------------------------------------------

test('verifyModelArtifact verifies matching, mismatching, missing, non-file, and malformed hashes', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-intel-verify-'));
  try {
    const filePath = path.join(tmpDir, 'model.gguf');
    const payload = Buffer.from('deterministic-model-artifact-bytes-v1');
    fs.writeFileSync(filePath, payload);
    const actualHash = crypto.createHash('sha256').update(payload).digest('hex');

    // Exact match (uppercase input should normalize cleanly).
    const okResult = await verifyModelArtifact(filePath, actualHash.toUpperCase());
    assert.equal(okResult.ok, true);
    assert.equal(okResult.actualSha256, actualHash);
    assert.equal(okResult.expectedSha256, actualHash);
    assert.equal(okResult.sizeBytes, payload.length);
    assert.equal(okResult.error, undefined);

    // Mismatch.
    const wrongHash = '0'.repeat(64);
    const mismatchResult = await verifyModelArtifact(filePath, wrongHash);
    assert.equal(mismatchResult.ok, false);
    assert.equal(mismatchResult.actualSha256, actualHash);
    assert.equal(mismatchResult.expectedSha256, wrongHash);
    assert.equal(mismatchResult.sizeBytes, payload.length);
    assert.match(mismatchResult.error ?? '', /mismatch/i);

    // Missing file (must not throw).
    const missingResult = await verifyModelArtifact(path.join(tmpDir, 'absent.gguf'), actualHash);
    assert.equal(missingResult.ok, false);
    assert.equal(missingResult.sizeBytes, 0);
    assert.match(missingResult.error ?? '', /not found/i);

    // Directory path (must not throw).
    const dirResult = await verifyModelArtifact(tmpDir, actualHash);
    assert.equal(dirResult.ok, false);
    assert.match(dirResult.error ?? '', /not a regular file/i);

    // Malformed hex hashes (too short and non-hex characters).
    const shortResult = await verifyModelArtifact(filePath, 'abcd1234');
    assert.equal(shortResult.ok, false);
    assert.match(shortResult.error ?? '', /malformed/i);

    const nonHexResult = await verifyModelArtifact(filePath, 'z'.repeat(64));
    assert.equal(nonHexResult.ok, false);
    assert.match(nonHexResult.error ?? '', /malformed/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('recommendQuantization selects FP16, Q8_0, Q5_K_M, Q4_K_M, and too_large for 7B model', () => {
  const fp16 = recommendQuantization(24 * GIB, 7);
  assert.equal(fp16.quantization, 'FP16');
  assert.equal(fp16.fits, true);
  assert.ok(fp16.headroomRatio > 0.1);
  assert.ok(fp16.estimatedBytes < fp16.availableRamBytes);

  const q8 = recommendQuantization(16 * GIB, 7);
  assert.equal(q8.quantization, 'Q8_0');
  assert.equal(q8.fits, true);
  assert.ok(q8.headroomRatio > 0.1);

  const q5 = recommendQuantization(8 * GIB, 7);
  assert.equal(q5.quantization, 'Q5_K_M');
  assert.equal(q5.fits, true);
  assert.ok(q5.headroomRatio > 0.1);

  const q4 = recommendQuantization(6 * GIB, 7);
  assert.equal(q4.quantization, 'Q4_K_M');
  assert.equal(q4.fits, true);
  assert.ok(q4.headroomRatio > 0.1);

  const tooLarge = recommendQuantization(4 * GIB, 7);
  assert.equal(tooLarge.quantization, 'too_large');
  assert.equal(tooLarge.fits, false);
  assert.ok(tooLarge.headroomRatio < 0);
  assert.match(tooLarge.explanation, /Q4_K_M/);

  const invalid = recommendQuantization(0, 7);
  assert.equal(invalid.quantization, 'too_large');
  assert.equal(invalid.fits, false);
});

test('computeDynamicScalingPlan adapts effort, context, maxTokens, and speculative draft toggle', () => {
  const deepPlan = computeDynamicScalingPlan('critical', 64 * GIB, 20_000);
  assert.equal(deepPlan.reasoningEffort, 'high');
  assert.equal(deepPlan.contextBudgetTokens, 65536);
  assert.equal(deepPlan.maxTokens, 8192);
  assert.equal(deepPlan.latencyTier, 'deep');
  assert.equal(deepPlan.speculativeDraft.enabled, false);

  const balancedSpec = computeDynamicScalingPlan('high', 32 * GIB, 8_000);
  assert.equal(balancedSpec.reasoningEffort, 'medium');
  assert.equal(balancedSpec.speculativeDraft.enabled, true);
  assert.ok(balancedSpec.speculativeDraft.draftScaleRatio > 0);

  const constrained = computeDynamicScalingPlan('critical', 6 * GIB, 900);
  assert.equal(constrained.reasoningEffort, 'minimal');
  assert.ok(constrained.contextBudgetTokens <= 4096);
  assert.ok(constrained.maxTokens <= 512);
  assert.equal(constrained.latencyTier, 'fast');
  assert.equal(constrained.speculativeDraft.enabled, false);
});

// ---------------------------------------------------------------------------
// contextCache.ts tests
// ---------------------------------------------------------------------------

test('ContextCache tracks hits, misses, token savings, LRU eviction, and TTL expiry', () => {
  let clock = 1_000;
  const cache = new ContextCache<string>({
    maxEntries: 2,
    defaultTtlMs: 5_000,
    now: () => clock,
  });

  // Initial miss.
  assert.equal(cache.get('project:alpha', 'k1'), undefined);
  assert.equal(cache.has('project:alpha', 'k1'), false);

  // Set two entries and hit k1 to make k2 the LRU entry.
  cache.set('project:alpha', 'k1', 'value-one', { estimatedTokens: 120 });
  cache.set('project:alpha', 'k2', 'value-two', { estimatedTokens: 80 });
  assert.equal(cache.get('project:alpha', 'k1'), 'value-one');
  assert.equal(cache.get('project:alpha', 'k1'), 'value-one');

  // Inserting k3 must evict k2 (least recently used), keeping k1 and k3.
  cache.set('project:alpha', 'k3', 'value-three', { estimatedTokens: 50, ttlMs: 2_000 });
  assert.equal(cache.has('project:alpha', 'k1'), true);
  assert.equal(cache.has('project:alpha', 'k2'), false);
  assert.equal(cache.has('project:alpha', 'k3'), true);

  // Advance clock past k3's shorter TTL (2_000ms) while k1 (5_000ms) remains alive.
  clock += 2_500;
  assert.equal(cache.get('project:alpha', 'k3'), undefined);
  assert.equal(cache.get('project:alpha', 'k1'), 'value-one');

  const stats = cache.stats('project:alpha');
  assert.equal(stats.scope, 'project:alpha');
  assert.equal(stats.size, 1);
  assert.equal(stats.hits, 3);
  assert.equal(stats.misses, 2);
  assert.equal(stats.evictions, 1);
  assert.equal(stats.expirations, 1);
  assert.equal(stats.estimatedTokensSaved, 360);
  assert.equal(stats.hitRate, 0.6);

  // Delete removes key cleanly.
  assert.equal(cache.delete('project:alpha', 'k1'), true);
  assert.equal(cache.delete('project:alpha', 'k1'), false);
});

test('ContextCache enforces strict Project A vs Project B isolation with zero eviction leaks', () => {
  const cache = new ContextCache<{ secret: string }>({ maxEntries: 2, defaultTtlMs: 60_000 });

  cache.set('project:alpha', 'shared-prefix', { secret: 'alpha-only' }, { estimatedTokens: 200 });
  cache.set('project:beta', 'shared-prefix', { secret: 'beta-only' }, { estimatedTokens: 300 });
  cache.set('global', 'shared-prefix', { secret: 'global-only' }, { estimatedTokens: 100 });

  // Reading same key from each scope returns strictly that scope's payload.
  assert.deepEqual(cache.get('project:alpha', 'shared-prefix'), { secret: 'alpha-only' });
  assert.deepEqual(cache.get('project:beta', 'shared-prefix'), { secret: 'beta-only' });
  assert.deepEqual(cache.get('global', 'shared-prefix'), { secret: 'global-only' });

  // Mutating returned object does not corrupt cached entry.
  const leaked = cache.get('project:alpha', 'shared-prefix')!;
  leaked.secret = 'mutated';
  assert.deepEqual(cache.get('project:alpha', 'shared-prefix'), { secret: 'alpha-only' });

  // Project A saturating and evicting past maxEntries MUST NOT evict Project B entries.
  for (let i = 0; i < 10; i += 1) {
    cache.set('project:alpha', `flood-${i}`, { secret: `a-${i}` });
  }
  const alphaStats = cache.stats('project:alpha');
  const betaStats = cache.stats('project:beta');
  assert.ok(alphaStats.evictions > 0);
  assert.equal(alphaStats.scopes, undefined);
  assert.equal(betaStats.evictions, 0);
  assert.equal(betaStats.size, 1);
  assert.equal(betaStats.scopes, undefined);
  assert.deepEqual(cache.get('project:beta', 'shared-prefix'), { secret: 'beta-only' });

  // Clearing Project A leaves Project B and global untouched.
  cache.clear('project:alpha');
  assert.equal(cache.stats('project:alpha').size, 0);
  assert.equal(cache.has('project:beta', 'shared-prefix'), true);
  assert.equal(cache.has('global', 'shared-prefix'), true);

  // Invalid scopes are rejected.
  assert.throws(() => cache.get('project:' as never, 'k'), /Invalid cache scope/);
  assert.throws(() => cache.set('project:../bad' as never, 'k', { secret: 'x' }), /Invalid cache scope/);
  assert.throws(() => cache.stats('other:ns' as never), /Invalid cache scope/);
});

test('optimizePromptForModel returns family-specific formatting metadata without mutating prompt', () => {
  const original = 'Summarize the Q4 latency report and list 3 bottlenecks.';
  const anthropic = optimizePromptForModel(original, 'anthropic-claude');
  const openai = optimizePromptForModel(original, 'openai-gpt');
  const google = optimizePromptForModel(original, 'gemini');
  const local = optimizePromptForModel(original, 'ollama-qwen');

  assert.equal(anthropic.providerFamily, 'anthropic');
  assert.equal(anthropic.recommendedFormat, 'xml_sections');
  assert.equal(openai.providerFamily, 'openai');
  assert.equal(openai.recommendedFormat, 'markdown_headings');
  assert.equal(google.providerFamily, 'google');
  assert.equal(google.recommendedFormat, 'system_instruction_parts');
  assert.equal(local.providerFamily, 'local');
  assert.equal(local.recommendedFormat, 'compact_plain');

  for (const meta of [anthropic, openai, google, local]) {
    assert.equal(meta.originalPrompt, original);
    assert.equal(meta.intentPreserved, true);
    assert.ok(meta.structuralNotes.length > 0);
    assert.ok(meta.estimatedTokens > 0);
  }
});

// ---------------------------------------------------------------------------
// structuredOutput.ts tests
// ---------------------------------------------------------------------------

test('extractJsonCandidate and enforceStructuredOutput handle raw, fenced, prose-wrapped, invalid, and schema-mismatched output', () => {
  const userSchema = z.object({
    name: z.string().min(2),
    age: z.number().int().positive(),
    tags: z.array(z.string()),
  });

  // 1. Raw JSON.
  const rawRes = enforceStructuredOutput('{"name":"Ada","age":36,"tags":["math"]}', userSchema);
  assert.equal(rawRes.ok, true);
  if (rawRes.ok) {
    assert.deepEqual(rawRes.data, { name: 'Ada', age: 36, tags: ['math'] });
  }

  // 2. Fenced ```json block (even after a non-JSON bash block).
  const fenced = [
    'First check the logs:',
    '```bash',
    'echo "hello"',
    '```',
    'Here is the structured response:',
    '```json',
    '{"name": "Grace", "age": 42, "tags": ["compilers"]}',
    '```',
  ].join('\n');
  const fencedRes = enforceStructuredOutput(fenced, userSchema);
  assert.equal(fencedRes.ok, true);
  if (fencedRes.ok) {
    assert.equal(fencedRes.data.name, 'Grace');
  }

  // 3. Prose-wrapped JSON with nested braces and braces inside string values.
  const prose =
    'Result follows: {"name":"Alan {T}","age":41,"tags":["logic","ai"]} — hope that helps!';
  assert.equal(
    extractJsonCandidate(prose),
    '{"name":"Alan {T}","age":41,"tags":["logic","ai"]}',
  );
  const proseRes = enforceStructuredOutput(prose, userSchema);
  assert.equal(proseRes.ok, true);
  if (proseRes.ok) {
    assert.equal(proseRes.data.name, 'Alan {T}');
  }

  // 4. Invalid JSON syntax.
  const invalidJson = enforceStructuredOutput('```json\n{"name": "Bad",}\n```', userSchema);
  assert.equal(invalidJson.ok, false);
  if (!invalidJson.ok) {
    assert.ok(invalidJson.rawCandidate);
    assert.match(invalidJson.errors[0], /Invalid JSON syntax/i);
    assert.match(invalidJson.repairPrompt, /syntax/i);
  }

  // 5. Missing JSON entirely.
  const noJson = enforceStructuredOutput('Sorry, I cannot output structured data.', userSchema);
  assert.equal(noJson.ok, false);
  if (!noJson.ok) {
    assert.equal(noJson.rawCandidate, undefined);
    assert.match(noJson.repairPrompt, /valid JSON/i);
  }

  // 6. Zod schema mismatch produces exact field paths and actionable repairPrompt.
  const mismatch = enforceStructuredOutput('{"name":"A","age":"forty","tags":[123]}', userSchema);
  assert.equal(mismatch.ok, false);
  if (!mismatch.ok) {
    const joined = mismatch.errors.join('\n');
    assert.match(joined, /name:/);
    assert.match(joined, /age:/);
    assert.match(joined, /tags\.0:/);
    assert.match(mismatch.repairPrompt, /age:/);
    assert.match(mismatch.repairPrompt, /Zod validation issues/i);
  }
});

test('verifyGroundedClaims distinguishes supported, uncited, unknown citation, stale, and contradicted claims', () => {
  const now = '2026-12-29T00:00:00.000Z';
  const sources: GroundingSource[] = [
    {
      id: 'src-fresh',
      url: 'https://example.com/fresh-report',
      title: '2026 Performance Report',
      excerpt: 'Average API latency dropped to 42 ms after caching.',
      retrievedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 'src-stale',
      url: 'https://example.com/old-report',
      title: '2023 Benchmark Report',
      excerpt: 'Legacy queue throughput reached 1200 req/s.',
      retrievedAt: '2024-01-01T00:00:00.000Z',
    },
    {
      id: 'src-conflict-stance',
      url: 'https://example.com/retraction',
      title: 'Errata Note',
      excerpt: 'Offline sync is enabled by default in release 2.0.',
      retrievedAt: '2026-12-01T00:00:00.000Z',
      stance: 'contradicts',
    },
    {
      id: 'src-conflict-num',
      url: 'https://example.com/metrics',
      title: 'Telemetry Audit',
      excerpt: 'Average API latency measured 85 ms in production.',
      retrievedAt: '2026-12-10T00:00:00.000Z',
    },
    {
      id: 'src-negated',
      url: 'https://example.com/security',
      title: 'Security Advisory',
      excerpt: 'The build passed with 0% error rate during rollout.',
      retrievedAt: '2026-12-15T00:00:00.000Z',
    },
  ];

  const report = verifyGroundedClaims(
    [
      {
        id: 'c1',
        text: 'Average API latency dropped to 42 ms after caching.',
        sourceIds: ['src-fresh'],
      },
      {
        id: 'c2',
        text: 'Memory usage always decreases by half.',
      },
      {
        id: 'c3',
        text: 'Claim citing a non-existent document.',
        sourceIds: ['src-does-not-exist'],
      },
      {
        id: 'c4',
        text: 'Legacy queue throughput reached 1200 req/s.',
        sourceIds: ['src-stale'],
      },
      {
        id: 'c5',
        text: 'Offline sync is enabled by default in release 2.0.',
        sourceIds: ['src-conflict-stance'],
        stance: 'affirm',
      },
      {
        id: 'c6',
        text: 'Average API latency measured 12 ms in production.',
        sourceIds: ['src-conflict-num'],
      },
      {
        id: 'c7',
        text: 'The build did not pass with 0% error rate during rollout.',
        sourceIds: ['src-negated'],
      },
    ],
    sources,
    { maxAgeDays: 365, now },
  );

  const byId = new Map(report.claims.map((c) => [c.id, c]));
  assert.equal(byId.get('c1')?.status, 'supported');
  assert.equal(byId.get('c2')?.status, 'uncited');
  assert.equal(byId.get('c3')?.status, 'uncited');
  assert.deepEqual(byId.get('c3')?.unknownSourceIds, ['src-does-not-exist']);
  assert.deepEqual(byId.get('c3')?.matchedSourceIds, []);
  assert.equal(byId.get('c4')?.status, 'stale');
  assert.deepEqual(byId.get('c4')?.staleSourceIds, ['src-stale']);
  assert.equal(byId.get('c5')?.status, 'contradicted');
  assert.equal(byId.get('c6')?.status, 'contradicted');
  assert.equal(byId.get('c7')?.status, 'contradicted');

  assert.deepEqual(report.summary, {
    total: 7,
    supported: 1,
    uncited: 2,
    stale: 1,
    contradicted: 3,
  });
});

test('decomposeTask creates ordered typed subtasks and flags ambiguous/missing information', () => {
  const plan = decomposeTask(
    'Research caching strategies, then design the cache schema, and implement the LRU store, finally verify isolation tests',
  );
  assert.equal(plan.requiresClarification, false);
  assert.ok(plan.subtasks.length >= 4);
  assert.equal(plan.subtasks[0].category, 'research');
  assert.equal(plan.subtasks[1].category, 'design');
  assert.equal(plan.subtasks[2].category, 'implement');
  assert.equal(plan.subtasks[3].category, 'verify');
  assert.deepEqual(plan.subtasks[0].dependsOn, []);
  assert.deepEqual(plan.subtasks[1].dependsOn, [plan.subtasks[0].id]);
  assert.deepEqual(plan.subtasks[2].dependsOn, [plan.subtasks[1].id]);
  assert.deepEqual(plan.subtasks[3].dependsOn, [plan.subtasks[2].id]);
  assert.ok(plan.subtasks.every((s) => s.verificationHint.length > 0));

  const ambiguous = decomposeTask('Optimize it and deploy soon');
  assert.equal(ambiguous.requiresClarification, true);
  assert.ok(ambiguous.clarifyingQuestions.length >= 2);
  assert.ok(ambiguous.missingInformation.length >= 2);
  assert.equal(ambiguous.subtasks[0].category, 'clarify');
});

// ---------------------------------------------------------------------------
// Express intelligenceRoutes HTTP tests
// ---------------------------------------------------------------------------

test('intelligenceRoutes serves all 5 Zod-validated endpoints accurately', async () => {
  assert.ok(intelligenceRoutes);

  const cache = new ContextCache<string>({ maxEntries: 4, defaultTtlMs: 60_000 });
  cache.set('project:alpha', 'sys', 'alpha-prompt', { estimatedTokens: 150 });
  cache.get('project:alpha', 'sys');
  cache.set('project:beta', 'sys', 'beta-prompt', { estimatedTokens: 200 });

  const server = await startTestServer(createIntelligenceRoutes(cache));
  try {
    // 1. POST /api/intelligence/recommend-quantization
    const qRes = await fetch(`${server.baseUrl}/api/intelligence/recommend-quantization`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        availableRamBytes: 16 * GIB,
        parameterBillions: 7,
        difficulty: 'high',
        latencyBudgetMs: 8000,
      }),
    });
    assert.equal(qRes.status, 200);
    const qBody = (await qRes.json()) as {
      quantization: string;
      fits: boolean;
      scalingPlan?: { reasoningEffort: string; speculativeDraft: { enabled: boolean } };
    };
    assert.equal(qBody.quantization, 'Q8_0');
    assert.equal(qBody.fits, true);
    assert.equal(qBody.scalingPlan?.reasoningEffort, 'medium');
    assert.equal(qBody.scalingPlan?.speculativeDraft.enabled, true);

    const qBad = await fetch(`${server.baseUrl}/api/intelligence/recommend-quantization`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ availableRamBytes: -10, parameterBillions: 7 }),
    });
    assert.equal(qBad.status, 400);

    // 2. GET /api/intelligence/cache/stats (global + isolated scope + invalid scope)
    const statsAllRes = await fetch(`${server.baseUrl}/api/intelligence/cache/stats`);
    assert.equal(statsAllRes.status, 200);
    const statsAll = (await statsAllRes.json()) as {
      scope: string;
      size: number;
      hits: number;
      estimatedTokensSaved: number;
      scopes: Record<string, unknown>;
    };
    assert.equal(statsAll.scope, 'all');
    assert.equal(statsAll.size, 2);
    assert.equal(statsAll.hits, 1);
    assert.equal(statsAll.estimatedTokensSaved, 150);
    assert.ok('project:alpha' in statsAll.scopes);
    assert.ok('project:beta' in statsAll.scopes);

    const statsAlphaRes = await fetch(
      `${server.baseUrl}/api/intelligence/cache/stats?scope=project:alpha`,
    );
    assert.equal(statsAlphaRes.status, 200);
    const statsAlpha = (await statsAlphaRes.json()) as {
      scope: string;
      size: number;
      hits: number;
      scopes?: unknown;
    };
    assert.equal(statsAlpha.scope, 'project:alpha');
    assert.equal(statsAlpha.size, 1);
    assert.equal(statsAlpha.hits, 1);
    assert.equal(statsAlpha.scopes, undefined);

    const statsBad = await fetch(`${server.baseUrl}/api/intelligence/cache/stats?scope=bad:scope`);
    assert.equal(statsBad.status, 400);

    // 3. POST /api/intelligence/validate-output (custom schema + preset + invalid request)
    const valOkRes = await fetch(`${server.baseUrl}/api/intelligence/validate-output`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        rawText: 'Sure!\n```json\n{"title":"Brief","score":9.5,"approved":true}\n```',
        schema: {
          fields: {
            title: 'string',
            score: { type: 'number', min: 0, max: 10 },
            approved: 'boolean',
            note: 'string?',
          },
        },
      }),
    });
    assert.equal(valOkRes.status, 200);
    const valOk = (await valOkRes.json()) as { ok: boolean; data?: { title: string } };
    assert.equal(valOk.ok, true);
    assert.equal(valOk.data?.title, 'Brief');

    const valFailRes = await fetch(`${server.baseUrl}/api/intelligence/validate-output`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        rawText: '{"goal":"","steps":[]}',
        preset: 'task_plan',
      }),
    });
    assert.equal(valFailRes.status, 200);
    const valFail = (await valFailRes.json()) as { ok: boolean; errors: string[]; repairPrompt: string };
    assert.equal(valFail.ok, false);
    assert.ok(valFail.errors.some((e) => e.includes('goal')));
    assert.match(valFail.repairPrompt, /goal/);

    const valBadReq = await fetch(`${server.baseUrl}/api/intelligence/validate-output`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rawText: '{}' }),
    });
    assert.equal(valBadReq.status, 400);

    // 4. POST /api/intelligence/verify-claims
    const vcRes = await fetch(`${server.baseUrl}/api/intelligence/verify-claims`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        claims: [
          { id: 'v1', text: 'CPU usage stayed at 20%.', sourceIds: ['s1'] },
          { id: 'v2', text: 'Unverified assertion.' },
        ],
        sources: [
          {
            id: 's1',
            url: 'https://example.com/telemetry',
            title: 'Telemetry Log',
            excerpt: 'CPU usage stayed at 20% across all workers.',
            retrievedAt: '2026-12-20T00:00:00.000Z',
          },
        ],
        now: '2026-12-29T00:00:00.000Z',
      }),
    });
    assert.equal(vcRes.status, 200);
    const vcBody = (await vcRes.json()) as {
      summary: { total: number; supported: number; uncited: number };
    };
    assert.equal(vcBody.summary.total, 2);
    assert.equal(vcBody.summary.supported, 1);
    assert.equal(vcBody.summary.uncited, 1);

    // 5. POST /api/intelligence/decompose
    const decRes = await fetch(`${server.baseUrl}/api/intelligence/decompose`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'Design API contract, implement handler, and verify tests' }),
    });
    assert.equal(decRes.status, 200);
    const decBody = (await decRes.json()) as {
      subtasks: Array<{ id: string; category: string }>;
      requiresClarification: boolean;
    };
    assert.equal(decBody.subtasks.length, 3);
    assert.equal(decBody.subtasks[0].category, 'design');
    assert.equal(decBody.subtasks[1].category, 'implement');
    assert.equal(decBody.subtasks[2].category, 'verify');

    const decBad = await fetch(`${server.baseUrl}/api/intelligence/decompose`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ goal: '   ' }),
    });
    assert.equal(decBad.status, 400);
  } finally {
    await server.close();
  }
});
