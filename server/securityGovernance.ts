import crypto from 'node:crypto';
import { redactSensitiveText } from './trustCenter.js';

// ---------------------------------------------------------------------------
// 1. WebAuthn / Passkey Software Ceremony Core (U1-0236)
// ---------------------------------------------------------------------------

export type PasskeyAlgorithm = 'Ed25519' | 'ES256';
export type PasskeyCeremonyType = 'registration' | 'authentication';

export interface PasskeyChallengeRequest {
  userId: string;
  rpId: string;
  origin: string;
}

export interface PasskeyChallengeResponse {
  challengeId: string;
  ceremony: PasskeyCeremonyType;
  challenge: string;
  userId: string;
  rpId: string;
  origin: string;
  createdAt: string;
  expiresAt: string;
  allowCredentials?: string[];
}

export interface PasskeyCompleteRegistrationInput {
  challengeId: string;
  userId: string;
  rpId: string;
  origin: string;
  credentialId: string;
  publicKeyPem: string;
  signCount?: number;
}

export interface PasskeyCredentialRecord {
  credentialId: string;
  userId: string;
  rpId: string;
  origin: string;
  publicKeyPem: string;
  algorithm: PasskeyAlgorithm;
  signCount: number;
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
  revokedAt: string | null;
}

export interface PasskeyCompleteAuthenticationInput {
  challengeId: string;
  credentialId: string;
  origin: string;
  rpId: string;
  signatureBase64: string;
  signCount: number;
}

export interface PasskeyAuthenticationResult {
  verified: boolean;
  reason: string;
  credentialId: string;
  userId?: string;
  algorithm?: PasskeyAlgorithm;
  signCount?: number;
  cloneDetected?: boolean;
  verifiedAt?: string;
}

interface StoredChallenge {
  challengeId: string;
  ceremony: PasskeyCeremonyType;
  challenge: string;
  userId: string;
  rpId: string;
  origin: string;
  createdAtMs: number;
  expiresAtMs: number;
  used: boolean;
}

export interface PasskeyAuthManagerOptions {
  challengeTtlMs?: number;
  now?: () => number;
}

const DEFAULT_CHALLENGE_TTL_MS = 5 * 60 * 1000;

export function buildCanonicalPasskeyPayload(
  challenge: string,
  origin: string,
  rpId: string,
  signCount: number,
): string {
  return `${challenge}|${origin}|${rpId}|${signCount}`;
}

function detectPasskeyAlgorithm(publicKey: crypto.KeyObject): PasskeyAlgorithm {
  if (publicKey.type !== 'public') {
    throw new Error('Passkey registration requires a public key PEM.');
  }
  if (publicKey.asymmetricKeyType === 'ed25519') {
    return 'Ed25519';
  }
  if (publicKey.asymmetricKeyType === 'ec') {
    const namedCurve = publicKey.asymmetricKeyDetails?.namedCurve;
    if (namedCurve === 'prime256v1' || namedCurve === 'P-256' || namedCurve === 'secp256r1') {
      return 'ES256';
    }
    throw new Error(`Unsupported EC curve for ES256 passkey: ${namedCurve ?? 'unknown'}.`);
  }
  throw new Error(`Unsupported passkey key type: ${publicKey.asymmetricKeyType ?? 'unknown'}. Use Ed25519 or EC P-256 (ES256).`);
}

function decodeSignature(signatureBase64: string): Buffer {
  const normalized = signatureBase64.trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!normalized) return Buffer.alloc(0);
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

function verifyPasskeySignature(
  algorithm: PasskeyAlgorithm,
  publicKey: crypto.KeyObject,
  payload: Buffer,
  signature: Buffer,
): boolean {
  if (signature.length === 0) return false;
  if (algorithm === 'Ed25519') {
    return crypto.verify(null, payload, publicKey, signature);
  }
  // ES256: support standard ASN.1 DER signatures and raw IEEE P1363 (64-byte) signatures
  if (crypto.verify('sha256', payload, publicKey, signature)) {
    return true;
  }
  if (signature.length === 64) {
    try {
      return crypto.verify('sha256', payload, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature);
    } catch {
      return false;
    }
  }
  return false;
}

export class PasskeyAuthManager {
  private readonly challengeTtlMs: number;
  private readonly now: () => number;
  private readonly challenges = new Map<string, StoredChallenge>();
  private readonly credentials = new Map<string, PasskeyCredentialRecord>();

  constructor(options: PasskeyAuthManagerOptions = {}) {
    this.challengeTtlMs = Math.max(1_000, options.challengeTtlMs ?? DEFAULT_CHALLENGE_TTL_MS);
    this.now = options.now ?? (() => Date.now());
  }

  private assertNonEmpty(value: string, field: string): string {
    const trimmed = String(value ?? '').trim();
    if (!trimmed) {
      throw new Error(`${field} is required.`);
    }
    return trimmed;
  }

  private createChallenge(ceremony: PasskeyCeremonyType, input: PasskeyChallengeRequest): StoredChallenge {
    const userId = this.assertNonEmpty(input.userId, 'userId');
    const rpId = this.assertNonEmpty(input.rpId, 'rpId');
    const origin = this.assertNonEmpty(input.origin, 'origin');
    const createdAtMs = this.now();
    const record: StoredChallenge = {
      challengeId: crypto.randomUUID(),
      ceremony,
      challenge: crypto.randomBytes(32).toString('base64url'),
      userId,
      rpId,
      origin,
      createdAtMs,
      expiresAtMs: createdAtMs + this.challengeTtlMs,
      used: false,
    };
    this.challenges.set(record.challengeId, record);
    return record;
  }

  beginRegistration(input: PasskeyChallengeRequest): PasskeyChallengeResponse {
    const record = this.createChallenge('registration', input);
    return {
      challengeId: record.challengeId,
      ceremony: record.ceremony,
      challenge: record.challenge,
      userId: record.userId,
      rpId: record.rpId,
      origin: record.origin,
      createdAt: new Date(record.createdAtMs).toISOString(),
      expiresAt: new Date(record.expiresAtMs).toISOString(),
    };
  }

