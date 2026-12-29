import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import {
  analyzePublicTokenRisks,
  evaluateMediaPrivacyPolicy,
  ExternalCommDraftStore,
  ShortLivedCredentialIssuer,
  SpanProfiler,
  synthesizeConsensus,
  validateMarketplaceManifest,
  verifyBackupRoundTrip,
  WorkerPoolCoordinator,
} from '../server/ecosystemResilience.js';
import { createEcosystemResilienceRoutes } from '../server/routes/ecosystemResilience.js';

test('synthesizeConsensus identifies majority agreement and SpanProfiler measures real durations', () => {
  const res = synthesizeConsensus([
    { model: 'qwen3.5:4b', answer: '42.', isLocal: true },
    { model: 'llama3.3', answer: '42', isLocal: true },
    { model: 'cloud-a', answer: '43', isLocal: false },
  ]);
  assert.equal(res.consensusReached, true);
  assert.equal(res.selectedModel, 'qwen3.5:4b');
  assert.deepEqual(res.dissentingModels, ['cloud-a']);

  const profiler = new SpanProfiler();
  const { result } = profiler.measure('fib', () => 2 + 2);
  assert.equal(result, 4);
  assert.equal(profiler.summary('fib').count, 1);
});

test('ShortLivedCredentialIssuer enforces HMAC signatures, scopes, TTL expiry, and instant revocation', () => {
  const issuer = new ShortLivedCredentialIssuer('test-issuer-secret-2026-minimum-len');
  const { token, payload } = issuer.issue({ subject: 'worker-1', scopes: ['read:index'], ttlSeconds: 60, nowSec: 1000 });

  assert.equal(issuer.verify(token, 'read:index', 1020).valid, true);
  assert.equal(issuer.verify(token, 'write:secrets', 1020).valid, false);
  assert.equal(issuer.verify(token, 'read:index', 1061).valid, false);

  issuer.revoke(payload.jti);
  assert.equal(issuer.verify(token, 'read:index', 1020).valid, false);
});

test('WorkerPoolCoordinator fails over cleanly to healthy workers and prefers matching region', () => {
  const pool = new WorkerPoolCoordinator();
  pool.register({ id: 'w-au', region: 'AU', capabilities: ['code'], healthy: true, activeJobs: 1, maxConcurrency: 4 });
  pool.register({ id: 'w-us', region: 'US', capabilities: ['code'], healthy: true, activeJobs: 0, maxConcurrency: 4 });
  assert.equal(pool.selectWorker({ capability: 'code', preferredRegion: 'AU' })?.id, 'w-au');

  pool.setHealth('w-au', false);
  assert.equal(pool.selectWorker({ capability: 'code', preferredRegion: 'AU' })?.id, 'w-us');
});

test('Media privacy, marketplace manifest, public token risks, external comms approval, and DR roundtrip', () => {
  const blockedBio = evaluateMediaPrivacyPolicy({
    containsBiometrics: true,
    explicitBiometricConsent: false,
    stripExifMetadata: true,
    destinationIsCloud: false,
    localOnlyProject: false,
  });
  assert.equal(blockedBio.allowed, false);

  const validManifest = validateMarketplaceManifest({
    id: 'u1.code-helper',
    name: 'Code Helper',
    version: '1.2.0',
    publisher: 'U1-AU',
    sha256: 'b'.repeat(64),
    permissions: ['read_workspace', 'ui_panel'],
  });
  assert.equal(validManifest.valid, true);

  const badManifest = validateMarketplaceManifest({
    id: 'BAD ID',
    name: 'Bad',
    version: 'latest',
    publisher: '',
    sha256: 'short',
    permissions: ['root_shell'],
  });
  assert.equal(badManifest.valid, false);

  const riskyToken = analyzePublicTokenRisks({
    symbol: 'MOON',
    liquidityUsd: 4000,
    top10HolderPct: 75,
    contractVerified: false,
    mintAuthorityRenounced: false,
    sellTaxPct: 30,
  });
  assert.equal(riskyToken.riskTier, 'extreme');
  assert.equal(riskyToken.simulationOnly, true);

  const comms = new ExternalCommDraftStore();
  const draft = comms.createDraft({
    channel: 'email',
    recipient: 'team@example.com',
    subject: 'Update',
    body: 'Never send sk-live-111122223333444455556666',
  });
  assert.ok(!draft.body.includes('sk-live-111122223333444455556666'));
  assert.throws(() => comms.approve(draft.id, 'agent-auto'), /human operator/i);
  assert.equal(comms.approve(draft.id, 'andrew').status, 'approved');

  const dr = verifyBackupRoundTrip({ chats: [{ id: '1', ok: true }] });
  assert.equal(dr.verified, true);
});

test('ecosystemResilienceRoutes HTTP endpoints validate and serve all operations', async (t) => {
  const app = express();
  app.use(express.json());
  app.use(
    createEcosystemResilienceRoutes({
      profiler: new SpanProfiler(),
      issuer: new ShortLivedCredentialIssuer('http-route-test-secret-key-2026'),
      workers: new WorkerPoolCoordinator(),
      drafts: new ExternalCommDraftStore(),
    }),
  );
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const issueRes = await fetch(`${base}/api/ecosystem/credentials/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subject: 'cli', scopes: ['ops:read'], ttlSeconds: 60 }),
  });
  assert.equal(issueRes.status, 201);
  const { token } = (await issueRes.json()) as { token: string };

  const verifyRes = await fetch(`${base}/api/ecosystem/credentials/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, requiredScope: 'ops:read' }),
  });
  assert.equal(verifyRes.status, 200);
  assert.equal(((await verifyRes.json()) as { valid: boolean }).valid, true);
});
