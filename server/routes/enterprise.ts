import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import {
  assertDataSovereignty,
  assertNoRawCardData,
  assertTenantScope,
  defaultEntitlementRegistry,
  defaultRbacEngine,
  defaultWebhookIdempotencyStore,
  exportPortableIntelligence,
  issueDeletionReceipt,
  verifyDeletionReceipt,
  type EntitlementRegistry,
  type RbacEngine,
  type WebhookIdempotencyStore,
} from '../enterprise.js';
import { formatRegionalValue, REGION_PROFILES, translateWithFallback } from '../localization.js';

const rbacCheckSchema = z.object({
  principal: z.object({
    id: z.string().min(1).max(120),
    tenantId: z.string().min(1).max(120),
    role: z.enum(['owner', 'admin', 'editor', 'auditor', 'viewer']),
    explicitDeny: z
      .array(
        z.enum([
          'chat:read',
          'chat:write',
          'settings:write',
          'secrets:manage',
          'audit:read',
          'billing:manage',
          'export:data',
          'security:contain',
          'admin:tenants',
        ]),
      )
      .optional(),
  }),
  permission: z.enum([
    'chat:read',
    'chat:write',
    'settings:write',
    'secrets:manage',
    'audit:read',
    'billing:manage',
    'export:data',
    'security:contain',
    'admin:tenants',
  ]),
  resourceTenantId: z.string().min(1).max(120).optional(),
});

const sovereigntySchema = z.object({
  sourceRegion: z.enum(['AU', 'US', 'EU', 'UK', 'APAC']),
  destinationRegion: z.enum(['AU', 'US', 'EU', 'UK', 'APAC']),
  allowCrossRegionTransfer: z.boolean().optional(),
});

const entitlementSchema = z.object({
  tenantId: z.string().trim().min(1).max(120),
  plan: z.enum(['free', 'pro', 'team', 'enterprise']),
  seats: z.number().int().min(1).max(100_000).optional(),
  activeSeats: z.number().int().min(0).max(100_000).optional(),
  billingMetadata: z.record(z.string(), z.unknown()).optional(),
});

const webhookSchema = z.object({
  eventId: z.string().trim().min(1).max(200),
  payload: z.unknown(),
});

const portableExportSchema = z.object({
  tenantId: z.string().trim().min(1).max(120),
  subjectId: z.string().trim().min(1).max(120),
  conversations: z.array(z.unknown()).max(500).optional(),
  memories: z.array(z.unknown()).max(1000).optional(),
  playbooks: z.array(z.unknown()).max(500).optional(),
  workflows: z.array(z.unknown()).max(500).optional(),
});

const deletionReceiptSchema = z.object({
  tenantId: z.string().trim().min(1).max(120),
  subjectId: z.string().trim().min(1).max(120),
  scope: z.array(z.string().trim().min(1).max(120)).min(1).max(50),
  deletedCounts: z.record(z.string(), z.number().int().min(0)),
});

const verifyReceiptSchema = z.object({
  receiptId: z.string().min(1),
  tenantId: z.string().min(1),
  subjectId: z.string().min(1),
  scope: z.array(z.string()),
  deletedCounts: z.record(z.string(), z.number()),
  deletedAt: z.string().min(1),
  signatureHmacSha256: z.string().min(1),
});

const formatSchema = z.object({
  kind: z.enum(['currency', 'number', 'percent', 'date']),
  value: z.union([z.number(), z.string()]),
  region: z.enum(['AU', 'US', 'UK', 'EU', 'NZ', 'CA', 'JP', 'SG']),
  timeZone: z.string().max(80).optional(),
});

const translateSchema = z.object({
  key: z.string().min(1).max(120),
  region: z.enum(['AU', 'US', 'UK', 'EU', 'NZ', 'CA', 'JP', 'SG']),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});

export function createEnterpriseRoutes(options: {
  rbac?: RbacEngine;
  entitlements?: EntitlementRegistry;
  webhooks?: WebhookIdempotencyStore;
  signingSecret?: string;
} = {}): express.Router {
  const router = express.Router();
  const rbac = options.rbac ?? defaultRbacEngine;
  const entitlements = options.entitlements ?? defaultEntitlementRegistry;
  const webhooks = options.webhooks ?? defaultWebhookIdempotencyStore;
  const signingSecret = options.signingSecret ?? crypto.randomBytes(32).toString('hex');

  router.post('/api/enterprise/rbac/check', (req, res) => {
    const parsed = rbacCheckSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid RBAC request.' });
      return;
    }
    if (parsed.data.resourceTenantId) {
      try {
        assertTenantScope(parsed.data.principal.tenantId, parsed.data.resourceTenantId, parsed.data.permission);
      } catch (err) {
        res.status(403).json({ allowed: false, reason: err instanceof Error ? err.message : String(err) });
        return;
      }
    }
    const decision = rbac.check(parsed.data.principal, parsed.data.permission);
    res.json(decision);
  });

  router.post('/api/enterprise/sovereignty/check', (req, res) => {
    const parsed = sovereigntySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid sovereignty check.' });
      return;
    }
    const result = assertDataSovereignty(
      parsed.data.sourceRegion,
      parsed.data.destinationRegion,
      parsed.data.allowCrossRegionTransfer ?? false,
    );
    res.status(result.allowed ? 200 : 403).json(result);
  });

  router.post('/api/enterprise/entitlements', (req, res) => {
    const parsed = entitlementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid entitlement payload.' });
      return;
    }
    try {
      assertNoRawCardData(parsed.data);
      const record = entitlements.setPlan(
        parsed.data.tenantId,
        parsed.data.plan,
        parsed.data.seats ?? 1,
        parsed.data.activeSeats ?? 1,
      );
      res.json({ entitlement: record });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/enterprise/webhooks/idempotency', (req, res) => {
    const parsed = webhookSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid webhook payload.' });
      return;
    }
    try {
      assertNoRawCardData(parsed.data.payload);
      const result = webhooks.register(parsed.data.eventId, parsed.data.payload);
      res.status(result.outcome === 'conflict' ? 409 : 200).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/enterprise/export', (req, res) => {
    const parsed = portableExportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid export request.' });
      return;
    }
    res.json(exportPortableIntelligence(parsed.data));
  });

  router.post('/api/enterprise/deletion-receipt', (req, res) => {
    const parsed = deletionReceiptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid deletion receipt request.' });
      return;
    }
    res.status(201).json({ receipt: issueDeletionReceipt(parsed.data, signingSecret) });
  });

  router.post('/api/enterprise/deletion-receipt/verify', (req, res) => {
    const parsed = verifyReceiptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid receipt format.' });
      return;
    }
    res.json({ valid: verifyDeletionReceipt(parsed.data, signingSecret) });
  });

  router.get('/api/localization/regions', (_req, res) => {
    res.json({ regions: Object.values(REGION_PROFILES) });
  });

  router.post('/api/localization/format', (req, res) => {
    const parsed = formatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid format request.' });
      return;
    }
    try {
      res.json(formatRegionalValue(parsed.data));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/localization/translate', (req, res) => {
    const parsed = translateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid translate request.' });
      return;
    }
    res.json(translateWithFallback(parsed.data.key, parsed.data.region, parsed.data.params));
  });

  return router;
}

export const enterpriseRoutes = createEnterpriseRoutes();
