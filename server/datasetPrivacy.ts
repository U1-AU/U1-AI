import crypto from 'node:crypto';

// ---------------------------------------------------------------------------
// Shared Deterministic PRNG, Canonicalization & Vector Math Helpers
// ---------------------------------------------------------------------------

/**
 * Mulberry32 deterministic 32-bit PRNG returning floats in [0, 1).
 */
export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cryptoUniform(): number {
  const bytes = crypto.randomBytes(6);
  // 48 bits of precision in [0, 1)
  const value = bytes.readUIntBE(0, 6);
  return value / 281474976710656; // 2^48
}

export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .filter((k) => record[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalize(record[k])}`)
    .join(',')}}`;
}

export function sha256Hex(payload: string): string {
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

function roundTo(value: number, decimals = 6): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function clipValue(value: number, lower: number, upper: number): number {
  if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower > upper) {
    throw new Error('Invalid clipping bounds: lower must be <= upper and both finite.');
  }
  return Math.min(upper, Math.max(lower, value));
}

export interface ClippedVectorResult {
  clipped: number[];
  originalNorm: number;
  clippedNorm: number;
  wasClipped: boolean;
}

export function computeL1Norm(values: number[]): number {
  return values.reduce((acc, v) => acc + Math.abs(v), 0);
}

export function computeL2Norm(values: number[]): number {
  let sumSq = 0;
  for (const v of values) {
    sumSq += v * v;
  }
  return Math.sqrt(sumSq);
}

export function clipVectorL1(values: number[], maxL1Norm: number): ClippedVectorResult {
  if (!Number.isFinite(maxL1Norm) || maxL1Norm <= 0) {
    throw new Error('maxL1Norm must be a positive finite number.');
  }
  const originalNorm = computeL1Norm(values);
  if (originalNorm <= maxL1Norm || originalNorm === 0) {
    return {
      clipped: [...values],
      originalNorm: roundTo(originalNorm),
      clippedNorm: roundTo(originalNorm),
      wasClipped: false,
    };
  }
  const scale = maxL1Norm / originalNorm;
  const clipped = values.map((v) => v * scale);
  return {
    clipped,
    originalNorm: roundTo(originalNorm),
    clippedNorm: roundTo(maxL1Norm),
    wasClipped: true,
  };
}

export function clipVectorL2(values: number[], maxL2Norm: number): ClippedVectorResult {
  if (!Number.isFinite(maxL2Norm) || maxL2Norm <= 0) {
    throw new Error('maxL2Norm must be a positive finite number.');
  }
  const originalNorm = computeL2Norm(values);
  if (originalNorm <= maxL2Norm || originalNorm === 0) {
    return {
      clipped: [...values],
      originalNorm: roundTo(originalNorm),
      clippedNorm: roundTo(originalNorm),
      wasClipped: false,
    };
  }
  const scale = maxL2Norm / originalNorm;
  const clipped = values.map((v) => v * scale);
  return {
    clipped,
    originalNorm: roundTo(originalNorm),
    clippedNorm: roundTo(maxL2Norm),
    wasClipped: true,
  };
}

/**
 * Sample from Laplace(0, scale) using inverse CDF transform.
 */
export function sampleLaplace(scale: number, rng: () => number = cryptoUniform): number {
  if (!Number.isFinite(scale) || scale < 0) {
    throw new Error('Laplace scale must be non-negative and finite.');
  }
  if (scale === 0) return 0;
  const uRaw = rng();
  // Clamp strictly inside (0, 1) to avoid log(0)
  const uClamped = Math.min(1 - 1e-12, Math.max(1e-12, uRaw));
  const centered = uClamped - 0.5;
  return -scale * Math.sign(centered) * Math.log(1 - 2 * Math.abs(centered));
}

/**
 * Sample from Normal(0, sigma^2) using the Box-Muller transform.
 */
export function sampleGaussian(sigma: number, rng: () => number = cryptoUniform): number {
  if (!Number.isFinite(sigma) || sigma < 0) {
    throw new Error('Gaussian sigma must be non-negative and finite.');
  }
  if (sigma === 0) return 0;
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return z0 * sigma;
}

// ---------------------------------------------------------------------------
// 1. Deterministic Synthetic Data Generator (U1-0458)
// ---------------------------------------------------------------------------

export type SyntheticFieldType = 'string' | 'number' | 'boolean' | 'category' | 'date' | 'qa';

export interface SyntheticSchemaField {
  name: string;
  type: SyntheticFieldType;
  options?: string[];
  min?: number;
  max?: number;
}

export interface SyntheticDatasetOptions {
  seed: number;
  count: number;
  schema: SyntheticSchemaField[];
}

export interface SyntheticDatasetResult {
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  checksum: string;
  provenance: {
    generator: 'mulberry32-v1';
    seed: number;
    schemaHash: string;
    containsRealPii: false;
    fieldNames: string[];
  };
}

const SYNTHETIC_ADJECTIVES = [
  'adaptive',
  'calibrated',
  'modular',
  'verified',
  'compact',
  'resilient',
  'local',
  'bounded',
  'indexed',
  'structured',
] as const;

const SYNTHETIC_NOUNS = [
  'vector',
  'telemetry',
  'pipeline',
  'artifact',
  'metric',
  'signal',
  'checkpoint',
  'snapshot',
  'cluster',
  'shard',
] as const;

