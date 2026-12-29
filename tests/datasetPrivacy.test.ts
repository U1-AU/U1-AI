import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import {
  aggregateFederatedUpdates,
  clipVectorL1,
  clipVectorL2,
  computeTokenF1,
  DifferentialPrivacyAccountant,
  FederatedQuorumError,
  generateSyntheticDataset,
  PrivacyBudgetExhaustedError,
  splitAndScoreEvaluation,
  validateDataset,
} from '../server/datasetPrivacy.js';
import { datasetPrivacyRoutes } from '../server/routes/datasetPrivacy.js';

test('generateSyntheticDataset produces deterministic Mulberry32 output with zero PII and SHA-256 checksum', () => {
  const schema = [
    { name: 'id_token', type: 'string' as const },
    { name: 'score', type: 'number' as const, min: 10, max: 50 },
    { name: 'active', type: 'boolean' as const },
    { name: 'tier', type: 'category' as const, options: ['bronze', 'silver', 'gold'] },
    { name: 'created_at', type: 'date' as const },
    { name: 'qa_pair', type: 'qa' as const, options: ['privacy', 'eval'] },
  ];

  const run1 = generateSyntheticDataset({ seed: 1337, count: 25, schema });
  const run2 = generateSyntheticDataset({ seed: 1337, count: 25, schema });
  const runDiff = generateSyntheticDataset({ seed: 7331, count: 25, schema });

  assert.equal(run1.rowCount, 25);
  assert.deepEqual(run1.rows, run2.rows);
  assert.equal(run1.checksum, run2.checksum);
  assert.match(run1.checksum, /^[a-f0-9]{64}$/);
  assert.notEqual(run1.checksum, runDiff.checksum);
  assert.equal(run1.provenance.generator, 'mulberry32-v1');
  assert.equal(run1.provenance.seed, 1337);
  assert.equal(run1.provenance.containsRealPii, false);

  for (const row of run1.rows) {
    assert.equal(typeof row.id_token, 'string');
    assert.equal(typeof row.score, 'number');
    assert.ok((row.score as number) >= 10 && (row.score as number) <= 50);
    assert.equal(typeof row.active, 'boolean');
    assert.ok(['bronze', 'silver', 'gold'].includes(row.tier as string));
    assert.match(row.created_at as string, /^\d{4}-\d{2}-\d{2}$/);
    const qa = row.qa_pair as { topic: string; question: string; answer: string };
    assert.ok(['privacy', 'eval'].includes(qa.topic));
    assert.ok(qa.question.length > 0 && qa.answer.length > 0);
  }

  // Generated dataset must pass PII scan cleanly
  const report = validateDataset(run1.rows, {
    requiredFields: ['id_token', 'score', 'tier'],
    labelField: 'tier',
  });
  assert.equal(report.piiLeakCount, 0);
  assert.equal(report.schemaCompleteness, 1);
  assert.equal(report.valid, true);
});

