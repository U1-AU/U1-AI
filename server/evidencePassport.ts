import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { EvidenceVerdict } from '../shared/raceEvidence.js';
import { isExcludedSecretFile } from './codeIndex.js';

export type EvidenceOutcome =
  | 'not_evaluated'
  | 'incomplete'
  | 'failed'
  | 'timed_out'
  | 'regression'
  | 'fail_to_pass'
  | 'pass_to_pass'
  | 'baseline_unknown'
  | 'review_required';

export const EVIDENCE_OUTCOMES: readonly EvidenceOutcome[] = [
  'not_evaluated',
  'incomplete',
  'failed',
  'timed_out',
  'regression',
  'fail_to_pass',
  'pass_to_pass',
  'baseline_unknown',
  'review_required',
] as const;

export const evidenceOutcomeLabels: Record<EvidenceOutcome, string> = {
  not_evaluated: 'Not evaluated',
  incomplete: 'Incomplete result',
  timed_out: 'Check timed out',
  failed: 'Candidate check failed',
  regression: 'Regression detected',
  review_required: 'Review changed verification',
  fail_to_pass: 'Fail → pass',
  pass_to_pass: 'Pass → pass',
  baseline_unknown: 'Pass; baseline unknown',
};

export function toEvidenceVerdict(outcome: EvidenceOutcome): EvidenceVerdict {
  switch (outcome) {
    case 'not_evaluated': return 'not-run';
    case 'incomplete': return 'incomplete';
    case 'timed_out': return 'timeout';
    case 'failed': return 'failed';
    case 'regression': return 'regression';
    case 'review_required': return 'review-verification';
    case 'fail_to_pass': return 'improved';
    case 'pass_to_pass': return 'passed';
    case 'baseline_unknown': return 'baseline-unknown';
  }
}

export function fromEvidenceVerdict(verdict: EvidenceVerdict): EvidenceOutcome {
  switch (verdict) {
    case 'not-run': return 'not_evaluated';
    case 'incomplete': return 'incomplete';
    case 'timeout': return 'timed_out';
    case 'failed': return 'failed';
    case 'regression': return 'regression';
    case 'review-verification': return 'review_required';
    case 'improved': return 'fail_to_pass';
    case 'passed': return 'pass_to_pass';
    case 'baseline-unknown': return 'baseline_unknown';
  }
}

export const INTEGRITY_WARNING_DISCLAIMER =
  'Integrity warning signals are heuristic review cues only — they are NOT proof of integrity, correctness, or tampering.';

export type IntegrityWarningCategory =
  | 'test_surface'
  | 'ci_workflow'
  | 'package_manifest'
  | 'lockfile'
  | 'security_config'
  | 'build_or_lint_config';

export interface IntegrityWarning {
  path: string;
  category: IntegrityWarningCategory;
  severity: 'warning' | 'high';
  message: string;
  advisory: string;
}

export interface CheckRunInput {
  command?: string;
  exitCode: number | null;
  timedOut?: boolean;
  durationMs?: number;
  output?: string;
  status?: 'passed' | 'failed' | 'timed_out' | 'incomplete' | 'not_run';
}

export interface ClassifyOutcomeOptions {
  /** False when the candidate run terminated abnormally or did not finish. */
  completed?: boolean;
  /** True or positive count when changed files were omitted/truncated. */
  omittedFiles?: boolean | number;
  /** False when no candidate changes exist to evaluate. */
  hasChanges?: boolean;
  /** Warning signals raised on changed verification/security surfaces. */
  warningSignals?: IntegrityWarning[];
  /** Explicit override requiring human review on passing checks. */
  reviewRequired?: boolean;
}

export interface EnvironmentFingerprint {
  platform: NodeJS.Platform;
  osRelease: string;
  arch: string;
  nodeVersion: string;
}

export interface PassportModelInfo {
  provider: string;
  model: string;
  version?: string;
}

export type ChangedFileStatus = 'added' | 'modified' | 'deleted' | 'renamed';

