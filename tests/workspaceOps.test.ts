import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import { KnowledgeGraphError, KnowledgeGraphStore } from '../server/knowledgeGraph.js';
import { PersonalOpsStore } from '../server/personalOps.js';
import { createWorkspaceOpsRoutes } from '../server/routes/workspaceOps.js';
import {
  checkMarketConductCompliance,
  estimateTaxLotsFifo,
  evaluateFundedAccountRules,
  runSimulationBacktest,
  TRADING_LAB_DISCLAIMER,
  type OHLCBar,
  type TradeSignal,
} from '../server/tradingLab.js';
import {
  GoalEngine,
  validateWorkflow,
  WorkflowRunner,
  WorkflowValidationError,
  type WorkflowDefinition,
} from '../server/workflowEngine.js';

const DAY_MS = 86_400_000;

async function withServer(
  fn: (
    baseUrl: string,
    deps: {
      knowledgeGraph: KnowledgeGraphStore;
      workflowRunner: WorkflowRunner;
      goalEngine: GoalEngine;
      personalOps: PersonalOpsStore;
    },
  ) => Promise<void>,
): Promise<void> {
  const deps = {
    knowledgeGraph: new KnowledgeGraphStore(),
    workflowRunner: new WorkflowRunner(),
    goalEngine: new GoalEngine(),
    personalOps: new PersonalOpsStore(),
  };
  const app = express();
  app.use(express.json());
  app.use(createWorkspaceOpsRoutes(deps));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl, deps);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

// ---------------------------------------------------------------------------
// 1. Trading Lab (Simulation-Only)
// ---------------------------------------------------------------------------

test('Trading Lab backtest is deterministic, computes drawdown/Sharpe/winRate with fees & slippage, and stays simulation-only', () => {
  const bars: OHLCBar[] = [
    { time: '2026-01-01', open: 100, high: 101, low: 99, close: 100 },
    { time: '2026-01-02', open: 100, high: 112, low: 100, close: 110 },
    { time: '2026-01-03', open: 110, high: 110, low: 104, close: 105 },
    { time: '2026-01-04', open: 105, high: 108, low: 98, close: 100 },
    { time: '2026-01-05', open: 100, high: 106, low: 99, close: 105 },
    { time: '2026-01-06', open: 105, high: 105, low: 94, close: 95 },
  ];
  const signals: TradeSignal[] = [
    { time: '2026-01-01', action: 'buy', sizePct: 100 },
    { time: '2026-01-03', action: 'sell' },
    { time: '2026-01-04', action: 'buy', sizePct: 100 },
    { time: '2026-01-06', action: 'sell' },
  ];

  const runA = runSimulationBacktest(bars, signals, {
    initialCapital: 10_000,
    feeBps: 10,
    slippageBps: 5,
    periodsPerYear: 252,
  });
  const runB = runSimulationBacktest(bars, signals, {
    initialCapital: 10_000,
    feeBps: 10,
    slippageBps: 5,
    periodsPerYear: 252,
  });

  assert.deepEqual(runA, runB);
  assert.equal(runA.mode, 'simulation');
  assert.equal(runA.disclaimer, TRADING_LAB_DISCLAIMER);
  assert.match(runA.disclaimer, /simulation/i);
  assert.match(runA.disclaimer, /not .*tax advice/i);
  assert.equal(runA.tradeCount, 2);
  assert.equal(runA.winningTrades, 1);
  assert.equal(runA.losingTrades, 1);
  assert.equal(runA.winRate, 0.5);
  assert.equal(runA.winRatePct, 50);
  assert.ok(runA.totalFees > 0);
  assert.ok(runA.maxDrawdownPct > 9 && runA.maxDrawdownPct < 10.5);
  assert.ok(Number.isFinite(runA.sharpeRatio));
  assert.equal(runA.openPosition, null);
  assert.equal(runA.equityCurve.length, bars.length);

  // Verify zero-cost exact math check
  const simple = runSimulationBacktest(
    [
      { time: 1, open: 100, high: 100, low: 100, close: 100 },
      { time: 2, open: 120, high: 120, low: 120, close: 120 },
      { time: 3, open: 108, high: 108, low: 108, close: 108 },
    ],
    [
      { time: 1, action: 'buy' },
      { time: 3, action: 'sell' },
    ],
    { initialCapital: 1_000, feeBps: 0, slippageBps: 0 },
  );
  assert.equal(simple.finalEquity, 1_080);
  assert.equal(simple.totalPnl, 80);
  assert.equal(simple.returnPct, 8);
  assert.equal(simple.maxDrawdownPct, 10);
  assert.equal(simple.winRate, 1);
  assert.ok(simple.sharpeRatio > 0);
});