test('validateDataset detects missing required fields, duplicates, holdout leakage, class imbalance, and PII/secrets', () => {
  const secretKey = ['sk', 'live', 'ABCDEF1234567890abcd'].join('-');
  const rows = [
    { id: '1', text: 'clean record alpha', label: 'majority' },
    { label: 'majority', text: 'clean record alpha', id: '1' }, // exact duplicate with different key order
    { id: '2', text: 'contact alice@example.com or 123-45-6789', label: 'majority' },
    { id: '3', text: `leaked key ${secretKey}`, label: 'majority' },
    { id: '4', text: 'shared with holdout set', label: 'majority' },
    { id: '', text: null, label: 'minority' },
  ];
  const holdoutRows = [{ id: '4', text: 'shared with holdout set', label: 'majority' }];

  const report = validateDataset(rows, {
    requiredFields: ['id', 'text', 'label'],
    labelField: 'label',
    holdoutRows,
  });

  assert.equal(report.valid, false);
  assert.equal(report.rowCount, 6);
  assert.equal(report.uniqueRowCount, 5);
  assert.equal(report.duplicateCount, 1);
  assert.equal(report.leakageCount, 1);
  assert.deepEqual(report.leakedRowIndices, [4]);

  // Missing required fields: row 5 has empty id and null text -> 2 missing out of 18 required cells
  assert.equal(report.missingRequiredCounts.id, 1);
  assert.equal(report.missingRequiredCounts.text, 1);
  assert.equal(report.missingRequiredCounts.label, 0);
  assert.ok(Math.abs(report.schemaCompleteness - 16 / 18) < 1e-5);
  assert.ok(Math.abs(report.nullEmptyRateByColumn.text - 1 / 6) < 1e-5);

  // Class balance: 5 majority vs 1 minority -> ratio 0.2 < 0.25 => imbalanced
  assert.ok(report.classBalance !== null);
  assert.equal(report.classBalance.counts.majority, 5);
  assert.equal(report.classBalance.counts.minority, 1);
  assert.equal(report.classBalance.minorityToMajorityRatio, 0.2);
  assert.equal(report.classBalance.imbalanced, true);

  // PII / secret findings: email, ssn, api_key
  assert.equal(report.piiLeakCount, 3);
  assert.equal(report.piiByKind.email, 1);
  assert.equal(report.piiByKind.ssn, 1);
  assert.equal(report.piiByKind.api_key, 1);
  // Ensure raw secrets are redacted in findings
  for (const finding of report.piiFindings) {
    assert.ok(!finding.redactedMatch.includes(secretKey));
    assert.ok(!finding.redactedMatch.includes('123-45-6789'));
  }
});

test('splitAndScoreEvaluation performs deterministic stratified split and computes exact match, token F1, and latencies', () => {
  const items = Array.from({ length: 20 }, (_, i) => {
    const label = i < 10 ? 'positive' : 'negative';
    const expected = i % 2 === 0 ? 'the quick brown fox' : 'alpha beta gamma';
    const predicted =
      i < 10
        ? expected // 10 exact matches
        : i % 2 === 0
          ? 'the quick fox' // partial overlap: 3 common out of 4 expected, 3 predicted => F1 = 2*(1)*(0.75)/(1.75) = 6/7
          : 'completely unrelated'; // F1 = 0
    return {
      id: `item-${i + 1}`,
      input: `prompt-${i + 1}`,
      expected,
      predicted,
      label,
      latencyMs: (i + 1) * 10, // 10, 20, ..., 200
    };
  });

  const res1 = splitAndScoreEvaluation({
    items,
    seed: 99,
    ratios: { train: 0.6, val: 0.2, test: 0.2 },
  });
  const res2 = splitAndScoreEvaluation({
    items,
    seed: 99,
    ratios: { train: 0.6, val: 0.2, test: 0.2 },
  });

  assert.equal(res1.checksum, res2.checksum);
  assert.match(res1.checksum, /^[a-f0-9]{64}$/);
  assert.deepEqual(
    res1.splits.train.map((x) => x.id),
    res2.splits.train.map((x) => x.id),
  );

  // Stratification: each class of 10 splits cleanly into 6 / 2 / 2
  assert.deepEqual(res1.stratification.positive, { total: 10, train: 6, val: 2, test: 2 });
  assert.deepEqual(res1.stratification.negative, { total: 10, train: 6, val: 2, test: 2 });
  assert.equal(res1.counts.train, 12);
  assert.equal(res1.counts.val, 4);
  assert.equal(res1.counts.test, 4);

  // Disjoint splits
  const allIds = new Set([
    ...res1.splits.train.map((x) => x.id),
    ...res1.splits.val.map((x) => x.id),
    ...res1.splits.test.map((x) => x.id),
  ]);
  assert.equal(allIds.size, 20);

  // Rubric scoring
  assert.equal(res1.exactMatchRate, 0.5); // 10 of 20 exact matches
  const partialF1 = computeTokenF1('the quick brown fox', 'the quick fox');
  assert.ok(Math.abs(partialF1 - 6 / 7) < 1e-6);
  const expectedAvgF1 = (10 * 1 + 5 * (6 / 7) + 5 * 0) / 20;
  assert.ok(Math.abs(res1.tokenF1Avg - expectedAvgF1) < 1e-4);

  // Latencies: 10..200 -> p50 = (100+110)/2 = 105, p95 = 190
  assert.equal(res1.p50LatencyMs, 105);
  assert.equal(res1.p95LatencyMs, 190);
});

