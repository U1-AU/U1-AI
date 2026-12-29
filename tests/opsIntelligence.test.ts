import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import {
  buildPresentationOutline,
  clusterDefects,
  CollaborationRoomStore,
  compileRecordedWorkflow,
  DigitalTwinStore,
  evaluateNegotiationMatrix,
  extractMeetingActions,
  rankOpportunities,
  runDeterministicScenario,
  SmartClipboardStore,
  UniversalCommandRegistry,
} from '../server/opsIntelligence.js';
import { createOpsIntelligenceRoutes } from '../server/routes/opsIntelligence.js';
import { validateWorkflow } from '../server/workflowEngine.js';

test('SmartClipboardStore redacts secrets via DLP and enforces TTL expiry for unpinned items', () => {
  const clip = new SmartClipboardStore(10, 5000);
  const item = clip.add('Bearer sk-live-1234567890abcdef123456', { nowMs: 1000 });
  assert.ok(item.redactedSecretsCount >= 1);
  assert.ok(!item.content.includes('sk-live-1234567890abcdef123456'));
  clip.add('keep forever', { pinned: true, nowMs: 1000 });

  assert.equal(clip.list(undefined, 2000).length, 2);
  assert.equal(clip.list(undefined, 7000).length, 1);
  assert.equal(clip.list(undefined, 7000)[0].pinned, true);
});

test('DigitalTwinStore enforces explicit user approval and UniversalCommandRegistry filters localOnly', () => {
  const twin = new DigitalTwinStore();
  assert.throws(
    () => twin.upsert({ domain: 'coding', statement: 'Prefers TypeScript', approvedByUser: false }),
    /approval/i,
  );
  const saved = twin.upsert({ domain: 'coding', statement: 'Prefers TypeScript', approvedByUser: true });
  assert.equal(twin.list('coding').length, 1);
  assert.equal(twin.remove(saved.id), true);

  const reg = new UniversalCommandRegistry();
  reg.register({ id: 'a', title: 'Local Search', category: 'core', keywords: ['find'], requiresApproval: false, localOnlySafe: true });
  reg.register({ id: 'b', title: 'Cloud Sync', category: 'cloud', keywords: ['find'], requiresApproval: true, localOnlySafe: false });
  assert.equal(reg.search('find', { localOnly: true }).length, 1);
  assert.equal(reg.search('find', { localOnly: false }).length, 2);
});

test('Scenario simulator, opportunity ranker, and workflow recorder produce valid outputs', () => {
  const sim = runDeterministicScenario({
    name: 'Runway',
    initialValue: 10_000,
    monthlyContribution: 500,
    annualGrowthRate: 0.06,
    annualVolatility: 0.03,
    months: 12,
  });
  assert.ok(sim.optimisticFinal > sim.baseCaseFinal && sim.baseCaseFinal > sim.conservativeFinal);
  assert.equal(sim.totalContributed, 16_000);

  const ranked = rankOpportunities([
    { id: 'o1', title: 'Low impact', impact: 2, effort: 8, confidence: 0.5, risk: 7 },
    { id: 'o2', title: 'High leverage', impact: 9, effort: 2, confidence: 0.9, risk: 2 },
  ]);
  assert.equal(ranked[0].id, 'o2');

  const wf = compileRecordedWorkflow('Deploy Prep', [
    { label: 'Format', kind: 'transform' },
    { label: 'Publish', kind: 'side_effect' },
  ]);
  const validation = validateWorkflow(wf);
  assert.equal(validation.valid, true, `Recorded workflow invalid: ${JSON.stringify(validation.errors)}`);
});

test('Collaboration rooms enforce membership, meeting actions extract owners, and defect/negotiation analyzers compute accurately', () => {
  const rooms = new CollaborationRoomStore();
  const room = rooms.createRoom('Release War Room', ['alice', 'agent-1']);
  assert.throws(() => rooms.post(room.id, 'intruder', 'human', 'hi'), /not an authorized member/);
  const posted = rooms.post(room.id, 'alice', 'human', 'Ready with token sk-live-aaaa1111bbbb2222cccc3333');
  assert.ok(!posted.content.includes('sk-live-aaaa1111bbbb2222cccc3333'));

  const actions = extractMeetingActions('- ACTION(Alice): Ship release notes by Friday\n- TODO(Bob): Verify macOS DMG');
  assert.equal(actions.length, 2);
  assert.equal(actions[0].owner, 'Alice');
  assert.equal(actions[0].dueHint, 'Friday');

  const slides = buildPresentationOutline('Q1 Review', [{ heading: 'Wins', points: ['389 tests passing'] }]);
  assert.equal(slides.length, 2);

  const clusters = clusterDefects([
    { component: 'upkeep', errorCode: 'E_PATH', severity: 'high', message: 'a' },
    { component: 'upkeep', errorCode: 'E_PATH', severity: 'critical', message: 'b' },
  ]);
  assert.equal(clusters[0].count, 2);
  assert.equal(clusters[0].highestSeverity, 'critical');

  const neg = evaluateNegotiationMatrix({ targetPrice: 100, reservationPrice: 140, counterpartyOpening: 130, role: 'buyer' });
  assert.equal(neg.zopaExists, true);
  assert.equal(neg.recommendedCounter, 115);
});

test('opsIntelligenceRoutes HTTP endpoints validate payloads and respond cleanly', async (t) => {
  const app = express();
  app.use(express.json());
  app.use(
    createOpsIntelligenceRoutes({
      clipboard: new SmartClipboardStore(),
      twin: new DigitalTwinStore(),
      commands: new UniversalCommandRegistry(),
      rooms: new CollaborationRoomStore(),
    }),
  );
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const unapprovedTwin = await fetch(`${base}/api/ops-intel/digital-twin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ domain: 'coding', statement: 'Tabs', approvedByUser: false }),
  });
  assert.equal(unapprovedTwin.status, 403);

  const negRes = await fetch(`${base}/api/ops-intel/negotiation/evaluate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetPrice: 100, reservationPrice: 140, counterpartyOpening: 130, role: 'buyer' }),
  });
  assert.equal(negRes.status, 200);
  assert.equal(((await negRes.json()) as { zopaExists: boolean }).zopaExists, true);
});