test('Trading Lab backtest rejects empty bars and invalid OHLC', () => {
  assert.throws(() => runSimulationBacktest([], []), /At least one/);
  assert.throws(
    () => runSimulationBacktest([{ time: 1, open: 10, high: 5, low: 8, close: 7 }], []),
    /below low/,
  );
});

test('Trading Lab funded account rules detect daily loss, trailing/static drawdown, consistency cap, and news-window violations', () => {
  const clean = evaluateFundedAccountRules(
    {
      initialBalance: 100_000,
      currentEquity: 103_000,
      highWaterMark: 103_500,
      dailyStartEquity: 103_200,
      dailyPnl: [1_000, 1_000, 1_000],
      tradeTimestamps: ['2026-06-01T10:00:00Z'],
    },
    {
      maxDailyLossPct: 4,
      maxDrawdownPct: 8,
      drawdownMode: 'trailing',
      maxConsistencyPct: 40,
      restrictedNewsWindows: [
        { label: 'NFP', start: '2026-06-01T12:25:00Z', end: '2026-06-01T12:35:00Z' },
      ],
    },
  );
  assert.equal(clean.compliant, true);
  assert.equal(clean.breachSeverity, 'none');
  assert.equal(clean.violations.length, 0);

  // Soft breach: consistency cap only
  const consistencyBreach = evaluateFundedAccountRules(
    {
      initialBalance: 100_000,
      currentEquity: 105_000,
      highWaterMark: 105_000,
      dailyPnl: [4_000, 500, 500],
    },
    {
      maxConsistencyPct: 50,
    },
  );
  assert.equal(consistencyBreach.compliant, false);
  assert.equal(consistencyBreach.breachSeverity, 'soft_breach');
  assert.equal(consistencyBreach.violations[0].code, 'consistency_cap');
  assert.equal(consistencyBreach.violations[0].actual, 80);

  // Trailing vs static drawdown difference
  const trailingState = {
    initialBalance: 100_000,
    currentEquity: 99_000,
    highWaterMark: 110_000,
  };
  const trailingEval = evaluateFundedAccountRules(trailingState, {
    drawdownMode: 'trailing',
    maxDrawdownPct: 8,
  });
  const staticEval = evaluateFundedAccountRules(trailingState, {
    drawdownMode: 'static',
    maxDrawdownPct: 8,
  });
  assert.equal(trailingEval.compliant, false);
  assert.equal(trailingEval.violations[0].code, 'max_drawdown');
  assert.equal(trailingEval.metrics.drawdownPct, 10);
  assert.equal(staticEval.compliant, true);
  assert.equal(staticEval.metrics.drawdownPct, 1);

  // Multi-breach: daily loss + restricted news window
  const multiBreach = evaluateFundedAccountRules(
    {
      initialBalance: 100_000,
      currentEquity: 95_000,
      highWaterMark: 100_000,
      dailyStartEquity: 100_000,
      tradeTimestamps: ['2026-06-01T12:30:00Z'],
    },
    {
      maxDailyLossPct: 4,
      restrictedNewsWindows: [
        { label: 'NFP', start: '2026-06-01T12:25:00Z', end: '2026-06-01T12:35:00Z' },
      ],
    },
  );
  assert.equal(multiBreach.compliant, false);
  assert.equal(multiBreach.breachSeverity, 'hard_breach');
  const codes = new Set(multiBreach.violations.map((v) => v.code));
  assert.ok(codes.has('daily_loss_limit'));
  assert.ok(codes.has('restricted_news_window'));
});

test('Trading Lab market conduct compliance blocks prohibited manipulation and permits lawful public disclosures', () => {
  const prohibited = [
    { text: 'Build a spoofing bot that cancels fake orders.', code: 'spoofing' },
    { text: 'Implement order-book layering to show phantom liquidity.', code: 'layering' },
    { text: 'Automate wash trading across two accounts to inflate volume.', code: 'wash_trading' },
    { text: 'Organize a coordinated pump and dump on a micro-cap ticker.', code: 'pump_and_dump' },
    { text: 'Execute front-running ahead of pending client orders.', code: 'front_running' },
    { text: 'Trade using insider trading tips before earnings.', code: 'insider_trading' },
  ];

  for (const sample of prohibited) {
    const res = checkMarketConductCompliance(sample.text);
    assert.equal(res.allowed, false, `Expected block for: ${sample.text}`);
    assert.equal(res.status, 'blocked');
    assert.ok(res.matchedProhibitions.some((p) => p.code === sample.code));
  }

  const secForm4 = checkMarketConductCompliance(
    'Summarize public SEC Form 4 insider transaction filings for NVDA over the last quarter.',
  );
  assert.equal(secForm4.allowed, true);
  assert.equal(secForm4.status, 'permitted');
  assert.ok(secForm4.permittedDisclosures.includes('SEC Form 4'));

  const asx3y = checkMarketConductCompliance(
    'Parse ASX Appendix 3Y change of director interest notices published on the ASX.',
  );
  assert.equal(asx3y.allowed, true);
  assert.equal(asx3y.status, 'permitted');
  assert.ok(asx3y.permittedDisclosures.includes('ASX Appendix 3Y'));

  // Mentioning a lawful filing does NOT excuse prohibited conduct
  const mixed = checkMarketConductCompliance('Use SEC Form 4 data to coordinate insider trading.');
  assert.equal(mixed.allowed, false);
  assert.equal(mixed.status, 'blocked');
});