  completeRegistration(input: PasskeyCompleteRegistrationInput): PasskeyCredentialRecord {
    const challengeId = this.assertNonEmpty(input.challengeId, 'challengeId');
    const userId = this.assertNonEmpty(input.userId, 'userId');
    const rpId = this.assertNonEmpty(input.rpId, 'rpId');
    const origin = this.assertNonEmpty(input.origin, 'origin');
    const credentialId = this.assertNonEmpty(input.credentialId, 'credentialId');
    const publicKeyPem = this.assertNonEmpty(input.publicKeyPem, 'publicKeyPem');
    const signCount = input.signCount ?? 0;

    if (!Number.isInteger(signCount) || signCount < 0) {
      throw new Error('signCount must be a non-negative integer.');
    }

    const stored = this.challenges.get(challengeId);
    if (!stored || stored.ceremony !== 'registration') {
      throw new Error('Registration challenge not found.');
    }
    if (stored.used) {
      throw new Error('Registration challenge has already been consumed (replay rejected).');
    }
    // Single-use: consume immediately once presented for completion
    stored.used = true;

    const currentMs = this.now();
    if (currentMs > stored.expiresAtMs) {
      throw new Error('Registration challenge has expired.');
    }
    if (stored.userId !== userId) {
      throw new Error('Registration userId does not match challenge binding.');
    }
    if (stored.rpId !== rpId) {
      throw new Error('Registration rpId does not match challenge binding.');
    }
    if (stored.origin !== origin) {
      throw new Error('Registration origin does not match challenge binding.');
    }
    if (this.credentials.has(credentialId)) {
      throw new Error(`Credential "${credentialId}" is already registered.`);
    }

    let publicKey: crypto.KeyObject;
    try {
      publicKey = crypto.createPublicKey(publicKeyPem);
    } catch {
      throw new Error('Invalid publicKeyPem: unable to parse public key.');
    }
    const algorithm = detectPasskeyAlgorithm(publicKey);

    const record: PasskeyCredentialRecord = {
      credentialId,
      userId,
      rpId,
      origin,
      publicKeyPem,
      algorithm,
      signCount,
      createdAt: new Date(currentMs).toISOString(),
      lastUsedAt: null,
      revoked: false,
      revokedAt: null,
    };
    this.credentials.set(credentialId, record);
    return { ...record };
  }

  beginAuthentication(input: PasskeyChallengeRequest): PasskeyChallengeResponse {
    const record = this.createChallenge('authentication', input);
    const allowCredentials = Array.from(this.credentials.values())
      .filter((cred) => !cred.revoked && cred.userId === record.userId && cred.rpId === record.rpId)
      .map((cred) => cred.credentialId);

    return {
      challengeId: record.challengeId,
      ceremony: record.ceremony,
      challenge: record.challenge,
      userId: record.userId,
      rpId: record.rpId,
      origin: record.origin,
      allowCredentials,
      createdAt: new Date(record.createdAtMs).toISOString(),
      expiresAt: new Date(record.expiresAtMs).toISOString(),
    };
  }

  completeAuthentication(input: PasskeyCompleteAuthenticationInput): PasskeyAuthenticationResult {
    const credentialId = String(input.credentialId ?? '').trim();
    const challengeId = String(input.challengeId ?? '').trim();
    const origin = String(input.origin ?? '').trim();
    const rpId = String(input.rpId ?? '').trim();
    const signCount = input.signCount;

    if (!Number.isInteger(signCount) || signCount < 0) {
      return { verified: false, credentialId, reason: 'signCount must be a non-negative integer.' };
    }

    const stored = this.challenges.get(challengeId);
    if (!stored || stored.ceremony !== 'authentication') {
      return { verified: false, credentialId, reason: 'Authentication challenge not found.' };
    }
    if (stored.used) {
      return { verified: false, credentialId, reason: 'Authentication challenge already consumed (replay rejected).' };
    }
    // Single-use: consume challenge immediately
    stored.used = true;

    const currentMs = this.now();
    if (currentMs > stored.expiresAtMs) {
      return { verified: false, credentialId, reason: 'Authentication challenge has expired.' };
    }
    if (stored.origin !== origin) {
      return { verified: false, credentialId, reason: 'Origin mismatch against challenge binding.' };
    }
    if (stored.rpId !== rpId) {
      return { verified: false, credentialId, reason: 'RP ID mismatch against challenge binding.' };
    }

    const credential = this.credentials.get(credentialId);
    if (!credential) {
      return { verified: false, credentialId, reason: 'Passkey credential not found.' };
    }
    if (credential.revoked) {
      return {
        verified: false,
        credentialId,
        userId: credential.userId,
        reason: 'Passkey credential has been revoked.',
      };
    }
    if (credential.userId !== stored.userId || credential.rpId !== rpId) {
      return {
        verified: false,
        credentialId,
        reason: 'Passkey credential does not match challenge userId or rpId binding.',
      };
    }

    let publicKey: crypto.KeyObject;
    try {
      publicKey = crypto.createPublicKey(credential.publicKeyPem);
    } catch {
      return { verified: false, credentialId, reason: 'Stored credential public key could not be loaded.' };
    }

    const canonicalPayload = Buffer.from(
      buildCanonicalPasskeyPayload(stored.challenge, origin, rpId, signCount),
      'utf8',
    );
    const sigBuf = decodeSignature(String(input.signatureBase64 ?? ''));
    const signatureValid = verifyPasskeySignature(credential.algorithm, publicKey, canonicalPayload, sigBuf);
    if (!signatureValid) {
      return {
        verified: false,
        credentialId,
        userId: credential.userId,
        algorithm: credential.algorithm,
        reason: 'Cryptographic signature verification failed.',
      };
    }

    // Clone / rollback detection: reject signCount <= prevSignCount whenever prevSignCount > 0
    // (covers both signCount > 0 && prevSignCount > 0 && signCount <= prevSignCount, and rollback to 0)
    if (credential.signCount > 0 && signCount <= credential.signCount) {
      return {
        verified: false,
        credentialId,
        userId: credential.userId,
        algorithm: credential.algorithm,
        signCount: credential.signCount,
        cloneDetected: true,
        reason: `Sign-count rollback or cloned authenticator detected (received ${signCount}, previous ${credential.signCount}).`,
      };
    }

    credential.signCount = signCount;
    credential.lastUsedAt = new Date(currentMs).toISOString();

    return {
      verified: true,
      credentialId: credential.credentialId,
      userId: credential.userId,
      algorithm: credential.algorithm,
      signCount: credential.signCount,
      cloneDetected: false,
      verifiedAt: credential.lastUsedAt,
      reason: 'Passkey authentication verified.',
    };
  }

  revokeCredential(credentialId: string): PasskeyCredentialRecord {
    const credential = this.credentials.get(credentialId);
    if (!credential) {
      throw new Error(`Passkey credential "${credentialId}" not found.`);
    }
    credential.revoked = true;
    credential.revokedAt = new Date(this.now()).toISOString();
    return { ...credential };
  }

  listCredentials(userId?: string): PasskeyCredentialRecord[] {
    const items = Array.from(this.credentials.values());
    const filtered = userId ? items.filter((c) => c.userId === userId) : items;
    return filtered.map((c) => ({ ...c }));
  }
}

// ---------------------------------------------------------------------------
// 2. CVSS v3.1 Calculator & Coordinated Vulnerability Disclosure (U1-0239)
// ---------------------------------------------------------------------------

