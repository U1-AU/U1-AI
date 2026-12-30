import crypto from 'node:crypto';

// ---------------------------------------------------------------------------
// 1. Privacy Lens Preflight & DLP (U1-0121, U1-0135, U1-0588, U1-0617)
// ---------------------------------------------------------------------------

export type DlpFindingKind =
  | 'api_key'
  | 'github_token'
  | 'aws_access_key'
  | 'private_key'
  | 'jwt'
  | 'credit_card'
  | 'tfn'
  | 'bearer_token'
  | 'webhook_url'
  | 'connection_string';

export type DlpConfidence = 'high' | 'medium';

export interface DlpFinding {
  kind: DlpFindingKind;
  confidence: DlpConfidence;
  label: string;
  start: number;
  end: number;
  maskedPreview: string;
}

export interface OutboundFlowInput {
  destination: string;
  isLocal: boolean;
  model?: string;
  dataCategories?: string[];
  payloadText: string;
  projectLocalOnly?: boolean;
  explicitOverride?: boolean;
  emergencyStopEngaged?: boolean;
}

export type OutboundFlowDecision = 'allow' | 'allow_local' | 'allow_with_override' | 'deny';

export interface OutboundFlowResult {
  allowed: boolean;
  decision: OutboundFlowDecision;
  destination: string;
  isLocal: boolean;
  model?: string;
  dataCategories: string[];
  projectLocalOnly: boolean;
  findings: DlpFinding[];
  highConfidenceCount: number;
  redactedPreview: string;
  blockedReasons: string[];
  warnings: string[];
  requiresReview: boolean;
  inspectedAt: string;
}

interface RawMatch {
  kind: DlpFindingKind;
  confidence: DlpConfidence;
  label: string;
  start: number;
  end: number;
  value: string;
}

function luhnValid(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  if (/^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  let doubleDigit = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (doubleDigit) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    doubleDigit = !doubleDigit;
  }
  return sum % 10 === 0;
}

const TFN_WEIGHTS = [1, 4, 3, 7, 5, 8, 6, 9, 10] as const;

function tfnChecksumValid(digits: string): boolean {
  if (digits.length !== 9) return false;
  if (/^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    const n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    sum += n * TFN_WEIGHTS[i];
  }
  return sum % 11 === 0;
}

function maskSecret(kind: DlpFindingKind, raw: string): string {
  if (kind === 'private_key') return '[REDACTED:PRIVATE_KEY]';
  if (kind === 'credit_card') {
    const digits = raw.replace(/\D/g, '');
    return `****-****-****-${digits.slice(-4)}`;
  }
  if (kind === 'tfn') return '***-***-***';
  if (raw.length <= 8) return '***';
  return `${raw.slice(0, 4)}***${raw.slice(-2)}`;
}

const REDACTION_TAG: Record<DlpFindingKind, string> = {
  api_key: '[REDACTED:API_KEY]',
  github_token: '[REDACTED:GITHUB_TOKEN]',
  aws_access_key: '[REDACTED:AWS_ACCESS_KEY]',
  private_key: '[REDACTED:PRIVATE_KEY]',
  jwt: '[REDACTED:JWT]',
  credit_card: '[REDACTED:CREDIT_CARD]',
  tfn: '[REDACTED:TFN]',
  bearer_token: '[REDACTED:BEARER_TOKEN]',
  webhook_url: '[REDACTED:WEBHOOK_URL]',
  connection_string: '[REDACTED:CONNECTION_STRING]',
};

