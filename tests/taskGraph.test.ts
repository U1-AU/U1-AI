import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import express from 'express';
import { createCollectiveRoutes } from '../server/routes/collective.js';
import {
  CyclicDependencyError,
  InvalidStateError,
  LeaseConflictError,
  PolicyViolationError,
  TaskGraphStore,
} from '../server/taskGraph.js';

function makeTempDb(prefix = 'u1-taskgraph-'): { dir: string; dbPath: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const dbPath = path.join(dir, 'collective.sqlite');
  return {
    dir,
    dbPath,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test('createGraph rejects cycles, self-dependencies, and missing dependency IDs with CyclicDependencyError', () => {
  const { dbPath, cleanup } = makeTempDb();
  const store = new TaskGraphStore(dbPath);
  try {
    // Direct 2-node cycle
    assert.throws(
      () =>
        store.createGraph({
          id: 'cycle-2',
          title: 'Two-node cycle',
          maxConcurrency: 2,
          nodes: [
            { id: 'a', title: 'A', role: 'planner', dependsOn: ['b'], idempotencyKey: 'k-a' },
            { id: 'b', title: 'B', role: 'backend', dependsOn: ['a'], idempotencyKey: 'k-b' },
          ],
        }),
      (err: unknown) => err instanceof CyclicDependencyError && Array.isArray(err.cycle) && err.cycle.length >= 2,
    );

    // 3-node cycle
    assert.throws(
      () =>
        store.createGraph({
          id: 'cycle-3',
          title: 'Three-node cycle',
          maxConcurrency: 2,
          nodes: [
            { id: 'n1', title: 'N1', role: 'planner', dependsOn: ['n3'], idempotencyKey: 'k-1' },
            { id: 'n2', title: 'N2', role: 'architect', dependsOn: ['n1'], idempotencyKey: 'k-2' },
            { id: 'n3', title: 'N3', role: 'backend', dependsOn: ['n2'], idempotencyKey: 'k-3' },
          ],
        }),
      CyclicDependencyError,
    );

    // Self-dependency
    assert.throws(
      () =>
        store.createGraph({
          id: 'cycle-self',
          title: 'Self loop',
          maxConcurrency: 1,
          nodes: [{ id: 'solo', title: 'Solo', role: 'backend', dependsOn: ['solo'], idempotencyKey: 'k-solo' }],
        }),
      CyclicDependencyError,
    );

    // Missing dependency ID
    assert.throws(
      () =>
        store.createGraph({
          id: 'missing-dep',
          title: 'Missing dep',
          maxConcurrency: 2,
          nodes: [
            { id: 'a', title: 'A', role: 'planner', dependsOn: ['does-not-exist'], idempotencyKey: 'k-missing' },
          ],
        }),
      (err: unknown) =>
        err instanceof CyclicDependencyError &&
        Array.isArray(err.missingDependencies) &&
        err.missingDependencies[0]?.missingId === 'does-not-exist',
    );

    // None of the rejected graphs were persisted
    assert.equal(store.listGraphs().length, 0);
  } finally {
    store.close();
    cleanup();
  }
});

test('topological scheduling respects dependencies, maxConcurrency, budgetCapUsd, and pause/resume/kill states', () => {
  const { dbPath, cleanup } = makeTempDb();
  const store = new TaskGraphStore(dbPath);
  const t0 = 1_700_000_000_000;
  try {
    const graph = store.createGraph(
      {
        id: 'dag-schedule',
        title: 'Diamond DAG',
        maxConcurrency: 2,
        budgetCapUsd: 10,
        nodes: [
          { id: 'plan', title: 'Plan', role: 'planner', dependsOn: [], idempotencyKey: 'k-plan', budgetUsd: 1 },
          { id: 'fe', title: 'Frontend', role: 'frontend', dependsOn: ['plan'], idempotencyKey: 'k-fe', budgetUsd: 3 },
          { id: 'be', title: 'Backend', role: 'backend', dependsOn: ['plan'], idempotencyKey: 'k-be', budgetUsd: 3 },
          { id: 'sec', title: 'Security', role: 'security', dependsOn: ['plan'], idempotencyKey: 'k-sec', budgetUsd: 2 },
          {
            id: 'test',
            title: 'Integration Test',
            role: 'tester',
            dependsOn: ['fe', 'be', 'sec'],
            idempotencyKey: 'k-test',
            budgetUsd: 1,
          },
        ],
      },
      'architect-1',
      t0,
    );

    assert.equal(graph.nodes.length, 5);
    assert.deepEqual(
      store.readyNodes('dag-schedule', t0).map((n) => n.id),
      ['plan'],
    );

    // Pause blocks scheduling
    store.pauseGraph('dag-schedule', 'human-ops', 'maintenance', t0 + 10);
    assert.deepEqual(store.readyNodes('dag-schedule', t0 + 10), []);

    // Resume re-enables scheduling
    store.resumeGraph('dag-schedule', 'human-ops', t0 + 20);
    assert.deepEqual(
      store.readyNodes('dag-schedule', t0 + 20).map((n) => n.id),
      ['plan'],
    );

    // Complete plan -> fe, be, sec all unblocked, but maxConcurrency=2 limits readyNodes to 2
    const planLease = store.acquireLease('dag-schedule', 'plan', 'agent-planner', 10_000, t0 + 30);
    store.transitionNode('dag-schedule', 'plan', 'completed', {
      actor: 'agent-planner',
      leaseToken: planLease.leaseToken,
      spentUsd: 1,
      nowMs: t0 + 40,
    });

    const readyAfterPlan = store.readyNodes('dag-schedule', t0 + 40);
    assert.deepEqual(
      readyAfterPlan.map((n) => n.id),
      ['fe', 'be'],
    );

    // Acquire 2 concurrent leases -> concurrency full -> readyNodes is [] and 3rd acquire fails
    const feLease = store.acquireLease('dag-schedule', 'fe', 'agent-fe', 10_000, t0 + 50);
    const beLease = store.acquireLease('dag-schedule', 'be', 'agent-be', 10_000, t0 + 50);
    assert.deepEqual(store.readyNodes('dag-schedule', t0 + 50), []);
    assert.throws(
      () => store.acquireLease('dag-schedule', 'sec', 'agent-sec', 10_000, t0 + 50),
      LeaseConflictError,
    );

    // Complete fe & be -> sec becomes ready (test still blocked on sec)
    store.transitionNode('dag-schedule', 'fe', 'completed', {
      actor: 'agent-fe',
      leaseToken: feLease.leaseToken,
      spentUsd: 3,
      nowMs: t0 + 60,
    });
    store.transitionNode('dag-schedule', 'be', 'completed', {
      actor: 'agent-be',
      leaseToken: beLease.leaseToken,
      spentUsd: 3,
      nowMs: t0 + 60,
    });
    assert.deepEqual(
      store.readyNodes('dag-schedule', t0 + 60).map((n) => n.id),
      ['sec'],
    );

    // Kill graph cancels remaining nodes and prevents resuming
    const killed = store.killGraph('dag-schedule', 'operator emergency stop', 'human-ops', t0 + 70);
    assert.equal(killed.status, 'killed');
    assert.equal(killed.killReason, 'operator emergency stop');
    assert.deepEqual(store.readyNodes('dag-schedule', t0 + 70), []);
    assert.equal(store.getNode('dag-schedule', 'sec')?.status, 'cancelled');
    assert.equal(store.getNode('dag-schedule', 'test')?.status, 'cancelled');
    assert.throws(() => store.resumeGraph('dag-schedule', 'human-ops', t0 + 80), InvalidStateError);

    assert.equal(store.verifyReceiptChain('dag-schedule').valid, true);
  } finally {
    store.close();
    cleanup();
  }
});

test('lease exclusivity, heartbeat renewal, and expired lease reclamation with retry policy', () => {
  const { dbPath, cleanup } = makeTempDb();
  const store = new TaskGraphStore(dbPath);
  const t0 = 1_700_000_100_000;
  try {
    store.createGraph(
      {
        id: 'lease-graph',
        title: 'Lease Test',
        maxConcurrency: 3,
        nodes: [
          { id: 'retryable', title: 'Retryable task', role: 'backend', dependsOn: [], idempotencyKey: 'k-r1', maxRetries: 1 },
          { id: 'no-retry', title: 'One-shot task', role: 'security', dependsOn: [], idempotencyKey: 'k-r2', maxRetries: 0 },
        ],
      },
      'system',
      t0,
    );

    // Acquire lease for retryable node
    const lease1 = store.acquireLease('lease-graph', 'retryable', 'worker-A', 5_000, t0);
    assert.equal(lease1.expiresAt, t0 + 5_000);

    // Second worker cannot acquire the same node while lease is active
    assert.throws(
      () => store.acquireLease('lease-graph', 'retryable', 'worker-B', 5_000, t0 + 1_000),
      LeaseConflictError,
    );

    // Wrong worker cannot heartbeat
    assert.throws(
      () => store.heartbeatLease('lease-graph', 'retryable', 'worker-B', 5_000, t0 + 2_000),
      LeaseConflictError,
    );

    // Owner worker renews lease via heartbeat
    const renewed = store.heartbeatLease('lease-graph', 'retryable', lease1.leaseToken, 5_000, t0 + 4_000);
    assert.equal(renewed.expiresAt, t0 + 9_000);

    // Acquire lease on no-retry node with shorter expiry
    store.acquireLease('lease-graph', 'no-retry', 'worker-C', 3_000, t0 + 4_000);

    // At t0 + 7_500: no-retry expired (at t0 + 7_000), retryable still alive (expires at t0 + 9_000)
    const reclaimed1 = store.reclaimExpiredLeases(t0 + 7_500);
    assert.equal(reclaimed1.length, 1);
    assert.equal(reclaimed1[0]?.nodeId, 'no-retry');
    assert.equal(reclaimed1[0]?.nextStatus, 'interrupted');
    assert.equal(store.getNode('lease-graph', 'no-retry')?.status, 'interrupted');
    assert.equal(store.getNode('lease-graph', 'retryable')?.status, 'running');

    // At t0 + 10_000: retryable expired -> reclaimed back to pending with retryCount=1
    const reclaimed2 = store.reclaimExpiredLeases(t0 + 10_000);
    assert.equal(reclaimed2.length, 1);
    assert.equal(reclaimed2[0]?.nodeId, 'retryable');
    assert.equal(reclaimed2[0]?.nextStatus, 'pending');
    assert.equal(reclaimed2[0]?.retryCount, 1);
    assert.equal(store.getNode('lease-graph', 'retryable')?.status, 'pending');

    // Now worker-B can safely take over the retryable node
    const lease2 = store.acquireLease('lease-graph', 'retryable', 'worker-B', 5_000, t0 + 10_100);
    assert.equal(lease2.agentId, 'worker-B');
    assert.equal(store.verifyReceiptChain('lease-graph').valid, true);
  } finally {
    store.close();
    cleanup();
  }
});

test('idempotency receipts prevent duplicate paid/destructive side-effects across crash and restart', async () => {
  const { dbPath, cleanup } = makeTempDb();
  const t0 = 1_700_000_200_000;
  try {
    let store = new TaskGraphStore(dbPath);
    store.createGraph(
      {
        id: 'idem-graph',
        title: 'Payment / Deploy Graph',
        maxConcurrency: 1,
        nodes: [{ id: 'charge', title: 'Charge API', role: 'release', dependsOn: [], idempotencyKey: 'stripe-charge-42' }],
      },
      'system',
      t0,
    );

    const first = store.recordSideEffect(
      'stripe-charge-42',
      { transactionId: 'tx_001', amountUsd: 19.99 },
      { graphId: 'idem-graph', nodeId: 'charge', actor: 'agent-release', nowMs: t0 + 10 },
    );
    assert.equal(first.alreadyExecuted, false);
    assert.equal(first.executed, true);
    assert.deepEqual(first.outcome, { transactionId: 'tx_001', amountUsd: 19.99 });

    // Simulate hard process crash and restart by closing and reopening SQLite DB
    store.close();
    store = new TaskGraphStore(dbPath);

    const replay = store.recordSideEffect(
      'stripe-charge-42',
      { transactionId: 'tx_SHOULD_NEVER_OVERWRITE', amountUsd: 999.99 },
      { graphId: 'idem-graph', nodeId: 'charge', actor: 'agent-release-restarted', nowMs: t0 + 5000 },
    );
    assert.equal(replay.alreadyExecuted, true);
    assert.equal(replay.executed, false);
    assert.deepEqual(replay.outcome, { transactionId: 'tx_001', amountUsd: 19.99 });
    assert.equal(replay.receiptHash, first.receiptHash);

    // executeOnce never invokes callback again after restart
    let callbackRuns = 0;
    const onceResult = await store.executeOnce(
      'stripe-charge-42',
      async () => {
        callbackRuns += 1;
        return { transactionId: 'tx_duplicate', amountUsd: 19.99 };
      },
      { graphId: 'idem-graph', nodeId: 'charge' },
    );
    assert.equal(callbackRuns, 0);
    assert.equal(onceResult.alreadyExecuted, true);
    assert.deepEqual(onceResult.outcome, { transactionId: 'tx_001', amountUsd: 19.99 });

    assert.equal(store.verifyReceiptChain('idem-graph').valid, true);
    store.close();
  } finally {
    cleanup();
  }
});

test('independent policy enforcement (U1-0625) forbids agent approval and self-approval while allowing human approval', () => {
  const { dbPath, cleanup } = makeTempDb();
  const store = new TaskGraphStore(dbPath);
  const t0 = 1_700_000_300_000;
  try {
    store.createGraph(
      {
        id: 'policy-graph',
        title: 'Privileged Release',
        maxConcurrency: 2,
        nodes: [
          {
            id: 'prod-deploy',
            title: 'Deploy to Production',
            role: 'release',
            dependsOn: [],
            idempotencyKey: 'k-prod-deploy',
            requiresApproval: true,
          },
          {
            id: 'build',
            title: 'Build Artifact',
            role: 'backend',
            dependsOn: [],
            idempotencyKey: 'k-build',
          },
        ],
      },
      'planner-1',
      t0,
    );

    // Unapproved privileged node is NOT in readyNodes and cannot be leased
    assert.deepEqual(
      store.readyNodes('policy-graph', t0).map((n) => n.id),
      ['build'],
    );
    assert.throws(
      () => store.acquireLease('policy-graph', 'prod-deploy', 'agent-release-1', 5_000, t0),
      PolicyViolationError,
    );

    // Agent cannot approve privileged node
    assert.throws(
      () => store.approveNode('policy-graph', 'prod-deploy', { kind: 'agent', id: 'agent-release-1' }, t0 + 10),
      PolicyViolationError,
    );

    // Assigned agent cannot self-approve even if attempting to spoof kind='human'
    store.acquireLease('policy-graph', 'build', 'agent-backend-7', 5_000, t0 + 20);
    assert.throws(
      () => store.approveNode('policy-graph', 'build', { kind: 'human', id: 'agent-backend-7' }, t0 + 30),
      PolicyViolationError,
    );

    // Independent human CAN approve prod-deploy
    const approved = store.approveNode(
      'policy-graph',
      'prod-deploy',
      { kind: 'human', id: 'andrew-human', reason: 'Verified release checklist' },
      t0 + 40,
    );
    assert.equal(approved.approvedBy, 'andrew-human');
    assert.equal(approved.status, 'pending');

    // Now prod-deploy is ready and leasable
    assert.deepEqual(
      store.readyNodes('policy-graph', t0 + 50).map((n) => n.id),
      ['prod-deploy'],
    );
    const lease = store.acquireLease('policy-graph', 'prod-deploy', 'agent-release-1', 5_000, t0 + 50);
    assert.equal(lease.agentId, 'agent-release-1');

    // Audit trail recorded both policy denials and approval, and chain is valid
    const events = store.getEvents('policy-graph');
    const denials = events.filter((e) => e.eventType === 'policy.approval_denied');
    assert.equal(denials.length, 2);
    assert.equal(store.verifyReceiptChain('policy-graph').valid, true);
  } finally {
    store.close();
    cleanup();
  }
});

test('reconcileAfterRestart honestly marks in-flight running nodes with expired leases as interrupted (never faking completion)', () => {
  const { dbPath, cleanup } = makeTempDb();
  const t0 = 1_700_000_400_000;
  try {
    let store = new TaskGraphStore(dbPath);
    store.createGraph(
      {
        id: 'crash-graph',
        title: 'Crash Recovery Graph',
        maxConcurrency: 2,
        nodes: [
          { id: 'inflight-expired', title: 'Expired Worker', role: 'backend', dependsOn: [], idempotencyKey: 'k-c1', maxRetries: 3 },
          { id: 'inflight-live', title: 'Live Worker', role: 'frontend', dependsOn: [], idempotencyKey: 'k-c2', maxRetries: 0 },
        ],
      },
      'system',
      t0,
    );

    store.acquireLease('crash-graph', 'inflight-expired', 'agent-crashed', 2_000, t0);
    store.acquireLease('crash-graph', 'inflight-live', 'agent-healthy', 60_000, t0);

    // Close DB to simulate process crash/restart
    store.close();
    store = new TaskGraphStore(dbPath);

    // Restart at t0 + 10_000 (first lease expired, second still valid)
    const result = store.reconcileAfterRestart(t0 + 10_000);
    assert.equal(result.interrupted.length, 1);
    assert.deepEqual(result.interrupted[0], {
      graphId: 'crash-graph',
      nodeId: 'inflight-expired',
      previousAgent: 'agent-crashed',
    });

    const expiredNode = store.getNode('crash-graph', 'inflight-expired');
    assert.equal(expiredNode?.status, 'interrupted');
    assert.notEqual(expiredNode?.status, 'completed');

    const liveNode = store.getNode('crash-graph', 'inflight-live');
    assert.equal(liveNode?.status, 'running');

    assert.equal(store.verifyReceiptChain('crash-graph').valid, true);
    store.close();
  } finally {
    cleanup();
  }
});

test('compensateGraph returns compensating actions in strict reverse topological order for completed nodes only', () => {
  const { dbPath, cleanup } = makeTempDb();
  const store = new TaskGraphStore(dbPath);
  const t0 = 1_700_000_500_000;
  try {
    store.createGraph(
      {
        id: 'saga-graph',
        title: 'Transactional Saga',
        maxConcurrency: 2,
        nodes: [
          {
            id: 'step-1',
            title: 'Create Schema',
            role: 'architect',
            dependsOn: [],
            idempotencyKey: 'k-s1',
            compensatingAction: 'DROP SCHEMA staging',
          },
          {
            id: 'step-2',
            title: 'Migrate Data',
            role: 'backend',
            dependsOn: ['step-1'],
            idempotencyKey: 'k-s2',
            compensatingAction: 'RESTORE SNAPSHOT pre-migration',
          },
          {
            id: 'step-3',
            title: 'Verify Smoke',
            role: 'tester',
            dependsOn: ['step-2'],
            idempotencyKey: 'k-s3',
            // No compensatingAction
          },
          {
            id: 'step-4',
            title: 'Cutover DNS',
            role: 'release',
            dependsOn: ['step-3'],
            idempotencyKey: 'k-s4',
            compensatingAction: 'REVERT DNS RECORD',
          },
          {
            id: 'step-5',
            title: 'Announce Release',
            role: 'release',
            dependsOn: ['step-4'],
            idempotencyKey: 'k-s5',
            compensatingAction: 'POST ROLLBACK NOTICE',
          },
        ],
      },
      'system',
      t0,
    );

    // Complete steps 1, 2, 3, 4; fail step 5
    for (const id of ['step-1', 'step-2', 'step-3', 'step-4']) {
      const lease = store.acquireLease('saga-graph', id, `agent-${id}`, 5_000, t0);
      store.transitionNode('saga-graph', id, 'completed', { actor: `agent-${id}`, leaseToken: lease.leaseToken, nowMs: t0 });
    }
    const l5 = store.acquireLease('saga-graph', 'step-5', 'agent-5', 5_000, t0);
    store.transitionNode('saga-graph', 'step-5', 'failed', {
      actor: 'agent-5',
      leaseToken: l5.leaseToken,
      error: 'Webhook 500',
      nowMs: t0,
    });

    const steps = store.compensateGraph('saga-graph', 'rollback-coordinator', t0 + 100);
    assert.deepEqual(
      steps.map((s) => ({ nodeId: s.nodeId, action: s.compensatingAction })),
      [
        { nodeId: 'step-4', action: 'REVERT DNS RECORD' },
        { nodeId: 'step-2', action: 'RESTORE SNAPSHOT pre-migration' },
        { nodeId: 'step-1', action: 'DROP SCHEMA staging' },
      ],
    );
    assert.ok(steps[0]!.topoOrder > steps[1]!.topoOrder && steps[1]!.topoOrder > steps[2]!.topoOrder);

    // Idempotent: calling compensateGraph again returns [] because nodes are already compensated
    assert.deepEqual(store.compensateGraph('saga-graph', 'rollback-coordinator', t0 + 200), []);
    assert.equal(store.getNode('saga-graph', 'step-4')?.status, 'compensated');
    assert.equal(store.verifyReceiptChain('saga-graph').valid, true);
  } finally {
    store.close();
    cleanup();
  }
});

test('verifyReceiptChain detects payload tampering and event deletion in SQLite (U1-0624)', () => {
  const { dbPath, cleanup } = makeTempDb();
  const store = new TaskGraphStore(dbPath);
  const t0 = 1_700_000_600_000;
  try {
    store.createGraph(
      {
        id: 'tamper-graph',
        title: 'Tamper Audit Graph',
        maxConcurrency: 1,
        nodes: [{ id: 'a', title: 'Task A', role: 'security', dependsOn: [], idempotencyKey: 'k-t1' }],
      },
      'system',
      t0,
    );
    const lease = store.acquireLease('tamper-graph', 'a', 'agent-sec', 5_000, t0 + 10);
    store.transitionNode('tamper-graph', 'a', 'completed', {
      actor: 'agent-sec',
      leaseToken: lease.leaseToken,
      output: { ok: true },
      nowMs: t0 + 20,
    });

    const before = store.verifyReceiptChain('tamper-graph');
    assert.equal(before.valid, true);
    assert.ok(before.count >= 4);

    // Tamper directly with event #2 payload in SQLite
    const raw = new DatabaseSync(dbPath);
    try {
      raw
        .prepare("UPDATE events SET payload_json = ? WHERE graph_id = ? AND graph_seq = 2")
        .run(JSON.stringify({ forged: true }), 'tamper-graph');
    } finally {
      raw.close();
    }

    const afterTamper = store.verifyReceiptChain('tamper-graph');
    assert.equal(afterTamper.valid, false);
    assert.equal(afterTamper.brokenAt, 2);

    // Test deletion detection on a fresh graph
    store.createGraph(
      {
        id: 'delete-graph',
        title: 'Delete Audit Graph',
        maxConcurrency: 1,
        nodes: [{ id: 'x', title: 'Task X', role: 'backend', dependsOn: [], idempotencyKey: 'k-d1' }],
      },
      'system',
      t0,
    );
    store.pauseGraph('delete-graph', 'human', 'check', t0 + 10);
    store.resumeGraph('delete-graph', 'human', t0 + 20);
    assert.equal(store.verifyReceiptChain('delete-graph').valid, true);

    const raw2 = new DatabaseSync(dbPath);
    try {
      raw2.prepare("DELETE FROM events WHERE graph_id = ? AND graph_seq = 2").run('delete-graph');
    } finally {
      raw2.close();
    }

    const afterDelete = store.verifyReceiptChain('delete-graph');
    assert.equal(afterDelete.valid, false);
    assert.equal(afterDelete.brokenAt, 2);
  } finally {
    store.close();
    cleanup();
  }
});

test('capability tokens, capability negotiation, and dynamic replanning (U1-0614, U1-0615, U1-0618, U1-0619)', () => {
  const { dbPath, cleanup } = makeTempDb();
  const store = new TaskGraphStore(dbPath);
  const t0 = 1_700_000_700_000;
  try {
    store.createGraph(
      {
        id: 'cap-graph',
        title: 'Capability Graph',
        maxConcurrency: 2,
        nodes: [
          {
            id: 'audit',
            title: 'Security Audit',
            role: 'security',
            dependsOn: [],
            idempotencyKey: 'k-cap-1',
            requiredCapabilities: ['sast', 'sbom'],
          },
        ],
      },
      'system',
      t0,
    );

    // Agent missing 'sbom' capability is rejected
    assert.throws(
      () =>
        store.acquireLease(
          'cap-graph',
          'audit',
          { id: 'agent-sec-lite', role: 'security', capabilities: ['sast'] },
          5_000,
          t0,
        ),
      PolicyViolationError,
    );

    // Issue and verify short-lived capability token
    const issued = store.issueCapabilityToken('agent-sec-full', 'cap-graph', 'audit', ['sast', 'sbom'], 2_000, t0);
    assert.equal(store.verifyCapabilityToken(issued.token, t0 + 1_000).valid, true);
    assert.equal(store.verifyCapabilityToken(issued.token, t0 + 2_500).valid, false);
    assert.equal(store.verifyCapabilityToken(`${issued.token}tampered`, t0 + 1_000).valid, false);

    // Agent with full capabilities succeeds
    const lease = store.acquireLease(
      'cap-graph',
      'audit',
      { id: 'agent-sec-full', role: 'security', capabilities: ['sast', 'sbom'], tokenId: issued.claims.tokenId },
      5_000,
      t0,
    );
    assert.equal(lease.agentId, 'agent-sec-full');

    // Dynamic replanning adds a follow-up node cleanly
    const replanned = store.replanGraph('cap-graph', {
      addNodes: [
        { id: 'patch', title: 'Apply Patch', role: 'backend', dependsOn: ['audit'], idempotencyKey: 'k-cap-2' },
      ],
      actor: 'planner-1',
      nowMs: t0 + 50,
    });
    assert.equal(replanned.nodes.length, 2);
    assert.equal(store.verifyReceiptChain('cap-graph').valid, true);
  } finally {
    store.close();
    cleanup();
  }
});

test('Express collective routes validate payloads, enforce human-only approvals, and expose receipts', async () => {
  const { dbPath, cleanup } = makeTempDb();
  const store = new TaskGraphStore(dbPath);
  const app = express();
  app.use(express.json());
  app.use(createCollectiveRoutes(store));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. POST invalid cyclic graph -> 400 CYCLIC_DEPENDENCY
    const cycleRes = await fetch(`${baseUrl}/api/collective/graphs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'http-cycle',
        title: 'Bad Cycle',
        maxConcurrency: 2,
        nodes: [
          { id: 'a', title: 'A', role: 'planner', dependsOn: ['b'], idempotencyKey: 'hc-1' },
          { id: 'b', title: 'B', role: 'backend', dependsOn: ['a'], idempotencyKey: 'hc-2' },
        ],
      }),
    });
    assert.equal(cycleRes.status, 400);
    const cycleBody = (await cycleRes.json()) as { code: string };
    assert.equal(cycleBody.code, 'CYCLIC_DEPENDENCY');

    // 2. POST valid graph -> 201
    const createRes = await fetch(`${baseUrl}/api/collective/graphs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'http-graph-1',
        title: 'Release Pipeline',
        maxConcurrency: 2,
        budgetCapUsd: 25,
        nodes: [
          { id: 'plan', title: 'Plan', role: 'planner', dependsOn: [], idempotencyKey: 'hg-plan' },
          {
            id: 'release',
            title: 'Production Release',
            role: 'release',
            dependsOn: ['plan'],
            idempotencyKey: 'hg-release',
            requiresApproval: true,
            compensatingAction: 'rollback-release',
          },
        ],
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      graph: { id: string; status: string };
      readyNodes: Array<{ id: string }>;
      receiptChain: { valid: boolean; count: number };
    };
    assert.equal(created.graph.id, 'http-graph-1');
    assert.deepEqual(
      created.readyNodes.map((n) => n.id),
      ['plan'],
    );
    assert.equal(created.receiptChain.valid, true);

    // 3. GET /api/collective/graphs -> 200 list
    const listRes = await fetch(`${baseUrl}/api/collective/graphs`);
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as { graphs: Array<{ id: string }> };
    assert.equal(listBody.graphs.length, 1);
    assert.equal(listBody.graphs[0]?.id, 'http-graph-1');

    // 4. GET /api/collective/graphs/:id -> 200 with nodes, readyNodes, receiptChain
    const detailRes = await fetch(`${baseUrl}/api/collective/graphs/http-graph-1`);
    assert.equal(detailRes.status, 200);
    const detailBody = (await detailRes.json()) as {
      nodes: Array<{ id: string }>;
      readyNodes: Array<{ id: string }>;
      receiptChain: { valid: boolean };
    };
    assert.equal(detailBody.nodes.length, 2);
    assert.equal(detailBody.readyNodes.length, 1);
    assert.equal(detailBody.receiptChain.valid, true);

    // 5. GET unknown graph -> 404
    const notFoundRes = await fetch(`${baseUrl}/api/collective/graphs/non-existent`);
    assert.equal(notFoundRes.status, 404);

    // 6. Pause & Resume
    const pauseRes = await fetch(`${baseUrl}/api/collective/graphs/http-graph-1/pause`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actor: 'human-admin', reason: 'review' }),
    });
    assert.equal(pauseRes.status, 200);
    assert.equal(((await pauseRes.json()) as { graph: { status: string } }).graph.status, 'paused');

    const resumeRes = await fetch(`${baseUrl}/api/collective/graphs/http-graph-1/resume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actor: 'human-admin' }),
    });
    assert.equal(resumeRes.status, 200);
    assert.equal(((await resumeRes.json()) as { graph: { status: string } }).graph.status, 'active');

    // 7. Approve node: agent MUST be rejected with 403 POLICY_VIOLATION
    const agentApproveRes = await fetch(`${baseUrl}/api/collective/graphs/http-graph-1/nodes/release/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'agent', id: 'agent-release-bot' }),
    });
    assert.equal(agentApproveRes.status, 403);
    assert.equal(((await agentApproveRes.json()) as { code: string }).code, 'POLICY_VIOLATION');

    // 8. Approve node: human succeeds with 200
    const humanApproveRes = await fetch(`${baseUrl}/api/collective/graphs/http-graph-1/nodes/release/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'human', id: 'andrew', reason: 'LGTM' }),
    });
    assert.equal(humanApproveRes.status, 200);
    const approvedBody = (await humanApproveRes.json()) as { node: { approvedBy: string; status: string } };
    assert.equal(approvedBody.node.approvedBy, 'andrew');
    assert.equal(approvedBody.node.status, 'pending');

    // 9. Kill graph -> 200
    const killRes = await fetch(`${baseUrl}/api/collective/graphs/http-graph-1/kill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'abort test', actor: 'andrew' }),
    });
    assert.equal(killRes.status, 200);
    assert.equal(((await killRes.json()) as { graph: { status: string } }).graph.status, 'killed');

    // 10. GET receipts -> valid chain with all events
    const receiptsRes = await fetch(`${baseUrl}/api/collective/graphs/http-graph-1/receipts`);
    assert.equal(receiptsRes.status, 200);
    const receiptsBody = (await receiptsRes.json()) as {
      graphId: string;
      events: Array<{ eventType: string }>;
      verification: { valid: boolean; count: number };
    };
    assert.equal(receiptsBody.graphId, 'http-graph-1');
    assert.equal(receiptsBody.verification.valid, true);
    assert.equal(receiptsBody.events.length, receiptsBody.verification.count);
    assert.ok(receiptsBody.events.some((e) => e.eventType === 'policy.approval_denied'));
    assert.ok(receiptsBody.events.some((e) => e.eventType === 'node.approved'));
    assert.ok(receiptsBody.events.some((e) => e.eventType === 'graph.killed'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    store.close();
    cleanup();
  }
});
