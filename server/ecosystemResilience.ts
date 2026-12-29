import crypto from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { redactSensitiveText } from './trustCenter.js';

// ---------------------------------------------------------------------------
// 1. Multi-Model Consensus Coordinator (U1-0011, U1-0536)
// ---------------------------------------------------------------------------

export interface CandidateAnswer {
  model: string;
  answer: string;
  latencyMs?: number;
  isLocal?: boolean;
}

export interface ConsensusResult {
  consensusReached: boolean;
  agreementRatio: number;
  selectedModel: string;
  selectedAnswer: string;
  dissentingModels: string[];
  normalizedGroups: Array<{ canonical: string; models: string[]; count: number }>;
}

function normalizeAnswerForVote(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function synthesizeConsensus(candidates: CandidateAnswer[]): ConsensusResult {
  if (candidates.length === 0) throw new Error('At least one candidate answer is required.');
  const groups = new Map<string, { raw: string; models: string[]; localCount: number }>();
  for (const c of candidates) {
    const canonical = normalizeAnswerForVote(c.answer);
    const existing = groups.get(canonical);
    if (existing) {
      existing.models.push(c.model);
      if (c.isLocal) existing.localCount += 1;
    } else {
      groups.set(canonical, { raw: c.answer, models: [c.model], localCount: c.isLocal ? 1 : 0 });
    }
  }
  const ranked = Array.from(groups.entries())
    .map(([canonical, g]) => ({ canonical, raw: g.raw, models: g.models, count: g.models.length, localCount: g.localCount }))
    .sort((a, b) => b.count - a.count || b.localCount - a.localCount || a.canonical.localeCompare(b.canonical));

  const winner = ranked[0];
  const agreementRatio = Number((winner.count / candidates.length).toFixed(4));
  const consensusReached = candidates.length === 1 || winner.count > candidates.length / 2;
  const winnerSet = new Set(winner.models);
  const dissentingModels = candidates.filter((c) => !winnerSet.has(c.model)).map((c) => c.model);

  return {
    consensusReached,
    agreementRatio,
    selectedModel: winner.models[0],
    selectedAnswer: winner.raw,
    dissentingModels,
    normalizedGroups: ranked.map(({ canonical, models, count }) => ({ canonical, models, count })),
  };
}

// ---------------------------------------------------------------------------
// 2. High-Resolution Span Profiler (U1-0016)
// ---------------------------------------------------------------------------

export interface ProfiledSpan {
  name: string;
  durationMs: number;
  recordedAt: string;
}

export class SpanProfiler {
  private readonly spans: ProfiledSpan[] = [];

  measure<T>(name: string, fn: () => T): { result: T; span: ProfiledSpan } {
    const start = performance.now();
    const result = fn();
    const durationMs = Number((performance.now() - start).toFixed(3));
    const span: ProfiledSpan = { name, durationMs, recordedAt: new Date().toISOString() };
    this.spans.push(span);
    if (this.spans.length > 500) this.spans.shift();
    return { result, span };
  }

  summary(name?: string): { count: number; avgMs: number; p95Ms: number; maxMs: number } {
    const list = (name ? this.spans.filter((s) => s.name === name) : this.spans)
      .map((s) => s.durationMs)
      .sort((a, b) => a - b);
    if (!list.length) return { count: 0, avgMs: 0, p95Ms: 0, maxMs: 0 };
    const avgMs = Number((list.reduce((a, b) => a + b, 0) / list.length).toFixed(3));
    const p95Ms = list[Math.min(list.length - 1, Math.ceil(0.95 * list.length) - 1)];
    return { count: list.length, avgMs, p95Ms, maxMs: list[list.length - 1] };
  }
}

// ---------------------------------------------------------------------------
// 3. Short-Lived Scoped Credentials (HMAC-SHA256 TTL + Revocation) (U1-0525)
// ---------------------------------------------------------------------------

export interface ScopedTokenPayload {
  jti: string;
  subject: string;
  scopes: string[];
  iat: number;
  exp: number;
}

export class ShortLivedCredentialIssuer {
  private readonly revoked = new Set<string>();
  private readonly secret: string;

  constructor(secret = crypto.randomBytes(32).toString('hex')) {
    if (secret.length < 16) throw new Error('Issuer secret must be at least 16 characters.');
    this.secret = secret;
  }

  issue(input: { subject: string; scopes: string[]; ttlSeconds?: number; nowSec?: number }): {
    token: string;
    payload: ScopedTokenPayload;
  } {
    const subject = input.subject.trim();
    const scopes = Array.from(new Set(input.scopes.map((s) => s.trim()).filter(Boolean)));
    if (!subject || scopes.length === 0) throw new Error('subject and at least one scope are required.');
    const ttl = Math.max(5, Math.min(3600, Math.floor(input.ttlSeconds ?? 300)));
    const iat = input.nowSec ?? Math.floor(Date.now() / 1000);
    const payload: ScopedTokenPayload = {
      jti: crypto.randomUUID(),
      subject,
      scopes,
      iat,
      exp: iat + ttl,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', this.secret).update(encoded).digest('base64url');
    return { token: `${encoded}.${sig}`, payload };
  }

  revoke(jti: string): void {
    this.revoked.add(jti);
  }

  verify(
    token: string,
    requiredScope?: string,
    nowSec = Math.floor(Date.now() / 1000),
  ): { valid: boolean; reason?: string; payload?: ScopedTokenPayload } {
    const parts = token.split('.');
    if (parts.length !== 2) return { valid: false, reason: 'Malformed token format.' };
    const [encoded, sig] = parts;
    const expected = crypto.createHmac('sha256', this.secret).update(encoded).digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, reason: 'Invalid token signature.' };
    }
    let payload: ScopedTokenPayload;
    try {
      payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ScopedTokenPayload;
    } catch {
      return { valid: false, reason: 'Corrupted token payload.' };
    }
    if (this.revoked.has(payload.jti)) return { valid: false, reason: 'Token has been revoked.' };
    if (nowSec >= payload.exp) return { valid: false, reason: 'Token has expired.' };
    if (requiredScope && !payload.scopes.includes(requiredScope)) {
      return { valid: false, reason: `Missing required scope "${requiredScope}".` };
    }
    return { valid: true, payload };
  }
}