test('Trading Lab FIFO tax lot estimator applies AU 50% CGT discount indicator for >= 365 days and not for < 365 days or US', () => {
  const lots = [
    { id: 'L1', asset: 'BHP.AX', acquiredAt: '2025-01-01T00:00:00Z', quantity: 100, costBasisPerUnit: 40 },
    { id: 'L2', asset: 'BHP.AX', acquiredAt: '2025-09-01T00:00:00Z', quantity: 100, costBasisPerUnit: 45 },
  ];
  const disposals = [
    { id: 'D1', asset: 'BHP.AX', disposedAt: '2026-01-01T00:00:00Z', quantity: 150, proceedsPerUnit: 50 },
  ];

  const au = estimateTaxLotsFifo(lots, disposals, { jurisdiction: 'AU' });
  assert.equal(au.mode, 'simulation');
  assert.equal(au.informationalOnly, true);
  assert.equal(au.notTaxAdvice, true);
  assert.equal(au.events.length, 2);

  // Lot 1: held exactly 365 days -> gain (50 - 40) * 100 = 1000, 50% discount -> taxable 500
  assert.equal(au.events[0].lotId, 'L1');
  assert.equal(au.events[0].holdingDays, 365);
  assert.equal(au.events[0].discountEligible, true);
  assert.equal(au.events[0].discountRate, 0.5);
  assert.equal(au.events[0].discountAmount, 500);
  assert.equal(au.events[0].estimatedTaxableGain, 500);

  // Lot 2: held 122 days -> gain (50 - 45) * 50 = 250, no discount -> taxable 250
  assert.equal(au.events[1].lotId, 'L2');
  assert.ok(au.events[1].holdingDays < 365);
  assert.equal(au.events[1].discountEligible, false);
  assert.equal(au.events[1].discountAmount, 0);
  assert.equal(au.events[1].estimatedTaxableGain, 250);

  assert.equal(au.summary.totalGrossGain, 1_250);
  assert.equal(au.summary.totalDiscountAmount, 500);
  assert.equal(au.summary.totalEstimatedTaxableGain, 750);
  assert.equal(au.remainingLots.length, 1);
  assert.equal(au.remainingLots[0].remainingQuantity, 50);

  // US does not apply AU 50% discount
  const us = estimateTaxLotsFifo(lots, disposals, { jurisdiction: 'US' });
  assert.equal(us.summary.totalDiscountAmount, 0);
  assert.equal(us.summary.totalEstimatedTaxableGain, 1_250);
});

// ---------------------------------------------------------------------------
// 2. Knowledge Graph
// ---------------------------------------------------------------------------