const SYNTHETIC_QA_PAIRS: ReadonlyArray<{ topic: string; question: string; answer: string }> = [
  {
    topic: 'caching',
    question: 'Why use content-addressed checksums for dataset versions?',
    answer: 'Content-addressed SHA-256 digests guarantee tamper-evident reproducibility across runs.',
  },
  {
    topic: 'validation',
    question: 'How does holdout leakage detection protect evaluation integrity?',
    answer: 'Checking exact canonical row overlap prevents test examples from leaking into training splits.',
  },
  {
    topic: 'privacy',
    question: 'What does value clipping accomplish before adding differential privacy noise?',
    answer: 'Clipping bounds individual record sensitivity so calibrated noise maintains formal privacy guarantees.',
  },
  {
    topic: 'federated',
    question: 'Why enforce a minimum client quorum during federated averaging?',
    answer: 'A quorum prevents single-client updates from dominating the aggregate or exposing individual contributions.',
  },
  {
    topic: 'splitting',
    question: 'Why stratify train, validation, and test splits by label?',
    answer: 'Stratification preserves class proportions across splits, reducing evaluation variance on minority classes.',
  },
  {
    topic: 'telemetry',
    question: 'Why monitor p95 latency alongside median latency?',
    answer: 'Tail latency at p95 reveals intermittent slowdowns that median latency can mask.',
  },
];

const DEFAULT_DATE_START_MS = Date.UTC(2020, 0, 1);
const DEFAULT_DATE_END_MS = Date.UTC(2026, 11, 31);