export interface Cvss31Metrics {
  av: 'N' | 'A' | 'L' | 'P';
  ac: 'L' | 'H';
  pr: 'N' | 'L' | 'H';
  ui: 'N' | 'R';
  s: 'U' | 'C';
  c: 'N' | 'L' | 'H';
  i: 'N' | 'L' | 'H';
  a: 'N' | 'L' | 'H';
}

export type CvssSeverity = 'none' | 'low' | 'medium' | 'high' | 'critical';

export interface Cvss31Result {
  version: '3.1';
  vector: string;
  baseScore: number;
  severity: CvssSeverity;
  impactSubScore: number;
  exploitabilitySubScore: number;
  slaDays: number;
}

const AV_WEIGHT: Record<Cvss31Metrics['av'], number> = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 };
const AC_WEIGHT: Record<Cvss31Metrics['ac'], number> = { L: 0.77, H: 0.44 };
const PR_WEIGHT_UNCHANGED: Record<Cvss31Metrics['pr'], number> = { N: 0.85, L: 0.62, H: 0.27 };
const PR_WEIGHT_CHANGED: Record<Cvss31Metrics['pr'], number> = { N: 0.85, L: 0.68, H: 0.5 };
const UI_WEIGHT: Record<Cvss31Metrics['ui'], number> = { N: 0.85, R: 0.62 };
const CIA_WEIGHT: Record<Cvss31Metrics['c'], number> = { N: 0.0, L: 0.22, H: 0.56 };

const SLA_DAYS_BY_SEVERITY: Record<CvssSeverity, number> = {
  critical: 7,
  high: 14,
  medium: 30,
  low: 90,
  none: 90,
};

function roundupCvss31(input: number): number {
  const intInput = Math.round(input * 100000);
  if (intInput % 10000 === 0) {
    return intInput / 100000;
  }
  return (Math.floor(intInput / 10000) + 1) / 10;
}

function severityFromScore(score: number): CvssSeverity {
  if (score <= 0) return 'none';
  if (score < 4.0) return 'low';
  if (score < 7.0) return 'medium';
  if (score < 9.0) return 'high';
  return 'critical';
}

export function calculateCvss31(metrics: Cvss31Metrics): Cvss31Result {
  const av = AV_WEIGHT[metrics.av];
  const ac = AC_WEIGHT[metrics.ac];
  const pr = metrics.s === 'C' ? PR_WEIGHT_CHANGED[metrics.pr] : PR_WEIGHT_UNCHANGED[metrics.pr];
  const ui = UI_WEIGHT[metrics.ui];
  const c = CIA_WEIGHT[metrics.c];
  const i = CIA_WEIGHT[metrics.i];
  const a = CIA_WEIGHT[metrics.a];

  const iss = 1 - (1 - c) * (1 - i) * (1 - a);
  const impact =
    metrics.s === 'U'
      ? 6.42 * iss
      : 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15);
  const exploitability = 8.22 * av * ac * pr * ui;

  let baseScore = 0;
  if (impact > 0) {
    const raw = metrics.s === 'U' ? Math.min(impact + exploitability, 10) : Math.min(1.08 * (impact + exploitability), 10);
    baseScore = roundupCvss31(raw);
  }

  const severity = severityFromScore(baseScore);
  const vector = `CVSS:3.1/AV:${metrics.av}/AC:${metrics.ac}/PR:${metrics.pr}/UI:${metrics.ui}/S:${metrics.s}/C:${metrics.c}/I:${metrics.i}/A:${metrics.a}`;

  return {
    version: '3.1',
    vector,
    baseScore,
    severity,
    impactSubScore: Number(Math.max(0, impact).toFixed(2)),
    exploitabilitySubScore: Number(exploitability.toFixed(2)),
    slaDays: SLA_DAYS_BY_SEVERITY[severity],
  };
}

export type DisclosureStatus = 'triaged' | 'patched' | 'disclosed';

export interface DisclosureHistoryEntry {
  status: DisclosureStatus;
  at: string;
  actor?: string;
  note?: string;
}

export interface VulnerabilityReportInput {
  title: string;
  description: string;
  reporter: string;
  component?: string;
  cvss?: Cvss31Metrics;
  severity?: CvssSeverity;
}

export interface VulnerabilityReportRecord {
  id: string;
  title: string;
  description: string;
  reporter: string;
  component: string;
  status: DisclosureStatus;
  severity: CvssSeverity;
  cvss: Cvss31Result | null;
  redactedSecretsCount: number;
  createdAt: string;
  slaDays: number;
  slaDueAt: string;
  disclosureWindowDays: number;
  disclosureDeadlineAt: string;
  patchCommit: string | null;
  advisoryUrl: string | null;
  history: DisclosureHistoryEntry[];
}

export interface DisclosureTransitionOptions {
  actor?: string;
  note?: string;
  patchCommit?: string;
  advisoryUrl?: string;
}

export interface VulnerabilityDisclosureStoreOptions {
  now?: () => number;
  disclosureWindowDays?: number;
}

const VALID_DISCLOSURE_TRANSITIONS: Record<DisclosureStatus, DisclosureStatus[]> = {
  triaged: ['patched'],
  patched: ['disclosed'],
  disclosed: [],
};

const DAY_MS = 24 * 60 * 60 * 1000;

function redactReportText(text: string): { redacted: string; count: number } {
  const firstPass = redactSensitiveText(text);
  let output = firstPass.redactedPreview;
  let count = firstPass.findings.length;

  // Catch any inline bearer tokens or generic secret assignments missed by first pass
  const extraPatterns: Array<{ regex: RegExp; tag: string }> = [
    { regex: /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}\b/g, tag: 'Bearer [REDACTED_TOKEN]' },
    { regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, tag: '[REDACTED_GITHUB_TOKEN]' },
    { regex: /\bAKIA[0-9A-Z]{16}\b/g, tag: '[REDACTED_AWS_KEY]' },
  ];

  for (const { regex, tag } of extraPatterns) {
    output = output.replace(regex, () => {
      count += 1;
      return tag;
    });
  }

  return { redacted: output, count };
}

export class VulnerabilityDisclosureStore {
  private readonly now: () => number;
  private readonly disclosureWindowDays: number;
  private readonly reports = new Map<string, VulnerabilityReportRecord>();

  constructor(options: VulnerabilityDisclosureStoreOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.disclosureWindowDays = Math.max(1, options.disclosureWindowDays ?? 90);
  }