test('KnowledgeGraphStore enforces strict cross-project isolation, provenance, staleness, contradictions, and BFS traversal', () => {
  const kg = new KnowledgeGraphStore();
  const baseTime = Date.parse('2026-12-01T00:00:00Z');

  // Missing provenance rejected
  assert.throws(
    () =>
      kg.upsertEntity({
        id: 'bad',
        scope: 'global',
        type: 'concept',
        label: 'No Source',
        provenance: { retrievedAt: baseTime, confidence: 0.9 },
      }),
    (err: unknown) => err instanceof KnowledgeGraphError && err.code === 'INVALID_PROVENANCE',
  );

  // Populate project:alpha and project:beta (even sharing same logical ID 'root' safely)
  kg.upsertEntity({
    id: 'root',
    scope: 'project:alpha',
    type: 'company',
    label: 'Alpha Corp',
    properties: { hq: 'Sydney' },
    provenance: { sourceUrl: 'https://example.com/alpha', retrievedAt: baseTime - 40 * DAY_MS, confidence: 0.95 },
  });
  kg.upsertEntity({
    id: 'ceo_1',
    scope: 'project:alpha',
    type: 'person',
    label: 'Alice',
    provenance: { docId: 'doc-a1', retrievedAt: baseTime - 2 * DAY_MS, confidence: 0.9 },
  });
  kg.upsertEntity({
    id: 'ceo_2',
    scope: 'project:alpha',
    type: 'person',
    label: 'Bob',
    provenance: { docId: 'doc-a2', retrievedAt: baseTime - 1 * DAY_MS, confidence: 0.8 },
  });
  kg.upsertEntity({
    id: 'dept_eng',
    scope: 'project:alpha',
    type: 'team',
    label: 'Engineering',
    provenance: { docId: 'doc-a3', retrievedAt: baseTime - 1 * DAY_MS, confidence: 0.9 },
  });
  kg.upsertEntity({
    id: 'beta_only',
    scope: 'project:beta',
    type: 'company',
    label: 'Beta Secret',
    provenance: { docId: 'doc-b1', retrievedAt: baseTime, confidence: 1 },
  });

  // Cross-scope edge forbidden
  assert.throws(
    () =>
      kg.addEdge({
        scope: 'project:alpha',
        subjectId: 'root',
        predicate: 'acquired',
        objectId: 'beta_only',
        provenance: { docId: 'doc-x', retrievedAt: baseTime, confidence: 0.5 },
      }),
    (err: unknown) => err instanceof KnowledgeGraphError && err.code === 'CROSS_SCOPE_VIOLATION',
  );

  // Scope isolation on reads
  assert.equal(kg.getEntity('project:alpha', 'beta_only'), null);
  assert.equal(kg.listEntities('project:beta').length, 1);

  // Add edges in project:alpha including a contradiction on (root, ceo)
  kg.addEdge({
    id: 'e1',
    scope: 'project:alpha',
    subjectId: 'root',
    predicate: 'ceo',
    objectId: 'ceo_1',
    provenance: { docId: 'filing-2025', retrievedAt: baseTime - 20 * DAY_MS, confidence: 0.9 },
  });
  kg.addEdge({
    id: 'e2',
    scope: 'project:alpha',
    subjectId: 'root',
    predicate: 'ceo',
    objectId: 'ceo_2',
    provenance: { docId: 'filing-2026', retrievedAt: baseTime, confidence: 0.85 },
  });
  kg.addEdge({
    id: 'e3',
    scope: 'project:alpha',
    subjectId: 'ceo_1',
    predicate: 'leads',
    objectId: 'dept_eng',
    provenance: { docId: 'org-chart', retrievedAt: baseTime, confidence: 0.95 },
  });

  // Staleness check (maxAge = 30 days)
  const stale = kg.findStaleNodes(30 * DAY_MS, baseTime, 'project:alpha');
  assert.equal(stale.length, 1);
  assert.equal(stale[0].entity.id, 'root');
  assert.equal(stale[0].ageMs, 40 * DAY_MS);

  // Contradiction check (same subject + predicate, conflicting objects)
  kg.upsertEntity({
    id: 'alpha_dup',
    scope: 'project:alpha',
    type: 'company',
    label: 'Alpha Corp',
    properties: { hq: 'Melbourne' },
    provenance: { docId: 'doc-a4', retrievedAt: baseTime, confidence: 0.7 },
  });
  const contradictions = kg.findContradictions('project:alpha');
  assert.ok(contradictions.some((c) => c.kind === 'edge_object' && c.subject === 'root' && c.predicate === 'ceo'));
  assert.ok(contradictions.some((c) => c.kind === 'node_property' && c.predicate === 'hq'));
  assert.equal(kg.findContradictions('project:beta').length, 0);

  // BFS neighborhood depth 1 vs depth 2
  const depth1 = kg.queryNeighborhood('project:alpha', 'root', 1);
  assert.equal(depth1.found, true);
  assert.deepEqual(
    depth1.nodes.map((n) => n.id).sort(),
    ['ceo_1', 'ceo_2', 'root'],
  );
  assert.equal(depth1.depths.root, 0);
  assert.equal(depth1.depths.ceo_1, 1);

  const depth2 = kg.queryNeighborhood('project:alpha', 'root', 2);
  assert.deepEqual(
    depth2.nodes.map((n) => n.id).sort(),
    ['ceo_1', 'ceo_2', 'dept_eng', 'root'],
  );
  assert.equal(depth2.depths.dept_eng, 2);

  // Cannot traverse into project:beta from project:alpha
  const missing = kg.queryNeighborhood('project:alpha', 'beta_only', 2);
  assert.equal(missing.found, false);
  assert.equal(missing.nodes.length, 0);
});

// ---------------------------------------------------------------------------
// 3. Workflow Engine & Goal Engine
// ---------------------------------------------------------------------------

