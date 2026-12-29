import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';

// ---------------------------------------------------------------------------
// Semver & Compatibility Contracts (U1-0631, U1-0632)
// ---------------------------------------------------------------------------

export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
  raw: string;
}

const SEMVER_RE =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const NUMERIC_ID_RE = /^(0|[1-9]\d*)$/;

function validatePrerelease(prerelease: string[]): void {
  for (const id of prerelease) {
    if (/^\d+$/.test(id) && !NUMERIC_ID_RE.test(id)) {
      throw new Error(`Invalid semver prerelease identifier with leading zero: "${id}".`);
    }
  }
}

export function parseSemver(version: string): ParsedSemver {
  if (typeof version !== 'string') {
    throw new Error('Semver version must be a string.');
  }
  const trimmed = version.trim();
  const match = SEMVER_RE.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid semver version: "${version}".`);
  }
  const prerelease = match[4] ? match[4].split('.') : [];
  validatePrerelease(prerelease);
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease,
    raw: trimmed,
  };
}

function compareParsedSemver(a: ParsedSemver, b: ParsedSemver): -1 | 0 | 1 {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;

  const aPre = a.prerelease;
  const bPre = b.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.min(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === bi) continue;

    const aIsNum = NUMERIC_ID_RE.test(ai);
    const bIsNum = NUMERIC_ID_RE.test(bi);
    if (aIsNum && bIsNum) {
      const an = Number(ai);
      const bn = Number(bi);
      return an < bn ? -1 : 1;
    }
    if (aIsNum && !bIsNum) return -1;
    if (!aIsNum && bIsNum) return 1;
    return ai < bi ? -1 : 1;
  }

  if (aPre.length === bPre.length) return 0;
  return aPre.length < bPre.length ? -1 : 1;
}

export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  return compareParsedSemver(parseSemver(a), parseSemver(b));
}

type ComparatorOp = '=' | '>' | '>=' | '<' | '<=';

interface Comparator {
  op: ComparatorOp;
  target: ParsedSemver;
}

function makeParsed(major: number, minor: number, patch: number, prerelease: string[] = []): ParsedSemver {
  const pre = prerelease.length > 0 ? `-${prerelease.join('.')}` : '';
  return { major, minor, patch, prerelease, raw: `${major}.${minor}.${patch}${pre}` };
}

function expandRangeToken(token: string): Comparator[] | 'any' {
  if (token === '*') return 'any';

  if (token.startsWith('^')) {
    const base = parseSemver(token.slice(1));
    let upper: ParsedSemver;
    if (base.major > 0) {
      upper = makeParsed(base.major + 1, 0, 0, ['0']);
    } else if (base.minor > 0) {
      upper = makeParsed(0, base.minor + 1, 0, ['0']);
    } else {
      upper = makeParsed(0, 0, base.patch + 1, ['0']);
    }
    return [
      { op: '>=', target: base },
      { op: '<', target: upper },
    ];
  }

  if (token.startsWith('~')) {
    const base = parseSemver(token.slice(1));
    const upper = makeParsed(base.major, base.minor + 1, 0, ['0']);
    return [
      { op: '>=', target: base },
      { op: '<', target: upper },
    ];
  }

  for (const op of ['>=', '<=', '>', '<', '='] as const) {
    if (token.startsWith(op)) {
      return [{ op, target: parseSemver(token.slice(op.length)) }];
    }
  }

  return [{ op: '=', target: parseSemver(token) }];
}

function compileRange(range: string): { isAnyOnly: boolean; comparators: Comparator[] } {
  const trimmed = range.trim();
  if (!trimmed) {
    throw new Error('Semver range must not be empty.');
  }
  const normalized = trimmed.replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1');
  const tokens = normalized.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    throw new Error('Semver range must not be empty.');
  }

  const comparators: Comparator[] = [];
  for (const token of tokens) {
    const expanded = expandRangeToken(token);
    if (expanded !== 'any') {
      comparators.push(...expanded);
    }
  }
  return { isAnyOnly: comparators.length === 0, comparators };
}

function evaluateComparator(version: ParsedSemver, comp: Comparator): boolean {
  const cmp = compareParsedSemver(version, comp.target);
  switch (comp.op) {
    case '=':
      return cmp === 0;
    case '>':
      return cmp > 0;
    case '>=':
      return cmp >= 0;
    case '<':
      return cmp < 0;
    case '<=':
      return cmp <= 0;
  }
}

export function satisfiesSemver(version: string, range: string): boolean {
  let parsed: ParsedSemver;
  let compiled: { isAnyOnly: boolean; comparators: Comparator[] };
  try {
    parsed = parseSemver(version);
    compiled = compileRange(range);
  } catch {
    return false;
  }

  if (compiled.isAnyOnly) {
    return true;
  }

  if (parsed.prerelease.length > 0) {
    const allowedByPrereleaseTuple = compiled.comparators.some(
      (comp) =>
        comp.target.prerelease.length > 0 &&
        comp.target.major === parsed.major &&
        comp.target.minor === parsed.minor &&
        comp.target.patch === parsed.patch,
    );
    if (!allowedByPrereleaseTuple) {
      return false;
    }
  }

  return compiled.comparators.every((comp) => evaluateComparator(parsed, comp));
}

export interface SkillCompatibilityManifest {
  id?: string;
  name?: string;
  requiresRuntime?: string;
  requiredCapabilities?: string[];
}

export interface CompatibilityCheckResult {
  compatible: boolean;
  versionError?: string;
  missingCapabilities: string[];
  reasons: string[];
}

export function checkSkillCompatibility(
  manifest: SkillCompatibilityManifest,
  runtimeVersion: string,
  availableCapabilities: Iterable<string>,
): CompatibilityCheckResult {
  const reasons: string[] = [];
  let versionError: string | undefined;

  let validRuntime = true;
  try {
    parseSemver(runtimeVersion);
  } catch (err) {
    validRuntime = false;
    versionError = err instanceof Error ? err.message : `Invalid runtime version: "${runtimeVersion}".`;
    reasons.push(versionError);
  }

  const requiredRange = manifest.requiresRuntime?.trim();
  if (validRuntime && requiredRange) {
    let rangeValid = true;
    try {
      compileRange(requiredRange);
    } catch (err) {
      rangeValid = false;
      versionError =
        err instanceof Error ? err.message : `Invalid required runtime range: "${requiredRange}".`;
      reasons.push(versionError);
    }

    if (rangeValid && !satisfiesSemver(runtimeVersion, requiredRange)) {
      versionError = `Runtime version "${runtimeVersion}" does not satisfy required range "${requiredRange}".`;
      reasons.push(versionError);
    }
  }

  const available = new Set<string>();
  for (const cap of availableCapabilities) {
    available.add(cap);
  }

  const missingSet = new Set<string>();
  for (const cap of manifest.requiredCapabilities ?? []) {
    if (!available.has(cap)) {
      missingSet.add(cap);
    }
  }
  const missingCapabilities = [...missingSet];
  if (missingCapabilities.length > 0) {
    reasons.push(`Missing required capabilities: ${missingCapabilities.join(', ')}.`);
  }

  return {
    compatible: !versionError && missingCapabilities.length === 0,
    ...(versionError ? { versionError } : {}),
    missingCapabilities,
    reasons,
  };
}

// ---------------------------------------------------------------------------
// Feature Flags & Canary Rollouts (U1-0230, U1-0622, U1-0636)
// ---------------------------------------------------------------------------

export type FlagStage = 'off' | 'internal' | 'canary' | 'ga';

export interface FeatureFlagDefinition {
  key: string;
  enabled: boolean;
  rolloutPct: number;
  stage: FlagStage;
  killSwitch?: boolean;
  description?: string;
}

export interface FeatureFlagRecord {
  key: string;
  enabled: boolean;
  rolloutPct: number;
  stage: FlagStage;
  killSwitch: boolean;
  description?: string;
  updatedAt: string;
  updatedBy?: string;
}

export type FlagEvaluationReason =
  | 'not_found'
  | 'kill_switch'
  | 'disabled'
  | 'stage_off'
  | 'rollout_zero'
  | 'rollout_full'
  | 'in_rollout'
  | 'outside_rollout';

export interface FlagEvaluation {
  key: string;
  subjectId: string;
  enabled: boolean;
  bucket: number;
  stage: FlagStage | null;
  rolloutPct: number | null;
  killSwitch: boolean;
  reason: FlagEvaluationReason;
}

export interface FlagAuditEntry {
  id: string;
  timestamp: string;
  action: 'define' | 'kill_switch' | 'promote';
  key: string;
  actor: string;
  previous?: FeatureFlagRecord;
  next: FeatureFlagRecord;
  note?: string;
}

export interface FeatureFlagRegistryOptions {
  maxAuditEntries?: number;
}

const VALID_STAGES = new Set<FlagStage>(['off', 'internal', 'canary', 'ga']);

function assertValidRolloutPct(rolloutPct: number): void {
  if (!Number.isFinite(rolloutPct) || rolloutPct < 0 || rolloutPct > 100) {
    throw new RangeError(`rolloutPct must be a finite number between 0 and 100 (got ${rolloutPct}).`);
  }
}

function assertNonEmpty(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return trimmed;
}

export function computeRolloutBucket(key: string, subjectId: string): number {
  const digest = createHash('sha256').update(`${key}:${subjectId}`).digest();
  return digest.readUInt32BE(0) % 100;
}

function cloneFlag(record: FeatureFlagRecord): FeatureFlagRecord {
  return { ...record };
}

export class FeatureFlagRegistry {
  private readonly flags = new Map<string, FeatureFlagRecord>();
  private readonly entries: FlagAuditEntry[] = [];
  private readonly maxAuditEntries: number;

  constructor(options: FeatureFlagRegistryOptions = {}) {
    const max = options.maxAuditEntries ?? 500;
    if (!Number.isInteger(max) || max < 1) {
      throw new RangeError('maxAuditEntries must be a positive integer.');
    }
    this.maxAuditEntries = max;
  }

  private recordAudit(
    action: FlagAuditEntry['action'],
    key: string,
    actor: string,
    next: FeatureFlagRecord,
    previous?: FeatureFlagRecord,
    note?: string,
  ): void {
    this.entries.push({
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      action,
      key,
      actor,
      ...(previous ? { previous: cloneFlag(previous) } : {}),
      next: cloneFlag(next),
      ...(note ? { note } : {}),
    });
    if (this.entries.length > this.maxAuditEntries) {
      this.entries.splice(0, this.entries.length - this.maxAuditEntries);
    }
  }

  defineFlag(definition: FeatureFlagDefinition, actor = 'system'): FeatureFlagRecord {
    const key = assertNonEmpty(definition.key, 'Flag key');
    const cleanActor = assertNonEmpty(actor, 'actor');
    assertValidRolloutPct(definition.rolloutPct);
    if (!VALID_STAGES.has(definition.stage)) {
      throw new Error(`Invalid flag stage: "${String(definition.stage)}".`);
    }

    const previous = this.flags.get(key);
    const next: FeatureFlagRecord = {
      key,
      enabled: Boolean(definition.enabled),
      rolloutPct: definition.rolloutPct,
      stage: definition.stage,
      killSwitch: Boolean(definition.killSwitch),
      ...(definition.description !== undefined ? { description: definition.description } : {}),
      updatedAt: new Date().toISOString(),
      updatedBy: cleanActor,
    };

    this.flags.set(key, next);
    this.recordAudit('define', key, cleanActor, next, previous);
    return cloneFlag(next);
  }

  evaluate(key: string, subjectId: string): FlagEvaluation {
    const bucket = computeRolloutBucket(key, subjectId);
    const flag = this.flags.get(key);
    if (!flag) {
      return {
        key,
        subjectId,
        enabled: false,
        bucket,
        stage: null,
        rolloutPct: null,
        killSwitch: false,
        reason: 'not_found',
      };
    }

    const base = {
      key,
      subjectId,
      bucket,
      stage: flag.stage,
      rolloutPct: flag.rolloutPct,
      killSwitch: flag.killSwitch,
    };

    if (flag.killSwitch) {
      return { ...base, enabled: false, reason: 'kill_switch' };
    }
    if (!flag.enabled) {
      return { ...base, enabled: false, reason: 'disabled' };
    }
    if (flag.stage === 'off') {
      return { ...base, enabled: false, reason: 'stage_off' };
    }
    if (flag.rolloutPct <= 0) {
      return { ...base, enabled: false, reason: 'rollout_zero' };
    }
    if (flag.rolloutPct >= 100) {
      return { ...base, enabled: true, reason: 'rollout_full' };
    }

    const matched = bucket < flag.rolloutPct;
    return {
      ...base,
      enabled: matched,
      reason: matched ? 'in_rollout' : 'outside_rollout',
    };
  }

  isEnabled(key: string, subjectId: string): boolean {
    return this.evaluate(key, subjectId).enabled;
  }

  setKillSwitch(key: string, engaged: boolean, actor: string): FeatureFlagRecord {
    const cleanActor = assertNonEmpty(actor, 'actor');
    const previous = this.flags.get(key);
    if (!previous) {
      throw new Error(`Feature flag "${key}" is not defined.`);
    }

    const next: FeatureFlagRecord = {
      ...previous,
      killSwitch: Boolean(engaged),
      updatedAt: new Date().toISOString(),
      updatedBy: cleanActor,
    };
    this.flags.set(key, next);
    this.recordAudit(
      'kill_switch',
      key,
      cleanActor,
      next,
      previous,
      engaged ? 'Kill switch engaged' : 'Kill switch cleared',
    );
    return cloneFlag(next);
  }

  promoteStage(key: string, stage: FlagStage, rolloutPct: number, actor: string): FeatureFlagRecord {
    const cleanActor = assertNonEmpty(actor, 'actor');
    if (!VALID_STAGES.has(stage)) {
      throw new Error(`Invalid flag stage: "${String(stage)}".`);
    }
    assertValidRolloutPct(rolloutPct);

    const previous = this.flags.get(key);
    if (!previous) {
      throw new Error(`Feature flag "${key}" is not defined.`);
    }

    const next: FeatureFlagRecord = {
      ...previous,
      stage,
      rolloutPct,
      enabled: stage !== 'off',
      updatedAt: new Date().toISOString(),
      updatedBy: cleanActor,
    };
    this.flags.set(key, next);
    this.recordAudit(
      'promote',
      key,
      cleanActor,
      next,
      previous,
      `Promoted ${previous.stage} (${previous.rolloutPct}%) -> ${stage} (${rolloutPct}%)`,
    );
    return cloneFlag(next);
  }

  getFlag(key: string): FeatureFlagRecord | undefined {
    const flag = this.flags.get(key);
    return flag ? cloneFlag(flag) : undefined;
  }

  listFlags(): FeatureFlagRecord[] {
    return [...this.flags.values()]
      .sort((a, b) => a.key.localeCompare(b.key))
      .map(cloneFlag);
  }

  auditLog(limit?: number): FlagAuditEntry[] {
    const slice =
      limit !== undefined && limit >= 0
        ? this.entries.slice(Math.max(0, this.entries.length - limit))
        : this.entries;
    return slice.map((entry) => ({
      ...entry,
      ...(entry.previous ? { previous: cloneFlag(entry.previous) } : {}),
      next: cloneFlag(entry.next),
    }));
  }
}

// ---------------------------------------------------------------------------
// Safe Mode & Health Diagnostics (U1-0161, U1-0163, U1-0164, U1-0586)
// ---------------------------------------------------------------------------

export interface SafeModePolicy {
  hooksEnabled: boolean;
  thirdPartyPluginsEnabled: boolean;
  externalConnectorsEnabled: boolean;
}

export interface SafeModeEvent {
  id: string;
  timestamp: string;
  action: 'enter' | 'exit';
  actor: string;
  reason?: string;
}

export interface SafeModeStatus {
  active: boolean;
  reason: string | null;
  actor: string | null;
  changedAt: string | null;
  policy: SafeModePolicy;
  history: SafeModeEvent[];
}

export interface SafeModeControllerOptions {
  maxHistory?: number;
}

export class SafeModeController {
  private active = false;
  private reason: string | null = null;
  private actor: string | null = null;
  private changedAt: string | null = null;
  private readonly history: SafeModeEvent[] = [];
  private readonly maxHistory: number;

  constructor(options: SafeModeControllerOptions = {}) {
    const max = options.maxHistory ?? 100;
    if (!Number.isInteger(max) || max < 1) {
      throw new RangeError('maxHistory must be a positive integer.');
    }
    this.maxHistory = max;
  }

  private pushHistory(event: SafeModeEvent): void {
    this.history.push(event);
    if (this.history.length > this.maxHistory) {
      this.history.splice(0, this.history.length - this.maxHistory);
    }
  }

  enter(reason: string, actor: string): SafeModeStatus {
    const cleanReason = assertNonEmpty(reason, 'reason');
    const cleanActor = assertNonEmpty(actor, 'actor');
    const timestamp = new Date().toISOString();
    this.active = true;
    this.reason = cleanReason;
    this.actor = cleanActor;
    this.changedAt = timestamp;
    this.pushHistory({
      id: randomUUID(),
      timestamp,
      action: 'enter',
      actor: cleanActor,
      reason: cleanReason,
    });
    return this.status();
  }

  exit(actor: string): SafeModeStatus {
    const cleanActor = assertNonEmpty(actor, 'actor');
    const timestamp = new Date().toISOString();
    this.active = false;
    this.reason = null;
    this.actor = cleanActor;
    this.changedAt = timestamp;
    this.pushHistory({
      id: randomUUID(),
      timestamp,
      action: 'exit',
      actor: cleanActor,
    });
    return this.status();
  }

  isActive(): boolean {
    return this.active;
  }

  effectivePolicy(): SafeModePolicy {
    if (this.active) {
      return {
        hooksEnabled: false,
        thirdPartyPluginsEnabled: false,
        externalConnectorsEnabled: false,
      };
    }
    return {
      hooksEnabled: true,
      thirdPartyPluginsEnabled: true,
      externalConnectorsEnabled: true,
    };
  }

  status(): SafeModeStatus {
    return {
      active: this.active,
      reason: this.reason,
      actor: this.actor,
      changedAt: this.changedAt,
      policy: this.effectivePolicy(),
      history: this.history.map((event) => ({ ...event })),
    };
  }
}

export interface DiskProbeResult {
  ok: boolean;
  durationMs: number;
  bytesWritten?: number;
  error?: string;
}

export interface SqliteProbeResult {
  present: boolean;
  ok: boolean;
  path: string;
  durationMs: number;
  tableCount?: number;
  integrityCheck?: string;
  error?: string;
}

export interface HealthDiagnosticsReport {
  ok: boolean;
  status: 'ok' | 'degraded';
  checkedAt: string;
  dataDir: string;
  nodeVersion: string;
  platform: NodeJS.Platform;
  arch: string;
  uptimeSec: number;
  memory: {
    rss: number;
    heapUsed: number;
    heapTotal: number;
    external: number;
  };
  diskProbe: DiskProbeResult;
  sqliteProbe: SqliteProbeResult;
}

function runDiskProbe(dataDir: string): DiskProbeResult {
  const start = performance.now();
  const token = `u1-ops-probe-${randomUUID()}`;
  const probePath = path.join(dataDir, `.ops-health-${randomUUID()}.tmp`);
  let created = false;
  try {
    const payload = Buffer.from(token, 'utf8');
    fs.writeFileSync(probePath, payload, { flag: 'wx', mode: 0o600 });
    created = true;
    const readBack = fs.readFileSync(probePath, 'utf8');
    if (readBack !== token) {
      return {
        ok: false,
        durationMs: performance.now() - start,
        bytesWritten: payload.byteLength,
        error: 'Disk probe read-back mismatch.',
      };
    }
    return {
      ok: true,
      durationMs: performance.now() - start,
      bytesWritten: payload.byteLength,
    };
  } catch (err) {
    return {
      ok: false,
      durationMs: performance.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (created) {
      try {
        fs.unlinkSync(probePath);
      } catch {
        // Ignore cleanup ENOENT if removed externally.
      }
    }
  }
}

function runSqliteProbe(dataDir: string): SqliteProbeResult {
  const dbPath = path.join(dataDir, 'chats.sqlite');
  const start = performance.now();
  if (!fs.existsSync(dbPath)) {
    return {
      present: false,
      ok: true,
      path: dbPath,
      durationMs: performance.now() - start,
    };
  }

  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const tableRow = db
      .prepare("SELECT count(*) AS cnt FROM sqlite_master WHERE type = 'table'")
      .get() as { cnt?: number } | undefined;
    const integrityRow = db.prepare('PRAGMA quick_check(1)').get() as
      | { quick_check?: string }
      | undefined;
    const integrityCheck = String(integrityRow?.quick_check ?? '');
    const ok = integrityCheck.toLowerCase() === 'ok';
    return {
      present: true,
      ok,
      path: dbPath,
      durationMs: performance.now() - start,
      tableCount: typeof tableRow?.cnt === 'number' ? tableRow.cnt : Number(tableRow?.cnt ?? 0),
      integrityCheck,
      ...(!ok ? { error: `SQLite quick_check failed: ${integrityCheck || 'unknown'}` } : {}),
    };
  } catch (err) {
    return {
      present: true,
      ok: false,
      path: dbPath,
      durationMs: performance.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore close errors after failed open.
    }
  }
}

export function runHealthDiagnostics(dataDir: string): HealthDiagnosticsReport {
  const resolvedDir = path.resolve(dataDir);
  const mem = process.memoryUsage();
  const diskProbe = runDiskProbe(resolvedDir);
  const sqliteProbe = runSqliteProbe(resolvedDir);
  const ok = diskProbe.ok && sqliteProbe.ok;

  return {
    ok,
    status: ok ? 'ok' : 'degraded',
    checkedAt: new Date().toISOString(),
    dataDir: resolvedDir,
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    uptimeSec: process.uptime(),
    memory: {
      rss: mem.rss,
      heapUsed: mem.heapUsed,
      heapTotal: mem.heapTotal,
      external: mem.external,
    },
    diskProbe,
    sqliteProbe,
  };
}

// ---------------------------------------------------------------------------
// Shadow Execution & Chaos Harness (U1-0621, U1-0623)
// ---------------------------------------------------------------------------

export interface ShadowRunOptions<T, U = T> {
  timeoutMs?: number;
  compare?: (primary: T, shadow: U) => boolean;
}

export interface ShadowRunResult<T> {
  primary: T;
  shadowOk: boolean;
  shadowDurationMs: number;
  shadowError?: string;
  matched?: boolean;
}

interface ShadowOutcome<U> {
  ok: boolean;
  durationMs: number;
  value?: U;
  error?: string;
}

async function executeShadowIsolated<U>(
  shadowFn: () => U | Promise<U>,
  timeoutMs?: number,
): Promise<ShadowOutcome<U>> {
  const start = performance.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    const task = Promise.resolve().then(() => shadowFn());
    if (timeoutMs !== undefined && Number.isFinite(timeoutMs) && timeoutMs > 0) {
      // Prevent unhandled rejection if task rejects after timeout wins the race.
      task.catch(() => {});
      const value = await Promise.race([
        task,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`Shadow execution timed out after ${timeoutMs}ms.`));
          }, timeoutMs);
        }),
      ]);
      return { ok: true, durationMs: performance.now() - start, value };
    }
    const value = await task;
    return { ok: true, durationMs: performance.now() - start, value };
  } catch (err) {
    return {
      ok: false,
      durationMs: performance.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export class ShadowRunner {
  async run<T, U = T>(
    primaryFn: () => T | Promise<T>,
    shadowFn: () => U | Promise<U>,
    options: ShadowRunOptions<T, U> = {},
  ): Promise<ShadowRunResult<T>> {
    const shadowPromise = executeShadowIsolated(shadowFn, options.timeoutMs);

    let primaryHasError = false;
    let primaryError: unknown;
    let primaryValue!: T;

    try {
      primaryValue = await primaryFn();
    } catch (err) {
      primaryHasError = true;
      primaryError = err;
    }

    const shadow = await shadowPromise;

    if (primaryHasError) {
      throw primaryError;
    }

    let matched: boolean | undefined;
    if (shadow.ok) {
      try {
        matched = options.compare
          ? Boolean(options.compare(primaryValue, shadow.value as U))
          : isDeepStrictEqual(primaryValue, shadow.value);
      } catch {
        matched = undefined;
      }
    }

    return {
      primary: primaryValue,
      shadowOk: shadow.ok,
      shadowDurationMs: shadow.durationMs,
      ...(shadow.error !== undefined ? { shadowError: shadow.error } : {}),
      ...(matched !== undefined ? { matched } : {}),
    };
  }
}

export type ChaosMode = 'timeout' | 'error' | 'truncate' | 'latency';

export interface ChaosHarnessConfig {
  seed: number | string;
  mode: ChaosMode;
  probability?: number;
  latencyMs?: number;
  timeoutMs?: number;
  truncateRatio?: number;
  allowInProduction?: boolean;
  errorMessage?: string;
}

export interface ChaosDecision {
  step: number;
  roll: number;
  triggered: boolean;
  mode: ChaosMode;
  latencyMs?: number;
  timeoutMs?: number;
  truncateRatio?: number;
}

export class ChaosFaultError extends Error {
  readonly mode: ChaosMode;
  readonly step: number;
  readonly code: string;

  constructor(mode: ChaosMode, step: number, message: string, code: string) {
    super(message);
    this.name = 'ChaosFaultError';
    this.mode = mode;
    this.step = step;
    this.code = code;
  }
}

export class ChaosProductionGuardError extends Error {
  constructor() {
    super(
      'ChaosHarness refuses to run when NODE_ENV === "production" without explicit allowInProduction: true opt-in.',
    );
    this.name = 'ChaosProductionGuardError';
  }
}

export class ChaosHarness {
  private readonly seed: string;
  private readonly mode: ChaosMode;
  private readonly probability: number;
  private readonly latencyMs: number;
  private readonly timeoutMs: number;
  private readonly truncateRatio: number;
  private readonly allowInProduction: boolean;
  private readonly errorMessage?: string;

  constructor(config: ChaosHarnessConfig) {
    const probability = config.probability ?? 1;
    if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
      throw new RangeError('ChaosHarness probability must be between 0 and 1.');
    }
    const latencyMs = config.latencyMs ?? 25;
    if (!Number.isFinite(latencyMs) || latencyMs < 0) {
      throw new RangeError('ChaosHarness latencyMs must be a non-negative finite number.');
    }
    const timeoutMs = config.timeoutMs ?? 1000;
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
      throw new RangeError('ChaosHarness timeoutMs must be a non-negative finite number.');
    }
    const truncateRatio = config.truncateRatio ?? 0.5;
    if (!Number.isFinite(truncateRatio) || truncateRatio < 0 || truncateRatio > 1) {
      throw new RangeError('ChaosHarness truncateRatio must be between 0 and 1.');
    }

    this.seed = String(config.seed);
    this.mode = config.mode;
    this.probability = probability;
    this.latencyMs = latencyMs;
    this.timeoutMs = timeoutMs;
    this.truncateRatio = truncateRatio;
    this.allowInProduction = config.allowInProduction === true;
    this.errorMessage = config.errorMessage;
  }

  private assertAllowed(): void {
    if (process.env.NODE_ENV === 'production' && !this.allowInProduction) {
      throw new ChaosProductionGuardError();
    }
  }

  private rollForStep(step: number): number {
    const digest = createHash('sha256').update(`${this.seed}:${step}`).digest();
    return digest.readUInt32BE(0) / 0x100000000;
  }

  decide(step: number, overrideMode?: ChaosMode): ChaosDecision {
    this.assertAllowed();
    const mode = overrideMode ?? this.mode;
    const roll = this.rollForStep(step);
    const triggered = roll < this.probability;
    return {
      step,
      roll,
      triggered,
      mode,
      ...(mode === 'latency' ? { latencyMs: this.latencyMs } : {}),
      ...(mode === 'timeout' ? { timeoutMs: this.timeoutMs } : {}),
      ...(mode === 'truncate' ? { truncateRatio: this.truncateRatio } : {}),
    };
  }

  async run<T>(step: number, fn: () => T | Promise<T>, options: { mode?: ChaosMode } = {}): Promise<T> {
    const decision = this.decide(step, options.mode);
    if (!decision.triggered) {
      return await fn();
    }

    switch (decision.mode) {
      case 'error':
        throw new ChaosFaultError(
          'error',
          step,
          this.errorMessage ?? `ChaosHarness injected error at step ${step}.`,
          'CHAOS_ERROR',
        );
      case 'timeout':
        throw new ChaosFaultError(
          'timeout',
          step,
          this.errorMessage ?? `ChaosHarness injected timeout (${this.timeoutMs}ms) at step ${step}.`,
          'ETIMEDOUT',
        );
      case 'latency':
        await new Promise<void>((resolve) => {
          setTimeout(resolve, this.latencyMs);
        });
        return await fn();
      case 'truncate': {
        const result = await fn();
        if (typeof result === 'string') {
          return result.slice(0, Math.floor(result.length * this.truncateRatio)) as T;
        }
        if (Buffer.isBuffer(result)) {
          return result.subarray(0, Math.floor(result.length * this.truncateRatio)) as T;
        }
        if (ArrayBuffer.isView(result) && result instanceof Uint8Array) {
          return result.subarray(0, Math.floor(result.length * this.truncateRatio)) as T;
        }
        if (Array.isArray(result)) {
          return result.slice(0, Math.floor(result.length * this.truncateRatio)) as T;
        }
        return result;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Capacity Forecasting (U1-0634)
// ---------------------------------------------------------------------------

export interface CapacitySample {
  timestampMs: number;
  value: number;
}

export interface CapacityForecast {
  slopePerHour: number;
  intercept: number;
  currentValue: number | null;
  projectedValue: number | null;
  rSquared: number | null;
  sampleCount: number;
  windowHours: number;
  sufficientData: boolean;
}

const MS_PER_HOUR = 3_600_000;

export function forecastCapacity(
  samples: readonly CapacitySample[],
  windowHours: number,
): CapacityForecast {
  if (!Number.isFinite(windowHours) || windowHours < 0) {
    throw new RangeError('windowHours must be a non-negative finite number.');
  }

  const valid = samples
    .filter((s) => Number.isFinite(s.timestampMs) && Number.isFinite(s.value))
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const sampleCount = valid.length;
  if (sampleCount < 2) {
    return {
      slopePerHour: 0,
      intercept: sampleCount === 1 ? valid[0].value : 0,
      currentValue: sampleCount === 1 ? valid[0].value : null,
      projectedValue: null,
      rSquared: null,
      sampleCount,
      windowHours,
      sufficientData: false,
    };
  }

  const t0 = valid[0].timestampMs;
  const xs = valid.map((s) => (s.timestampMs - t0) / MS_PER_HOUR);
  const ys = valid.map((s) => s.value);

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < sampleCount; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / sampleCount;
  const meanY = sumY / sampleCount;

  let ssXX = 0;
  let ssXY = 0;
  let ssTot = 0;
  for (let i = 0; i < sampleCount; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    ssXX += dx * dx;
    ssXY += dx * dy;
    ssTot += dy * dy;
  }

  const lastValue = ys[sampleCount - 1];
  if (ssXX === 0) {
    return {
      slopePerHour: 0,
      intercept: meanY,
      currentValue: lastValue,
      projectedValue: null,
      rSquared: null,
      sampleCount,
      windowHours,
      sufficientData: false,
    };
  }

  const slopePerHour = ssXY / ssXX;
  const intercept = meanY - slopePerHour * meanX;
  const lastX = xs[sampleCount - 1];
  const projectedValue = slopePerHour * (lastX + windowHours) + intercept;

  let rSquared: number;
  if (ssTot === 0) {
    rSquared = 1;
  } else {
    let ssRes = 0;
    for (let i = 0; i < sampleCount; i++) {
      const residual = ys[i] - (slopePerHour * xs[i] + intercept);
      ssRes += residual * residual;
    }
    rSquared = Math.max(0, Math.min(1, 1 - ssRes / ssTot));
  }

  return {
    slopePerHour,
    intercept,
    currentValue: lastValue,
    projectedValue,
    rSquared,
    sampleCount,
    windowHours,
    sufficientData: true,
  };
}

// Default shared instances for server routes.
export const featureFlags = new FeatureFlagRegistry();
export const safeModeController = new SafeModeController();
export const shadowRunner = new ShadowRunner();