export function generateSyntheticDataset(opts: SyntheticDatasetOptions): SyntheticDatasetResult {
  if (!Number.isFinite(opts.seed)) {
    throw new Error('seed must be a finite number.');
  }
  if (!Number.isInteger(opts.count) || opts.count < 0 || opts.count > 100_000) {
    throw new Error('count must be an integer between 0 and 100000.');
  }
  if (!Array.isArray(opts.schema) || opts.schema.length === 0) {
    throw new Error('schema must contain at least one field.');
  }

  const seenNames = new Set<string>();
  for (const field of opts.schema) {
    if (!field.name || !field.name.trim()) {
      throw new Error('All schema fields must have a non-empty name.');
    }
    if (seenNames.has(field.name)) {
      throw new Error(`Duplicate schema field name: ${field.name}`);
    }
    seenNames.add(field.name);
    if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
      throw new Error(`Schema field "${field.name}" has min > max.`);
    }
  }

  const normalizedSeed = opts.seed >>> 0;
  const rng = createMulberry32(normalizedSeed);
  const rows: Array<Record<string, unknown>> = [];

  for (let rowIdx = 0; rowIdx < opts.count; rowIdx += 1) {
    const row: Record<string, unknown> = {};
    for (const field of opts.schema) {
      switch (field.type) {
        case 'string': {
          const adj = SYNTHETIC_ADJECTIVES[Math.floor(rng() * SYNTHETIC_ADJECTIVES.length)];
          const noun = SYNTHETIC_NOUNS[Math.floor(rng() * SYNTHETIC_NOUNS.length)];
          const code = Math.floor(rng() * 9000 + 1000);
          row[field.name] = `syn-${adj}-${noun}-${code}`;
          break;
        }
        case 'number': {
          const min = field.min ?? 0;
          const max = field.max ?? 100;
          const raw = min + rng() * (max - min);
          row[field.name] = roundTo(raw, 4);
          break;
        }
        case 'boolean': {
          row[field.name] = rng() >= 0.5;
          break;
        }
        case 'category': {
          const choices =
            field.options && field.options.length > 0
              ? field.options
              : ['alpha', 'beta', 'gamma', 'delta'];
          row[field.name] = choices[Math.floor(rng() * choices.length)];
          break;
        }
        case 'date': {
          const spanDays = Math.floor((DEFAULT_DATE_END_MS - DEFAULT_DATE_START_MS) / 86_400_000);
          const dayOffset = Math.floor(rng() * (spanDays + 1));
          const dt = new Date(DEFAULT_DATE_START_MS + dayOffset * 86_400_000);
          row[field.name] = dt.toISOString().slice(0, 10);
          break;
        }
        case 'qa': {
          const pair = SYNTHETIC_QA_PAIRS[Math.floor(rng() * SYNTHETIC_QA_PAIRS.length)];
          const topicPrefix =
            field.options && field.options.length > 0
              ? field.options[Math.floor(rng() * field.options.length)]
              : pair.topic;
          const variant = Math.floor(rng() * 900 + 100);
          row[field.name] = {
            topic: topicPrefix,
            question: `[${topicPrefix}#${variant}] ${pair.question}`,
            answer: pair.answer,
          };
          break;
        }
      }
    }
    rows.push(row);
  }

  const checksum = sha256Hex(canonicalize(rows));
  const schemaHash = sha256Hex(canonicalize(opts.schema));

  return {
    rows,
    rowCount: rows.length,
    checksum,
    provenance: {
      generator: 'mulberry32-v1',
      seed: normalizedSeed,
      schemaHash,
      containsRealPii: false,
      fieldNames: opts.schema.map((f) => f.name),
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Dataset Engineering & Validation Suite (U1-0456)
// ---------------------------------------------------------------------------

export interface ValidateDatasetOptions {
  requiredFields?: string[];
  labelField?: string;
  holdoutRows?: Array<Record<string, unknown>>;
}

export interface PiiLeakFinding {
  rowIndex: number;
  field: string;
  kind: 'email' | 'ssn' | 'api_key' | 'aws_access_key' | 'github_token' | 'private_key' | 'phone';
  redactedMatch: string;
}

export interface ClassBalanceReport {
  labelField: string;
  counts: Record<string, number>;
  ratios: Record<string, number>;
  minorityToMajorityRatio: number;
  imbalanced: boolean;
}

export interface DatasetValidationReport {
  valid: boolean;
  rowCount: number;
  uniqueRowCount: number;
  duplicateCount: number;
  duplicateRate: number;
  schemaCompleteness: number;
  missingRequiredCounts: Record<string, number>;
  nullEmptyRateByColumn: Record<string, number>;
  leakageCount: number;
  leakageRate: number;
  leakedRowIndices: number[];
  classBalance: ClassBalanceReport | null;
  piiLeakCount: number;
  piiByKind: Record<string, number>;
  piiFindings: PiiLeakFinding[];
  errors: string[];
  warnings: string[];
}

const PII_PATTERNS: ReadonlyArray<{ kind: PiiLeakFinding['kind']; regex: RegExp }> = [
  { kind: 'email', regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { kind: 'ssn', regex: /\b(?!000|666|9\d{2})\d{3}-\d{2}-\d{4}\b/g },
  { kind: 'api_key', regex: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{12,}\b/g },
  { kind: 'aws_access_key', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: 'github_token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g },
  { kind: 'private_key', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
  { kind: 'phone', regex: /\b(?:\+?\d{1,3}[-.\s])?\(\d{3}\)[-.\s]?\d{3}[-.\s]?\d{4}\b/g },
];

function isNullOrEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

function redactMatch(kind: PiiLeakFinding['kind'], raw: string): string {
  if (kind === 'email') {
    const at = raw.indexOf('@');
    return `${raw.slice(0, Math.min(2, at))}***${raw.slice(at)}`;
  }
  if (kind === 'ssn') return '***-**-****';
  if (kind === 'private_key') return '-----BEGIN [REDACTED] PRIVATE KEY-----';
  if (raw.length <= 6) return '***';
  return `${raw.slice(0, 4)}***${raw.slice(-2)}`;
}

function collectStrings(value: unknown, path: string, out: Array<{ field: string; text: string }>): void {
  if (typeof value === 'string') {
    out.push({ field: path, text: value });
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => collectStrings(item, `${path}[${idx}]`, out));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      collectStrings(nested, path ? `${path}.${key}` : key, out);
    }
  }
}

export function validateDataset(
  rows: Array<Record<string, unknown>>,
  opts: ValidateDatasetOptions = {},
): DatasetValidationReport {
  const requiredFields = opts.requiredFields ?? [];
  const holdoutRows = opts.holdoutRows ?? [];
  const rowCount = rows.length;

  const allColumns = new Set<string>(requiredFields);
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      allColumns.add(key);
    }
  }

  const missingRequiredCounts: Record<string, number> = {};
  for (const field of requiredFields) {
    missingRequiredCounts[field] = 0;
  }

  const nullEmptyCounts: Record<string, number> = {};
  for (const col of allColumns) {
    nullEmptyCounts[col] = 0;
  }

  const seenHashes = new Set<string>();
  let duplicateCount = 0;

  const holdoutHashes = new Set<string>(holdoutRows.map((hr) => sha256Hex(canonicalize(hr))));
  const leakedRowIndices: number[] = [];

  const labelCounts: Record<string, number> = {};
  const piiFindings: PiiLeakFinding[] = [];
  const piiByKind: Record<string, number> = {};

  for (let i = 0; i < rowCount; i += 1) {
    const row = rows[i];

    for (const field of requiredFields) {
      if (!(field in row) || isNullOrEmpty(row[field])) {
        missingRequiredCounts[field] += 1;
      }
    }

    for (const col of allColumns) {
      if (!(col in row) || isNullOrEmpty(row[col])) {
        nullEmptyCounts[col] += 1;
      }
    }

    const rowHash = sha256Hex(canonicalize(row));
    if (seenHashes.has(rowHash)) {
      duplicateCount += 1;
    } else {
      seenHashes.add(rowHash);
    }

    if (holdoutHashes.size > 0 && holdoutHashes.has(rowHash)) {
      leakedRowIndices.push(i);
    }

    if (opts.labelField) {
      const labelVal = row[opts.labelField];
      if (!isNullOrEmpty(labelVal)) {
        const key = String(labelVal);
        labelCounts[key] = (labelCounts[key] ?? 0) + 1;
      }
    }

    const stringValues: Array<{ field: string; text: string }> = [];
    collectStrings(row, '', stringValues);
    for (const entry of stringValues) {
      for (const pattern of PII_PATTERNS) {
        pattern.regex.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = pattern.regex.exec(entry.text)) !== null) {
          piiFindings.push({
            rowIndex: i,
            field: entry.field,
            kind: pattern.kind,
            redactedMatch: redactMatch(pattern.kind, match[0]),
          });
          piiByKind[pattern.kind] = (piiByKind[pattern.kind] ?? 0) + 1;
        }
      }
    }
  }

  const nullEmptyRateByColumn: Record<string, number> = {};
  for (const col of [...allColumns].sort()) {
    nullEmptyRateByColumn[col] = rowCount > 0 ? roundTo(nullEmptyCounts[col] / rowCount) : 0;
  }

  const totalRequiredCells = requiredFields.length * rowCount;
  const totalMissingRequired = Object.values(missingRequiredCounts).reduce((a, b) => a + b, 0);
  const schemaCompleteness =
    totalRequiredCells > 0 ? roundTo((totalRequiredCells - totalMissingRequired) / totalRequiredCells) : 1;

  let classBalance: ClassBalanceReport | null = null;
  if (opts.labelField) {
    const labeledTotal = Object.values(labelCounts).reduce((a, b) => a + b, 0);
    const ratios: Record<string, number> = {};
    const countValues = Object.values(labelCounts);
    for (const key of Object.keys(labelCounts).sort()) {
      ratios[key] = labeledTotal > 0 ? roundTo(labelCounts[key] / labeledTotal) : 0;
    }
    const maxCount = countValues.length > 0 ? Math.max(...countValues) : 0;
    const minCount = countValues.length > 0 ? Math.min(...countValues) : 0;
    const minorityToMajorityRatio = maxCount > 0 ? roundTo(minCount / maxCount) : 0;
    classBalance = {
      labelField: opts.labelField,
      counts: labelCounts,
      ratios,
      minorityToMajorityRatio,
      imbalanced: countValues.length >= 2 && minorityToMajorityRatio < 0.25,
    };
  }

  const leakageCount = leakedRowIndices.length;
  const leakageRate = rowCount > 0 ? roundTo(leakageCount / rowCount) : 0;
  const duplicateRate = rowCount > 0 ? roundTo(duplicateCount / rowCount) : 0;
  const piiLeakCount = piiFindings.length;

  const errors: string[] = [];
  const warnings: string[] = [];

  if (totalMissingRequired > 0) {
    errors.push(`Missing required values detected (${totalMissingRequired} cell(s)).`);
  }
  if (leakageCount > 0) {
    errors.push(`Train/holdout contamination detected (${leakageCount} leaked row(s)).`);
  }
  if (piiLeakCount > 0) {
    errors.push(`Potential PII or secret leakage detected (${piiLeakCount} finding(s)).`);
  }
  if (duplicateCount > 0) {
    warnings.push(`Exact duplicate rows detected (${duplicateCount} duplicate(s)).`);
  }
  if (classBalance?.imbalanced) {
    warnings.push(
      `Class imbalance detected on "${classBalance.labelField}" (minority/majority ratio = ${classBalance.minorityToMajorityRatio}).`,
    );
  }

  return {
    valid: errors.length === 0,
    rowCount,
    uniqueRowCount: seenHashes.size,
    duplicateCount,
    duplicateRate,
    schemaCompleteness,
    missingRequiredCounts,
    nullEmptyRateByColumn,
    leakageCount,
    leakageRate,
    leakedRowIndices,
    classBalance,
    piiLeakCount,
    piiByKind,
    piiFindings,
    errors,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// 3. Stratified Evaluation Splitting & Rubric Scoring (U1-0459)
// ---------------------------------------------------------------------------

export interface EvaluationItem {
  id: string;
  input: string;
  expected: string;
  predicted?: string;
  label?: string;
  latencyMs?: number;
}

export interface SplitRatios {
  train: number;
  val: number;
  test: number;
}

export interface SplitAndScoreOptions {
  items: EvaluationItem[];
  seed?: number;
  ratios?: SplitRatios;
}

export interface ItemRubricScore {
  id: string;
  split: 'train' | 'val' | 'test';
  exactMatch: boolean;
  tokenF1: number;
  latencyMs: number | null;
}

export interface EvaluationSplitScoreReport {
  seed: number;
  ratios: SplitRatios;
  splits: {
    train: EvaluationItem[];
    val: EvaluationItem[];
    test: EvaluationItem[];
  };
  counts: {
    total: number;
    scored: number;
    train: number;
    val: number;
    test: number;
  };
  stratification: Record<string, { total: number; train: number; val: number; test: number }>;
  exactMatchRate: number;
  tokenF1Avg: number;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  itemScores: ItemRubricScore[];
  checksum: string;
}

function normalizeEvalText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function tokenizeEvalText(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

export function computeTokenF1(expected: string, predicted: string): number {
  const expTokens = tokenizeEvalText(expected);
  const predTokens = tokenizeEvalText(predicted);
  if (expTokens.length === 0 && predTokens.length === 0) return 1;
  if (expTokens.length === 0 || predTokens.length === 0) return 0;

  const expCounts = new Map<string, number>();
  for (const tok of expTokens) {
    expCounts.set(tok, (expCounts.get(tok) ?? 0) + 1);
  }

  let overlap = 0;
  for (const tok of predTokens) {
    const remaining = expCounts.get(tok) ?? 0;
    if (remaining > 0) {
      overlap += 1;
      expCounts.set(tok, remaining - 1);
    }
  }

  if (overlap === 0) return 0;
  const precision = overlap / predTokens.length;
  const recall = overlap / expTokens.length;
  return (2 * precision * recall) / (precision + recall);
}

function allocateStratumCounts(n: number, ratios: SplitRatios): { train: number; val: number; test: number } {
  const targets = [
    { key: 'train' as const, exact: n * ratios.train },
    { key: 'val' as const, exact: n * ratios.val },
    { key: 'test' as const, exact: n * ratios.test },
  ];
  const floors = targets.map((t) => ({
    key: t.key,
    count: Math.floor(t.exact),
    remainder: t.exact - Math.floor(t.exact),
  }));
  let assigned = floors.reduce((sum, item) => sum + item.count, 0);
  const sortedRemainders = [...floors].sort((a, b) => b.remainder - a.remainder);
  let idx = 0;
  while (assigned < n) {
    sortedRemainders[idx % sortedRemainders.length].count += 1;
    assigned += 1;
    idx += 1;
  }
  const byKey = Object.fromEntries(floors.map((f) => [f.key, f.count])) as {
    train: number;
    val: number;
    test: number;
  };
  return byKey;
}

function computePercentile(sortedAsc: number[], p: number): number {
  const n = sortedAsc.length;
  if (n === 1) return sortedAsc[0];
  if (p === 0.5) {
    const mid = Math.floor(n / 2);
    return n % 2 === 0 ? (sortedAsc[mid - 1] + sortedAsc[mid]) / 2 : sortedAsc[mid];
  }
  const idx = Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1));
  return sortedAsc[idx];
}