test('DifferentialPrivacyAccountant executes Laplace/Gaussian queries, clips values, and fails closed on budget exhaustion', () => {
  // Vector clipping helpers
  const l1 = clipVectorL1([3, -3, 4], 5);
  assert.equal(l1.wasClipped, true);
  assert.equal(l1.originalNorm, 10);
  assert.equal(l1.clippedNorm, 5);

  const l2 = clipVectorL2([3, 4], 2.5);
  assert.equal(l2.wasClipped, true);
  assert.equal(l2.originalNorm, 5);
  assert.equal(l2.clippedNorm, 2.5);
  assert.ok(Math.abs(l2.clipped[0] - 1.5) < 1e-6);
  assert.ok(Math.abs(l2.clipped[1] - 2.0) < 1e-6);

  const dp = new DifferentialPrivacyAccountant(1.0, 1e-4, { seed: 2026 });

  const countRes = dp.noisyCount([1, 2, 3, 4, 5], { epsilon: 0.4 });
  assert.equal(countRes.mechanism, 'laplace');
  assert.equal(countRes.sensitivity, 1);
  assert.equal(countRes.scale, 2.5);
  assert.equal(countRes.budget.spentEpsilon, 0.4);
  assert.equal(countRes.budget.remainingEpsilon, 0.6);

  const meanRes = dp.noisyMean([-50, 10, 20, 30, 500], {
    epsilon: 0.3,
    delta: 5e-5,
    lower: 0,
    upper: 100,
  });
  assert.equal(meanRes.mechanism, 'gaussian');
  assert.equal(meanRes.clippedCount, 2); // -50 and 500 clipped
  assert.equal(meanRes.sensitivity, 20); // (100 - 0) / 5
  assert.equal(meanRes.budget.spentEpsilon, 0.7);
  assert.equal(meanRes.budget.spentDelta, 5e-5);

  const histRes = dp.noisyHistogram(['a', 'a', 'b', 'c'], {
    epsilon: 0.3,
    bins: ['a', 'b', 'c'],
  });
  assert.equal(histRes.mechanism, 'laplace');
  assert.equal(histRes.bins.length, 3);
  assert.equal(histRes.budget.spentEpsilon, 1.0);
  assert.equal(histRes.budget.exhausted, true);

  // Fail-closed: any further positive epsilon query must throw PrivacyBudgetExhaustedError
  assert.throws(
    () => dp.noisyCount([1, 2], { epsilon: 0.01 }),
    (err: unknown) => {
      assert.ok(err instanceof PrivacyBudgetExhaustedError);
      assert.equal(err.remainingEpsilon, 0);
      return true;
    },
  );

  // Budget state remains intact after rejected query
  assert.equal(dp.budgetStatus().queryCount, 3);
  assert.equal(dp.budgetStatus().spentEpsilon, 1.0);

  // Delta exhaustion also fails closed without mutating budget
  dp.reset(2.0, 1e-5, 123);
  assert.throws(
    () => dp.noisyCount([1, 2, 3], { epsilon: 0.5, delta: 2e-5 }),
    PrivacyBudgetExhaustedError,
  );
  assert.equal(dp.budgetStatus().spentEpsilon, 0);
  assert.equal(dp.budgetStatus().spentDelta, 0);
});