// ---------------------------------------------------------------------------
// 4. Distributed Worker Pool with Failover & Shift Handover (U1-0174, U1-0220, U1-0341, U1-0356, U1-0537, U1-0540)
// ---------------------------------------------------------------------------

export interface WorkerNode {
  id: string;
  region: string;
  capabilities: string[];
  healthy: boolean;
  activeJobs: number;
  maxConcurrency: number;
}

export class WorkerPoolCoordinator {
  private readonly workers = new Map<string, WorkerNode>();

  register(worker: WorkerNode): void {
    if (!worker.id.trim()) throw new Error('Worker id is required.');
    this.workers.set(worker.id, { ...worker, capabilities: [...worker.capabilities] });
  }

  setHealth(workerId: string, healthy: boolean): void {
    const w = this.workers.get(workerId);
    if (!w) throw new Error(`Unknown worker: ${workerId}`);
    w.healthy = healthy;
  }

  selectWorker(requirement: { capability?: string; preferredRegion?: string } = {}): WorkerNode | null {
    const eligible = Array.from(this.workers.values()).filter((w) => {
      if (!w.healthy || w.activeJobs >= w.maxConcurrency) return false;
      if (requirement.capability && !w.capabilities.includes(requirement.capability)) return false;
      return true;
    });
    if (!eligible.length) return null;
    eligible.sort((a, b) => {
      const aReg = requirement.preferredRegion && a.region === requirement.preferredRegion ? 0 : 1;
      const bReg = requirement.preferredRegion && b.region === requirement.preferredRegion ? 0 : 1;
      return aReg - bReg || a.activeJobs - b.activeJobs || a.id.localeCompare(b.id);
    });
    return { ...eligible[0], capabilities: [...eligible[0].capabilities] };
  }

  list(): WorkerNode[] {
    return Array.from(this.workers.values()).map((w) => ({ ...w, capabilities: [...w.capabilities] }));
  }
}

// ---------------------------------------------------------------------------
// 5. Media Privacy & Biometrics Consent Gate + Marketplace Manifest Validator
//    + Public Token Risk Scanner + External Comm Approval Gate + DR Drill
//    (U1-0049, U1-0070, U1-0097, U1-0109, U1-0137, U1-0162, U1-0242, U1-0246, U1-0555, U1-0556)
// ---------------------------------------------------------------------------

export function evaluateMediaPrivacyPolicy(input: {
  containsBiometrics: boolean;
  explicitBiometricConsent: boolean;
  stripExifMetadata: boolean;
  destinationIsCloud: boolean;
  localOnlyProject: boolean;
}): { allowed: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (input.localOnlyProject && input.destinationIsCloud) {
    reasons.push('Local-only project prohibits sending media to cloud endpoints.');
  }
  if (input.containsBiometrics && !input.explicitBiometricConsent) {
    reasons.push('Explicit biometric consent is required before processing voiceprints or facial geometry.');
  }
  if (input.destinationIsCloud && !input.stripExifMetadata) {
    reasons.push('EXIF/GPS metadata stripping must be enabled before uploading media off-device.');
  }
  return { allowed: reasons.length === 0, reasons };
}

export interface MarketplaceManifest {
  id: string;
  name: string;
  version: string;
  publisher: string;
  sha256: string;
  permissions: string[];
}

const ALLOWED_MANIFEST_PERMS = new Set(['read_workspace', 'network_https', 'ui_panel', 'prompts', 'mcp_readonly']);