export function splitAndScoreEvaluation(opts: SplitAndScoreOptions): EvaluationSplitScoreReport {
  if (!Array.isArray(opts.items)) {
    throw new Error('items must be an array.');
  }
  const seed = (opts.seed ?? 42) >>> 0;
  const rawRatios = opts.ratios ?? { train: 0.7, val: 0.15, test: 0.15 };
  if (
    !Number.isFinite(rawRatios.train) ||
    !Number.isFinite(rawRatios.val) ||
    !Number.isFinite(rawRatios.test) ||
    rawRatios.train < 0 ||
    rawRatios.val < 0 ||
    rawRatios.test < 0
  ) {
    throw new Error('Split ratios must be finite non-negative numbers.');
  }
  const ratioSum = rawRatios.train + rawRatios.val + rawRatios.test;
  if (ratioSum <= 0) {
    throw new Error('Split ratios must sum to a positive number.');
  }
  const ratios: SplitRatios = {
    train: roundTo(rawRatios.train / ratioSum),
    val: roundTo(rawRatios.val / ratioSum),
    test: roundTo(rawRatios.test / ratioSum),
  };
  const exactRatios: SplitRatios = {
    train: rawRatios.train / ratioSum,
    val: rawRatios.val / ratioSum,
    test: rawRatios.test / ratioSum,
  };

  const groups = new Map<string, EvaluationItem[]>();
  for (const item of opts.items) {
    const key = item.label ?? '__default__';
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }

  const rng = createMulberry32(seed);
  const train: EvaluationItem[] = [];
  const val: EvaluationItem[] = [];
  const test: EvaluationItem[] = [];
  const stratification: Record<string, { total: number; train: number; val: number; test: number }> = {};

  for (const key of [...groups.keys()].sort()) {
    const stratum = [...(groups.get(key) ?? [])];
    // Deterministic Fisher-Yates shuffle
    for (let i = stratum.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [stratum[i], stratum[j]] = [stratum[j], stratum[i]];
    }
    const alloc = allocateStratumCounts(stratum.length, exactRatios);
    const sTrain = stratum.slice(0, alloc.train);
    const sVal = stratum.slice(alloc.train, alloc.train + alloc.val);
    const sTest = stratum.slice(alloc.train + alloc.val);
    train.push(...sTrain);
    val.push(...sVal);
    test.push(...sTest);
    stratification[key] = {
      total: stratum.length,
      train: sTrain.length,
      val: sVal.length,
      test: sTest.length,
    };
  }

  const splitLookup = new Map<string, 'train' | 'val' | 'test'>();
  for (const item of train) splitLookup.set(item.id, 'train');
  for (const item of val) splitLookup.set(item.id, 'val');
  for (const item of test) splitLookup.set(item.id, 'test');

  const itemScores: ItemRubricScore[] = [];
  let exactMatches = 0;
  let f1Sum = 0;
  let scoredCount = 0;
  const latencies: number[] = [];

  for (const item of opts.items) {
    if (item.latencyMs !== undefined && Number.isFinite(item.latencyMs) && item.latencyMs >= 0) {
      latencies.push(item.latencyMs);
    }
    if (item.predicted !== undefined) {
      scoredCount += 1;
      const exactMatch = normalizeEvalText(item.expected) === normalizeEvalText(item.predicted);
      const tokenF1 = roundTo(computeTokenF1(item.expected, item.predicted));
      if (exactMatch) exactMatches += 1;
      f1Sum += tokenF1;
      itemScores.push({
        id: item.id,
        split: splitLookup.get(item.id) ?? 'train',
        exactMatch,
        tokenF1,
        latencyMs: item.latencyMs !== undefined && Number.isFinite(item.latencyMs) ? item.latencyMs : null,
      });
    }
  }

  const exactMatchRate = scoredCount > 0 ? roundTo(exactMatches / scoredCount) : 0;
  const tokenF1Avg = scoredCount > 0 ? roundTo(f1Sum / scoredCount) : 0;

  let p50LatencyMs: number | null = null;
  let p95LatencyMs: number | null = null;
  if (latencies.length > 0) {
    const sortedLat = [...latencies].sort((a, b) => a - b);
    p50LatencyMs = roundTo(computePercentile(sortedLat, 0.5), 3);
    p95LatencyMs = roundTo(computePercentile(sortedLat, 0.95), 3);
  }

  const checksum = sha256Hex(
    canonicalize({
      seed,
      ratios,
      splits: {
        train: train.map((i) => i.id),
        val: val.map((i) => i.id),
        test: test.map((i) => i.id),
      },
      exactMatchRate,
      tokenF1Avg,
      p50LatencyMs,
      p95LatencyMs,
    }),
  );

  return {
    seed,
    ratios,
    splits: { train, val, test },
    counts: {
      total: opts.items.length,
      scored: scoredCount,
      train: train.length,
      val: val.length,
      test: test.length,
    },
    stratification,
    exactMatchRate,
    tokenF1Avg,
    p50LatencyMs,
    p95LatencyMs,
    itemScores,
    checksum,
  };
}