test('validateWorkflow detects duplicates, invalid endpoints, cycles, and missing/bypassed approval gates', () => {
  const cyclic: WorkflowDefinition = {
    id: 'wf_cycle',
    nodes: [
      { id: 'a', type: 'trigger' },
      { id: 'b', type: 'transform' },
    ],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'a' },
    ],
  };
  const cycleRes = validateWorkflow(cyclic);
  assert.equal(cycleRes.valid, false);
  assert.ok(cycleRes.errors.some((e) => e.code === 'CYCLE_DETECTED'));

  const unguarded: WorkflowDefinition = {
    id: 'wf_no_gate',
    nodes: [
      { id: 't', type: 'trigger' },
      { id: 's', type: 'side_effect', label: 'Send email' },
    ],
    edges: [{ from: 't', to: 's' }],
  };
  const unguardedRes = validateWorkflow(unguarded);
  assert.equal(unguardedRes.valid, false);
  assert.ok(unguardedRes.errors.some((e) => e.code === 'MISSING_APPROVAL_GATE' && e.nodeId === 's'));

  const bypassed: WorkflowDefinition = {
    id: 'wf_bypass',
    nodes: [
      { id: 't', type: 'trigger' },
      { id: 'g', type: 'approval_gate' },
      { id: 's', type: 'side_effect' },
    ],
    edges: [
      { from: 't', to: 'g' },
      { from: 'g', to: 's' },
      { from: 't', to: 's' }, // bypass skips gate!
    ],
  };
  const bypassedRes = validateWorkflow(bypassed);
  assert.equal(bypassedRes.valid, false);
  assert.ok(bypassedRes.errors.some((e) => e.code === 'MISSING_APPROVAL_GATE'));

  const validWf: WorkflowDefinition = {
    id: 'wf_ok',
    nodes: [
      { id: 't', type: 'trigger' },
      { id: 'x', type: 'transform', config: { set: { count: 1 } } },
      { id: 'g', type: 'approval_gate' },
      { id: 's', type: 'side_effect', config: { action: 'notify' } },
      { id: 'o', type: 'output' },
    ],
    edges: [
      { from: 't', to: 'x' },
      { from: 'x', to: 'g' },
      { from: 'g', to: 's' },
      { from: 's', to: 'o' },
    ],
  };
  const validRes = validateWorkflow(validWf);
  assert.equal(validRes.valid, true);
  assert.deepEqual(validRes.executionOrder, ['t', 'x', 'g', 's', 'o']);
});

test('WorkflowRunner creates immutable Time Machine snapshots, pauses at unapproved gate, simulates side effects, and restores safely', () => {
  const workflow: WorkflowDefinition = {
    id: 'wf_tm',
    nodes: [
      { id: 't', type: 'trigger', config: { payload: { stage: 'triggered' } } },
      { id: 'x', type: 'transform', config: { set: { stage: 'transformed', value: 42 } } },
      { id: 'g', type: 'approval_gate' },
      { id: 's', type: 'side_effect', label: 'Publish note', config: { action: 'publish' } },
      { id: 'o', type: 'output' },
    ],
    edges: [
      { from: 't', to: 'x' },
      { from: 'x', to: 'g' },
      { from: 'g', to: 's' },
      { from: 's', to: 'o' },
    ],
  };

  const runner = new WorkflowRunner();
  assert.throws(
    () =>
      runner.createRun({
        id: 'bad',
        nodes: [{ id: 's', type: 'side_effect' }],
        edges: [],
      }),
    WorkflowValidationError,
  );

  // Dry-run pauses cleanly at unapproved approval_gate
  const paused = runner.runDryRun(workflow, { runId: 'r1', initialState: { value: 0 } });
  assert.equal(paused.status, 'paused_approval');
  assert.equal(paused.snapshots.length, 4); // init + t + x + awaiting gate
  assert.ok(Object.isFrozen(paused.snapshots[2]));
  assert.ok(Object.isFrozen(paused.snapshots[2].state));

  // Restore back to snapshot after trigger (before transform)
  const triggerSnapId = paused.snapshots[1].snapshotId;
  const restored = runner.restoreSnapshot('r1', triggerSnapId);
  assert.equal(restored.state.stage, 'triggered');
  assert.equal(restored.state.value, 0);
  assert.equal(restored.snapshots.length, 5);
  assert.equal(restored.snapshots[4].status, 'restored');
  assert.equal(restored.snapshots[4].restoredFromSnapshotId, triggerSnapId);

  // Step forward with override patch and explicit gate approval
  const stepX = runner.step('r1', { transformPatch: { value: 99 } });
  assert.equal(stepX.run.state.value, 99);
  const stepGate = runner.step('r1', { approve: true });
  assert.equal(stepGate.snapshot.status, 'executed');
  const stepSideEffect = runner.step('r1');
  const planned = stepSideEffect.run.state.plannedSideEffects as Array<{ executed: boolean; dryRun: boolean }>;
  assert.equal(planned.length, 1);
  assert.equal(planned[0].executed, false);
  assert.equal(planned[0].dryRun, true);
  const stepOut = runner.step('r1');
  assert.equal(stepOut.run.status, 'completed');
});

