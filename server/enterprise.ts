import crypto from 'node:crypto';
import { redactSensitiveText } from './trustCenter.js';

// ---------------------------------------------------------------------------
// 1. Role-Based Access Control (RBAC) Engine
// ---------------------------------------------------------------------------

export type RbacRole = 'owner' | 'admin' | 'editor' | 'auditor' | 'viewer';

export type RbacPermission =
  | 'chat:read'
  | 'chat:write'
  | 'settings:write'
  | 'secrets:manage'
  | 'audit:read'
  | 'billing:manage'
  | 'export:data'
  | 'security:contain'
  | 'admin:tenants';

export interface RbacPrincipal {
  id: string;
  tenantId: string;
  role: RbacRole;
  explicitDeny?: RbacPermission[];
}

export interface RbacAuditRecord {
  at: string;
  principalId: string;
  tenantId: string;
  role: RbacRole;
  permission: RbacPermission;
  allowed: boolean;
  reason: string;
}

const ROLE_PERMISSIONS: Record<RbacRole, ReadonlySet<RbacPermission>> = {
  owner: new Set<RbacPermission>([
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
  admin: new Set<RbacPermission>([
    'chat:read',
    'chat:write',
    'settings:write',
    'secrets:manage',
    'audit:read',
    'export:data',
    'security:contain',
  ]),
  editor: new Set<RbacPermission>(['chat:read', 'chat:write', 'export:data']),
  auditor: new Set<RbacPermission>(['chat:read', 'audit:read', 'export:data']),
  viewer: new Set<RbacPermission>(['chat:read']),
};

export class RbacEngine {
  private readonly auditTrail: RbacAuditRecord[] = [];

  check(principal: RbacPrincipal, permission: RbacPermission): { allowed: boolean; reason: string } {
    let allowed = false;
    let reason = '';

    if (!principal.id?.trim() || !principal.tenantId?.trim()) {
      reason = 'Principal identity and tenantId are required.';
    } else if (principal.explicitDeny?.includes(permission)) {
      reason = `Explicit deny overrides role "${principal.role}" for "${permission}".`;
    } else if (ROLE_PERMISSIONS[principal.role]?.has(permission)) {
      allowed = true;
      reason = `Granted by role "${principal.role}".`;
    } else {
      reason = `Role "${principal.role}" does not hold permission "${permission}".`;
    }

    this.auditTrail.push({
      at: new Date().toISOString(),
      principalId: principal.id,
      tenantId: principal.tenantId,
      role: principal.role,
      permission,
      allowed,
      reason,
    });
    if (this.auditTrail.length > 500) this.auditTrail.shift();
    return { allowed, reason };
  }

  getAuditLog(): RbacAuditRecord[] {
    return this.auditTrail.map((r) => ({ ...r }));
  }
}

// ---------------------------------------------------------------------------
// 2. Tenant Isolation & Regional Data Sovereignty
// ---------------------------------------------------------------------------

export class TenantIsolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantIsolationError';
  }
}

export function assertTenantScope(
  actorTenantId: string | undefined,
  resourceTenantId: string | undefined,
  action = 'access',
): void {
  const actor = String(actorTenantId ?? '').trim();
  const resource = String(resourceTenantId ?? '').trim();
  if (!actor || !resource) {
    throw new TenantIsolationError(`Missing tenant scope for ${action}.`);
  }
  if (actor !== resource) {
    throw new TenantIsolationError(
      `Cross-tenant ${action} denied: actor tenant "${actor}" cannot access resource tenant "${resource}".`,
    );
  }
}

export type SovereigntyRegion = 'AU' | 'US' | 'EU' | 'UK' | 'APAC';

export interface SovereigntyDecision {
  allowed: boolean;
  sourceRegion: SovereigntyRegion;
  destinationRegion: SovereigntyRegion;
  reason: string;
}

export function assertDataSovereignty(
  sourceRegion: SovereigntyRegion,
  destinationRegion: SovereigntyRegion,
  allowCrossRegionTransfer = false,
): SovereigntyDecision {
  if (sourceRegion === destinationRegion) {
    return {
      allowed: true,
      sourceRegion,
      destinationRegion,
      reason: `Data remains inside sovereign region ${sourceRegion}.`,
    };
  }
  if (allowCrossRegionTransfer) {
    return {
      allowed: true,
      sourceRegion,
      destinationRegion,
      reason: `Cross-region transfer ${sourceRegion} -> ${destinationRegion} permitted under explicit transfer authorization.`,
    };
  }
  return {
    allowed: false,
    sourceRegion,
    destinationRegion,
    reason: `Cross-region transfer from ${sourceRegion} to ${destinationRegion} blocked by data sovereignty policy.`,
  };
}

// ---------------------------------------------------------------------------
// 3. Billing Entitlement Registry + PCI Zero-Raw-Card Guard
// ---------------------------------------------------------------------------

export type PlanTier = 'free' | 'pro' | 'team' | 'enterprise';