// ---------------------------------------------------------------------------
// 4. Differential Privacy Accountant (U1-0527)
// ---------------------------------------------------------------------------

export class PrivacyBudgetExhaustedError extends Error {
  public readonly requestedEpsilon: number;
  public readonly requestedDelta: number;
  public readonly remainingEpsilon: number;
  public readonly remainingDelta: number;

  constructor(
    message: string,
    details: {
      requestedEpsilon: number;
      requestedDelta: number;
      remainingEpsilon: number;
      remainingDelta: number;
    },
  ) {
    super(message);
    this.name = 'PrivacyBudgetExhaustedError';
    this.requestedEpsilon = details.requestedEpsilon;
    this.requestedDelta = details.requestedDelta;
    this.remainingEpsilon = details.remainingEpsilon;
    this.remainingDelta = details.remainingDelta;
  }
}

export type DpMechanism = 'laplace' | 'gaussian';

export interface DpBudgetStatus {
  maxEpsilon: number;
  maxDelta: number;
  spentEpsilon: number;
  spentDelta: number;
  remainingEpsilon: number;
  remainingDelta: number;
  exhausted: boolean;
  queryCount: number;
}

export interface DpQueryBaseOptions {
  epsilon: number;
  delta?: number;
  mechanism?: DpMechanism;
  seed?: number;
}

export interface DpMeanOptions extends DpQueryBaseOptions {
  lower: number;
  upper: number;
}

export interface DpHistogramOptions extends DpQueryBaseOptions {
  bins?: number | Array<string | number>;
  lower?: number;
  upper?: number;
}

export interface DpScalarQueryResult {
  kind: 'count' | 'mean';
  mechanism: DpMechanism;
  noisyValue: number;
  sensitivity: number;
  scale: number;
  epsilon: number;
  delta: number;
  clippedCount?: number;
  bounds?: { lower: number; upper: number };
  budget: DpBudgetStatus;
}

export interface DpHistogramQueryResult {
  kind: 'histogram';
  mechanism: DpMechanism;
  bins: Array<{ bin: string; noisyCount: number }>;
  sensitivity: number;
  scale: number;
  epsilon: number;
  delta: number;
  budget: DpBudgetStatus;
}

const BUDGET_TOLERANCE = 1e-12;