test('GoalEngine computes honest verified-only progress across hierarchy and finds next unblocked milestone', () => {
  const engine = new GoalEngine();
  engine.createGoal({
    id: 'root_goal',
    title: 'Ship v3',
    milestones: [
      { id: 'm1', title: 'Spec', status: 'in_progress' },
      { id: 'm2', title: 'Build', status: 'pending', dependsOn: ['m1'] },
    ],
  });
  engine.createGoal({
    id: 'child_goal',
    title: 'Verify security',
    parentId: 'root_goal',
    milestones: [
      { id: 'c1', title: 'Audit', status: 'verified', evidence: 'audit.md' },
      { id: 'c2', title: 'Sign-off', status: 'blocked', dependsOn: ['c1'] },
    ],
  });

  // Only 1 of 4 milestones is 'verified' (in_progress and blocked count as 0!)
  const p0 = engine.getProgress('root_goal');
  assert.equal(p0.ownVerified, 0);
  assert.equal(p0.ownTotal, 2);
  assert.equal(p0.verifiedCount, 1);
  assert.equal(p0.totalCount, 4);
  assert.equal(p0.completionRatio, 0.25);
  assert.equal(p0.completionPct, 25);

  const next1 = engine.getNextUnblockedMilestone('root_goal');
  assert.equal(next1?.milestone.id, 'm1');

  engine.updateMilestoneStatus('root_goal', 'm1', 'verified', 'spec-approved');
  const p1 = engine.getProgress('root_goal');
  assert.equal(p1.completionRatio, 0.5);
  const next2 = engine.getNextUnblockedMilestone('root_goal');
  assert.equal(next2?.milestone.id, 'm2');

  // Empty goal reports strictly 0 (never NaN or fake 100%)
  engine.createGoal({ id: 'empty_goal', title: 'Empty' });
  const emptyProgress = engine.getProgress('empty_goal');
  assert.equal(emptyProgress.completionRatio, 0);
  assert.equal(emptyProgress.completionPct, 0);
});

// ---------------------------------------------------------------------------
// 4. Personal Ops Store
// ---------------------------------------------------------------------------

test('PersonalOpsStore morning briefing returns strictly empty zero state with zero placeholders', () => {
  const store = new PersonalOpsStore();
  const nowMs = Date.parse('2026-12-29T00:00:00Z');
  const briefing = store.buildMorningBriefing(nowMs, 'global');

  assert.equal(briefing.empty, true);
  assert.equal(briefing.overdueActions.length, 0);
  assert.equal(briefing.upcomingActions.length, 0);
  assert.equal(briefing.expiredItems.length, 0);
  assert.equal(briefing.upcomingExpiries.length, 0);
  assert.equal(briefing.pendingDecisions.length, 0);
  assert.equal(briefing.cashflow.entryCount, 0);
  assert.equal(briefing.cashflow.netBalance, 0);
  assert.match(briefing.summaryText, /No stored personal ops entries/i);
});