export interface TenantEntitlement {
  tenantId: string;
  plan: PlanTier;
  seats: number;
  activeSeats: number;
  features: string[];
  updatedAt: string;
}

const PLAN_FEATURES: Record<PlanTier, string[]> = {
  free: ['local-models', 'chat', 'code-workspace'],
  pro: ['local-models', 'chat', 'code-workspace', 'cloud-routing', 'mission-control', 'evidence-passport'],
  team: [
    'local-models',
    'chat',
    'code-workspace',
    'cloud-routing',
    'mission-control',
    'evidence-passport',
    'rbac',
    'shared-knowledge',
  ],
  enterprise: [
    'local-models',
    'chat',
    'code-workspace',
    'cloud-routing',
    'mission-control',
    'evidence-passport',
    'rbac',
    'shared-knowledge',
    'data-sovereignty',
    'deletion-receipts',
    'sbom-compliance',
  ],
};

function luhnCheck(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19 || /^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (dbl) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

export class RawCardDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RawCardDataError';
  }
}

/** Rejects payloads containing raw payment card numbers (PAN), CVV/CVC fields, or track data. */
export function assertNoRawCardData(payload: unknown): void {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload ?? '');
  if (/"(?:cvv|cvc|securityCode|cardNumber|pan|track1|track2)"\s*:/i.test(serialized)) {
    throw new RawCardDataError('Raw payment card or CVV fields are prohibited; use tokenized payment provider IDs only.');
  }
  const panCandidates = serialized.match(/(?:\d[ -]?){13,19}/g) ?? [];
  for (const candidate of panCandidates) {
    const digits = candidate.replace(/\D/g, '');
    if (luhnCheck(digits)) {
      throw new RawCardDataError('Potential raw payment card number (PAN) detected and blocked.');
    }
  }
}

export class EntitlementRegistry {
  private readonly records = new Map<string, TenantEntitlement>();

  setPlan(tenantId: string, plan: PlanTier, seats = 1, activeSeats = 1): TenantEntitlement {
    const cleanTenant = tenantId.trim();
    if (!cleanTenant) throw new Error('tenantId is required.');
    if (seats < 1 || activeSeats < 0 || activeSeats > seats) {
      throw new Error('Invalid seat allocation: activeSeats must be between 0 and seats.');
    }
    const entry: TenantEntitlement = {
      tenantId: cleanTenant,
      plan,
      seats,
      activeSeats,
      features: [...PLAN_FEATURES[plan]],
      updatedAt: new Date().toISOString(),
    };
    this.records.set(cleanTenant, entry);
    return { ...entry, features: [...entry.features] };
  }

  get(tenantId: string): TenantEntitlement | undefined {
    const entry = this.records.get(tenantId);
    return entry ? { ...entry, features: [...entry.features] } : undefined;
  }

  hasFeature(tenantId: string, feature: string): boolean {
    return this.records.get(tenantId)?.features.includes(feature) ?? false;
  }
}

// ---------------------------------------------------------------------------
// 4. Webhook Idempotency Store
// ---------------------------------------------------------------------------

export type WebhookIdempotencyOutcome = 'accepted' | 'duplicate' | 'conflict';

export interface WebhookIdempotencyResult {
  eventId: string;
  outcome: WebhookIdempotencyOutcome;
  payloadSha256: string;
  firstSeenAt: string;
}

export class WebhookIdempotencyStore {
  private readonly seen = new Map<string, { payloadSha256: string; firstSeenAt: string; expiresAt: number }>();

  constructor(private readonly ttlMs = 24 * 60 * 60 * 1000) {}

  register(eventId: string, payload: unknown, nowMs = Date.now()): WebhookIdempotencyResult {
    const cleanId = eventId.trim();
    if (!cleanId) throw new Error('Webhook eventId is required.');
    this.prune(nowMs);

    const payloadSha256 = crypto
      .createHash('sha256')
      .update(typeof payload === 'string' ? payload : JSON.stringify(payload ?? null))
      .digest('hex');

    const existing = this.seen.get(cleanId);
    if (!existing) {
      const firstSeenAt = new Date(nowMs).toISOString();
      this.seen.set(cleanId, { payloadSha256, firstSeenAt, expiresAt: nowMs + this.ttlMs });
      return { eventId: cleanId, outcome: 'accepted', payloadSha256, firstSeenAt };
    }
    if (existing.payloadSha256 === payloadSha256) {
      return { eventId: cleanId, outcome: 'duplicate', payloadSha256, firstSeenAt: existing.firstSeenAt };
    }
    return { eventId: cleanId, outcome: 'conflict', payloadSha256, firstSeenAt: existing.firstSeenAt };
  }

  prune(nowMs = Date.now()): number {
    let removed = 0;
    for (const [id, entry] of this.seen.entries()) {
      if (entry.expiresAt <= nowMs) {
        this.seen.delete(id);
        removed += 1;
      }
    }
    return removed;
  }
}

// ---------------------------------------------------------------------------
// 5. Portable Intelligence Export + Cryptographic Deletion Receipts
// ---------------------------------------------------------------------------