export class DifferentialPrivacyAccountant {
  public maxEpsilon: number;
  public maxDelta: number;
  public spentEpsilon = 0;
  public spentDelta = 0;
  private queryCount = 0;
  private rng: () => number;

  constructor(maxEpsilon = 1.0, maxDelta = 1e-5, opts: { seed?: number } = {}) {
    if (!Number.isFinite(maxEpsilon) || maxEpsilon <= 0) {
      throw new Error('maxEpsilon must be a positive finite number.');
    }
    if (!Number.isFinite(maxDelta) || maxDelta < 0 || maxDelta >= 1) {
      throw new Error('maxDelta must be a finite number in [0, 1).');
    }
    this.maxEpsilon = maxEpsilon;
    this.maxDelta = maxDelta;
    this.rng = opts.seed !== undefined ? createMulberry32(opts.seed) : cryptoUniform;
  }

  public budgetStatus(): DpBudgetStatus {
    const remainingEpsilon = Math.max(0, roundTo(this.maxEpsilon - this.spentEpsilon, 12));
    const remainingDelta = Math.max(0, roundTo(this.maxDelta - this.spentDelta, 12));
    return {
      maxEpsilon: this.maxEpsilon,
      maxDelta: this.maxDelta,
      spentEpsilon: roundTo(this.spentEpsilon, 12),
      spentDelta: roundTo(this.spentDelta, 12),
      remainingEpsilon,
      remainingDelta,
      exhausted: remainingEpsilon <= BUDGET_TOLERANCE,
      queryCount: this.queryCount,
    };
  }

  public reset(maxEpsilon?: number, maxDelta?: number, seed?: number): DpBudgetStatus {
    if (maxEpsilon !== undefined) {
      if (!Number.isFinite(maxEpsilon) || maxEpsilon <= 0) {
        throw new Error('maxEpsilon must be a positive finite number.');
      }
      this.maxEpsilon = maxEpsilon;
    }
    if (maxDelta !== undefined) {
      if (!Number.isFinite(maxDelta) || maxDelta < 0 || maxDelta >= 1) {
        throw new Error('maxDelta must be a finite number in [0, 1).');
      }
      this.maxDelta = maxDelta;
    }
    this.spentEpsilon = 0;
    this.spentDelta = 0;
    this.queryCount = 0;
    if (seed !== undefined) {
      this.rng = createMulberry32(seed);
    }
    return this.budgetStatus();
  }

  private resolveMechanismAndConsume(opts: DpQueryBaseOptions): {
    mechanism: DpMechanism;
    epsilon: number;
    delta: number;
    rng: () => number;
  } {
    const { epsilon } = opts;
    if (!Number.isFinite(epsilon) || epsilon <= 0) {
      throw new Error('Query epsilon must be a positive finite number.');
    }
    const delta = opts.delta ?? 0;
    if (!Number.isFinite(delta) || delta < 0 || delta >= 1) {
      throw new Error('Query delta must be a finite number in [0, 1).');
    }

    const mechanism: DpMechanism = opts.mechanism ?? (delta > 0 ? 'gaussian' : 'laplace');
    if (mechanism === 'gaussian' && delta <= 0) {
      throw new Error('Gaussian mechanism requires delta > 0.');
    }
    const effectiveDelta = mechanism === 'gaussian' ? delta : 0;

    const remainingEpsilon = Math.max(0, this.maxEpsilon - this.spentEpsilon);
    const remainingDelta = Math.max(0, this.maxDelta - this.spentDelta);

    // Fail-closed budget check
    if (
      this.spentEpsilon + epsilon > this.maxEpsilon + BUDGET_TOLERANCE ||
      this.spentDelta + effectiveDelta > this.maxDelta + BUDGET_TOLERANCE
    ) {
      throw new PrivacyBudgetExhaustedError(
        `Privacy budget exhausted: requested (epsilon=${epsilon}, delta=${effectiveDelta}) exceeds remaining (epsilon=${roundTo(remainingEpsilon, 9)}, delta=${roundTo(remainingDelta, 12)}).`,
        {
          requestedEpsilon: epsilon,
          requestedDelta: effectiveDelta,
          remainingEpsilon: roundTo(remainingEpsilon, 12),
          remainingDelta: roundTo(remainingDelta, 12),
        },
      );
    }

    this.spentEpsilon = Math.min(this.maxEpsilon, this.spentEpsilon + epsilon);
    this.spentDelta = Math.min(this.maxDelta, this.spentDelta + effectiveDelta);
    this.queryCount += 1;

    const rng = opts.seed !== undefined ? createMulberry32(opts.seed) : this.rng;
    return { mechanism, epsilon, delta: effectiveDelta, rng };
  }

  private calibrateScale(sensitivity: number, mechanism: DpMechanism, epsilon: number, delta: number): number {
    if (mechanism === 'laplace') {
      return sensitivity / epsilon;
    }
    // Standard Gaussian DP mechanism: sigma = sensitivity * sqrt(2 * ln(1.25 / delta)) / epsilon
    return (sensitivity * Math.sqrt(2 * Math.log(1.25 / delta))) / epsilon;
  }

  private addNoise(value: number, scale: number, mechanism: DpMechanism, rng: () => number): number {
    const noise = mechanism === 'laplace' ? sampleLaplace(scale, rng) : sampleGaussian(scale, rng);
    return roundTo(value + noise, 6);
  }

  public noisyCount(values: ReadonlyArray<unknown>, opts: DpQueryBaseOptions): DpScalarQueryResult {
    if (!Array.isArray(values)) {
      throw new Error('values must be an array.');
    }
    const { mechanism, epsilon, delta, rng } = this.resolveMechanismAndConsume(opts);
    const sensitivity = 1;
    const scale = this.calibrateScale(sensitivity, mechanism, epsilon, delta);
    const noisyValue = this.addNoise(values.length, scale, mechanism, rng);

    return {
      kind: 'count',
      mechanism,
      noisyValue,
      sensitivity,
      scale: roundTo(scale, 6),
      epsilon,
      delta,
      budget: this.budgetStatus(),
    };
  }