test('aggregateFederatedUpdates enforces quorum, clips per-client L2 norms, and applies deterministic Gaussian DP noise', () => {
  // Quorum enforcement
  assert.throws(
    () =>
      aggregateFederatedUpdates({
        updates: [{ clientId: 'c1', numSamples: 10, weights: [1, 2] }],
        minClients: 3,
      }),
    (err: unknown) => {
      assert.ok(err instanceof FederatedQuorumError);
      assert.equal(err.receivedClients, 1);
      assert.equal(err.minClients, 3);
      return true;
    },
  );

  // Duplicate clientId rejected
  assert.throws(
    () =>
      aggregateFederatedUpdates({
        updates: [
          { clientId: 'c1', numSamples: 10, weights: [1, 2] },
          { clientId: 'c1', numSamples: 10, weights: [3, 4] },
        ],
        minClients: 2,
      }),
    /Duplicate clientId/,
  );

  // Weighted FedAvg with L2 clipping:
  // c1: weights [3, 4] (norm 5), clipped to maxL2Norm=2.5 -> [1.5, 2.0], numSamples=100 (share 0.25)
  // c2: weights [1, 0] (norm 1 <= 2.5), unclipped -> [1.0, 0.0], numSamples=300 (share 0.75)
  // Expected aggregate: [1.5*0.25 + 1.0*0.75, 2.0*0.25 + 0.0*0.75] = [1.125, 0.5]
  const res = aggregateFederatedUpdates({
    updates: [
      { clientId: 'client-b', numSamples: 300, weights: [1, 0] },
      { clientId: 'client-a', numSamples: 100, weights: [3, 4] },
    ],
    minClients: 2,
    maxL2Norm: 2.5,
  });

  assert.deepEqual(res.aggregatedWeights, [1.125, 0.5]);
  assert.equal(res.totalSamples, 400);
  assert.equal(res.normAudit.clippedClientCount, 1);
  assert.equal(res.normAudit.maxOriginalL2Norm, 5);
  assert.equal(res.normAudit.clients[0].clientId, 'client-a');
  assert.equal(res.normAudit.clients[0].wasClipped, true);
  assert.equal(res.normAudit.clients[1].clientId, 'client-b');
  assert.equal(res.normAudit.clients[1].wasClipped, false);

  // Seeded Gaussian noise determinism
  const noisy1 = aggregateFederatedUpdates({
    updates: [
      { clientId: 'c1', numSamples: 50, weights: [1, 2, 3] },
      { clientId: 'c2', numSamples: 50, weights: [3, 2, 1] },
    ],
    noiseSigma: 0.25,
    seed: 555,
  });
  const noisy2 = aggregateFederatedUpdates({
    updates: [
      { clientId: 'c2', numSamples: 50, weights: [3, 2, 1] },
      { clientId: 'c1', numSamples: 50, weights: [1, 2, 3] },
    ],
    noiseSigma: 0.25,
    seed: 555,
  });
  assert.equal(noisy1.noiseApplied, true);
  assert.deepEqual(noisy1.aggregatedWeights, noisy2.aggregatedWeights);
  assert.equal(noisy1.checksum, noisy2.checksum);
  assert.notDeepEqual(noisy1.aggregatedWeights, [2, 2, 2]);
});