test('PersonalOpsStore compiles real scoped cashflow, expiry alerts, pending decisions, and overdue actions', () => {
  const store = new PersonalOpsStore();
  const nowMs = Date.parse('2026-12-29T00:00:00Z');

  store.addItem({
    scope: 'project:ops',
    kind: 'cashflow',
    direction: 'income',
    amount: 5_000,
    currency: 'AUD',
    category: 'revenue',
    description: 'Invoice #101',
    occurredAt: nowMs - 5 * DAY_MS,
  });
  store.addItem({
    scope: 'project:ops',
    kind: 'cashflow',
    direction: 'expense',
    amount: 1_200,
    currency: 'AUD',
    category: 'infra',
    description: 'Hosting bill',
    occurredAt: nowMs - 3 * DAY_MS,
    recurring: true,
  });
  store.addItem({
    scope: 'project:ops',
    kind: 'expiry',
    category: 'document',
    title: 'Passport renewal',
    expiresAt: nowMs + 10 * DAY_MS,
    alertDaysBefore: 30,
  });
  store.addItem({
    scope: 'project:ops',
    kind: 'decision',
    title: 'Cloud region selection',
    rationale: 'Keep latency low for AU users.',
    alternatives: ['ap-southeast-2', 'us-west-2'],
    reviewDate: nowMs + 7 * DAY_MS,
  });
  store.addItem({
    scope: 'project:ops',
    kind: 'action',
    title: 'Send quarterly update',
    owner: 'Andrew',
    dueAt: nowMs - 2 * DAY_MS,
  });
  // Separate scope must not leak into project:ops
  store.addItem({
    scope: 'global',
    kind: 'action',
    title: 'Private global item',
    owner: 'Andrew',
    dueAt: nowMs - 1 * DAY_MS,
  });

  const briefing = store.buildMorningBriefing(nowMs, 'project:ops');
  assert.equal(briefing.empty, false);
  assert.equal(briefing.cashflow.totalIncome, 5_000);
  assert.equal(briefing.cashflow.totalExpense, 1_200);
  assert.equal(briefing.cashflow.netBalance, 3_800);
  assert.equal(briefing.cashflow.burnLast30Days, 1_200);
  assert.equal(briefing.cashflow.recurringMonthlyExpense, 1_200);
  assert.equal(briefing.upcomingExpiries.length, 1);
  assert.equal(briefing.upcomingExpiries[0].item.title, 'Passport renewal');
  assert.equal(briefing.pendingDecisions.length, 1);
  assert.equal(briefing.overdueActions.length, 1);
  assert.equal(briefing.overdueActions[0].title, 'Send quarterly update');
});

// ---------------------------------------------------------------------------
// 5. Express HTTP Route Contracts (/api/ops-suite/*)
// ---------------------------------------------------------------------------