  public noisyMean(values: ReadonlyArray<number>, opts: DpMeanOptions): DpScalarQueryResult {
    if (!Array.isArray(values) || values.length === 0) {
      throw new Error('noisyMean requires a non-empty array of finite numbers.');
    }
    if (!Number.isFinite(opts.lower) || !Number.isFinite(opts.upper) || opts.lower >= opts.upper) {
      throw new Error('noisyMean requires finite bounds with lower < upper.');
    }
    for (const v of values) {
      if (!Number.isFinite(v)) {
        throw new Error('All values passed to noisyMean must be finite numbers.');
      }
    }

    const { mechanism, epsilon, delta, rng } = this.resolveMechanismAndConsume(opts);

    let sum = 0;
    let clippedCount = 0;
    for (const v of values) {
      const clipped = clipValue(v, opts.lower, opts.upper);
      if (clipped !== v) clippedCount += 1;
      sum += clipped;
    }
    const clippedMean = sum / values.length;
    const sensitivity = (opts.upper - opts.lower) / values.length;
    const scale = this.calibrateScale(sensitivity, mechanism, epsilon, delta);
    const noisyValue = this.addNoise(clippedMean, scale, mechanism, rng);

    return {
      kind: 'mean',
      mechanism,
      noisyValue,
      sensitivity: roundTo(sensitivity, 6),
      scale: roundTo(scale, 6),
      epsilon,
      delta,
      clippedCount,
      bounds: { lower: opts.lower, upper: opts.upper },
      budget: this.budgetStatus(),
    };
  }

  public noisyHistogram(
    values: ReadonlyArray<string | number>,
    opts: DpHistogramOptions,
  ): DpHistogramQueryResult {
    if (!Array.isArray(values)) {
      throw new Error('values must be an array.');
    }

    // Validate bin specification BEFORE consuming privacy budget (fail-closed without wasting budget)
    let bucketCounts: Array<{ bin: string; count: number }> = [];

    if (typeof opts.bins === 'number') {
      if (!Number.isInteger(opts.bins) || opts.bins < 1 || opts.bins > 1000) {
        throw new Error('Numeric bins count must be an integer between 1 and 1000.');
      }
      const numericValues = values.map((v) => Number(v));
      if (numericValues.some((v) => !Number.isFinite(v))) {
        throw new Error('Numeric histogram binning requires finite numeric values.');
      }
      const lower =
        opts.lower ?? (numericValues.length > 0 ? Math.min(...numericValues) : 0);
      const upper =
        opts.upper ?? (numericValues.length > 0 ? Math.max(...numericValues) : opts.bins);
      if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower >= upper) {
        throw new Error('Histogram numeric bounds must satisfy lower < upper.');
      }
const binCount = opts.bins;
      const width = (upper - lower) / binCount;
      bucketCounts = Array.from({ length: binCount }, (_, idx) => {
        const start = roundTo(lower + idx * width, 4);
        const end = roundTo(lower + (idx + 1) * width, 4);
        return { bin: `[${start}, ${end}${idx === binCount - 1 ? ']' : ')'}`, count: 0 };
      });
      for (const v of numericValues) {
        const clamped = clipValue(v, lower, upper);
        const idx = Math.min(binCount - 1, Math.floor((clamped - lower) / width));
        bucketCounts[idx].count += 1;
      }
    } else if (Array.isArray(opts.bins) && opts.bins.length > 0) {
      const binLabels = opts.bins.map((b) => String(b));
      const countsMap = new Map<string, number>();
      for (const label of binLabels) {
        countsMap.set(label, 0);
      }
      for (const v of values) {
        const key = String(v);
        if (countsMap.has(key)) {
          countsMap.set(key, (countsMap.get(key) ?? 0) + 1);
        }
      }
      bucketCounts = binLabels.map((label) => ({ bin: label, count: countsMap.get(label) ?? 0 }));
    } else {
      const countsMap = new Map<string, number>();
      for (const v of values) {
        const key = String(v);
        countsMap.set(key, (countsMap.get(key) ?? 0) + 1);
      }
      bucketCounts = [...countsMap.keys()]
        .sort()
        .map((label) => ({ bin: label, count: countsMap.get(label) ?? 0 }));
    }

    const { mechanism, epsilon, delta, rng } = this.resolveMechanismAndConsume(opts);
    // Parallel composition across disjoint histogram bins: per-bin sensitivity = 1
    const sensitivity = 1;
    const scale = this.calibrateScale(sensitivity, mechanism, epsilon, delta);

    const noisyBins = bucketCounts.map((b) => ({
      bin: b.bin,
      noisyCount: this.addNoise(b.count, scale, mechanism, rng),
    }));

    return {
      kind: 'histogram',
      mechanism,
      bins: noisyBins,
      sensitivity,
      scale: roundTo(scale, 6),
      epsilon,
      delta,
      budget: this.budgetStatus(),
    };
  }
}

// ---------------------------------------------------------------------------
// 5. Federated Averaging (FedAvg) Aggregator (U1-0528)
// ---------------------------------------------------------------------------

export class FederatedQuorumError extends Error {
  public readonly receivedClients: number;
  public readonly minClients: number;

  constructor(receivedClients: number, minClients: number) {
    super(
      `Federated quorum not met: received ${receivedClients} unique client update(s), minimum required is ${minClients}.`,
    );
    this.name = 'FederatedQuorumError';
    this.receivedClients = receivedClients;
    this.minClients = minClients;
  }
}

export interface FederatedClientUpdate {
  clientId: string;
  numSamples: number;
  weights: number[];
}

export interface FederatedAggregateOptions {
  updates: FederatedClientUpdate[];
  minClients?: number;
  maxL2Norm?: number;
  noiseSigma?: number;
  seed?: number;
}

export interface FederatedClientAudit {
  clientId: string;
  numSamples: number;
  weightShare: number;
  originalL2Norm: number;
  clippedL2Norm: number;
  wasClipped: boolean;
}

