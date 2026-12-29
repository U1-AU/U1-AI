import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import {
  assertDataSovereignty,
  assertNoRawCardData,
  assertTenantScope,
  EntitlementRegistry,
  exportPortableIntelligence,
  issueDeletionReceipt,
  RawCardDataError,
  RbacEngine,
  TenantIsolationError,
  verifyDeletionReceipt,
  WebhookIdempotencyStore,
} from '../server/enterprise.js';
import { formatRegionalValue, translateWithFallback } from '../server/localization.js';
import { createEnterpriseRoutes } from '../server/routes/enterprise.js';

test('RbacEngine enforces role permissions and explicit deny overrides with audit trail', () => {
  const rbac = new RbacEngine();
  assert.equal(
    rbac.check({ id: 'u1', tenantId: 't1', role: 'viewer' }, 'chat:read').allowed,
    true,
  );
  assert.equal(
    rbac.check({ id: 'u1', tenantId: 't1', role: 'viewer' }, 'secrets:manage').allowed,
    false,
  );
  assert.equal(
    rbac.check(
      { id: 'u2', tenantId: 't1', role: 'owner', explicitDeny: ['billing:manage'] },
      'billing:manage',
    ).allowed,
    false,
  );
  assert.equal(rbac.getAuditLog().length, 3);
});

test('assertTenantScope and assertDataSovereignty enforce strict isolation boundaries', () => {
  assert.doesNotThrow(() => assertTenantScope('org-au', 'org-au', 'read'));
  assert.throws(() => assertTenantScope('org-au', 'org-us', 'read'), TenantIsolationError);

  const same = assertDataSovereignty('AU', 'AU');
  assert.equal(same.allowed, true);
  const crossBlocked = assertDataSovereignty('AU', 'US', false);
  assert.equal(crossBlocked.allowed, false);
  const crossExplicit = assertDataSovereignty('AU', 'EU', true);
  assert.equal(crossExplicit.allowed, true);
});

test('EntitlementRegistry manages plans and assertNoRawCardData blocks PAN/CVV fields', () => {
  const reg = new EntitlementRegistry();
  const ent = reg.setPlan('acme', 'enterprise', 25, 10);
  assert.equal(ent.plan, 'enterprise');
  assert.equal(reg.hasFeature('acme', 'data-sovereignty'), true);
  assert.throws(() => reg.setPlan('acme', 'pro', 5, 10), /Invalid seat/);

  assert.doesNotThrow(() => assertNoRawCardData({ customerId: 'cus_123', paymentMethodId: 'pm_abc' }));
  assert.throws(() => assertNoRawCardData({ cvv: '123' }), RawCardDataError);
  assert.throws(() => assertNoRawCardData('card 4111-1111-1111-1111'), RawCardDataError);
});

test('WebhookIdempotencyStore distinguishes accepted, duplicate, and conflicting payloads', () => {
  const store = new WebhookIdempotencyStore(1000);
  const first = store.register('evt_1', { status: 'paid' }, 100);
  assert.equal(first.outcome, 'accepted');
  const dup = store.register('evt_1', { status: 'paid' }, 200);
  assert.equal(dup.outcome, 'duplicate');
  const conflict = store.register('evt_1', { status: 'refunded' }, 300);
  assert.equal(conflict.outcome, 'conflict');

  const afterExpiry = store.register('evt_1', { status: 'refunded' }, 2000);
  assert.equal(afterExpiry.outcome, 'accepted');
});

test('exportPortableIntelligence redacts secrets and deletion receipts verify tamper-resistance', () => {
  const exported = exportPortableIntelligence({
    tenantId: 't-au',
    subjectId: 'user-42',
    memories: [{ note: 'Key sk-live-999988887777666655554444' }],
  });
  assert.equal(exported.schemaVersion, '1.0.0');
  assert.equal(exported.counts.memories, 1);
  assert.ok(exported.redactedSecretsCount >= 1);
  assert.ok(!JSON.stringify(exported.payload).includes('sk-live-999988887777666655554444'));
  assert.equal(exported.integritySha256.length, 64);

  const secret = 'test-signing-secret-at-least-32-chars!!';
  const receipt = issueDeletionReceipt(
    { tenantId: 't-au', subjectId: 'user-42', scope: ['chats', 'memories'], deletedCounts: { chats: 4, memories: 2 } },
    secret,
  );
  assert.equal(verifyDeletionReceipt(receipt, secret), true);
  assert.equal(verifyDeletionReceipt({ ...receipt, deletedCounts: { chats: 99, memories: 2 } }, secret), false);
});

test('localization formats regional currencies/dates across AU/US/UK/EU/JP and falls back deterministically', () => {
  const aud = formatRegionalValue({ kind: 'currency', value: 1250.5, region: 'AU' });
  assert.equal(aud.locale, 'en-AU');
  assert.match(aud.formatted, /1,250\.50/);

  const jpy = formatRegionalValue({ kind: 'currency', value: 1500, region: 'JP' });
  assert.equal(jpy.locale, 'ja-JP');

  const dateUk = formatRegionalValue({ kind: 'date', value: '2026-12-29T00:00:00Z', region: 'UK' });
  assert.match(dateUk.formatted, /2026/);

  const directJp = translateWithFallback('status.ready', 'JP');
  assert.equal(directJp.fallbackUsed, false);
  assert.equal(directJp.resolvedRegion, 'JP');

  const fallbackNz = translateWithFallback('update.available', 'NZ', { count: 3 });
  assert.equal(fallbackNz.fallbackUsed, true);
  assert.equal(fallbackNz.resolvedRegion, 'AU');
  assert.match(fallbackNz.text, /3 changes/);
});

test('enterpriseRoutes HTTP endpoints enforce tenant isolation, sovereignty, and receipt verification', async (t) => {
  const app = express();
  app.use(express.json());
  app.use(
    createEnterpriseRoutes({
      rbac: new RbacEngine(),
      entitlements: new EntitlementRegistry(),
      webhooks: new WebhookIdempotencyStore(),
      signingSecret: 'enterprise-route-test-secret-key-2026',
    }),
  );
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const crossTenant = await fetch(`${base}/api/enterprise/rbac/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      principal: { id: 'u1', tenantId: 'tenant-a', role: 'owner' },
      permission: 'chat:read',
      resourceTenantId: 'tenant-b',
    }),
  });
  assert.equal(crossTenant.status, 403);

  const receiptRes = await fetch(`${base}/api/enterprise/deletion-receipt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tenantId: 'tenant-a',
      subjectId: 'user-1',
      scope: ['chats'],
      deletedCounts: { chats: 2 },
    }),
  });
  assert.equal(receiptRes.status, 201);
  const { receipt } = (await receiptRes.json()) as { receipt: Record<string, unknown> };

  const verifyRes = await fetch(`${base}/api/enterprise/deletion-receipt/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(receipt),
  });
  assert.equal(verifyRes.status, 200);
  assert.equal(((await verifyRes.json()) as { valid: boolean }).valid, true);
});