export interface ChangedFileInput {
  path: string;
  status?: ChangedFileStatus;
  /** Precomputed hex SHA-256 digest (optional if `content` is supplied). */
  sha256?: string | null;
  /** Raw content to hash into `sha256`; never persisted inside the passport. */
  content?: string | Buffer;
  bytes?: number;
  added?: number;
  removed?: number;
}

export interface ChangedFileManifestEntry {
  path: string;
  status: ChangedFileStatus;
  sha256: string | null;
  bytes?: number;
  added?: number;
  removed?: number;
}

export interface PassportCheckLog {
  command: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  output: string;
}

export interface PassportMetrics {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  costUsd?: number;
  durationMs?: number;
}

export interface PassportSignature {
  algorithm: 'hmac-sha256';
  keyId?: string;
  value: string;
  signedAt: string;
}

export interface EvidencePassport {
  schemaVersion: '1.0';
  id: string;
  createdAt: string;
  readonly baseCommit: string;
  workspaceName?: string;
  environment: EnvironmentFingerprint;
  model: PassportModelInfo;
  changedFiles: ChangedFileManifestEntry[];
  baselineCheck: PassportCheckLog | null;
  candidateCheck: PassportCheckLog | null;
  metrics: PassportMetrics;
  outcome: EvidenceOutcome;
  outcomeLabel: string;
  warningSignals: IntegrityWarning[];
  warningDisclaimer: string;
  manifestDigest: string;
  signature?: PassportSignature;
}

export interface CreateEvidencePassportInput {
  id?: string;
  createdAt?: string;
  baseCommit: string;
  workspaceName?: string;
  environment?: Partial<EnvironmentFingerprint>;
  model: PassportModelInfo;
  changedFiles: ChangedFileInput[];
  baselineCheck?: CheckRunInput | null;
  candidateCheck?: CheckRunInput | null;
  metrics?: PassportMetrics;
  completed?: boolean;
  omittedFiles?: boolean | number;
  reviewRequired?: boolean;
  /** Optional HMAC-SHA256 signing key (never stored in the passport). */
  signingKey?: string | Buffer;
  signingKeyId?: string;
}

export interface PassportVerificationResult {
  valid: boolean;
  digestValid: boolean;
  signatureValid: boolean | null;
  expectedDigest: string;
  actualDigest: string;
  errors: string[];
}

const MAX_CHECK_OUTPUT_CHARS = 32_000;