export interface FederatedAggregateResult {
  aggregatedWeights: number[];
  totalSamples: number;
  clientCount: number;
  minClients: number;
  dimension: number;
  noiseSigma: number;
  noiseApplied: boolean;
  seed: number | null;
  normAudit: {
    maxL2Norm: number | null;
    clippedClientCount: number;
    maxOriginalL2Norm: number;
    meanOriginalL2Norm: number;
    aggregatedL2Norm: number;
    clients: FederatedClientAudit[];
  };
  checksum: string;
}

export function aggregateFederatedUpdates(opts: FederatedAggregateOptions): FederatedAggregateResult {
  const minClients = opts.minClients ?? 2;
  if (!Number.isInteger(minClients) || minClients < 1) {
    throw new Error('minClients must be an integer >= 1.');
  }
  if (!Array.isArray(opts.updates)) {
    throw new Error('updates must be an array.');
  }
  if (opts.maxL2Norm !== undefined && (!Number.isFinite(opts.maxL2Norm) || opts.maxL2Norm <= 0)) {
    throw new Error('maxL2Norm must be a positive finite number.');
  }
  if (opts.noiseSigma !== undefined && (!Number.isFinite(opts.noiseSigma) || opts.noiseSigma < 0)) {
    throw new Error('noiseSigma must be a non-negative finite number.');
  }

  const seenClientIds = new Set<string>();
  for (const update of opts.updates) {
    if (!update.clientId || !update.clientId.trim()) {
      throw new Error('Every client update must include a non-empty clientId.');
    }
    if (seenClientIds.has(update.clientId)) {
      throw new Error(`Duplicate clientId in federated round: ${update.clientId}`);
    }
    seenClientIds.add(update.clientId);
  }

  if (opts.updates.length < minClients) {
    throw new FederatedQuorumError(opts.updates.length, minClients);
  }

  // Sort deterministically by clientId so aggregation is order-independent
  const sortedUpdates = [...opts.updates].sort((a, b) => a.clientId.localeCompare(b.clientId));
  const dimension = sortedUpdates[0].weights.length;
  if (dimension === 0) {
    throw new Error('Client weight vectors must be non-empty.');
  }

  let totalSamples = 0;
  for (const u of sortedUpdates) {
    if (!Number.isFinite(u.numSamples) || u.numSamples <= 0) {
      throw new Error(`Client "${u.clientId}" must have numSamples > 0.`);
    }
    if (!Array.isArray(u.weights) || u.weights.length !== dimension) {
      throw new Error(
        `Client "${u.clientId}" weight dimension (${u.weights?.length ?? 0}) does not match expected dimension (${dimension}).`,
      );
    }
    for (const w of u.weights) {
      if (!Number.isFinite(w)) {
        throw new Error(`Client "${u.clientId}" contains non-finite weight values.`);
      }
    }
    totalSamples += u.numSamples;
  }

  const aggregated = new Array<number>(dimension).fill(0);
  const clientAudits: FederatedClientAudit[] = [];
  let clippedClientCount = 0;
  let maxOriginalL2Norm = 0;
  let sumOriginalL2Norm = 0;

  for (const u of sortedUpdates) {
    const share = u.numSamples / totalSamples;
    let weightsToUse: number[];
    let originalNorm: number;
    let clippedNorm: number;
    let wasClipped: boolean;

    if (opts.maxL2Norm !== undefined) {
      const clipRes = clipVectorL2(u.weights, opts.maxL2Norm);
      weightsToUse = clipRes.clipped;
      originalNorm = clipRes.originalNorm;
      clippedNorm = clipRes.clippedNorm;
      wasClipped = clipRes.wasClipped;
    } else {
      weightsToUse = u.weights;
      originalNorm = roundTo(computeL2Norm(u.weights));
      clippedNorm = originalNorm;
      wasClipped = false;
    }

    if (wasClipped) clippedClientCount += 1;
    if (originalNorm > maxOriginalL2Norm) maxOriginalL2Norm = originalNorm;
    sumOriginalL2Norm += originalNorm;

    for (let j = 0; j < dimension; j += 1) {
      aggregated[j] += weightsToUse[j] * share;
    }

    clientAudits.push({
      clientId: u.clientId,
      numSamples: u.numSamples,
      weightShare: roundTo(share),
      originalL2Norm: originalNorm,
      clippedL2Norm: clippedNorm,
      wasClipped,
    });
  }

  const noiseSigma = opts.noiseSigma ?? 0;
  const noiseApplied = noiseSigma > 0;
  const effectiveSeed = opts.seed !== undefined ? opts.seed >>> 0 : null;
  if (noiseApplied) {
    const rng = effectiveSeed !== null ? createMulberry32(effectiveSeed) : cryptoUniform;
    for (let j = 0; j < dimension; j += 1) {
      aggregated[j] += sampleGaussian(noiseSigma, rng);
    }
  }

  const aggregatedWeights = aggregated.map((w) => roundTo(w, 6));
  const aggregatedL2Norm = roundTo(computeL2Norm(aggregatedWeights));

  const checksum = sha256Hex(
    canonicalize({
      aggregatedWeights,
      totalSamples,
      clients: clientAudits.map((c) => ({
        clientId: c.clientId,
        numSamples: c.numSamples,
        wasClipped: c.wasClipped,
      })),
      noiseSigma,
      seed: effectiveSeed,
    }),
  );

  return {
    aggregatedWeights,
    totalSamples,
    clientCount: sortedUpdates.length,
    minClients,
    dimension,
    noiseSigma,
    noiseApplied,
    seed: effectiveSeed,
    normAudit: {
      maxL2Norm: opts.maxL2Norm ?? null,
      clippedClientCount,
      maxOriginalL2Norm: roundTo(maxOriginalL2Norm),
      meanOriginalL2Norm: roundTo(sumOriginalL2Norm / sortedUpdates.length),
      aggregatedL2Norm,
      clients: clientAudits,
    },
    checksum,
  };
}