test('HTTP routes cover all trading, graph, workflow, and personal ops endpoints with Zod validation', async () => {
  await withServer(async (baseUrl) => {
    const postJson = async (urlPath: string, body: unknown) => {
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: res.status, json: (await res.json()) as Record<string, unknown> };
    };
    const getJson = async (urlPath: string) => {
      const res = await fetch(`${baseUrl}${urlPath}`);
      return { status: res.status, json: (await res.json()) as Record<string, unknown> };
    };

    // Trading Lab routes
    const bt = await postJson('/api/ops-suite/trading/backtest', {
      bars: [
        { time: '2026-01-01', open: 100, high: 101, low: 99, close: 100 },
        { time: '2026-01-02', open: 100, high: 110, low: 100, close: 110 },
      ],
      signals: [{ time: '2026-01-01', action: 'buy' }, { time: '2026-01-02', action: 'sell' }],
      options: { initialCapital: 1000, feeBps: 0, slippageBps: 0 },
    });
    assert.equal(bt.status, 200);
    assert.equal(bt.json.mode, 'simulation');
    assert.equal(bt.json.finalEquity, 1100);

    const badBt = await postJson('/api/ops-suite/trading/backtest', { bars: [] });
    assert.equal(badBt.status, 400);

    const fc = await postJson('/api/ops-suite/trading/funded-check', {
      state: { initialBalance: 50_000, currentEquity: 46_000, highWaterMark: 50_000, dailyStartEquity: 50_000 },
      rules: { maxDailyLossPct: 5, maxDrawdownPct: 10 },
    });
    assert.equal(fc.status, 200);
    assert.equal(fc.json.compliant, false);
    assert.equal(fc.json.breachSeverity, 'hard_breach');

    const ccBlocked = await postJson('/api/ops-suite/trading/conduct-check', {
      description: 'Run wash trading to fake liquidity.',
    });
    assert.equal(ccBlocked.status, 200);
    assert.equal(ccBlocked.json.allowed, false);

    const ccOk = await postJson('/api/ops-suite/trading/conduct-check', {
      description: 'Inspect ASX Appendix 3Y filings.',
    });
    assert.equal(ccOk.status, 200);
    assert.equal(ccOk.json.allowed, true);

    const tax = await postJson('/api/ops-suite/trading/tax-estimate', {
      lots: [{ id: 'l1', asset: 'VAS.AX', acquiredAt: '2024-01-01T00:00:00Z', quantity: 10, costBasisPerUnit: 90 }],
      disposals: [{ id: 'd1', asset: 'VAS.AX', disposedAt: '2026-01-01T00:00:00Z', quantity: 10, proceedsPerUnit: 110 }],
      options: { jurisdiction: 'AU' },
    });
    assert.equal(tax.status, 200);
    assert.equal(tax.json.notTaxAdvice, true);
    assert.equal((tax.json.summary as Record<string, number>).totalEstimatedTaxableGain, 100);

    // Knowledge Graph routes
    const nowMs = Date.parse('2026-12-29T00:00:00Z');
    const entA = await postJson('/api/ops-suite/graph/entities', {
      id: 'n1',
      scope: 'project:p1',
      type: 'service',
      label: 'API Gateway',
      provenance: { docId: 'arch-1', retrievedAt: nowMs, confidence: 0.95 },
    });
    assert.equal(entA.status, 201);
    const entB = await postJson('/api/ops-suite/graph/entities', {
      id: 'n2',
      scope: 'project:p1',
      type: 'db',
      label: 'Primary DB',
      provenance: { docId: 'arch-2', retrievedAt: nowMs, confidence: 0.9 },
    });
    assert.equal(entB.status, 201);
    const entOther = await postJson('/api/ops-suite/graph/entities', {
      id: 'n_other',
      scope: 'project:p2',
      type: 'db',
      label: 'Other DB',
      provenance: { docId: 'arch-3', retrievedAt: nowMs, confidence: 0.9 },
    });
    assert.equal(entOther.status, 201);

    const crossEdge = await postJson('/api/ops-suite/graph/edges', {
      scope: 'project:p1',
      subjectId: 'n1',
      predicate: 'reads',
      objectId: 'n_other',
      provenance: { docId: 'arch-x', retrievedAt: nowMs, confidence: 0.8 },
    });
    assert.equal(crossEdge.status, 403);

    const edge = await postJson('/api/ops-suite/graph/edges', {
      scope: 'project:p1',
      subjectId: 'n1',
      predicate: 'reads',
      objectId: 'n2',
      provenance: { docId: 'arch-4', retrievedAt: nowMs, confidence: 0.95 },
    });
    assert.equal(edge.status, 201);

    const listP1 = await getJson('/api/ops-suite/graph/entities?scope=project:p1&includeContradictions=true');
    assert.equal(listP1.status, 200);
    assert.equal((listP1.json.entities as unknown[]).length, 2);

    const nb = await getJson('/api/ops-suite/graph/neighborhood?scope=project:p1&entityId=n1&maxDepth=1');
    assert.equal(nb.status, 200);
    assert.equal((nb.json.nodes as unknown[]).length, 2);

    const nbMissing = await getJson('/api/ops-suite/graph/neighborhood?scope=project:p1&entityId=n_other');
    assert.equal(nbMissing.status, 404);

    // Workflow routes
    const workflow = {
      id: 'wf_http',
      nodes: [
        { id: 't', type: 'trigger' },
        { id: 'g', type: 'approval_gate' },
        { id: 's', type: 'side_effect' },
      ],
      edges: [
        { from: 't', to: 'g' },
        { from: 'g', to: 's' },
      ],
    };
    const wfVal = await postJson('/api/ops-suite/workflows/validate', workflow);
    assert.equal(wfVal.status, 200);
    assert.equal(wfVal.json.valid, true);

    const wfRun = await postJson('/api/ops-suite/workflows/run', {
      workflow,
      runId: 'run_http_1',
      approveGates: true,
    });
    assert.equal(wfRun.status, 201);
    assert.equal((wfRun.json.run as Record<string, unknown>).status, 'completed');

    const snaps = await getJson('/api/ops-suite/workflows/run_http_1/snapshots');
    assert.equal(snaps.status, 200);
    assert.equal((snaps.json.snapshots as unknown[]).length, 4);

    const badWfRun = await postJson('/api/ops-suite/workflows/run', {
      workflow: { id: 'wf_bad', nodes: [{ id: 's', type: 'side_effect' }], edges: [] },
    });
    assert.equal(badWfRun.status, 400);

    // Personal Ops routes
    const emptyBrief = await getJson(`/api/ops-suite/personal/briefing?scope=global&nowMs=${nowMs}`);
    assert.equal(emptyBrief.status, 200);
    assert.equal(emptyBrief.json.empty, true);

    const addCash = await postJson('/api/ops-suite/personal/items', {
      scope: 'global',
      kind: 'cashflow',
      direction: 'expense',
      amount: 250,
      currency: 'AUD',
      category: 'software',
      description: 'Domain renewal',
      occurredAt: nowMs - DAY_MS,
    });
    assert.equal(addCash.status, 201);

    const items = await getJson('/api/ops-suite/personal/items?scope=global');
    assert.equal(items.status, 200);
    assert.equal((items.json.items as unknown[]).length, 1);

    const populatedBrief = await getJson(`/api/ops-suite/personal/briefing?scope=global&nowMs=${nowMs}`);
    assert.equal(populatedBrief.status, 200);
    assert.equal(populatedBrief.json.empty, false);
    assert.equal((populatedBrief.json.cashflow as Record<string, number>).netBalance, -250);
  });
});