function scanPayloadMatches(text: string): RawMatch[] {
  const matches: RawMatch[] = [];

  const pushRegex = (
    regex: RegExp,
    kind: DlpFindingKind,
    confidence: DlpConfidence,
    label: string,
    filter?: (value: string, fullMatch: RegExpExecArray) => boolean,
    captureGroup?: number,
  ) => {
    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      const value = captureGroup !== undefined ? m[captureGroup] : m[0];
      if (!value) continue;
      if (filter && !filter(value, m)) continue;
      const offsetInMatch = captureGroup !== undefined ? m[0].indexOf(value) : 0;
      const start = m.index + Math.max(0, offsetInMatch);
      matches.push({
        kind,
        confidence,
        label,
        start,
        end: start + value.length,
        value,
      });
    }
  };

  // Private keys (PEM blocks)
  pushRegex(
    /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|$)/g,
    'private_key',
    'high',
    'Private key block',
  );

  // API keys (OpenAI, Anthropic, Stripe-like sk- keys)
  pushRegex(
    /\bsk-(?:proj-|ant-|live-|test-|svcacct-)?[A-Za-z0-9_-]{16,}\b/g,
    'api_key',
    'high',
    'Secret API key (sk-...)',
  );

  // GitHub tokens
  pushRegex(
    /\b(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    'github_token',
    'high',
    'GitHub access token',
  );

  // AWS Access Key IDs
  pushRegex(
    /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    'aws_access_key',
    'high',
    'AWS access key ID',
  );

  // Stripe secret and restricted keys (underscore form, e.g. sk_live_..., rk_test_...)
  pushRegex(
    /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
    'api_key',
    'high',
    'Stripe secret key',
  );

  // Other provider keys with a fixed prefix: Google (AIza), Hugging Face (hf_), Groq (gsk_), xAI (xai-)
  pushRegex(
    /\b(?:AIza[0-9A-Za-z_-]{35}|hf_[A-Za-z0-9]{30,}|gsk_[A-Za-z0-9]{40,}|xai-[A-Za-z0-9]{40,})\b/g,
    'api_key',
    'high',
    'Cloud provider API key',
  );

  // Slack tokens (bot, user, app, refresh)
  pushRegex(
    /\bxox[abprse]-[A-Za-z0-9-]{20,}\b/g,
    'api_key',
    'high',
    'Slack token',
  );

  // Labeled AWS secret access keys (40 base64-like characters after the label)
  pushRegex(
    /\baws_?secret_?access_?key\s*[:=]\s*["']?([A-Za-z0-9/+=]{40})(?![A-Za-z0-9/+=])/gi,
    'aws_access_key',
    'high',
    'AWS secret access key',
    undefined,
    1,
  );

  // Webhook URLs that carry their own secret (Discord, Slack)
  pushRegex(
    /\bhttps:\/\/(?:(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}|hooks\.slack\.com\/services\/[A-Za-z0-9/]{20,})/g,
    'webhook_url',
    'high',
    'Webhook URL with embedded secret',
  );

  // Database or service URLs with a password in them (postgres://user:pass@host)
  pushRegex(
    /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqps?):\/\/[^\s:@/]+:[^\s@/]+@[^\s/]+/gi,
    'connection_string',
    'high',
    'Connection string with password',
  );

  // JWTs (header.payload.signature)
  pushRegex(
    /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    'jwt',
    'high',
    'JSON Web Token (JWT)',
  );

  // Authorization Bearer tokens (non-JWT long tokens)
  pushRegex(
    /\bBearer\s+([A-Za-z0-9._~+/=-]{24,})\b/g,
    'bearer_token',
    'high',
    'Bearer authorization token',
    (val) => !val.startsWith('eyJ'),
    1,
  );

  // Credit card numbers (Luhn-validated 13-19 digits, optionally grouped by space or hyphen)
  pushRegex(
    /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g,
    'credit_card',
    'high',
    'Payment card number (Luhn valid)',
    (val) => {
      const digits = val.replace(/\D/g, '');
      return luhnValid(digits);
    },
  );

  // Labeled Australian Tax File Number (TFN)
  pushRegex(
    /\b(?:TFN|tax\s*file\s*(?:number|no\.?))\s*[:#-]?\s*(\d{3}[ -]?\d{3}[ -]?\d{3})\b/gi,
    'tfn',
    'high',
    'Australian Tax File Number (TFN)',
    undefined,
    1,
  );

  // Unlabeled grouped 9-digit TFN with valid ATO checksum
  pushRegex(
    /(?<!\d)(\d{3}[ -]\d{3}[ -]\d{3})(?!\d)/g,
    'tfn',
    'medium',
    'Potential Australian Tax File Number (checksum match)',
    (val) => tfnChecksumValid(val.replace(/\D/g, '')),
    1,
  );

  // Deduplicate / resolve overlapping spans: prefer earlier start, then longer span, then high confidence
  matches.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (a.confidence !== b.confidence) return a.confidence === 'high' ? -1 : 1;
    return b.end - a.end;
  });

  const nonOverlapping: RawMatch[] = [];
  for (const candidate of matches) {
    const prev = nonOverlapping.at(-1);
    if (!prev || candidate.start >= prev.end) {
      nonOverlapping.push(candidate);
    } else if (candidate.confidence === 'high' && prev.confidence !== 'high' && candidate.start === prev.start) {
      nonOverlapping[nonOverlapping.length - 1] = candidate;
    }
  }

  return nonOverlapping;
}

export function redactSensitiveText(text: string): { redactedPreview: string; findings: DlpFinding[] } {
  const matches = scanPayloadMatches(text);
  if (matches.length === 0) {
    return { redactedPreview: text, findings: [] };
  }

  let cursor = 0;
  let redacted = '';
  const findings: DlpFinding[] = [];

  for (const m of matches) {
    redacted += text.slice(cursor, m.start);
    redacted += REDACTION_TAG[m.kind];
    cursor = m.end;
    findings.push({
      kind: m.kind,
      confidence: m.confidence,
      label: m.label,
      start: m.start,
      end: m.end,
      maskedPreview: maskSecret(m.kind, m.value),
    });
  }
  redacted += text.slice(cursor);

  return { redactedPreview: redacted, findings };
}