export interface PortableExportInput {
  tenantId: string;
  subjectId: string;
  conversations?: unknown[];
  memories?: unknown[];
  playbooks?: unknown[];
  workflows?: unknown[];
}

export interface PortableIntelligenceExport {
  schemaVersion: '1.0.0';
  format: 'u1-portable-intelligence';
  exportedAt: string;
  tenantId: string;
  subjectId: string;
  counts: {
    conversations: number;
    memories: number;
    playbooks: number;
    workflows: number;
  };
  redactedSecretsCount: number;
  payload: {
    conversations: unknown[];
    memories: unknown[];
    playbooks: unknown[];
    workflows: unknown[];
  };
  integritySha256: string;
}

function redactRecursive(value: unknown, counter: { count: number }): unknown {
  if (typeof value === 'string') {
    const res = redactSensitiveText(value);
    counter.count += res.findings.length;
    return res.redactedPreview;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactRecursive(item, counter));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactRecursive(v, counter);
    }
    return out;
  }
  return value;
}

export function exportPortableIntelligence(input: PortableExportInput): PortableIntelligenceExport {
  const tenantId = input.tenantId.trim();
  const subjectId = input.subjectId.trim();
  if (!tenantId || !subjectId) {
    throw new Error('tenantId and subjectId are required for portable export.');
  }
  const counter = { count: 0 };
  const payload = {
    conversations: redactRecursive(input.conversations ?? [], counter) as unknown[],
    memories: redactRecursive(input.memories ?? [], counter) as unknown[],
    playbooks: redactRecursive(input.playbooks ?? [], counter) as unknown[],
    workflows: redactRecursive(input.workflows ?? [], counter) as unknown[],
  };
  const exportedAt = new Date().toISOString();
  const counts = {
    conversations: payload.conversations.length,
    memories: payload.memories.length,
    playbooks: payload.playbooks.length,
    workflows: payload.workflows.length,
  };
  const integritySha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify({ schemaVersion: '1.0.0', tenantId, subjectId, exportedAt, counts, payload }))
    .digest('hex');

  return {
    schemaVersion: '1.0.0',
    format: 'u1-portable-intelligence',
    exportedAt,
    tenantId,
    subjectId,
    counts,
    redactedSecretsCount: counter.count,
    payload,
    integritySha256,
  };
}

export interface DeletionReceiptInput {
  tenantId: string;
  subjectId: string;
  scope: string[];
  deletedCounts: Record<string, number>;
}

export interface DeletionReceipt {
  receiptId: string;
  tenantId: string;
  subjectId: string;
  scope: string[];
  deletedCounts: Record<string, number>;
  deletedAt: string;
  signatureHmacSha256: string;
}

function canonicalDeletionPayload(receipt: Omit<DeletionReceipt, 'signatureHmacSha256'>): string {
  const sortedCounts: Record<string, number> = {};
  for (const key of Object.keys(receipt.deletedCounts).sort()) {
    sortedCounts[key] = receipt.deletedCounts[key];
  }
  return JSON.stringify({
    receiptId: receipt.receiptId,
    tenantId: receipt.tenantId,
    subjectId: receipt.subjectId,
    scope: [...receipt.scope].sort(),
    deletedCounts: sortedCounts,
    deletedAt: receipt.deletedAt,
  });
}

export function issueDeletionReceipt(input: DeletionReceiptInput, signingSecret: string): DeletionReceipt {
  if (!signingSecret || signingSecret.length < 16) {
    throw new Error('Deletion receipt signing secret must be at least 16 characters.');
  }
  const unsigned: Omit<DeletionReceipt, 'signatureHmacSha256'> = {
    receiptId: crypto.randomUUID(),
    tenantId: input.tenantId.trim(),
    subjectId: input.subjectId.trim(),
    scope: [...input.scope],
    deletedCounts: { ...input.deletedCounts },
    deletedAt: new Date().toISOString(),
  };
  if (!unsigned.tenantId || !unsigned.subjectId || unsigned.scope.length === 0) {
    throw new Error('tenantId, subjectId, and at least one deletion scope are required.');
  }
  const signatureHmacSha256 = crypto
    .createHmac('sha256', signingSecret)
    .update(canonicalDeletionPayload(unsigned))
    .digest('hex');
  return { ...unsigned, signatureHmacSha256 };
}

export function verifyDeletionReceipt(receipt: DeletionReceipt, signingSecret: string): boolean {
  if (!signingSecret || !receipt?.signatureHmacSha256) return false;
  const { signatureHmacSha256, ...unsigned } = receipt;
  const expected = crypto
    .createHmac('sha256', signingSecret)
    .update(canonicalDeletionPayload(unsigned))
    .digest('hex');
  const a = Buffer.from(signatureHmacSha256, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const defaultRbacEngine = new RbacEngine();
export const defaultEntitlementRegistry = new EntitlementRegistry();
export const defaultWebhookIdempotencyStore = new WebhookIdempotencyStore();