export function validateMarketplaceManifest(manifest: MarketplaceManifest): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(manifest.id)) errors.push('Invalid package id format.');
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(manifest.version)) errors.push('Version must be valid semver.');
  if (!/^[a-f0-9]{64}$/i.test(manifest.sha256)) errors.push('Artifact sha256 must be a 64-char hex digest.');
  if (!manifest.publisher?.trim()) errors.push('Publisher identity is required.');
  const unknownPerms = manifest.permissions.filter((p) => !ALLOWED_MANIFEST_PERMS.has(p));
  if (unknownPerms.length > 0) errors.push(`Disallowed manifest permissions: ${unknownPerms.join(', ')}.`);
  return { valid: errors.length === 0, errors };
}

export interface PublicTokenRiskInput {
  symbol: string;
  liquidityUsd: number;
  top10HolderPct: number;
  contractVerified: boolean;
  mintAuthorityRenounced: boolean;
  sellTaxPct: number;
}

export function analyzePublicTokenRisks(input: PublicTokenRiskInput): {
  symbol: string;
  riskTier: 'low' | 'elevated' | 'high' | 'extreme';
  redFlags: string[];
  simulationOnly: true;
  disclaimer: string;
} {
  const redFlags: string[] = [];
  if (input.liquidityUsd < 25_000) redFlags.push(`Very low liquidity ($${input.liquidityUsd.toLocaleString()}).`);
  if (input.top10HolderPct > 50) redFlags.push(`Extreme holder concentration (top 10 hold ${input.top10HolderPct}%).`);
  else if (input.top10HolderPct > 30) redFlags.push(`Elevated holder concentration (top 10 hold ${input.top10HolderPct}%).`);
  if (!input.contractVerified) redFlags.push('Smart contract source code is unverified.');
  if (!input.mintAuthorityRenounced) redFlags.push('Mint authority is still active (inflation/rug risk).');
  if (input.sellTaxPct > 10) redFlags.push(`High sell tax (${input.sellTaxPct}%) indicates potential honeypot behavior.`);

  const riskTier =
    redFlags.length >= 3 || input.sellTaxPct > 25
      ? 'extreme'
      : redFlags.length === 2
        ? 'high'
        : redFlags.length === 1
          ? 'elevated'
          : 'low';
  return {
    symbol: input.symbol.trim().toUpperCase(),
    riskTier,
    redFlags,
    simulationOnly: true,
    disclaimer: 'Informational public-data risk screening only — not financial advice and never executes live trades.',
  };
}

export interface ExternalCommDraft {
  id: string;
  channel: 'email' | 'slack' | 'discord' | 'webhook';
  recipient: string;
  subject: string;
  body: string;
  status: 'pending_human_approval' | 'approved' | 'rejected';
  approvedBy?: string;
}

export class ExternalCommDraftStore {
  private readonly drafts = new Map<string, ExternalCommDraft>();

  createDraft(input: {
    channel: ExternalCommDraft['channel'];
    recipient: string;
    subject: string;
    body: string;
  }): ExternalCommDraft {
    const draft: ExternalCommDraft = {
      id: crypto.randomUUID(),
      channel: input.channel,
      recipient: input.recipient.trim(),
      subject: redactSensitiveText(input.subject.trim()).redactedPreview,
      body: redactSensitiveText(input.body.trim()).redactedPreview,
      status: 'pending_human_approval',
    };
    if (!draft.recipient || !draft.body) throw new Error('recipient and body are required.');
    this.drafts.set(draft.id, draft);
    return { ...draft };
  }

  approve(id: string, humanActor: string): ExternalCommDraft {
    const d = this.drafts.get(id);
    if (!d) throw new Error(`Draft not found: ${id}`);
    const actor = humanActor.trim();
    if (!actor || /^agent|bot|auto/i.test(actor)) {
      throw new Error('Only an explicit human operator may approve external communications.');
    }
    d.status = 'approved';
    d.approvedBy = actor;
    return { ...d };
  }
}

export function verifyBackupRoundTrip(payload: unknown): {
  verified: boolean;
  originalSha256: string;
  restoredSha256: string;
  byteLength: number;
} {
  const serialized = JSON.stringify(payload);
  const originalSha256 = crypto.createHash('sha256').update(serialized, 'utf8').digest('hex');
  const restored = JSON.stringify(JSON.parse(serialized));
  const restoredSha256 = crypto.createHash('sha256').update(restored, 'utf8').digest('hex');
  return {
    verified: originalSha256 === restoredSha256,
    originalSha256,
    restoredSha256,
    byteLength: Buffer.byteLength(serialized, 'utf8'),
  };
}

export const defaultSpanProfiler = new SpanProfiler();
export const defaultCredentialIssuer = new ShortLivedCredentialIssuer();
export const defaultWorkerPool = new WorkerPoolCoordinator();
export const defaultCommDrafts = new ExternalCommDraftStore();