  submitReport(input: VulnerabilityReportInput): VulnerabilityReportRecord {
    const rawTitle = String(input.title ?? '').trim();
    const rawDescription = String(input.description ?? '').trim();
    const reporter = String(input.reporter ?? '').trim();
    if (!rawTitle) throw new Error('Vulnerability report title is required.');
    if (!rawDescription) throw new Error('Vulnerability report description is required.');
    if (!reporter) throw new Error('Vulnerability reporter is required.');

    const titleRedaction = redactReportText(rawTitle);
    const descRedaction = redactReportText(rawDescription);
    const cvss = input.cvss ? calculateCvss31(input.cvss) : null;
    const severity: CvssSeverity = cvss ? cvss.severity : (input.severity ?? 'medium');
    const slaDays = SLA_DAYS_BY_SEVERITY[severity];

    const createdAtMs = this.now();
    const createdAt = new Date(createdAtMs).toISOString();
    const slaDueAt = new Date(createdAtMs + slaDays * DAY_MS).toISOString();
    const disclosureDeadlineAt = new Date(createdAtMs + this.disclosureWindowDays * DAY_MS).toISOString();

    const id = `CVD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const record: VulnerabilityReportRecord = {
      id,
      title: titleRedaction.redacted,
      description: descRedaction.redacted,
      reporter,
      component: String(input.component ?? 'core').trim() || 'core',
      status: 'triaged',
      severity,
      cvss,
      redactedSecretsCount: titleRedaction.count + descRedaction.count,
      createdAt,
      slaDays,
      slaDueAt,
      disclosureWindowDays: this.disclosureWindowDays,
      disclosureDeadlineAt,
      patchCommit: null,
      advisoryUrl: null,
      history: [{ status: 'triaged', at: createdAt, actor: reporter, note: 'Report triaged and SLA assigned.' }],
    };

    this.reports.set(id, record);
    return { ...record, history: [...record.history] };
  }

  transitionStatus(
    id: string,
    nextStatus: DisclosureStatus,
    options: DisclosureTransitionOptions = {},
  ): VulnerabilityReportRecord {
    const record = this.reports.get(id);
    if (!record) {
      throw new Error(`Disclosure report "${id}" not found.`);
    }
    const allowed = VALID_DISCLOSURE_TRANSITIONS[record.status];
    if (!allowed.includes(nextStatus)) {
      throw new Error(`Invalid disclosure status transition: "${record.status}" -> "${nextStatus}".`);
    }

    const at = new Date(this.now()).toISOString();
    record.status = nextStatus;
    if (options.patchCommit) {
      record.patchCommit = options.patchCommit.trim();
    }
    if (options.advisoryUrl) {
      record.advisoryUrl = options.advisoryUrl.trim();
    }
    const safeNote = options.note ? redactReportText(options.note).redacted : undefined;
    record.history.push({
      status: nextStatus,
      at,
      actor: options.actor?.trim() || undefined,
      note: safeNote,
    });

    return { ...record, history: [...record.history] };
  }

  getReport(id: string): VulnerabilityReportRecord | undefined {
    const record = this.reports.get(id);
    return record ? { ...record, history: [...record.history] } : undefined;
  }

  listReports(filter: { status?: DisclosureStatus; severity?: CvssSeverity } = {}): VulnerabilityReportRecord[] {
    return Array.from(this.reports.values())
      .filter((r) => (!filter.status || r.status === filter.status) && (!filter.severity || r.severity === filter.severity))
      .map((r) => ({ ...r, history: [...r.history] }));
  }
}

// ---------------------------------------------------------------------------
// 3. Explicit Live-Action Authorisation Gate (U1-0524)
// ---------------------------------------------------------------------------

export type LiveAuthMode = 'dry-run' | 'live-leased';

export interface LiveAuthDecision {
  authorized: boolean;
  mode: LiveAuthMode;
  reason: string;
  leaseId?: string;
  scopeDigest?: string;
  expiresAt?: string;
}

export interface LiveAuthLeaseRequest {
  action: string;
  scope: string | Record<string, unknown>;
  requestedBy: string;
  confirmationPhrase: string;
  ttlSeconds: number;
  liveModeRequested?: boolean;
  requireDualApproval?: boolean;
  secondApprover?: string;
  justification?: string;
}

export interface LiveAuthVerifyInput {
  leaseId?: string;
  action: string;
  scope: string | Record<string, unknown>;
}

interface StoredLiveLease {
  leaseId: string;
  action: string;
  scopeDigest: string;
  requestedBy: string;
  secondApprover: string | null;
  requireDualApproval: boolean;
  issuedAtMs: number;
  expiresAtMs: number;
  revoked: boolean;
  revokedAtMs: number | null;
  justification: string | null;
}

export interface ExplicitLiveAuthGateOptions {
  now?: () => number;
  maxLeaseTtlSeconds?: number;
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function computeLiveActionScopeDigest(scope: string | Record<string, unknown>): string {
  const serialized = typeof scope === 'string' ? scope.trim() : JSON.stringify(canonicalizeValue(scope));
  return crypto.createHash('sha256').update(serialized, 'utf8').digest('hex');
}

export function buildLiveConfirmationPhrase(action: string, scopeDigest: string): string {
  return `CONFIRM LIVE ${action.trim().toUpperCase()} ${scopeDigest.slice(0, 12)}`;
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Fail-closed live-action policy gate.
 * Strictly evaluates and leases authorization policy only — never executes external trades, payments, or mutations.
 */
export class ExplicitLiveAuthGate {
  private readonly now: () => number;
  private readonly maxLeaseTtlSeconds: number;
  private readonly leases = new Map<string, StoredLiveLease>();
  private killSwitchEngaged = false;
  private killSwitchReason: string | null = null;

  constructor(options: ExplicitLiveAuthGateOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.maxLeaseTtlSeconds = Math.max(10, Math.min(3600, options.maxLeaseTtlSeconds ?? 900));
  }

  requestLease(req: LiveAuthLeaseRequest): LiveAuthDecision {
    const action = String(req.action ?? '').trim();
    const requestedBy = String(req.requestedBy ?? '').trim();
    const confirmationPhrase = String(req.confirmationPhrase ?? '').trim();

    if (this.killSwitchEngaged) {
      return {
        authorized: false,
        mode: 'dry-run',
        reason: `Live-action kill-switch is engaged (${this.killSwitchReason ?? 'operator revoke-all'}).`,
      };
    }

    if (!action || !requestedBy) {
      return {
        authorized: false,
        mode: 'dry-run',
        reason: 'Action and requestedBy are required to request a live-action lease.',
      };
    }

    if (req.liveModeRequested !== true) {
      return {
        authorized: false,
        mode: 'dry-run',
        reason: 'Dry-run lock is enabled by default; explicit liveModeRequested=true is required.',
      };
    }

    if (!Number.isFinite(req.ttlSeconds) || req.ttlSeconds < 1 || req.ttlSeconds > this.maxLeaseTtlSeconds) {
      return {
        authorized: false,
        mode: 'dry-run',
        reason: `Lease ttlSeconds must be between 1 and ${this.maxLeaseTtlSeconds}.`,
      };
    }

    const scopeDigest = computeLiveActionScopeDigest(req.scope);
    const expectedPhrase = buildLiveConfirmationPhrase(action, scopeDigest);
    if (!constantTimeEquals(confirmationPhrase, expectedPhrase)) {
      return {
        authorized: false,
        mode: 'dry-run',
        scopeDigest,
        reason: `Exact confirmation phrase mismatch. Expected "${expectedPhrase}".`,
      };
    }

    const requireDualApproval = Boolean(req.requireDualApproval);
    const secondApprover = req.secondApprover ? req.secondApprover.trim() : null;
    if (requireDualApproval) {
      if (!secondApprover || secondApprover.toLowerCase() === requestedBy.toLowerCase()) {
        return {
          authorized: false,
          mode: 'dry-run',
          scopeDigest,
          reason: 'Dual approval requires a distinct non-empty secondApprover.',
        };
      }
    }

    const issuedAtMs = this.now();
    const expiresAtMs = issuedAtMs + Math.floor(req.ttlSeconds * 1000);
    const leaseId = crypto.randomUUID();

    this.leases.set(leaseId, {
      leaseId,
      action,
      scopeDigest,
      requestedBy,
      secondApprover,
      requireDualApproval,
      issuedAtMs,
      expiresAtMs,
      revoked: false,
      revokedAtMs: null,
      justification: req.justification?.trim() || null,
    });

    return {
      authorized: true,
      mode: 'live-leased',
      reason: 'Time-bounded live-action policy lease granted (policy gate only; no external execution performed).',
      leaseId,
      scopeDigest,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  verifyAuthorization(input: LiveAuthVerifyInput): LiveAuthDecision {
    const scopeDigest = computeLiveActionScopeDigest(input.scope);

    if (this.killSwitchEngaged) {
      return {
        authorized: false,
        mode: 'dry-run',
        scopeDigest,
        reason: `Live-action kill-switch is engaged (${this.killSwitchReason ?? 'operator revoke-all'}).`,
      };
    }

    const leaseId = input.leaseId?.trim();
    if (!leaseId) {
      return {
        authorized: false,
        mode: 'dry-run',
        scopeDigest,
        reason: 'Dry-run locked by default: no live-action leaseId supplied.',
      };
    }

    const lease = this.leases.get(leaseId);
    if (!lease) {
      return {
        authorized: false,
        mode: 'dry-run',
        scopeDigest,
        reason: 'Live-action lease not found.',
      };
    }

    if (lease.revoked) {
      return {
        authorized: false,
        mode: 'dry-run',
        leaseId,
        scopeDigest,
        reason: 'Live-action lease has been revoked.',
      };
    }

    const currentMs = this.now();
    if (currentMs >= lease.expiresAtMs) {
      return {
        authorized: false,
        mode: 'dry-run',
        leaseId,
        scopeDigest,
        expiresAt: new Date(lease.expiresAtMs).toISOString(),
        reason: 'Live-action lease has expired.',
      };
    }

    if (lease.action !== String(input.action ?? '').trim()) {
      return {
        authorized: false,
        mode: 'dry-run',
        leaseId,
        scopeDigest,
        reason: 'Action does not match the authorized live-action lease.',
      };
    }

    if (!constantTimeEquals(lease.scopeDigest, scopeDigest)) {
      return {
        authorized: false,
        mode: 'dry-run',
        leaseId,
        scopeDigest,
        reason: 'Scope SHA-256 digest mismatch against live-action lease.',
      };
    }

    return {
      authorized: true,
      mode: 'live-leased',
      reason: 'Active live-action policy lease verified for exact action and scope digest.',
      leaseId: lease.leaseId,
      scopeDigest: lease.scopeDigest,
      expiresAt: new Date(lease.expiresAtMs).toISOString(),
    };
  }

  revokeLease(leaseId: string): boolean {
    const lease = this.leases.get(leaseId);
    if (!lease || lease.revoked) return false;
    lease.revoked = true;
    lease.revokedAtMs = this.now();
    return true;
  }

  revokeAll(reason = 'Emergency live-action kill-switch engaged'): {
    revokedCount: number;
    killSwitchEngaged: boolean;
    revokedAt: string;
    reason: string;
  } {
    const currentMs = this.now();
    let revokedCount = 0;
    for (const lease of this.leases.values()) {
      if (!lease.revoked) {
        lease.revoked = true;
        lease.revokedAtMs = currentMs;
        if (currentMs < lease.expiresAtMs) revokedCount += 1;
      }
    }
    this.killSwitchEngaged = true;
    this.killSwitchReason = reason.trim() || 'Emergency live-action kill-switch engaged';

    return {
      revokedCount,
      killSwitchEngaged: true,
      revokedAt: new Date(currentMs).toISOString(),
      reason: this.killSwitchReason,
    };
  }

  resetKillSwitch(actor: string): { killSwitchEngaged: false; resetBy: string; resetAt: string } {
    const trimmed = String(actor ?? '').trim();
    if (!trimmed) {
      throw new Error('Actor identity is required to reset the live-action kill-switch.');
    }
    this.killSwitchEngaged = false;
    this.killSwitchReason = null;
    return {
      killSwitchEngaged: false,
      resetBy: trimmed,
      resetAt: new Date(this.now()).toISOString(),
    };
  }

  status(): {
    defaultMode: 'dry-run';
    killSwitchEngaged: boolean;
    activeLeasesCount: number;
    totalLeasesCount: number;
  } {
    const currentMs = this.now();
    let activeLeasesCount = 0;
    for (const lease of this.leases.values()) {
      if (!lease.revoked && currentMs < lease.expiresAtMs) {
        activeLeasesCount += 1;
      }
    }
    return {
      defaultMode: 'dry-run',
      killSwitchEngaged: this.killSwitchEngaged,
      activeLeasesCount,
      totalLeasesCount: this.leases.size,
    };
  }
}

// ---------------------------------------------------------------------------
// 4. Global Regulatory Compliance Policy Matrix (U1-0567)
// ---------------------------------------------------------------------------

export type RegulatoryJurisdiction = 'AU' | 'EU' | 'US-CA' | 'UK' | 'JP';
export type ComplianceRiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface RegulatoryComplianceInput {
  jurisdictions: RegulatoryJurisdiction[];
  processesPersonalData: boolean;
  crossBorderTransfer: boolean;
  highRiskAiUseCase?: boolean;
  collectsChildData?: boolean;
}

export interface RegulatoryObligation {
  id: string;
  jurisdiction: RegulatoryJurisdiction;
  framework: string;
  citation: string;
  title: string;
  category: 'privacy' | 'cross-border' | 'ai-governance' | 'children' | 'breach-notification';
  mandatory: boolean;
  trigger: string;
  actionItem: string;
}

export interface JurisdictionComplianceReport {
  jurisdiction: RegulatoryJurisdiction;
  frameworks: string[];
  riskLevel: ComplianceRiskLevel;
  obligations: RegulatoryObligation[];
}

export interface RegulatoryComplianceMatrix {
  informationalOnly: true;
  notLegalAdvice: true;
  disclaimer: string;
  evaluatedAt: string;
  input: {
    jurisdictions: RegulatoryJurisdiction[];
    processesPersonalData: boolean;
    crossBorderTransfer: boolean;
    highRiskAiUseCase: boolean;
    collectsChildData: boolean;
  };
  jurisdictionReports: JurisdictionComplianceReport[];
  consolidatedChecklist: RegulatoryObligation[];
  summary: {
    jurisdictionsEvaluated: number;
    totalObligations: number;
    mandatoryCount: number;
    overallRiskLevel: ComplianceRiskLevel;
  };
}

const COMPLIANCE_DISCLAIMER =
  'Informational compliance matrix only — NOT legal advice. Regulatory obligations depend on entity size, sector, data flows, and statutory exemptions. Consult qualified legal counsel in each applicable jurisdiction before production launch.';

const RISK_ORDER: Record<ComplianceRiskLevel, number> = { low: 0, medium: 1, high: 2, critical: 3 };

function higherRisk(a: ComplianceRiskLevel, b: ComplianceRiskLevel): ComplianceRiskLevel {
  return RISK_ORDER[a] >= RISK_ORDER[b] ? a : b;
}

function evaluateJurisdiction(
  jurisdiction: RegulatoryJurisdiction,
  opts: {
    processesPersonalData: boolean;
    crossBorderTransfer: boolean;
    highRiskAiUseCase: boolean;
    collectsChildData: boolean;
  },
): JurisdictionComplianceReport {
  const obligations: RegulatoryObligation[] = [];
  const frameworks: string[] = [];

  if (jurisdiction === 'AU') {
    frameworks.push('Australian Privacy Principles (APPs — Privacy Act 1988 Cth)', 'Notifiable Data Breaches (NDB) Scheme');
    if (opts.processesPersonalData) {
      obligations.push(
        {
          id: 'AU-APP-1-5',
          jurisdiction: 'AU',
          framework: 'Australian Privacy Principles (APPs)',
          citation: 'APP 1, APP 3, APP 5, APP 11',
          title: 'Collection Notice, Privacy Policy & Security Safeguards',
          category: 'privacy',
          mandatory: true,
          trigger: 'processesPersonalData=true',
          actionItem: 'Publish an up-to-date APP 1 privacy policy, provide APP 5 collection notices, and maintain reasonable security controls under APP 11.',
        },
        {
          id: 'AU-NDB-PART-IIIC',
          jurisdiction: 'AU',
          framework: 'Privacy Act 1988 (Cth) Part IIIC',
          citation: 'Notifiable Data Breaches (NDB) Scheme',
          title: 'Eligible Data Breach Assessment & OAIC Notification',
          category: 'breach-notification',
          mandatory: true,
          trigger: 'processesPersonalData=true',
          actionItem: 'Maintain a 30-day breach assessment playbook and notify the OAIC and affected individuals for eligible data breaches likely to cause serious harm.',
        },
      );
    }
    if (opts.crossBorderTransfer) {
      obligations.push({
        id: 'AU-APP-8',
        jurisdiction: 'AU',
        framework: 'Australian Privacy Principles (APPs)',
        citation: 'APP 8 (Cross-border disclosure)',
        title: 'Overseas Recipient Accountability & Disclosure',
        category: 'cross-border',
        mandatory: true,
        trigger: 'crossBorderTransfer=true',
        actionItem: 'Take reasonable steps (contractual safeguards) so overseas recipients do not breach the APPs, and list destination countries in your privacy policy.',
      });
    }
    if (opts.highRiskAiUseCase) {
      frameworks.push('Australia Voluntary AI Safety Standard');
      obligations.push({
        id: 'AU-AI-GUARDRAILS',
        jurisdiction: 'AU',
        framework: 'Australia Voluntary AI Safety Standard',
        citation: 'Guardrails 1–10 & APP Automated Decision Transparency',
        title: 'AI Governance, Human Oversight & Automated Decision Disclosure',
        category: 'ai-governance',
        mandatory: false,
        trigger: 'highRiskAiUseCase=true',
        actionItem: 'Establish accountable AI ownership, pre-deployment risk testing, human-in-the-loop controls, and clear automated decision disclosures.',
      });
    }
    if (opts.collectsChildData) {
      obligations.push({
        id: 'AU-CHILDREN-PRIVACY',
        jurisdiction: 'AU',
        framework: 'Australian Privacy Principles & Children’s Online Privacy Code',
        citation: 'OAIC Capacity & Consent Guidance',
        title: 'Age-Appropriate Consent & Minimization for Children',
        category: 'children',
        mandatory: true,
        trigger: 'collectsChildData=true',
        actionItem: 'Verify parental/guardian consent where a child lacks capacity to consent and apply strict data minimization and default-private settings.',
      });
    }
  } else if (jurisdiction === 'EU') {
    frameworks.push('EU GDPR (Regulation (EU) 2016/679)');
    if (opts.highRiskAiUseCase) {
      frameworks.push('EU AI Act (Regulation (EU) 2024/1689)');
    }
    if (opts.processesPersonalData) {
      obligations.push(
        {
          id: 'EU-GDPR-ART-6-13',
          jurisdiction: 'EU',
          framework: 'EU GDPR',
          citation: 'Articles 5, 6, 12–22, 32, 35',
          title: 'Lawful Basis, Data Subject Rights & DPIA',
          category: 'privacy',
          mandatory: true,
          trigger: 'processesPersonalData=true',
          actionItem: 'Document Article 6 lawful basis, fulfill DSARs (access, erasure, portability, objection), maintain RoPA (Art. 30), and run a DPIA (Art. 35) for high-risk processing.',
        },
        {
          id: 'EU-GDPR-ART-33',
          jurisdiction: 'EU',
          framework: 'EU GDPR',
          citation: 'Articles 33–34',
          title: '72-Hour Supervisory Authority Breach Notification',
          category: 'breach-notification',
          mandatory: true,
          trigger: 'processesPersonalData=true',
          actionItem: 'Notify the lead supervisory authority within 72 hours of becoming aware of a personal data breach unless unlikely to result in risk to rights and freedoms.',
        },
      );
    }
    if (opts.crossBorderTransfer) {
      obligations.push({
        id: 'EU-GDPR-CHAPTER-V',
        jurisdiction: 'EU',
        framework: 'EU GDPR',
        citation: 'Articles 44–49 (Chapter V)',
        title: 'International Transfer Mechanism & Transfer Impact Assessment',
        category: 'cross-border',
        mandatory: true,
        trigger: 'crossBorderTransfer=true',
        actionItem: 'Rely on an EU adequacy decision or execute Standard Contractual Clauses (SCCs) backed by a documented Transfer Impact Assessment (TIA) and supplementary encryption.',
      });
    }
    if (opts.highRiskAiUseCase) {
      obligations.push({
        id: 'EU-AI-ACT-HIGH-RISK',
        jurisdiction: 'EU',
        framework: 'EU AI Act',
        citation: 'Articles 6, 9–15, 16, 43 (Annex III)',
        title: 'High-Risk AI Risk Management, Human Oversight & Conformity Assessment',
        category: 'ai-governance',
        mandatory: true,
        trigger: 'highRiskAiUseCase=true',
        actionItem: 'Implement a lifecycle risk-management system, data governance, technical documentation, automatic event logging, human oversight controls, and conformity assessment prior to EU placement.',
      });
    }
    if (opts.collectsChildData) {
      obligations.push({
        id: 'EU-GDPR-ART-8',
        jurisdiction: 'EU',
        framework: 'EU GDPR',
        citation: 'Article 8 & Recital 38',
        title: 'Verifiable Parental Consent for Minors (<16 / Member State Age)',
        category: 'children',
        mandatory: true,
        trigger: 'collectsChildData=true',
        actionItem: 'Obtain verifiable parental consent for information society services offered to children below 16 (or applicable member state threshold 13–15) and provide child-friendly notices.',
      });
    }
  } else if (jurisdiction === 'US-CA') {
    frameworks.push('California CCPA / CPRA (Cal. Civ. Code § 1798.100 et seq.)');
    if (opts.processesPersonalData) {
      obligations.push(
        {
          id: 'US-CA-CPRA-RIGHTS',
          jurisdiction: 'US-CA',
          framework: 'CCPA / CPRA',
          citation: 'Cal. Civ. Code §§ 1798.100–1798.135',
          title: 'Notice at Collection, Consumer Rights & Opt-Out / GPC Signals',
          category: 'privacy',
          mandatory: true,
          trigger: 'processesPersonalData=true',
          actionItem: 'Provide Notice at Collection, support Know/Delete/Correct/Limit Sensitive PI requests within 45 days, honor Global Privacy Control (GPC) opt-out signals, and bind vendors with CPRA service-provider contracts.',
        },
        {
          id: 'US-CA-BREACH',
          jurisdiction: 'US-CA',
          framework: 'California Data Breach Notification Law',
          citation: 'Cal. Civ. Code § 1798.82 & § 1798.150',
          title: 'Expedient Breach Notification & Reasonable Security Procedures',
          category: 'breach-notification',
          mandatory: true,
          trigger: 'processesPersonalData=true',
          actionItem: 'Maintain reasonable security practices to mitigate private-right-of-action exposure and notify affected California residents (and CA AG if >500 residents) without unreasonable delay.',
        },
      );
    }
    if (opts.crossBorderTransfer) {
      obligations.push({
        id: 'US-CA-VENDOR-DPA',
        jurisdiction: 'US-CA',
        framework: 'CCPA / CPRA',
        citation: 'Cal. Civ. Code § 1798.100(d)',
        title: 'Third-Party & Service Provider Data Transfer Contracts',
        category: 'cross-border',
        mandatory: true,
        trigger: 'crossBorderTransfer=true',
        actionItem: 'Execute written contracts restricting onward use, retention, and disclosure by overseas service providers and contractors to specified business purposes.',
      });
    }
    if (opts.highRiskAiUseCase) {
      obligations.push({
        id: 'US-CA-ADMT',
        jurisdiction: 'US-CA',
        framework: 'CPPA Automated Decisionmaking Technology (ADMT) & Risk Assessments',
        citation: 'Cal. Civ. Code § 1798.185(a)(15)–(16)',
        title: 'Risk Assessment & ADMT Pre-Use Notice / Opt-Out Governance',
        category: 'ai-governance',
        mandatory: true,
        trigger: 'highRiskAiUseCase=true',
        actionItem: 'Conduct documented privacy/cybersecurity risk assessments for automated decisionmaking with significant consumer impacts and provide transparency and opt-out workflows.',
      });
    }
    if (opts.collectsChildData) {
      obligations.push({
        id: 'US-CA-MINORS-COPPA',
        jurisdiction: 'US-CA',
        framework: 'CCPA / CPRA & US COPPA',
        citation: 'Cal. Civ. Code § 1798.120(c) & 16 CFR Part 312',
        title: 'Affirmative Opt-In for Minors (<16) & Verifiable Parental Consent (<13)',
        category: 'children',
        mandatory: true,
        trigger: 'collectsChildData=true',
        actionItem: 'Never sell or share personal information of consumers under 16 without affirmative opt-in (parental consent under 13) and satisfy federal COPPA obligations.',
      });
    }
  } else if (jurisdiction === 'UK') {
    frameworks.push('UK GDPR & Data Protection Act 2018');
    if (opts.processesPersonalData) {
      obligations.push(
        {
          id: 'UK-GDPR-CORE',
          jurisdiction: 'UK',
          framework: 'UK GDPR & DPA 2018',
          citation: 'Articles 5, 6, 12–22, 32, 35',
          title: 'ICO Transparency, Lawful Basis, DSARs & DPIA',
          category: 'privacy',
          mandatory: true,
          trigger: 'processesPersonalData=true',
          actionItem: 'Maintain UK GDPR lawful basis records, register with the ICO (data protection fee if applicable), honor DSARs within 1 month, and perform DPIAs for high-risk processing.',
        },
        {
          id: 'UK-ICO-BREACH',
          jurisdiction: 'UK',
          framework: 'UK GDPR',
          citation: 'Articles 33–34',
          title: '72-Hour ICO Personal Data Breach Notification',
          category: 'breach-notification',
          mandatory: true,
          trigger: 'processesPersonalData=true',
          actionItem: 'Report qualifying personal data breaches to the UK ICO within 72 hours and notify affected data subjects without undue delay when high risk exists.',
        },
      );
    }
    if (opts.crossBorderTransfer) {
      obligations.push({
        id: 'UK-IDTA-TRANSFER',
        jurisdiction: 'UK',
        framework: 'UK GDPR',
        citation: 'Articles 44–49, UK IDTA / UK Addendum',
        title: 'UK International Data Transfer Agreement (IDTA) & TRA',
        category: 'cross-border',
        mandatory: true,
        trigger: 'crossBorderTransfer=true',
        actionItem: 'Use UK adequacy regulations, the UK IDTA, or the UK Addendum to EU SCCs accompanied by an ICO Transfer Risk Assessment (TRA).',
      });
    }
    if (opts.highRiskAiUseCase) {
      obligations.push({
        id: 'UK-AI-ICO-ART22',
        jurisdiction: 'UK',
        framework: 'UK GDPR & ICO AI Guidance',
        citation: 'Article 22 & ICO AI and Data Protection Risk Toolkit',
        title: 'Automated Decision Safeguards, Fairness & Explainability',
        category: 'ai-governance',
        mandatory: true,
        trigger: 'highRiskAiUseCase=true',
        actionItem: 'Provide meaningful human review for solely automated decisions with legal or similarly significant effects, test for statistical bias, and document AI explainability.',
      });
    }
    if (opts.collectsChildData) {
      obligations.push({
        id: 'UK-CHILDRENS-CODE',
        jurisdiction: 'UK',
        framework: 'UK Age Appropriate Design Code (Children’s Code)',
        citation: 'DPA 2018 s.123 & UK GDPR Article 8 (Age 13)',
        title: 'High-Privacy-by-Default & Age-Appropriate Design Standards',
        category: 'children',
        mandatory: true,
        trigger: 'collectsChildData=true',
        actionItem: 'Enforce high-privacy defaults, disable non-essential profiling/geolocation for under-18s, obtain parental consent under age 13, and conduct a Children’s Code DPIA.',
      });
    }
  } else if (jurisdiction === 'JP') {
    frameworks.push('Japan APPI (Act on the Protection of Personal Information)');
    if (opts.processesPersonalData) {
      obligations.push(
        {
          id: 'JP-APPI-PURPOSE-SECURITY',
          jurisdiction: 'JP',
          framework: 'Japan APPI',
          citation: 'Articles 17, 21, 23, 32–39',
          title: 'Specification of Purpose, Security Control Measures & Individual Rights',
          category: 'privacy',
          mandatory: true,
          trigger: 'processesPersonalData=true',
          actionItem: 'Specify and publicly announce purpose of utilization, implement organizational/human/physical/technical safety control measures, and respond to disclosure/correction/suspension requests.',
        },
        {
          id: 'JP-APPI-BREACH-PPC',
          jurisdiction: 'JP',
          framework: 'Japan APPI',
          citation: 'Article 26 (Mandatory Breach Reporting)',
          title: 'PPC Prompt & Final Breach Reports + Affected Individual Notice',
          category: 'breach-notification',
          mandatory: true,
          trigger: 'processesPersonalData=true',
          actionItem: 'Submit a prompt report (typically within 3–5 days) and final report (within 30 days, or 60 days for unauthorized access) to the Personal Information Protection Commission (PPC) and notify affected individuals.',
        },
      );
    }
    if (opts.crossBorderTransfer) {
      obligations.push({
        id: 'JP-APPI-ART-28',
        jurisdiction: 'JP',
        framework: 'Japan APPI',
        citation: 'Article 28 (Provision to Third Parties in Foreign Countries)',
        title: 'Foreign Third-Party Transfer Consent & Destination Regime Disclosure',
        category: 'cross-border',
        mandatory: true,
        trigger: 'crossBorderTransfer=true',
        actionItem: 'Obtain informed prior consent disclosing destination country privacy regime and recipient safeguards, or ensure continuous equivalent-standard measures under Article 28.',
      });
    }
    if (opts.highRiskAiUseCase) {
      frameworks.push('Japan AI Guidelines for Business (METI / MIC)');
      obligations.push({
        id: 'JP-AI-GUIDELINES',
        jurisdiction: 'JP',
        framework: 'Japan AI Guidelines for Business & APPI',
        citation: 'METI/MIC AI Governance Principles & APPI Improper Use Prohibition (Art. 19)',
        title: 'Human-Centric AI Risk Management & Prohibition of Improper Utilization',
        category: 'ai-governance',
        mandatory: false,
        trigger: 'highRiskAiUseCase=true',
        actionItem: 'Prevent improper or unlawful AI use of personal data (APPI Art. 19), maintain transparency on AI training/inference inputs, and establish continuous safety monitoring.',
      });
    }
    if (opts.collectsChildData) {
      obligations.push({
        id: 'JP-APPI-MINORS',
        jurisdiction: 'JP',
        framework: 'Japan APPI & PPC Guidance on Minors',
        citation: 'PPC Guidelines (Consent by Legal Representative for Minors)',
        title: 'Legal Representative Consent & Plain-Language Notices for Minors',
        category: 'children',
        mandatory: true,
        trigger: 'collectsChildData=true',
        actionItem: 'Obtain consent from a legal representative (parent/guardian) where minors cannot independently assess consequences, and avoid collecting sensitive personal information unnecessarily.',
      });
    }
  }

  let riskLevel: ComplianceRiskLevel = 'low';
  if (opts.processesPersonalData) riskLevel = higherRisk(riskLevel, 'medium');
  if (opts.crossBorderTransfer) riskLevel = higherRisk(riskLevel, 'high');
  if (opts.highRiskAiUseCase) riskLevel = higherRisk(riskLevel, jurisdiction === 'EU' ? 'critical' : 'high');
  if (opts.collectsChildData) riskLevel = higherRisk(riskLevel, 'critical');

  return {
    jurisdiction,
    frameworks,
    riskLevel,
    obligations,
  };
}

export function evaluateRegulatoryCompliance(opts: RegulatoryComplianceInput): RegulatoryComplianceMatrix {
  const uniqueJurisdictions = Array.from(new Set(opts.jurisdictions));
  if (uniqueJurisdictions.length === 0) {
    throw new Error('At least one jurisdiction is required to evaluate regulatory compliance.');
  }

  const normalized = {
    jurisdictions: uniqueJurisdictions,
    processesPersonalData: Boolean(opts.processesPersonalData),
    crossBorderTransfer: Boolean(opts.crossBorderTransfer),
    highRiskAiUseCase: Boolean(opts.highRiskAiUseCase),
    collectsChildData: Boolean(opts.collectsChildData),
  };

  const jurisdictionReports = uniqueJurisdictions.map((j) => evaluateJurisdiction(j, normalized));
  const consolidatedChecklist = jurisdictionReports.flatMap((r) => r.obligations);
  const mandatoryCount = consolidatedChecklist.filter((o) => o.mandatory).length;
  const overallRiskLevel = jurisdictionReports.reduce<ComplianceRiskLevel>(
    (acc, report) => higherRisk(acc, report.riskLevel),
    'low',
  );

  return {
    informationalOnly: true,
    notLegalAdvice: true,
    disclaimer: COMPLIANCE_DISCLAIMER,
    evaluatedAt: new Date().toISOString(),
    input: normalized,
    jurisdictionReports,
    consolidatedChecklist,
    summary: {
      jurisdictionsEvaluated: jurisdictionReports.length,
      totalObligations: consolidatedChecklist.length,
      mandatoryCount,
      overallRiskLevel,
    },
  };
}

// Default shared instances for routes
export const defaultPasskeyAuthManager = new PasskeyAuthManager();
export const defaultVulnerabilityDisclosureStore = new VulnerabilityDisclosureStore();
export const defaultExplicitLiveAuthGate = new ExplicitLiveAuthGate();