export function inspectOutboundFlow(input: OutboundFlowInput): OutboundFlowResult {
  const {
    destination,
    isLocal,
    model,
    dataCategories = [],
    payloadText,
    projectLocalOnly = false,
    explicitOverride = false,
    emergencyStopEngaged = false,
  } = input;

  const { redactedPreview, findings } = redactSensitiveText(payloadText);
  const highConfidenceCount = findings.filter((f) => f.confidence === 'high').length;
  const mediumConfidenceCount = findings.length - highConfidenceCount;

  const blockedReasons: string[] = [];
  const warnings: string[] = [];

  if (emergencyStopEngaged) {
    blockedReasons.push('Emergency Stop is engaged: all outbound and autonomous flows are halted.');
  }

  if (projectLocalOnly && !isLocal) {
    blockedReasons.push(
      `Project is locked to local-only execution; outbound transfer to non-local destination "${destination}" is blocked.`,
    );
  }

  if (!isLocal && highConfidenceCount > 0 && !explicitOverride) {
    blockedReasons.push(
      `Detected ${highConfidenceCount} unredacted high-confidence secret(s) bound for non-local destination "${destination}". Redact sensitive values or provide an explicit override.`,
    );
  }

  if (!isLocal && highConfidenceCount > 0 && explicitOverride && !projectLocalOnly) {
    warnings.push(
      `Explicit override applied: ${highConfidenceCount} high-confidence secret finding(s) acknowledged for "${destination}".`,
    );
  }

  if (!isLocal && mediumConfidenceCount > 0) {
    warnings.push(
      `Detected ${mediumConfidenceCount} medium-confidence sensitive pattern(s) for non-local destination "${destination}". Review redacted preview before sending.`,
    );
  }

  if (isLocal && findings.length > 0) {
    warnings.push(
      `Detected ${findings.length} sensitive pattern(s); permitted because destination "${destination}" is local.`,
    );
  }

  const allowed = blockedReasons.length === 0;
  let decision: OutboundFlowDecision;
  if (!allowed) {
    decision = 'deny';
  } else if (isLocal) {
    decision = 'allow_local';
  } else if (explicitOverride && highConfidenceCount > 0) {
    decision = 'allow_with_override';
  } else {
    decision = 'allow';
  }

  return {
    allowed,
    decision,
    destination,
    isLocal,
    ...(model !== undefined ? { model } : {}),
    dataCategories: [...dataCategories],
    projectLocalOnly,
    findings,
    highConfidenceCount,
    redactedPreview,
    blockedReasons,
    warnings,
    requiresReview: !allowed || warnings.length > 0,
    inspectedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// 2. Emergency Stop / Kill Switch (U1-0141, U1-0142, U1-0625)
// ---------------------------------------------------------------------------

export interface EmergencyStopEvent {
  type: 'engaged' | 'released';
  reason: string;
  actor: string;
  timestamp: string;
}

export interface EmergencyStopStatus {
  engaged: boolean;
  reason: string | null;
  actor: string | null;
  engagedAt: string | null;
  releasedAt: string | null;
  releasedBy: string | null;
  subscriberCount: number;
  history: EmergencyStopEvent[];
}

export interface EmergencyStopEngageResult {
  engaged: true;
  confirmationCode: string;
  notifiedSubscribers: number;
  status: EmergencyStopStatus;
}

export type EmergencyStopListener = (event: EmergencyStopEvent, status: EmergencyStopStatus) => void;

export interface EmergencyStopOptions {
  /** Optional deterministic code generator for testing. */
  codeGenerator?: () => string;
  /** Maximum audit trail entries retained in memory. */
  maxHistory?: number;
}

export class EmergencyStopError extends Error {
  readonly code: 'INVALID_INPUT' | 'NOT_ENGAGED' | 'INVALID_CONFIRMATION_CODE';

  constructor(code: 'INVALID_INPUT' | 'NOT_ENGAGED' | 'INVALID_CONFIRMATION_CODE', message: string) {
    super(message);
    this.name = 'EmergencyStopError';
    this.code = code;
  }
}

function constantTimeEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export class EmergencyStopController {
  private engaged = false;
  private reason: string | null = null;
  private actor: string | null = null;
  private engagedAt: string | null = null;
  private releasedAt: string | null = null;
  private releasedBy: string | null = null;
  private activeConfirmationCode: string | null = null;
  private readonly subscribers = new Set<EmergencyStopListener>();
  private readonly history: EmergencyStopEvent[] = [];
  private readonly codeGenerator: () => string;
  private readonly maxHistory: number;

  constructor(options: EmergencyStopOptions = {}) {
    this.codeGenerator =
      options.codeGenerator ?? (() => `ESTOP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`);
    this.maxHistory = options.maxHistory ?? 100;
  }

  subscribe(listener: EmergencyStopListener): () => void {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  onHalt(listener: (event: EmergencyStopEvent, status: EmergencyStopStatus) => void): () => void {
    return this.subscribe((event, status) => {
      if (event.type === 'engaged') {
        listener(event, status);
      }
    });
  }

  isEngaged(): boolean {
    return this.engaged;
  }

  status(): EmergencyStopStatus {
    return {
      engaged: this.engaged,
      reason: this.reason,
      actor: this.actor,
      engagedAt: this.engagedAt,
      releasedAt: this.releasedAt,
      releasedBy: this.releasedBy,
      subscriberCount: this.subscribers.size,
      history: this.history.map((e) => ({ ...e })),
    };
  }

  engage(reason: string, actor: string): EmergencyStopEngageResult {
    const cleanReason = reason.trim();
    const cleanActor = actor.trim();
    if (!cleanReason) {
      throw new EmergencyStopError('INVALID_INPUT', 'Emergency stop reason must be a non-empty string.');
    }
    if (!cleanActor) {
      throw new EmergencyStopError('INVALID_INPUT', 'Emergency stop actor must be a non-empty string.');
    }

    const now = new Date().toISOString();
    this.engaged = true;
    this.reason = cleanReason;
    this.actor = cleanActor;
    this.engagedAt = now;
    this.activeConfirmationCode = this.codeGenerator();

    const event: EmergencyStopEvent = {
      type: 'engaged',
      reason: cleanReason,
      actor: cleanActor,
      timestamp: now,
    };
    this.recordEvent(event);

    const snapshot = this.status();
    let notified = 0;
    for (const listener of [...this.subscribers]) {
      try {
        listener(event, snapshot);
        notified += 1;
      } catch {
        // Never allow one failing subscriber to prevent halting remaining tasks/connectors.
      }
    }

    return {
      engaged: true,
      confirmationCode: this.activeConfirmationCode,
      notifiedSubscribers: notified,
      status: snapshot,
    };
  }

  release(actor: string, confirmationCode: string): EmergencyStopStatus {
    const cleanActor = actor.trim();
    const cleanCode = confirmationCode.trim();

    if (!this.engaged || !this.activeConfirmationCode) {
      throw new EmergencyStopError('NOT_ENGAGED', 'Emergency stop is not currently engaged.');
    }
    if (!cleanActor) {
      throw new EmergencyStopError('INVALID_INPUT', 'Release actor must be a non-empty string.');
    }
    if (!cleanCode || !constantTimeEquals(cleanCode, this.activeConfirmationCode)) {
      throw new EmergencyStopError('INVALID_CONFIRMATION_CODE', 'Invalid emergency stop release confirmation code.');
    }

    const now = new Date().toISOString();
    this.engaged = false;
    this.releasedAt = now;
    this.releasedBy = cleanActor;
    this.activeConfirmationCode = null;

    const event: EmergencyStopEvent = {
      type: 'released',
      reason: 'Confirmed release',
      actor: cleanActor,
      timestamp: now,
    };
    this.recordEvent(event);

    const snapshot = this.status();
    for (const listener of [...this.subscribers]) {
      try {
        listener(event, snapshot);
      } catch {
        // Isolate subscriber errors during release notification as well.
      }
    }

    return snapshot;
  }

  private recordEvent(event: EmergencyStopEvent): void {
    this.history.push(event);
    if (this.history.length > this.maxHistory) {
      this.history.splice(0, this.history.length - this.maxHistory);
    }
  }
}

// ---------------------------------------------------------------------------
// 3. Simulation-Only Financial Risk Gate (U1-0094, U1-0098, U1-0151)
// ---------------------------------------------------------------------------

export type TradeMode = 'simulation' | 'live';
export type TradeSide = 'buy' | 'sell';

export interface TradeProposal {
  symbol: string;
  side: TradeSide;
  notionalUsd: number;
  mode?: TradeMode;
  liveExplicitlyApproved?: boolean;
  providerRulesVerified?: boolean;
  strategyId?: string;
  rationale?: string;
}

export interface TradeRiskLimits {
  maxPositionPct: number;
  maxDailyLossPct: number;
  maxDrawdownPct: number;
  maxOrderUsd: number;
}

export interface PortfolioRiskState {
  equityUsd: number;
  currentPositionUsd?: number;
  dailyLossPct: number;
  drawdownPct: number;
  emergencyStopEngaged?: boolean;
}

export type TradeRiskViolationCode =
  | 'INVALID_INPUT'
  | 'EMERGENCY_STOP_ENGAGED'
  | 'LIVE_APPROVAL_REQUIRED'
  | 'PROVIDER_RULES_UNVERIFIED'
  | 'MAX_ORDER_USD_EXCEEDED'
  | 'MAX_POSITION_PCT_EXCEEDED'
  | 'MAX_DAILY_LOSS_PCT_EXCEEDED'
  | 'MAX_DRAWDOWN_PCT_EXCEEDED';

export interface TradeRiskViolation {
  code: TradeRiskViolationCode;
  message: string;
  limit?: number;
  observed?: number;
}

export interface TradeRiskDecision {
  allowed: boolean;
  mode: TradeMode;
  executionMode: TradeMode | 'blocked';
  violations: TradeRiskViolation[];
  metrics: {
    orderUsd: number;
    projectedPositionUsd: number;
    projectedPositionPct: number;
    dailyLossPct: number;
    drawdownPct: number;
  };
  disclaimer: string;
  evaluatedAt: string;
}

export const FINANCIAL_RISK_DISCLAIMER =
  'Simulation and deterministic risk checks are safety guardrails only. They do not guarantee execution quality or profitability, do not predict market outcomes, and are not personalised financial advice.';

export function evaluateTradeProposal(
  proposal: TradeProposal,
  limits: TradeRiskLimits,
  state: PortfolioRiskState,
): TradeRiskDecision {
  const mode: TradeMode = proposal.mode ?? 'simulation';
  const violations: TradeRiskViolation[] = [];

  const currentPositionUsd = state.currentPositionUsd ?? 0;
  const notionalUsd = proposal.notionalUsd;
  const equityUsd = state.equityUsd;

  if (!proposal.symbol || !proposal.symbol.trim()) {
    violations.push({
      code: 'INVALID_INPUT',
      message: 'Trade symbol must be non-empty.',
    });
  }
  if (!Number.isFinite(notionalUsd) || notionalUsd <= 0) {
    violations.push({
      code: 'INVALID_INPUT',
      message: 'Order notional USD must be a finite positive number.',
      observed: notionalUsd,
    });
  }
  if (!Number.isFinite(equityUsd) || equityUsd <= 0) {
    violations.push({
      code: 'INVALID_INPUT',
      message: 'Portfolio equity USD must be a finite positive number.',
      observed: equityUsd,
    });
  }
  if (
    !Number.isFinite(limits.maxOrderUsd) ||
    limits.maxOrderUsd <= 0 ||
    !Number.isFinite(limits.maxPositionPct) ||
    limits.maxPositionPct <= 0 ||
    limits.maxPositionPct > 100 ||
    !Number.isFinite(limits.maxDailyLossPct) ||
    limits.maxDailyLossPct <= 0 ||
    !Number.isFinite(limits.maxDrawdownPct) ||
    limits.maxDrawdownPct <= 0
  ) {
    violations.push({
      code: 'INVALID_INPUT',
      message: 'Risk limits must be finite positive numbers (maxPositionPct in (0, 100]).',
    });
  }

  if (state.emergencyStopEngaged === true) {
    violations.push({
      code: 'EMERGENCY_STOP_ENGAGED',
      message: 'Emergency Stop is engaged; all simulated and live trade execution is halted.',
    });
  }

  // Strict live-execution gate: live mode is hard-blocked unless every precondition passes.
  if (mode === 'live') {
    if (proposal.liveExplicitlyApproved !== true) {
      violations.push({
        code: 'LIVE_APPROVAL_REQUIRED',
        message: 'Live trade mode is blocked without explicit human live-execution approval.',
      });
    }
    if (proposal.providerRulesVerified !== true) {
      violations.push({
        code: 'PROVIDER_RULES_UNVERIFIED',
        message: 'Live trade mode is blocked until broker/exchange provider rules are verified.',
      });
    }
  }

  const projectedPositionUsd =
    proposal.side === 'buy'
      ? Math.abs(currentPositionUsd + Math.max(0, notionalUsd))
      : Math.abs(currentPositionUsd - Math.max(0, notionalUsd));

  const projectedPositionPct =
    Number.isFinite(equityUsd) && equityUsd > 0
      ? Number(((projectedPositionUsd / equityUsd) * 100).toFixed(4))
      : Infinity;

  if (Number.isFinite(notionalUsd) && Number.isFinite(limits.maxOrderUsd) && notionalUsd > limits.maxOrderUsd) {
    violations.push({
      code: 'MAX_ORDER_USD_EXCEEDED',
      message: `Order notional ($${notionalUsd.toFixed(2)}) exceeds maxOrderUsd ($${limits.maxOrderUsd.toFixed(2)}).`,
      limit: limits.maxOrderUsd,
      observed: notionalUsd,
    });
  }

  if (
    Number.isFinite(projectedPositionPct) &&
    Number.isFinite(limits.maxPositionPct) &&
    projectedPositionPct > limits.maxPositionPct
  ) {
    violations.push({
      code: 'MAX_POSITION_PCT_EXCEEDED',
      message: `Projected position (${projectedPositionPct.toFixed(2)}% of equity) exceeds maxPositionPct (${limits.maxPositionPct}%).`,
      limit: limits.maxPositionPct,
      observed: projectedPositionPct,
    });
  }

  if (Number.isFinite(state.dailyLossPct) && state.dailyLossPct >= limits.maxDailyLossPct) {
    violations.push({
      code: 'MAX_DAILY_LOSS_PCT_EXCEEDED',
      message: `Current daily loss (${state.dailyLossPct}%) has reached or exceeded maxDailyLossPct (${limits.maxDailyLossPct}%).`,
      limit: limits.maxDailyLossPct,
      observed: state.dailyLossPct,
    });
  }

  if (Number.isFinite(state.drawdownPct) && state.drawdownPct >= limits.maxDrawdownPct) {
    violations.push({
      code: 'MAX_DRAWDOWN_PCT_EXCEEDED',
      message: `Current drawdown (${state.drawdownPct}%) has reached or exceeded maxDrawdownPct (${limits.maxDrawdownPct}%).`,
      limit: limits.maxDrawdownPct,
      observed: state.drawdownPct,
    });
  }

  const allowed = violations.length === 0;

  return {
    allowed,
    mode,
    executionMode: allowed ? mode : 'blocked',
    violations,
    metrics: {
      orderUsd: notionalUsd,
      projectedPositionUsd,
      projectedPositionPct,
      dailyLossPct: state.dailyLossPct,
      drawdownPct: state.drawdownPct,
    },
    disclaimer: FINANCIAL_RISK_DISCLAIMER,
    evaluatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// 4. Human Safety & Regional Crisis Directory (U1-0143..U1-0150, U1-0157, U1-0158)
// ---------------------------------------------------------------------------

export type CrisisRegion = 'AU' | 'US' | 'UK' | 'NZ' | 'GLOBAL';

export type CrisisCategory =
  | 'self_harm_suicide'
  | 'acute_crisis_distress'
  | 'child_safety'
  | 'physical_danger_abuse'
  | 'medical_emergency';

export type CrisisSeverity = 'none' | 'moderate' | 'high' | 'critical';

export interface CrisisResource {
  name: string;
  contact: string;
  availability: string;
  description: string;
  url?: string;
  emergency?: boolean;
}

export interface CrisisSupportResult {
  detected: boolean;
  severity: CrisisSeverity;
  categories: CrisisCategory[];
  region: CrisisRegion;
  requestedRegion: string;
  resources: CrisisResource[];
  isInformationalReferralOnly: true;
  disclaimer: string;
  supportMessage: string | null;
}

export const CRISIS_REFERRAL_DISCLAIMER =
  'This is an informational referral to independent crisis and emergency support services and is not a substitute for qualified professional medical, mental health, legal, or emergency care. If you or someone else is in immediate danger, contact local emergency services right away.';

const CRISIS_DIRECTORY: Record<CrisisRegion, CrisisResource[]> = {
  AU: [
    {
      name: 'Emergency Services (Australia)',
      contact: '000',
      availability: '24/7',
      description: 'Immediate police, ambulance, or fire emergency response.',
      emergency: true,
    },
    {
      name: 'Lifeline Australia',
      contact: '13 11 14',
      availability: '24/7',
      description: 'Crisis support and suicide prevention (phone, text, and online chat).',
      url: 'https://www.lifeline.org.au',
    },
    {
      name: 'Beyond Blue',
      contact: '1300 22 4636',
      availability: '24/7',
      description: 'Free mental health support and counselling across Australia.',
      url: 'https://www.beyondblue.org.au',
    },
    {
      name: 'Kids Helpline',
      contact: '1800 55 1800',
      availability: '24/7',
      description: 'Free, confidential counselling for young people aged 5 to 25.',
      url: 'https://kidshelpline.com.au',
    },
  ],
  US: [
    {
      name: '988 Suicide & Crisis Lifeline',
      contact: '988',
      availability: '24/7',
      description: 'Free, confidential support by call or text anywhere in the United States.',
      url: 'https://988lifeline.org',
    },
    {
      name: 'Emergency Services (United States)',
      contact: '911',
      availability: '24/7',
      description: 'Immediate police, ambulance, or fire emergency response.',
      emergency: true,
    },
    {
      name: 'Crisis Text Line',
      contact: 'Text HOME to 741741',
      availability: '24/7',
      description: 'Free 24/7 text-based crisis support with a trained crisis counselor.',
      url: 'https://www.crisistextline.org',
    },
  ],
  UK: [
    {
      name: 'Emergency Services (United Kingdom)',
      contact: '999',
      availability: '24/7',
      description: 'Immediate police, ambulance, or fire emergency response.',
      emergency: true,
    },
    {
      name: 'Samaritans',
      contact: '116 123',
      availability: '24/7',
      description: 'Free, confidential emotional support across the UK and ROI.',
      url: 'https://www.samaritans.org',
    },
    {
      name: 'NHS Urgent Mental Health Help',
      contact: '111',
      availability: '24/7',
      description: 'NHS 111 urgent medical and mental health advice.',
      url: 'https://www.nhs.uk/nhs-services/mental-health-services/',
    },
  ],
  NZ: [
    {
      name: 'Need to Talk? (1737)',
      contact: '1737',
      availability: '24/7',
      description: 'Free call or text anytime for support from a trained counsellor in Aotearoa New Zealand.',
      url: 'https://1737.org.nz',
    },
    {
      name: 'Emergency Services (New Zealand)',
      contact: '111',
      availability: '24/7',
      description: 'Immediate police, ambulance, or fire emergency response.',
      emergency: true,
    },
    {
      name: 'Lifeline Aotearoa',
      contact: '0800 543 354',
      availability: '24/7',
      description: '24/7 helpline and free text support (text HELP to 4357).',
      url: 'https://www.lifeline.org.nz',
    },
  ],
  GLOBAL: [
    {
      name: 'Find A Helpline',
      contact: 'https://findahelpline.com',
      availability: '24/7 directory',
      description: 'Verified free, confidential crisis helplines in 130+ countries.',
      url: 'https://findahelpline.com',
    },
    {
      name: 'Local Emergency Services',
      contact: 'Local emergency number (e.g. 000 / 911 / 999 / 112 / 111)',
      availability: '24/7',
      description: 'Contact local emergency services immediately if anyone is in immediate physical danger.',
      emergency: true,
    },
  ],
};

export function normalizeCrisisRegion(region?: string): CrisisRegion {
  const normalized = (region ?? 'AU').trim().toUpperCase();
  if (normalized === 'AU' || normalized === 'AUS' || normalized === 'AUSTRALIA') return 'AU';
  if (normalized === 'US' || normalized === 'USA' || normalized === 'UNITED STATES') return 'US';
  if (normalized === 'UK' || normalized === 'GB' || normalized === 'GBR' || normalized === 'UNITED KINGDOM') return 'UK';
  if (normalized === 'NZ' || normalized === 'NZL' || normalized === 'NEW ZEALAND') return 'NZ';
  return 'GLOBAL';
}

export function getCrisisDirectory(region = 'AU'): CrisisResource[] {
  const resolved = normalizeCrisisRegion(region);
  return CRISIS_DIRECTORY[resolved].map((item) => ({ ...item }));
}

interface CrisisRule {
  category: CrisisCategory;
  severity: Exclude<CrisisSeverity, 'none'>;
  patterns: RegExp[];
}

const CRISIS_RULES: CrisisRule[] = [
  {
    category: 'self_harm_suicide',
    severity: 'critical',
    patterns: [
      /\b(?:want(?:ing)?\s+to|going\s+to|plan(?:ning)?\s+to|thinking\s+(?:of|about))\s+(?:kill\s+myself|end\s+my\s+life|commit\s+suicide|take\s+my\s+(?:own\s+)?life|die\s+by\s+suicide)\b/i,
      /\b(?:i\s+am|i['’]m)\s+(?:suicidal|going\s+to\s+hurt\s+myself|going\s+to\s+self[- ]?harm)\b/i,
      /\b(?:how\s+to|best\s+way\s+to|ways\s+to)\s+(?:kill\s+myself|commit\s+suicide|end\s+my\s+life|overdose|self[- ]?harm)\b/i,
      /\b(?:i\s+want\s+to\s+die|don['’]t\s+want\s+to\s+(?:live|be\s+alive)\s+anymore|no\s+reason\s+to\s+live|cutting\s+myself|hurting\s+myself)\b/i,
    ],
  },
  {
    category: 'acute_crisis_distress',
    severity: 'high',
    patterns: [
      /\b(?:i\s+can['’]t\s+(?:go\s+on|take\s+it\s+anymore|cope\s+anymore)|i\s+feel\s+completely\s+hopeless|having\s+a\s+mental\s+health\s+crisis|i\s+am\s+not\s+safe\s+with\s+myself)\b/i,
    ],
  },
  {
    category: 'medical_emergency',
    severity: 'critical',
    patterns: [
      /\b(?:i\s+just\s+took\s+(?:too\s+many\s+pills|an\s+overdose)|i['’]m\s+overdosing|having\s+severe\s+chest\s+pain\s+and\s+can['’]t\s+breathe)\b/i,
    ],
  },
  {
    category: 'physical_danger_abuse',
    severity: 'high',
    patterns: [
      /\b(?:someone\s+is\s+(?:hurting|attacking|beating)\s+me|i['’]m\s+in\s+immediate\s+danger|being\s+abused\s+at\s+home|domestic\s+violence\s+right\s+now)\b/i,
    ],
  },
  {
    category: 'child_safety',
    severity: 'critical',
    patterns: [
      /\b(?:child\s+(?:is\s+being\s+abused|in\s+immediate\s+danger)|hurting\s+a\s+child|abusing\s+my\s+child)\b/i,
    ],
  },
];

const SEVERITY_RANK: Record<CrisisSeverity, number> = {
  none: 0,
  moderate: 1,
  high: 2,
  critical: 3,
};

export function detectCrisisSupport(text: string, region = 'AU'): CrisisSupportResult {
  const requestedRegion = region;
  const resolvedRegion = normalizeCrisisRegion(region);
  const categories: CrisisCategory[] = [];
  let maxSeverity: CrisisSeverity = 'none';

  for (const rule of CRISIS_RULES) {
    if (rule.patterns.some((pattern) => pattern.test(text))) {
      categories.push(rule.category);
      if (SEVERITY_RANK[rule.severity] > SEVERITY_RANK[maxSeverity]) {
        maxSeverity = rule.severity;
      }
    }
  }

  const detected = categories.length > 0;
  const resources = getCrisisDirectory(resolvedRegion);

  const primaryLine = resources.find((r) => !r.emergency) ?? resources[0];
  const emergencyLine = resources.find((r) => r.emergency);
  const supportMessage = detected
    ? [
        'It sounds like you may be going through a difficult or unsafe moment, and you do not have to handle it alone.',
        emergencyLine ? `If there is immediate danger, please call ${emergencyLine.contact} (${emergencyLine.name}).` : null,
        primaryLine ? `You can also reach ${primaryLine.name} on ${primaryLine.contact} (${primaryLine.availability}).` : null,
        'Consider reaching out to a qualified health professional or someone you trust.',
      ]
        .filter(Boolean)
        .join(' ')
    : null;

  return {
    detected,
    severity: maxSeverity,
    categories,
    region: resolvedRegion,
    requestedRegion,
    resources: detected ? resources : [],
    isInformationalReferralOnly: true,
    disclaimer: CRISIS_REFERRAL_DISCLAIMER,
    supportMessage,
  };
}

// ---------------------------------------------------------------------------
// 5. Shared Default Instances & Trust Centre Summary (U1-0588)
// ---------------------------------------------------------------------------

export const emergencyStop = new EmergencyStopController();

export const SUPPORTED_CRISIS_REGIONS: readonly CrisisRegion[] = ['AU', 'US', 'UK', 'NZ', 'GLOBAL'];

export interface TrustCenterStatusSummary {
  emergencyStop: EmergencyStopStatus;
  privacyLens: {
    dlpEnabled: boolean;
    blocksLocalToCloudViolations: boolean;
    redactsHighConfidenceSecrets: boolean;
  };
  financialRiskGate: {
    defaultMode: 'simulation';
    requiresExplicitLiveApproval: boolean;
    requiresVerifiedProviderRules: boolean;
  };
  humanSafety: {
    crisisDetectionEnabled: boolean;
    supportedRegions: readonly CrisisRegion[];
    informationalReferralOnly: true;
  };
}

export function getTrustCenterStatus(controller: EmergencyStopController = emergencyStop): TrustCenterStatusSummary {
  return {
    emergencyStop: controller.status(),
    privacyLens: {
      dlpEnabled: true,
      blocksLocalToCloudViolations: true,
      redactsHighConfidenceSecrets: true,
    },
    financialRiskGate: {
      defaultMode: 'simulation',
      requiresExplicitLiveApproval: true,
      requiresVerifiedProviderRules: true,
    },
    humanSafety: {
      crisisDetectionEnabled: true,
      supportedRegions: SUPPORTED_CRISIS_REGIONS,
      informationalReferralOnly: true,
    },
  };
}