test('datasetPrivacyRoutes serves all HTTP endpoints with Zod validation and budget enforcement', async (t) => {
  const app = express();
  app.use(express.json());
  app.use(datasetPrivacyRoutes());
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  // 1. Synthetic dataset endpoint
  const synRes = await fetch(`${base}/api/data-privacy/synthetic`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      seed: 42,
      count: 5,
      schema: [
        { name: 'code', type: 'string' },
        { name: 'label', type: 'category', options: ['a', 'b'] },
      ],
    }),
  });
  assert.equal(synRes.status, 200);
  const synJson = (await synRes.json()) as { rowCount: number; rows: Array<Record<string, unknown>>; checksum: string };
  assert.equal(synJson.rowCount, 5);
  assert.match(synJson.checksum, /^[a-f0-9]{64}$/);

  // 2. Validate dataset endpoint
  const valRes = await fetch(`${base}/api/data-privacy/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rows: synJson.rows,
      requiredFields: ['code', 'label'],
      labelField: 'label',
    }),
  });
  assert.equal(valRes.status, 200);
  const valJson = (await valRes.json()) as { valid: boolean; piiLeakCount: number };
  assert.equal(valJson.valid, true);
  assert.equal(valJson.piiLeakCount, 0);

  // 3. Eval score endpoint
  const evalRes = await fetch(`${base}/api/data-privacy/eval/score`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      seed: 7,
      items: [
        { id: 'e1', input: 'q1', expected: 'yes', predicted: 'yes', label: 'pos', latencyMs: 12 },
        { id: 'e2', input: 'q2', expected: 'no', predicted: 'no', label: 'neg', latencyMs: 24 },
      ],
    }),
  });
  assert.equal(evalRes.status, 200);
  const evalJson = (await evalRes.json()) as { exactMatchRate: number; tokenF1Avg: number; p50LatencyMs: number };
  assert.equal(evalJson.exactMatchRate, 1);
  assert.equal(evalJson.tokenF1Avg, 1);
  assert.equal(evalJson.p50LatencyMs, 18);

  // 4. DP status, query, exhaustion (429), and reset
  const statusRes = await fetch(`${base}/api/data-privacy/dp/status`);
  assert.equal(statusRes.status, 200);
  const statusJson = (await statusRes.json()) as { maxEpsilon: number; spentEpsilon: number };
  assert.equal(statusJson.maxEpsilon, 1);
  assert.equal(statusJson.spentEpsilon, 0);

  const dpQueryRes = await fetch(`${base}/api/data-privacy/dp/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'mean',
      values: [10, 20, 30, 40],
      epsilon: 0.8,
      lower: 0,
      upper: 100,
      seed: 11,
    }),
  });
  assert.equal(dpQueryRes.status, 200);
  const dpQueryJson = (await dpQueryRes.json()) as { kind: string; budget: { spentEpsilon: number } };
  assert.equal(dpQueryJson.kind, 'mean');
  assert.equal(dpQueryJson.budget.spentEpsilon, 0.8);

  // Exceed remaining budget (0.2 left, request 0.5) -> 429
  const dpBlockedRes = await fetch(`${base}/api/data-privacy/dp/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'count',
      values: [1, 2, 3],
      epsilon: 0.5,
    }),
  });
  assert.equal(dpBlockedRes.status, 429);
  const dpBlockedJson = (await dpBlockedRes.json()) as { code: string };
  assert.equal(dpBlockedJson.code, 'PRIVACY_BUDGET_EXHAUSTED');

  // Reset DP budget
  const dpResetRes = await fetch(`${base}/api/data-privacy/dp/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ maxEpsilon: 3.0, maxDelta: 1e-4 }),
  });
  assert.equal(dpResetRes.status, 200);
  const dpResetJson = (await dpResetRes.json()) as { maxEpsilon: number; spentEpsilon: number };
  assert.equal(dpResetJson.maxEpsilon, 3.0);
  assert.equal(dpResetJson.spentEpsilon, 0);

  // Histogram query after reset
  const dpHistRes = await fetch(`${base}/api/data-privacy/dp/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'histogram',
      values: ['x', 'y', 'x'],
      bins: ['x', 'y'],
      epsilon: 0.5,
      seed: 12,
    }),
  });
  assert.equal(dpHistRes.status, 200);
  const dpHistJson = (await dpHistRes.json()) as { kind: string; bins: Array<{ bin: string; noisyCount: number }> };
  assert.equal(dpHistJson.kind, 'histogram');
  assert.equal(dpHistJson.bins.length, 2);

  // 5. Federated aggregate endpoint (valid & quorum failure)
  const fedRes = await fetch(`${base}/api/data-privacy/federated/aggregate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      updates: [
        { clientId: 'edge-1', numSamples: 10, weights: [2, 4] },
        { clientId: 'edge-2', numSamples: 30, weights: [6, 8] },
      ],
      minClients: 2,
    }),
  });
  assert.equal(fedRes.status, 200);
  const fedJson = (await fedRes.json()) as { aggregatedWeights: number[] };
  assert.deepEqual(fedJson.aggregatedWeights, [5, 7]);

  const fedFailRes = await fetch(`${base}/api/data-privacy/federated/aggregate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      updates: [{ clientId: 'edge-1', numSamples: 10, weights: [2, 4] }],
      minClients: 3,
    }),
  });
  assert.equal(fedFailRes.status, 400);
  const fedFailJson = (await fedFailRes.json()) as { code: string };
  assert.equal(fedFailJson.code, 'FEDERATED_QUORUM_NOT_MET');

  // Invalid Zod payload returns 400
  const badRes = await fetch(`${base}/api/data-privacy/synthetic`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seed: 'not-a-number', count: -1, schema: [] }),
  });
  assert.equal(badRes.status, 400);
});
