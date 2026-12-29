import crypto from 'node:crypto';
import fs from 'node:fs';

// ---------------------------------------------------------------------------
// Model Verification, Quantization Sizing & Dynamic Scaling
// Covers U1-0009, U1-0022, U1-0024, U1-0303, U1-0599, U1-0600
// ---------------------------------------------------------------------------

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const MIB = 1024 ** 2;
const GIB = 1024 ** 3;
const RUNTIME_OVERHEAD_RATIO = 1.15;
const RUNTIME_FIXED_BYTES = 512 * MIB;
const OS_HEADROOM_FACTOR = 0.9;

export interface ModelVerificationResult {
  ok: boolean;
  actualSha256: string;
  expectedSha256: string;
  sizeBytes: number;
  error?: string;
}

/**
 * Verifies a model artifact on disk using streaming SHA-256 hashing and
 * constant-time digest comparison (`crypto.timingSafeEqual`).
 * Handles missing files, non-file paths, and malformed expected hashes safely.
 */
export async function verifyModelArtifact(
  filePath: string,
  expectedSha256: string,
): Promise<ModelVerificationResult> {
  const normalizedExpected =
    typeof expectedSha256 === 'string' ? expectedSha256.trim().toLowerCase() : '';

  if (!SHA256_HEX_RE.test(normalizedExpected)) {
    return {
      ok: false,
      actualSha256: '',
      expectedSha256: normalizedExpected,
      sizeBytes: 0,
      error: 'Malformed expected SHA-256 hash: must be 64 hexadecimal characters.',
    };
  }

  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    return {
      ok: false,
      actualSha256: '',
      expectedSha256: normalizedExpected,
      sizeBytes: 0,
      error: 'Model artifact file path is required.',
    };
  }

  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) {
      return {
        ok: false,
        actualSha256: '',
        expectedSha256: normalizedExpected,
        sizeBytes: 0,
        error: 'Model artifact path is not a regular file.',
      };
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    const message =
      code === 'ENOENT'
        ? `Model artifact not found: ${filePath}`
        : `Unable to access model artifact: ${err instanceof Error ? err.message : String(err)}`;
    return {
      ok: false,
      actualSha256: '',
      expectedSha256: normalizedExpected,
      sizeBytes: 0,
      error: message,
    };
  }

  try {
    const { digest, sizeBytes } = await new Promise<{ digest: Buffer; sizeBytes: number }>(
      (resolve, reject) => {
        const hash = crypto.createHash('sha256');
        let total = 0;
        const stream = fs.createReadStream(filePath);

        stream.on('data', (chunk: string | Buffer) => {
          const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
          total += buf.length;
          hash.update(buf);
        });
        stream.on('error', (err) => reject(err));
        stream.on('end', () => resolve({ digest: hash.digest(), sizeBytes: total }));
      },
    );

    const expectedDigest = Buffer.from(normalizedExpected, 'hex');
    const actualSha256 = digest.toString('hex');
    const matches =
      digest.length === expectedDigest.length && crypto.timingSafeEqual(digest, expectedDigest);

    if (!matches) {
      return {
        ok: false,
        actualSha256,
        expectedSha256: normalizedExpected,
        sizeBytes,
        error: 'SHA-256 checksum mismatch.',
      };
    }

    return {
      ok: true,
      actualSha256,
      expectedSha256: normalizedExpected,
      sizeBytes,
    };
  } catch (err) {
    return {
      ok: false,
      actualSha256: '',
      expectedSha256: normalizedExpected,
      sizeBytes: 0,
      error: `Failed to stream model artifact: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export type QuantizationLevel = 'FP16' | 'Q8_0' | 'Q5_K_M' | 'Q4_K_M' | 'too_large';

export interface QuantizationSpec {
  level: Exclude<QuantizationLevel, 'too_large'>;
  bytesPerParameter: number;
  label: string;
}

export const QUANTIZATION_SPECS: readonly QuantizationSpec[] = [
  { level: 'FP16', bytesPerParameter: 2.0, label: 'full 16-bit precision' },
  { level: 'Q8_0', bytesPerParameter: 1.0625, label: '8-bit quantized (~8.5 bpw)' },
  { level: 'Q5_K_M', bytesPerParameter: 0.7125, label: '5-bit K-quant (~5.7 bpw)' },
  { level: 'Q4_K_M', bytesPerParameter: 0.6, label: '4-bit K-quant (~4.8 bpw)' },
] as const;

export interface QuantizationRecommendation {
  quantization: QuantizationLevel;
  estimatedBytes: number;
  availableRamBytes: number;
  headroomRatio: number;
  fits: boolean;
  explanation: string;
}

function estimateFootprintBytes(parameterBillions: number, bytesPerParameter: number): number {
  const weightBytes = parameterBillions * 1e9 * bytesPerParameter;
  return Math.ceil(weightBytes * RUNTIME_OVERHEAD_RATIO + RUNTIME_FIXED_BYTES);
}

function formatGib(bytes: number): string {
  return `${(bytes / GIB).toFixed(2)} GiB`;
}

/**
 * Recommends the highest-precision quantization that comfortably fits within
 * `availableRamBytes` after accounting for weight memory, KV cache/runtime
 * overhead, and a 10% OS safety margin.
 */
export function recommendQuantization(
  availableRamBytes: number,
  parameterBillions: number,
): QuantizationRecommendation {
  if (
    !Number.isFinite(availableRamBytes) ||
    availableRamBytes <= 0 ||
    !Number.isFinite(parameterBillions) ||
    parameterBillions <= 0
  ) {
    return {
      quantization: 'too_large',
      estimatedBytes: 0,
      availableRamBytes: Number.isFinite(availableRamBytes) ? Math.max(0, availableRamBytes) : 0,
      headroomRatio: 0,
      fits: false,
      explanation: 'Both availableRamBytes and parameterBillions must be positive finite numbers.',
    };
  }

  const usableBudgetBytes = availableRamBytes * OS_HEADROOM_FACTOR;

  for (const spec of QUANTIZATION_SPECS) {
    const estimatedBytes = estimateFootprintBytes(parameterBillions, spec.bytesPerParameter);
    if (estimatedBytes <= usableBudgetBytes) {
      const headroomRatio = Number(
        ((availableRamBytes - estimatedBytes) / availableRamBytes).toFixed(4),
      );
      return {
        quantization: spec.level,
        estimatedBytes,
        availableRamBytes,
        headroomRatio,
        fits: true,
        explanation:
          `Selected ${spec.level} (${spec.label}) for a ${parameterBillions}B model: ` +
          `estimated ${formatGib(estimatedBytes)} fits within ${formatGib(availableRamBytes)} ` +
          `with ${(headroomRatio * 100).toFixed(1)}% headroom (including KV cache/runtime overhead).`,
      };
    }
  }

  const smallestSpec = QUANTIZATION_SPECS[QUANTIZATION_SPECS.length - 1];
  const minEstimatedBytes = estimateFootprintBytes(parameterBillions, smallestSpec.bytesPerParameter);
  const headroomRatio = Number(
    ((availableRamBytes - minEstimatedBytes) / availableRamBytes).toFixed(4),
  );

  return {
    quantization: 'too_large',
    estimatedBytes: minEstimatedBytes,
    availableRamBytes,
    headroomRatio,
    fits: false,
    explanation:
      `Even ${smallestSpec.level} for a ${parameterBillions}B model needs roughly ` +
      `${formatGib(minEstimatedBytes)} (with KV cache/runtime overhead), exceeding usable RAM ` +
      `(${formatGib(usableBudgetBytes)} after reserving 10% for the OS from ${formatGib(availableRamBytes)}).`,
  };
}

export type TaskDifficulty = 'low' | 'medium' | 'high' | 'critical';
export type ReasoningEffort = 'minimal' | 'low' | 'medium' | 'high';

export interface DynamicScalingPlan {
  difficulty: TaskDifficulty;
  reasoningEffort: ReasoningEffort;
  contextBudgetTokens: number;
  speculativeDraft: {
    enabled: boolean;
    draftScaleRatio: number;
    reason: string;
  };
  maxTokens: number;
  latencyTier: 'fast' | 'balanced' | 'deep';
  rationale: string;
}

const EFFORT_ORDER: readonly ReasoningEffort[] = ['minimal', 'low', 'medium', 'high'];

const BASE_SCALING_BY_DIFFICULTY: Record<
  TaskDifficulty,
  { reasoningEffort: ReasoningEffort; contextBudgetTokens: number; maxTokens: number }
> = {
  low: { reasoningEffort: 'minimal', contextBudgetTokens: 4096, maxTokens: 1024 },
  medium: { reasoningEffort: 'low', contextBudgetTokens: 16384, maxTokens: 2048 },
  high: { reasoningEffort: 'medium', contextBudgetTokens: 32768, maxTokens: 4096 },
  critical: { reasoningEffort: 'high', contextBudgetTokens: 65536, maxTokens: 8192 },
};

function capEffort(current: ReasoningEffort, maxEffort: ReasoningEffort): ReasoningEffort {
  const curIdx = EFFORT_ORDER.indexOf(current);
  const maxIdx = EFFORT_ORDER.indexOf(maxEffort);
  return curIdx > maxIdx ? maxEffort : current;
}

/**
 * Computes a dynamic inference scaling plan balancing task difficulty,
 * available memory headroom, and target latency budget.
 */
export function computeDynamicScalingPlan(
  difficulty: TaskDifficulty,
  availableRamBytes: number,
  latencyBudgetMs: number,
): DynamicScalingPlan {
  const base = BASE_SCALING_BY_DIFFICULTY[difficulty] ?? BASE_SCALING_BY_DIFFICULTY.medium;
  const safeRam = Number.isFinite(availableRamBytes) ? Math.max(0, availableRamBytes) : 0;
  const safeLatency = Number.isFinite(latencyBudgetMs) ? Math.max(100, latencyBudgetMs) : 10_000;

  let reasoningEffort: ReasoningEffort = base.reasoningEffort;
  let contextBudgetTokens = base.contextBudgetTokens;
  let maxTokens = base.maxTokens;
  const notes: string[] = [];

  // Constrain context and generation limits to avoid swapping / OOM on tighter machines.
  if (safeRam < 8 * GIB) {
    contextBudgetTokens = Math.min(contextBudgetTokens, 4096);
    maxTokens = Math.min(maxTokens, 1024);
    reasoningEffort = capEffort(reasoningEffort, 'low');
    notes.push('tight RAM (<8 GiB) capped context and output budget');
  } else if (safeRam < 16 * GIB) {
    contextBudgetTokens = Math.min(contextBudgetTokens, 8192);
    maxTokens = Math.min(maxTokens, 2048);
    notes.push('moderate RAM (<16 GiB) capped context at 8k tokens');
  } else if (safeRam < 32 * GIB) {
    contextBudgetTokens = Math.min(contextBudgetTokens, 32768);
    maxTokens = Math.min(maxTokens, 4096);
  }

  // Constrain reasoning effort and output ceiling to respect latency budget.
  let latencyTier: 'fast' | 'balanced' | 'deep' = 'balanced';
  if (safeLatency <= 1000) {
    reasoningEffort = 'minimal';
    maxTokens = Math.min(maxTokens, 512);
    contextBudgetTokens = Math.min(contextBudgetTokens, 4096);
    latencyTier = 'fast';
    notes.push('strict latency budget (<=1s) switched to minimal effort');
  } else if (safeLatency <= 3000) {
    reasoningEffort = capEffort(reasoningEffort, 'low');
    maxTokens = Math.min(maxTokens, 1024);
    latencyTier = 'fast';
    notes.push('low latency budget (<=3s) capped effort at low');
  } else if (safeLatency <= 10_000) {
    reasoningEffort = capEffort(reasoningEffort, 'medium');
    maxTokens = Math.min(maxTokens, 4096);
    latencyTier = 'balanced';
  } else {
    latencyTier = reasoningEffort === 'high' ? 'deep' : 'balanced';
  }

  // Enable speculative draft decoding only when memory has headroom for a small draft model
  // and generation throughput/latency benefits from token batching.
  const hasDraftHeadroom = safeRam >= 12 * GIB;
  const draftBeneficial = safeLatency <= 15_000 && maxTokens >= 512 && (difficulty !== 'low' || safeLatency <= 3000);
  const speculativeEnabled = hasDraftHeadroom && draftBeneficial;
  const draftReason = !hasDraftHeadroom
    ? `Disabled: ${formatGib(safeRam)} available RAM is below the 12 GiB minimum for a draft model.`
    : draftBeneficial
      ? 'Enabled: sufficient RAM headroom to accelerate multi-token decoding within the latency budget.'
      : 'Disabled: relaxed latency budget or minimal decoding load does not justify draft model overhead.';

  const rationale =
    notes.length > 0
      ? `Difficulty "${difficulty}" scaled to effort="${reasoningEffort}", context=${contextBudgetTokens}, maxTokens=${maxTokens} (${notes.join('; ')}).`
      : `Difficulty "${difficulty}" matched baseline scaling: effort="${reasoningEffort}", context=${contextBudgetTokens}, maxTokens=${maxTokens}.`;

  return {
    difficulty,
    reasoningEffort,
    contextBudgetTokens,
    speculativeDraft: {
      enabled: speculativeEnabled,
      draftScaleRatio: speculativeEnabled ? 0.12 : 0,
      reason: draftReason,
    },
    maxTokens,
    latencyTier,
    rationale,
  };
}