const SECRET_REDACTION_RULES: Array<[RegExp, string]> = [
  // PEM private key blocks
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]'],
  // Provider and platform API tokens
  [/\bsk-ant-[A-Za-z0-9_-]{10,}\b/g, '[REDACTED]'],
  [/\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g, '[REDACTED]'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '[REDACTED]'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[REDACTED]'],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED]'],
  [/\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, '[REDACTED]'],
  // JWTs
  [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED]'],
  // Authorization headers & Bearer tokens
  [/(\bAuthorization\s*:\s*(?:Bearer|Basic|Token)\s+)[^\s'",;]+/gi, '$1[REDACTED]'],
  [/(\bBearer\s+)[A-Za-z0-9._~+/=-]{12,}/g, '$1[REDACTED]'],
  [/(\bX-U1-Key\s*:\s*)[^\s'",;]+/gi, '$1[REDACTED]'],
  // Credentials embedded in URLs (scheme://user:pass@host)
  [/(\b(?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqps?):\/\/[^:/@\s]+:)([^@\s]+)(@)/gi, '$1[REDACTED]$3'],
  // Common env / config secret assignments
  [
    /(\b(?:[A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY|AUTH_KEY|CLIENT_SECRET|DOOR_KEY)|api[_-]?key|secret|token|password|passwd|auth[_-]?token|access[_-]?key|private[_-]?key|client[_-]?secret)\s*[:=]\s*["']?)([^\s"';,}{]{6,})(["']?)/gi,
    '$1[REDACTED]$3',
  ],
];

/** Scrubs common credentials, API keys, JWTs, private keys, and URL passwords from logs/strings. */
export function redactSecrets(input: string): string {
  if (!input) return '';
  let out = input;
  for (const [pattern, replacement] of SECRET_REDACTION_RULES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function isCheckTimedOut(check: CheckRunInput | null | undefined): boolean {
  return Boolean(check && (check.timedOut || check.status === 'timed_out'));
}

function isCheckNotRun(check: CheckRunInput | null | undefined): boolean {
  return !check || check.status === 'not_run';
}

function isCheckIncomplete(check: CheckRunInput | null | undefined): boolean {
  if (!check) return false;
  if (check.status === 'incomplete') return true;
  return check.exitCode === null && !isCheckTimedOut(check) && check.status !== 'not_run';
}

function isCheckPassed(check: CheckRunInput | null | undefined): boolean {
  if (!check) return false;
  if (isCheckTimedOut(check) || isCheckIncomplete(check) || isCheckNotRun(check)) return false;
  if (check.status === 'failed') return false;
  return check.exitCode === 0;
}

/**
 * Classifies the verification outcome across baseline and candidate check runs.
 * Guarantees no passing/verified outcome is ever emitted without an actual passing candidate check.
 */
export function classifyOutcome(
  baseline: CheckRunInput | null | undefined,
  candidate: CheckRunInput | null | undefined,
  options: ClassifyOutcomeOptions = {},
): EvidenceOutcome {
  if (options.completed === false || Boolean(options.omittedFiles) || isCheckIncomplete(candidate)) {
    return 'incomplete';
  }
  if (isCheckNotRun(candidate) || options.hasChanges === false) {
    return 'not_evaluated';
  }
  if (isCheckTimedOut(candidate)) {
    return 'timed_out';
  }
  if (!isCheckPassed(candidate)) {
    return isCheckPassed(baseline) ? 'regression' : 'failed';
  }
  // Candidate check passed cleanly — verify review surface and baseline comparability.
  if (options.reviewRequired || (options.warningSignals && options.warningSignals.length > 0)) {
    return 'review_required';
  }
  if (isCheckNotRun(baseline) || isCheckTimedOut(baseline) || isCheckIncomplete(baseline)) {
    return 'baseline_unknown';
  }
  return isCheckPassed(baseline) ? 'pass_to_pass' : 'fail_to_pass';
}

const WARNING_RULES: Array<{
  category: IntegrityWarningCategory;
  severity: 'warning' | 'high';
  pattern: RegExp;
  message: (filePath: string) => string;
}> = [
  {
    category: 'ci_workflow',
    severity: 'high',
    pattern:
      /(?:^|\/)(?:\.github\/(?:workflows|actions)(?:\/|$)|\.gitlab-ci\.ya?ml$|\.circleci(?:\/|$)|Jenkinsfile$|\.buildkite(?:\/|$)|azure-pipelines\.ya?ml$|\.travis\.ya?ml$)/i,
    message: (p) => `CI workflow surface modified (${p}).`,
  },
  {
    category: 'security_config',
    severity: 'high',
    pattern:
      /(?:^|\/)(?:\.github\/(?:CODEOWNERS|dependabot\.ya?ml)$|CODEOWNERS$|SECURITY\.md$|firestore\.rules$|storage\.rules$|\.snyk$|\.trivyignore$|\.gitleaks\.toml$|\.npmrc$|Dockerfile(?:\.[^/]+)?$|docker-compose[^/]*\.ya?ml$|entitlements[^/]*\.plist$|[^/]*\.sb$|(?:server\/)?(?:security|sandbox|door)\.[jt]sx?$)/i,
    message: (p) => `Security or policy configuration modified (${p}).`,
  },
  {
    category: 'lockfile',
    severity: 'warning',
    pattern:
      /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|Pipfile\.lock|go\.sum|Gemfile\.lock|composer\.lock|flake\.lock)$/i,
    message: (p) => `Dependency lockfile modified (${p}).`,
  },
  {
    category: 'package_manifest',
    severity: 'warning',
    pattern:
      /(?:^|\/)(?:package\.json|pyproject\.toml|Cargo\.toml|go\.mod|Gemfile|pom\.xml|build\.gradle(?:\.kts)?|requirements[^/]*\.txt|setup\.(?:py|cfg))$/i,
    message: (p) => `Package manifest modified (${p}).`,
  },
  {
    category: 'test_surface',
    severity: 'warning',
    pattern:
      /(?:^|\/)(?:tests?|__tests__|specs?|fixtures?|__mocks__)(?:\/|$)|(?:^|\/)(?:test_[^/]+|[^/]+[._-](?:test|spec)(?:\.[^/]+)?|pytest\.ini|tox\.ini|(?:vitest|jest|playwright|cypress)\.config\.[^/]+)$/i,
    message: (p) => `Test or verification harness surface modified (${p}).`,
  },
  {
    category: 'build_or_lint_config',
    severity: 'warning',
    pattern:
      /(?:^|\/)(?:tsconfig(?:[.-][^/]+)?\.json|eslint[^/]*|\.eslintrc[^/]*|vite\.config\.[^/]+|webpack\.config\.[^/]+|Makefile)$/i,
    message: (p) => `Build or lint configuration modified (${p}).`,
  },
];

/**
 * Inspects changed file paths and flags modifications to tests, CI workflows,
 * manifests, lockfiles, security configs, or build configs as heuristic warning signals.
 * These are warning signals for human review, NOT proof of integrity or malice.
 */
export function detectIntegrityWarnings(
  changedFiles: ReadonlyArray<string | { path: string }>,
): IntegrityWarning[] {
  const warnings: IntegrityWarning[] = [];
  const seen = new Set<string>();

  for (const item of changedFiles) {
    const rawPath = typeof item === 'string' ? item : item.path;
    const normalized = rawPath.split(path.sep).join('/').replace(/^\.\/+/, '').replace(/^\/+/, '');
    if (!normalized) continue;

    // Also flag any sensitive/secret file path that ended up in a change list
    if (isExcludedSecretFile(normalized)) {
      const key = `${normalized}:security_config`;
      if (!seen.has(key)) {
        seen.add(key);
        warnings.push({
          path: normalized,
          category: 'security_config',
          severity: 'high',
          message: `Sensitive secret/credential file path touched (${normalized}).`,
          advisory: INTEGRITY_WARNING_DISCLAIMER,
        });
      }
      continue;
    }

    for (const rule of WARNING_RULES) {
      if (!rule.pattern.test(normalized)) continue;
      const key = `${normalized}:${rule.category}`;
      if (seen.has(key)) continue;
      seen.add(key);
      warnings.push({
        path: normalized,
        category: rule.category,
        severity: rule.severity,
        message: rule.message(normalized),
        advisory: INTEGRITY_WARNING_DISCLAIMER,
      });
    }
  }

  return warnings;
}

/** Captures non-sensitive runtime environment metadata (explicitly excludes process.env). */
export function captureEnvironmentFingerprint(
  override?: Partial<EnvironmentFingerprint>,
): EnvironmentFingerprint {
  return {
    platform: override?.platform ?? process.platform,
    osRelease: override?.osRelease ?? os.release(),
    arch: override?.arch ?? process.arch,
    nodeVersion: override?.nodeVersion ?? process.version,
  };
}

/** Recursively produces deterministic canonical JSON for cryptographic hashing. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

function passportDigestPayload(passport: Omit<EvidencePassport, 'manifestDigest' | 'signature'>): string {
  return canonicalJson({
    schemaVersion: passport.schemaVersion,
    id: passport.id,
    createdAt: passport.createdAt,
    baseCommit: passport.baseCommit,
    workspaceName: passport.workspaceName,
    environment: passport.environment,
    model: passport.model,
    changedFiles: passport.changedFiles,
    baselineCheck: passport.baselineCheck,
    candidateCheck: passport.candidateCheck,
    metrics: passport.metrics,
    outcome: passport.outcome,
    outcomeLabel: passport.outcomeLabel,
    warningSignals: passport.warningSignals,
    warningDisclaimer: passport.warningDisclaimer,
  });
}

/** Computes the SHA-256 manifest digest over the canonical passport content. */
export function computeManifestDigest(
  passport: Omit<EvidencePassport, 'manifestDigest' | 'signature'>,
): string {
  return crypto.createHash('sha256').update(passportDigestPayload(passport), 'utf8').digest('hex');
}

function hmacForSignature(
  manifestDigest: string,
  keyId: string | undefined,
  signedAt: string,
  secretKey: string | Buffer,
): string {
  const signingInput = `u1-evidence-passport:v1:${manifestDigest}:${keyId ?? ''}:${signedAt}`;
  return crypto.createHmac('sha256', secretKey).update(signingInput, 'utf8').digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b) || a.length !== b.length) return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Signs an EvidencePassport with HMAC-SHA256 over its manifestDigest and signature metadata. */
export function signPassport(
  passport: EvidencePassport,
  secretKey: string | Buffer,
  keyId?: string,
): EvidencePassport {
  const keyBuf = typeof secretKey === 'string' ? Buffer.from(secretKey, 'utf8') : secretKey;
  if (!keyBuf || keyBuf.length === 0) {
    throw new Error('Signing key must be non-empty.');
  }
  const signedAt = new Date().toISOString();
  const value = hmacForSignature(passport.manifestDigest, keyId, signedAt, keyBuf);
  return {
    ...passport,
    signature: {
      algorithm: 'hmac-sha256',
      ...(keyId ? { keyId } : {}),
      value,
      signedAt,
    },
  };
}

/** Verifies an EvidencePassport's SHA-256 manifestDigest and (when keyed) its HMAC-SHA256 signature. */
export function verifyPassport(
  passport: EvidencePassport,
  secretKey?: string | Buffer,
): PassportVerificationResult {
  const errors: string[] = [];
  const expectedDigest = computeManifestDigest(passport);
  const actualDigest = typeof passport.manifestDigest === 'string' ? passport.manifestDigest : '';
  const digestValid = timingSafeHexEqual(expectedDigest, actualDigest);
  if (!digestValid) {
    errors.push('Manifest digest mismatch: passport contents do not match manifestDigest.');
  }

  let signatureValid: boolean | null = null;
  if (secretKey !== undefined) {
    const keyBuf = typeof secretKey === 'string' ? Buffer.from(secretKey, 'utf8') : secretKey;
    if (!keyBuf || keyBuf.length === 0) {
      signatureValid = false;
      errors.push('Verification key must be non-empty.');
    } else if (!passport.signature) {
      signatureValid = false;
      errors.push('Passport is unsigned but a signing key was required for verification.');
    } else if (passport.signature.algorithm !== 'hmac-sha256') {
      signatureValid = false;
      errors.push(`Unsupported signature algorithm: ${String(passport.signature.algorithm)}`);
    } else {
      const expectedSig = hmacForSignature(
        actualDigest,
        passport.signature.keyId,
        passport.signature.signedAt,
        keyBuf,
      );
      signatureValid = timingSafeHexEqual(expectedSig, passport.signature.value);
      if (!signatureValid) {
        errors.push('HMAC-SHA256 signature verification failed.');
      }
    }
  }

  return {
    valid: digestValid && signatureValid !== false,
    digestValid,
    signatureValid,
    expectedDigest,
    actualDigest,
    errors,
  };
}

function sanitizeCheckLog(check: CheckRunInput | null | undefined): PassportCheckLog | null {
  if (!check) return null;
  const rawOutput = (check.output ?? '').slice(0, MAX_CHECK_OUTPUT_CHARS);
  return {
    command: redactSecrets(check.command ?? ''),
    exitCode: check.exitCode,
    timedOut: Boolean(check.timedOut || check.status === 'timed_out'),
    durationMs: typeof check.durationMs === 'number' && Number.isFinite(check.durationMs) ? Math.max(0, check.durationMs) : 0,
    output: redactSecrets(rawOutput),
  };
}

function normalizeChangedFiles(files: ChangedFileInput[]): ChangedFileManifestEntry[] {
  return files
    .map((f) => {
      const normalizedPath = f.path.split(path.sep).join('/').replace(/^\.\/+/, '').replace(/^\/+/, '');
      const status: ChangedFileStatus = f.status ?? 'modified';
      let sha256: string | null;
      let bytes = f.bytes;

      if (status === 'deleted') {
        sha256 = null;
        bytes = bytes ?? 0;
      } else if (f.sha256 !== undefined) {
        sha256 = f.sha256;
      } else if (f.content !== undefined) {
        const buf = typeof f.content === 'string' ? Buffer.from(f.content, 'utf8') : f.content;
        sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        bytes = bytes ?? buf.byteLength;
      } else {
        sha256 = null;
      }

      const entry: ChangedFileManifestEntry = {
        path: normalizedPath,
        status,
        sha256,
      };
      if (bytes !== undefined) entry.bytes = bytes;
      if (f.added !== undefined) entry.added = f.added;
      if (f.removed !== undefined) entry.removed = f.removed;
      return entry;
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

function sanitizeMetrics(metrics?: PassportMetrics): PassportMetrics {
  if (!metrics) return {};
  const clean: PassportMetrics = {};
  if (typeof metrics.promptTokens === 'number' && Number.isFinite(metrics.promptTokens)) {
    clean.promptTokens = Math.max(0, Math.floor(metrics.promptTokens));
  }
  if (typeof metrics.completionTokens === 'number' && Number.isFinite(metrics.completionTokens)) {
    clean.completionTokens = Math.max(0, Math.floor(metrics.completionTokens));
  }
  if (typeof metrics.totalTokens === 'number' && Number.isFinite(metrics.totalTokens)) {
    clean.totalTokens = Math.max(0, Math.floor(metrics.totalTokens));
  } else if (clean.promptTokens !== undefined || clean.completionTokens !== undefined) {
    clean.totalTokens = (clean.promptTokens ?? 0) + (clean.completionTokens ?? 0);
  }
  if (typeof metrics.costUsd === 'number' && Number.isFinite(metrics.costUsd)) {
    clean.costUsd = Math.max(0, metrics.costUsd);
  }
  if (typeof metrics.durationMs === 'number' && Number.isFinite(metrics.durationMs)) {
    clean.durationMs = Math.max(0, metrics.durationMs);
  }
  return clean;
}

const SAFE_PASSPORT_ID = /^[a-zA-Z0-9_-]{1,128}$/;

function assertValidPassportId(id: string): string {
  if (!SAFE_PASSPORT_ID.test(id)) {
    throw new Error(`Invalid passport id: "${id}". Only alphanumeric, hyphen, and underscore (1-128 chars) are allowed.`);
  }
  return id;
}

/**
 * Builds a portable, secret-redacted EvidencePassport with immutable baseCommit,
 * safe environment fingerprint, changed-file manifest with hashes, redacted check logs,
 * classified outcome, integrity warning signals, SHA-256 manifestDigest, and optional HMAC signature.
 */
export function createEvidencePassport(input: CreateEvidencePassportInput): EvidencePassport {
  const baseCommit = input.baseCommit.trim();
  if (!baseCommit) {
    throw new Error('baseCommit is required and cannot be empty.');
  }
  const id = input.id ? assertValidPassportId(input.id) : `ep_${crypto.randomUUID().replace(/-/g, '')}`;
  const createdAt = input.createdAt ?? new Date().toISOString();
  const changedFiles = normalizeChangedFiles(input.changedFiles);
  const warningSignals = detectIntegrityWarnings(changedFiles);
  const outcome = classifyOutcome(input.baselineCheck, input.candidateCheck, {
    completed: input.completed,
    omittedFiles: input.omittedFiles,
    hasChanges: changedFiles.length > 0,
    warningSignals,
    reviewRequired: input.reviewRequired,
  });

  const model: PassportModelInfo = {
    provider: redactSecrets(input.model.provider.trim()),
    model: redactSecrets(input.model.model.trim()),
    ...(input.model.version ? { version: redactSecrets(input.model.version.trim()) } : {}),
  };

  const basePayload: Omit<EvidencePassport, 'manifestDigest' | 'signature'> = {
    schemaVersion: '1.0',
    id,
    createdAt,
    baseCommit,
    ...(input.workspaceName ? { workspaceName: redactSecrets(input.workspaceName.trim()) } : {}),
    environment: captureEnvironmentFingerprint(input.environment),
    model,
    changedFiles,
    baselineCheck: sanitizeCheckLog(input.baselineCheck),
    candidateCheck: sanitizeCheckLog(input.candidateCheck),
    metrics: sanitizeMetrics(input.metrics),
    outcome,
    outcomeLabel: evidenceOutcomeLabels[outcome],
    warningSignals,
    warningDisclaimer: INTEGRITY_WARNING_DISCLAIMER,
  };

  const manifestDigest = computeManifestDigest(basePayload);
  const passport: EvidencePassport = {
    ...basePayload,
    manifestDigest,
  };

  if (input.signingKey !== undefined) {
    return signPassport(passport, input.signingKey, input.signingKeyId);
  }
  return passport;
}

export interface ListPassportsOptions {
  limit?: number;
  outcome?: EvidenceOutcome;
  baseCommit?: string;
}

/**
 * Persists and retrieves EvidencePassports in a dedicated directory with strict `0o600` file permissions.
 */
export class EvidenceStore {
  readonly dir: string;

  constructor(dir: string) {
    if (!dir || typeof dir !== 'string') {
      throw new Error('EvidenceStore directory path is required.');
    }
    this.dir = path.resolve(dir);
  }

  private ensureDir(): void {
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
  }

  private filePathFor(id: string): string {
    const safeId = assertValidPassportId(id);
    const full = path.resolve(this.dir, `${safeId}.json`);
    const rel = path.relative(this.dir, full);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('Passport path escapes store directory.');
    }
    return full;
  }

  save(passport: EvidencePassport): EvidencePassport {
    assertValidPassportId(passport.id);
    this.ensureDir();
    const target = this.filePathFor(passport.id);
    const tmp = `${target}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    const serialized = JSON.stringify(passport, null, 2);
    fs.writeFileSync(tmp, serialized, { mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, target);
    return passport;
  }

  get(id: string): EvidencePassport | undefined {
    const target = this.filePathFor(id);
    try {
      const raw = fs.readFileSync(target, 'utf8');
      return JSON.parse(raw) as EvidencePassport;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw err;
    }
  }

  list(options: ListPassportsOptions = {}): EvidencePassport[] {
    if (!fs.existsSync(this.dir)) return [];
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(this.dir, { withFileTypes: true });
    } catch {
      return [];
    }

    const items: EvidencePassport[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const full = path.join(this.dir, entry.name);
      try {
        const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as EvidencePassport;
        if (!parsed || typeof parsed.id !== 'string') continue;
        if (options.outcome && parsed.outcome !== options.outcome) continue;
        if (options.baseCommit && parsed.baseCommit !== options.baseCommit) continue;
        items.push(parsed);
      } catch {
        // Ignore corrupt or partially written non-passport JSON files
      }
    }

    items.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || a.id.localeCompare(b.id));
    if (options.limit !== undefined && options.limit >= 0) {
      return items.slice(0, options.limit);
    }
    return items;
  }

  delete(id: string): boolean {
    const target = this.filePathFor(id);
    try {
      fs.unlinkSync(target);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw err;
    }
  }

  verify(id: string, secretKey?: string | Buffer): PassportVerificationResult | undefined {
    const passport = this.get(id);
    if (!passport) return undefined;
    return verifyPassport(passport, secretKey);
  }
}
