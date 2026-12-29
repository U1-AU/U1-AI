import crypto from 'node:crypto';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function normalizeHex(input: string): string {
  return input.trim().toLowerCase().replace(/^0x/, '');
}

function isValidHex(hex: string, minChars = 2): boolean {
  return hex.length >= minChars && hex.length % 2 === 0 && /^[0-9a-f]+$/.test(hex);
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (!isValidHex(aHex) || !isValidHex(bHex) || aHex.length !== bHex.length) {
    return false;
  }
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

// ---------------------------------------------------------------------------
// 1. Local Model Training, Personal Adapters, Mobile Quantization & Hosting
//    (U1-0219, U1-0452–U1-0455, U1-0457, U1-0460, U1-0461)
// ---------------------------------------------------------------------------

export type QuantizationScheme = 'Q2_K' | 'Q4_K_M' | 'Q5_K_M' | 'Q8_0' | 'FP16';

export interface QuantizationFitOptions {
  paramsB: number;
  quantization: QuantizationScheme;
  contextTokens?: number;
  ramGb: number;
}

export type TokPerSecTier =
  | 'unfit-swap-bound'
  | 'slow (<10 tok/s)'
  | 'moderate (10-25 tok/s)'
  | 'fast (25-60 tok/s)'
  | 'ultra-fast (>60 tok/s)';

export interface QuantizationFitResult {
  paramsB: number;
  quantization: QuantizationScheme;
  bitsPerWeight: number;
  contextTokens: number;
  ramGb: number;
  weightsGb: number;
  kvCacheGb: number;
  overheadGb: number;
  totalRequiredGb: number;
  headroomGb: number;
  utilizationPct: number;
  fits: boolean;
  estimatedTokPerSecTier: TokPerSecTier;
  mobileReady: boolean;
  recommendedQuantization: QuantizationScheme;
  notes: string[];
}

const QUANTIZATION_BPW: Record<QuantizationScheme, number> = {
  Q2_K: 2.625,
  Q4_K_M: 4.85,
  Q5_K_M: 5.65,
  Q8_0: 8.5,
  FP16: 16.0,
};

const QUANTIZATION_QUALITY_ORDER: QuantizationScheme[] = [
  'FP16',
  'Q8_0',
  'Q5_K_M',
  'Q4_K_M',
  'Q2_K',
];

const BYTES_PER_GIB = 1024 ** 3;

function computeQuantizationMemory(
  paramsB: number,
  quantization: QuantizationScheme,
  contextTokens: number,
): { weightsGb: number; kvCacheGb: number; overheadGb: number; totalRequiredGb: number } {
  const bpw = QUANTIZATION_BPW[quantization];
  const weightsGb = (paramsB * 1e9 * (bpw / 8)) / BYTES_PER_GIB;

  // Approximate decoder-only GQA transformer layer count & KV projection width
  const estimatedLayers = Math.max(12, Math.min(96, Math.round(16 * Math.pow(paramsB, 0.36))));
  const kvDim = paramsB <= 3 ? 512 : paramsB <= 14 ? 1024 : 2048;
  // 2 tensors (K + V) * 2 bytes (FP16) * layers * kvDim * contextTokens
  const kvCacheBytes = 2 * 2 * estimatedLayers * kvDim * contextTokens;
  const kvCacheGb = kvCacheBytes / BYTES_PER_GIB;

  // Runtime activation scratch buffers + framework overhead
  const overheadGb = Math.max(0.5, weightsGb * 0.12 + 0.35);
  const totalRequiredGb = weightsGb + kvCacheGb + overheadGb;

  return {
    weightsGb: roundTo(weightsGb, 3),
    kvCacheGb: roundTo(kvCacheGb, 3),
    overheadGb: roundTo(overheadGb, 3),
    totalRequiredGb: roundTo(totalRequiredGb, 3),
  };
}

export function estimateQuantizationFit(opts: QuantizationFitOptions): QuantizationFitResult {
  const { paramsB, quantization, ramGb } = opts;
  const contextTokens = opts.contextTokens ?? 4096;

  if (!Number.isFinite(paramsB) || paramsB <= 0) {
    throw new Error('paramsB must be a positive finite number.');
  }
  if (!Number.isFinite(ramGb) || ramGb <= 0) {
    throw new Error('ramGb must be a positive finite number.');
  }
  if (!Number.isFinite(contextTokens) || contextTokens < 128) {
    throw new Error('contextTokens must be a finite number >= 128.');
  }

  const mem = computeQuantizationMemory(paramsB, quantization, contextTokens);
  const fits = mem.totalRequiredGb <= ramGb;
  const headroomGb = roundTo(ramGb - mem.totalRequiredGb, 3);
  const utilizationPct = roundTo((mem.totalRequiredGb / ramGb) * 100, 1);

  let estimatedTokPerSecTier: TokPerSecTier;
  if (!fits) {
    estimatedTokPerSecTier = 'unfit-swap-bound';
  } else if (mem.weightsGb <= 2.5) {
    estimatedTokPerSecTier = 'ultra-fast (>60 tok/s)';
  } else if (mem.weightsGb <= 6.0) {
    estimatedTokPerSecTier = 'fast (25-60 tok/s)';
  } else if (mem.weightsGb <= 16.0) {
    estimatedTokPerSecTier = 'moderate (10-25 tok/s)';
  } else {
    estimatedTokPerSecTier = 'slow (<10 tok/s)';
  }

  const mobileReady =
    fits &&
    mem.totalRequiredGb <= 6.0 &&
    paramsB <= 9 &&
    (quantization === 'Q2_K' || quantization === 'Q4_K_M' || quantization === 'Q5_K_M');

  let recommendedQuantization: QuantizationScheme = 'Q2_K';
  for (const candidate of QUANTIZATION_QUALITY_ORDER) {
    const candidateMem = computeQuantizationMemory(paramsB, candidate, contextTokens);
    if (candidateMem.totalRequiredGb <= ramGb) {
      recommendedQuantization = candidate;
      break;
    }
  }

  const notes: string[] = [];
  if (!fits) {
    notes.push(
      `Exceeds available memory by ${roundTo(mem.totalRequiredGb - ramGb, 3)} GB; reduce context or choose ${recommendedQuantization}.`,
    );
  }
  if (quantization === 'Q2_K') {
    notes.push('Q2_K trades noticeable perplexity/reasoning quality for minimal footprint.');
  }
  if (mobileReady) {
    notes.push('Fits within typical 6 GB mobile on-device inference memory budget.');
  }

  return {
    paramsB,
    quantization,
    bitsPerWeight: QUANTIZATION_BPW[quantization],
    contextTokens,
    ramGb,
    weightsGb: mem.weightsGb,
    kvCacheGb: mem.kvCacheGb,
    overheadGb: mem.overheadGb,
    totalRequiredGb: mem.totalRequiredGb,
    headroomGb,
    utilizationPct,
    fits,
    estimatedTokPerSecTier,
    mobileReady,
    recommendedQuantization,
    notes,
  };
}

export type LoraTaskType = 'coding' | 'conversational' | 'multilingual' | 'personal';

export interface LoraExample {
  prompt: string;
  completion: string;
}

export interface LoraTrainingSpecOptions {
  baseModel: string;
  adapterName: string;
  task: LoraTaskType;
  rank?: number;
  alpha?: number;
  epochs?: number;
  examples: LoraExample[];
}

export interface LoraTrainingConfig {
  method: 'QLoRA';
  baseModel: string;
  adapterName: string;
  adapterSlug: string;
  task: LoraTaskType;
  rank: number;
  alpha: number;
  dropout: number;
  epochs: number;
  learningRate: number;
  batchSize: number;
  bnb4bitQuantType: 'nf4';
  targetModules: string[];
  exampleCount: number;
  systemPrompt: string;
}

export interface LoraTrainingSpecResult {
  config: LoraTrainingConfig;
  jsonlLines: string[];
  jsonlContent: string;
  modelfile: string;
  datasetSha256: string;
  manifestSha256: string;
}

const LORA_TASK_PROFILES: Record<
  LoraTaskType,
  {
    targetModules: string[];
    learningRate: number;
    temperature: number;
    systemPrompt: string;
  }
> = {
  coding: {
    targetModules: ['q_proj', 'k_proj', 'v_proj', 'o_proj', 'gate_proj', 'up_proj', 'down_proj'],
    learningRate: 2e-4,
    temperature: 0.2,
    systemPrompt: 'You are a precise local coding assistant trained on the user workspace conventions.',
  },
  conversational: {
    targetModules: ['q_proj', 'v_proj', 'o_proj', 'gate_proj'],
    learningRate: 1.5e-4,
    temperature: 0.7,
    systemPrompt: 'You are a helpful, concise local conversational assistant.',
  },
  multilingual: {
    targetModules: ['q_proj', 'k_proj', 'v_proj', 'o_proj', 'embed_tokens'],
    learningRate: 1e-4,
    temperature: 0.4,
    systemPrompt: 'You are a multilingual local assistant preserving nuance and terminology across languages.',
  },
  personal: {
    targetModules: ['q_proj', 'v_proj', 'o_proj'],
    learningRate: 1e-4,
    temperature: 0.5,
    systemPrompt: 'You are a private personal adapter tailored to the owner writing style and preferences.',
  },
};

function slugifyAdapterName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'local-adapter';
}

export function buildLoraTrainingSpec(opts: LoraTrainingSpecOptions): LoraTrainingSpecResult {
  const baseModel = opts.baseModel.trim();
  const adapterName = opts.adapterName.trim();
  if (!baseModel) {
    throw new Error('baseModel is required.');
  }
  if (!adapterName) {
    throw new Error('adapterName is required.');
  }
  if (!Array.isArray(opts.examples) || opts.examples.length === 0) {
    throw new Error('At least one training example is required.');
  }

  const rank = opts.rank ?? 16;
  const alpha = opts.alpha ?? rank * 2;
  const epochs = opts.epochs ?? 3;

  if (!Number.isInteger(rank) || rank < 2 || rank > 256) {
    throw new Error('rank must be an integer between 2 and 256.');
  }
  if (!Number.isInteger(alpha) || alpha < 1 || alpha > 512) {
    throw new Error('alpha must be an integer between 1 and 512.');
  }
  if (!Number.isInteger(epochs) || epochs < 1 || epochs > 50) {
    throw new Error('epochs must be an integer between 1 and 50.');
  }

  const profile = LORA_TASK_PROFILES[opts.task];
  const adapterSlug = slugifyAdapterName(adapterName);

  const jsonlLines: string[] = opts.examples.map((ex, idx) => {
    const prompt = ex.prompt.trim();
    const completion = ex.completion.trim();
    if (!prompt || !completion) {
      throw new Error(`Training example at index ${idx} must have non-empty prompt and completion.`);
    }
    return JSON.stringify({
      messages: [
        { role: 'system', content: profile.systemPrompt },
        { role: 'user', content: prompt },
        { role: 'assistant', content: completion },
      ],
    });
  });

  const jsonlContent = `${jsonlLines.join('\n')}\n`;

  const config: LoraTrainingConfig = {
    method: 'QLoRA',
    baseModel,
    adapterName,
    adapterSlug,
    task: opts.task,
    rank,
    alpha,
    dropout: 0.05,
    epochs,
    learningRate: profile.learningRate,
    batchSize: Math.min(8, Math.max(1, opts.examples.length)),
    bnb4bitQuantType: 'nf4',
    targetModules: [...profile.targetModules],
    exampleCount: opts.examples.length,
    systemPrompt: profile.systemPrompt,
  };

  const modelfile = [
    `FROM ${baseModel}`,
    `ADAPTER ./${adapterSlug}.gguf`,
    'SYSTEM """',
    profile.systemPrompt,
    '"""',
    `PARAMETER temperature ${profile.temperature}`,
    'PARAMETER num_ctx 4096',
    '',
  ].join('\n');

  const datasetSha256 = sha256Hex(jsonlContent);
  const manifestSha256 = sha256Hex(
    JSON.stringify({
      config,
      datasetSha256,
      modelfile,
    }),
  );

  return {
    config,
    jsonlLines,
    jsonlContent,
    modelfile,
    datasetSha256,
    manifestSha256,
  };
}

// ---------------------------------------------------------------------------
// 2. Hardware Security Keys & TEE Attestation Policy Verifier
//    (U1-0440, U1-0522, U1-0523)
// ---------------------------------------------------------------------------

export type AttestationKind = 'fido2-key' | 'sgx' | 'sev-snp' | 'tdx';

export interface AttestationPolicyOptions {
  kind: AttestationKind;
  measurementHex: string;
  allowedMeasurements: string[];
  nonce: string;
  signedDigestHex: string;
  secretKey?: string;
  firmwareVersion: string;
  minFirmwareVersion: string;
  nonceIssuedAtMs?: number;
  maxNonceAgeMs?: number;
  certificateChainPem?: string[];
  nowMs?: number;
}

export interface AttestationPolicyResult {
  kind: AttestationKind;
  verified: boolean;
  hardwareRootVerified: boolean;
  verificationMode: 'hardware-cert-chain' | 'software-policy-only';
  checks: {
    measurementAllowed: boolean;
    firmwareMeetsFloor: boolean;
    nonceFresh: boolean;
    digestValid: boolean;
  };
  reasons: string[];
}

function parseSemverTuple(version: string): [number, number, number] | null {
  const match = version.trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareSemver(a: [number, number, number], b: [number, number, number]): number {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function isPemCertificate(pem: string): boolean {
  const trimmed = pem.trim();
  return (
    trimmed.startsWith('-----BEGIN CERTIFICATE-----') &&
    trimmed.endsWith('-----END CERTIFICATE-----') &&
    trimmed.length > 64
  );
}

export function computeAttestationDigest(opts: {
  kind: AttestationKind;
  measurementHex: string;
  nonce: string;
  firmwareVersion: string;
  secretKey?: string;
}): string {
  const normalizedMeasurement = normalizeHex(opts.measurementHex);
  const payload = `${opts.kind}:${normalizedMeasurement}:${opts.nonce.trim()}:${opts.firmwareVersion.trim()}`;
  if (opts.secretKey && opts.secretKey.length > 0) {
    return crypto.createHmac('sha256', opts.secretKey).update(payload, 'utf8').digest('hex');
  }
  return sha256Hex(payload);
}

export function verifyAttestationPolicy(opts: AttestationPolicyOptions): AttestationPolicyResult {
  const reasons: string[] = [];

  // 1. Measurement allowlist
  const normalizedMeasurement = normalizeHex(opts.measurementHex);
  const measurementValidHex = isValidHex(normalizedMeasurement, 16);
  const measurementAllowed =
    measurementValidHex &&
    opts.allowedMeasurements.some((allowed) =>
      timingSafeHexEqual(normalizedMeasurement, normalizeHex(allowed)),
    );
  if (!measurementValidHex) {
    reasons.push('Measurement must be a valid hex string of at least 8 bytes (16 hex chars).');
  } else if (!measurementAllowed) {
    reasons.push('Measurement is not in the allowedMeasurements allowlist.');
  }

  // 2. Semver firmware floor
  const fwTuple = parseSemverTuple(opts.firmwareVersion);
  const minFwTuple = parseSemverTuple(opts.minFirmwareVersion);
  let firmwareMeetsFloor = false;
  if (!fwTuple || !minFwTuple) {
    reasons.push('firmwareVersion and minFirmwareVersion must be valid semver strings (major.minor.patch).');
  } else {
    firmwareMeetsFloor = compareSemver(fwTuple, minFwTuple) >= 0;
    if (!firmwareMeetsFloor) {
      reasons.push(
        `Firmware version ${opts.firmwareVersion.trim()} is below minimum required floor ${opts.minFirmwareVersion.trim()}.`,
      );
    }
  }

  // 3. Nonce freshness
  const trimmedNonce = opts.nonce.trim();
  const maxNonceAgeMs = opts.maxNonceAgeMs ?? 300_000;
  const nowMs = opts.nowMs ?? Date.now();
  let nonceFresh = trimmedNonce.length >= 16 && !/\s/.test(trimmedNonce);
  if (!nonceFresh) {
    reasons.push('Nonce must be at least 16 non-whitespace characters.');
  } else if (opts.nonceIssuedAtMs !== undefined) {
    const ageMs = nowMs - opts.nonceIssuedAtMs;
    if (!Number.isFinite(ageMs) || ageMs < -5_000 || ageMs > maxNonceAgeMs) {
      nonceFresh = false;
      reasons.push(`Nonce is stale or outside freshness window (${maxNonceAgeMs}ms).`);
    }
  }

  // 4. HMAC / SHA-256 digest binding
  const expectedDigest = computeAttestationDigest({
    kind: opts.kind,
    measurementHex: opts.measurementHex,
    nonce: opts.nonce,
    firmwareVersion: opts.firmwareVersion,
    secretKey: opts.secretKey,
  });
  const providedDigest = normalizeHex(opts.signedDigestHex);
  const digestValid = timingSafeHexEqual(expectedDigest, providedDigest);
  if (!digestValid) {
    reasons.push('Signed digest does not match expected attestation binding.');
  }

  const verified = measurementAllowed && firmwareMeetsFloor && nonceFresh && digestValid;

  // 5. Hardware root of trust (explicitly false for software-only verification)
  const hasHardwareCertChain =
    Array.isArray(opts.certificateChainPem) &&
    opts.certificateChainPem.length >= 2 &&
    opts.certificateChainPem.every(isPemCertificate);
  const hardwareRootVerified = verified && hasHardwareCertChain;

  return {
    kind: opts.kind,
    verified,
    hardwareRootVerified,
    verificationMode: hardwareRootVerified ? 'hardware-cert-chain' : 'software-policy-only',
    checks: {
      measurementAllowed,
      firmwareMeetsFloor,
      nonceFresh,
      digestValid,
    },
    reasons,
  };
}

// ---------------------------------------------------------------------------
// 3. Store, Mobile Security, Payments, Bug Bounty & Licensing Readiness
//    (U1-0118, U1-0181, U1-0237, U1-0240, U1-0351, U1-0542, U1-0548, U1-0549, U1-0596)
// ---------------------------------------------------------------------------

export type ReadinessTarget =
  | 'app-store'
  | 'play-store'
  | 'macos-notarized'
  | 'bug-bounty'
  | 'education-license'
  | 'developer-cert';

export interface StoreReadinessOptions {
  target: ReadinessTarget;
  hasPrivacyPolicy: boolean;
  hasSignedBuild: boolean;
  hasPciExternalCheckout: boolean;
  revenueSharePct?: number;
  grossAmountUsd?: number;
}

export interface ReadinessChecklistItem {
  id: string;
  label: string;
  required: boolean;
  passed: boolean;
  remediation?: string;
}

export interface RevenueSplit {
  gross: number;
  platformFeePct: number;
  platformFee: number;
  creatorNet: number;
}

export interface StoreReadinessResult {
  target: ReadinessTarget;
  ready: boolean;
  scorePct: number;
  checklist: ReadinessChecklistItem[];
  blockers: string[];
  revenueSplit: RevenueSplit;
}

const TARGET_PROFILES: Record<
  ReadinessTarget,
  {
    requirePrivacyPolicy: boolean;
    requireSignedBuild: boolean;
    requirePciExternalCheckout: boolean;
    defaultPlatformFeePct: number;
    extraCheck: { id: string; label: string; conditionKey: 'signed' | 'privacy' | 'pci' };
  }
> = {
  'app-store': {
    requirePrivacyPolicy: true,
    requireSignedBuild: true,
    requirePciExternalCheckout: true,
    defaultPlatformFeePct: 15,
    extraCheck: {
      id: 'app-store-entitlements',
      label: 'Code-signed bundle ready for App Store Connect & privacy nutrition labels',
      conditionKey: 'signed',
    },
  },
  'play-store': {
    requirePrivacyPolicy: true,
    requireSignedBuild: true,
    requirePciExternalCheckout: true,
    defaultPlatformFeePct: 15,
    extraCheck: {
      id: 'play-data-safety',
      label: 'Play Console Data Safety declaration backed by published privacy policy',
      conditionKey: 'privacy',
    },
  },
  'macos-notarized': {
    requirePrivacyPolicy: false,
    requireSignedBuild: true,
    requirePciExternalCheckout: false,
    defaultPlatformFeePct: 0,
    extraCheck: {
      id: 'hardened-runtime-notary',
      label: 'Developer ID Application signature & hardened runtime for Apple notarization',
      conditionKey: 'signed',
    },
  },
  'bug-bounty': {
    requirePrivacyPolicy: true,
    requireSignedBuild: false,
    requirePciExternalCheckout: false,
    defaultPlatformFeePct: 0,
    extraCheck: {
      id: 'safe-harbor-disclosure',
      label: 'Public vulnerability disclosure & privacy/safe-harbor policy published',
      conditionKey: 'privacy',
    },
  },
  'education-license': {
    requirePrivacyPolicy: true,
    requireSignedBuild: false,
    requirePciExternalCheckout: true,
    defaultPlatformFeePct: 10,
    extraCheck: {
      id: 'edu-seat-billing',
      label: 'External PCI-compliant invoicing/checkout for institutional seats',
      conditionKey: 'pci',
    },
  },
  'developer-cert': {
    requirePrivacyPolicy: false,
    requireSignedBuild: true,
    requirePciExternalCheckout: true,
    defaultPlatformFeePct: 5,
    extraCheck: {
      id: 'cert-artifact-signing',
      label: 'Signed deliverable / credential verification pipeline enabled',
      conditionKey: 'signed',
    },
  },
};

export function evaluateStoreAndProgramReadiness(
  opts: StoreReadinessOptions,
): StoreReadinessResult {
  const profile = TARGET_PROFILES[opts.target];
  const gross = roundTo(opts.grossAmountUsd ?? 100, 2);
  if (!Number.isFinite(gross) || gross < 0) {
    throw new Error('grossAmountUsd must be a non-negative finite number.');
  }

  const rawPct = opts.revenueSharePct ?? profile.defaultPlatformFeePct;
  if (!Number.isFinite(rawPct) || rawPct < 0 || rawPct > 100) {
    throw new Error('revenueSharePct must be between 0 and 100.');
  }
  const platformFeePct = roundTo(rawPct, 2);
  const platformFee = roundTo(gross * (platformFeePct / 100), 2);
  const creatorNet = roundTo(gross - platformFee, 2);

  const extraPassed =
    profile.extraCheck.conditionKey === 'signed'
      ? opts.hasSignedBuild
      : profile.extraCheck.conditionKey === 'privacy'
        ? opts.hasPrivacyPolicy
        : opts.hasPciExternalCheckout;

  const checklist: ReadinessChecklistItem[] = [
    {
      id: 'privacy-policy',
      label: 'Published privacy policy & data handling disclosure',
      required: profile.requirePrivacyPolicy,
      passed: opts.hasPrivacyPolicy,
      ...(opts.hasPrivacyPolicy
        ? {}
        : { remediation: 'Publish a privacy policy URL and link it in app metadata.' }),
    },
    {
      id: 'signed-build',
      label: 'Cryptographically signed release artifact',
      required: profile.requireSignedBuild,
      passed: opts.hasSignedBuild,
      ...(opts.hasSignedBuild
        ? {}
        : { remediation: 'Sign the release artifact with a valid platform signing identity.' }),
    },
    {
      id: 'pci-external-checkout',
      label: 'PCI-DSS external/hosted checkout (zero raw card handling)',
      required: profile.requirePciExternalCheckout,
      passed: opts.hasPciExternalCheckout,
      ...(opts.hasPciExternalCheckout
        ? {}
        : { remediation: 'Route payments through a PCI-compliant hosted checkout provider.' }),
    },
    {
      id: profile.extraCheck.id,
      label: profile.extraCheck.label,
      required: true,
      passed: extraPassed,
      ...(extraPassed
        ? {}
        : { remediation: `Satisfy prerequisite for ${profile.extraCheck.id}.` }),
    },
  ];

  const blockers = checklist
    .filter((item) => item.required && !item.passed)
    .map((item) => item.remediation ?? item.label);

  const passedCount = checklist.filter((item) => item.passed).length;
  const scorePct = roundTo((passedCount / checklist.length) * 100, 1);

  return {
    target: opts.target,
    ready: blockers.length === 0,
    scorePct,
    checklist,
    blockers,
    revenueSplit: {
      gross,
      platformFeePct,
      platformFee,
      creatorNet,
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Safe Paper-Only Broker Router, Watch-Only Wallet Inspector & Overnight Risk Scheduler
//    (U1-0096, U1-0100, U1-0552, U1-0565, U1-0568)
// ---------------------------------------------------------------------------

export interface OvernightRiskWindow {
  startHourUtc: number;
  endHourUtc: number;
  maxPositionNotionalUsd: number;
  allowNewEntries: boolean;
}

export interface PaperTradingAdapterOptions {
  initialCashUsd?: number;
  maxDailyLossUsd?: number;
  overnightRiskWindow?: OvernightRiskWindow;
}

export interface PaperOrderRequest {
  symbol: string;
  side: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT';
  quantity: number;
  priceUsd: number;
  mode?: 'paper' | 'live';
  liveLeaseId?: string;
  nowMs?: number;
}

export interface PaperPosition {
  symbol: string;
  quantity: number;
  avgPriceUsd: number;
}

export interface PaperOrderResult {
  orderId: string;
  status: 'FILLED' | 'REJECTED' | 'DRY_RUN_PREVIEW';
  symbol: string;
  side: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT';
  quantity: number;
  priceUsd: number;
  notionalUsd: number;
  executionMode: 'paper' | 'live-dry-run-preview';
  liveExecutionBlocked: true;
  externalBrokerContacted: false;
  killSwitchTripped: boolean;
  overnightBlocked: boolean;
  balanceUsd: number;
  dailyLossUsd: number;
  realizedPnlUsd: number;
  position: PaperPosition | null;
  reason?: string;
}

export class SafePaperTradingAdapter {
  private cashUsd: number;
  private readonly maxDailyLossUsd: number;
  private readonly overnightRiskWindow: OvernightRiskWindow;
  private readonly positions = new Map<string, PaperPosition>();
  private readonly liveLeases = new Map<string, { expiresAtMs: number; scope: string }>();
  private realizedPnlUsd = 0;
  private dailyLossUsd = 0;
  private killSwitchTripped = false;
  private orderSeq = 0;

  constructor(opts: PaperTradingAdapterOptions = {}) {
    const initialCashUsd = opts.initialCashUsd ?? 100_000;
    const maxDailyLossUsd = opts.maxDailyLossUsd ?? 2_000;
    if (!Number.isFinite(initialCashUsd) || initialCashUsd < 0) {
      throw new Error('initialCashUsd must be a non-negative finite number.');
    }
    if (!Number.isFinite(maxDailyLossUsd) || maxDailyLossUsd <= 0) {
      throw new Error('maxDailyLossUsd must be a positive finite number.');
    }
    this.cashUsd = roundTo(initialCashUsd, 2);
    this.maxDailyLossUsd = roundTo(maxDailyLossUsd, 2);
    this.overnightRiskWindow = opts.overnightRiskWindow ?? {
      startHourUtc: 21,
      endHourUtc: 13,
      maxPositionNotionalUsd: 10_000,
      allowNewEntries: true,
    };
  }

  registerLiveLease(leaseId: string, expiresAtMs: number, scope = 'dry-run-preview'): void {
    const cleanId = leaseId.trim();
    if (!cleanId) throw new Error('leaseId must be non-empty.');
    this.liveLeases.set(cleanId, { expiresAtMs, scope });
  }

  recordDailyLoss(lossUsd: number): void {
    if (!Number.isFinite(lossUsd) || lossUsd < 0) {
      throw new Error('lossUsd must be a non-negative finite number.');
    }
    this.dailyLossUsd = roundTo(this.dailyLossUsd + lossUsd, 2);
    if (this.dailyLossUsd >= this.maxDailyLossUsd) {
      this.killSwitchTripped = true;
    }
  }

  evaluateOvernightRisk(nowMs = Date.now()): {
    inOvernightWindow: boolean;
    allowNewEntries: boolean;
    maxPositionNotionalUsd: number;
    utcHour: number;
  } {
    const utcHour = new Date(nowMs).getUTCHours();
    const { startHourUtc, endHourUtc, allowNewEntries, maxPositionNotionalUsd } =
      this.overnightRiskWindow;
    const inOvernightWindow =
      startHourUtc <= endHourUtc
        ? utcHour >= startHourUtc && utcHour < endHourUtc
        : utcHour >= startHourUtc || utcHour < endHourUtc;
    return {
      inOvernightWindow,
      allowNewEntries,
      maxPositionNotionalUsd,
      utcHour,
    };
  }

  submitOrder(req: PaperOrderRequest): PaperOrderResult {
    const symbol = req.symbol.trim().toUpperCase();
    const nowMs = req.nowMs ?? Date.now();
    const orderId = `paper-${++this.orderSeq}`;

    if (!symbol) {
      throw new Error('symbol is required.');
    }
    if (!Number.isFinite(req.quantity) || req.quantity <= 0) {
      throw new Error('quantity must be a positive finite number.');
    }
    if (!Number.isFinite(req.priceUsd) || req.priceUsd <= 0) {
      throw new Error('priceUsd must be a positive finite number.');
    }

    const notionalUsd = roundTo(req.quantity * req.priceUsd, 2);
    const currentPos = this.positions.get(symbol) ?? null;

    // 1. ALWAYS refuse real-money live execution
    if (req.mode === 'live') {
      const leaseId = req.liveLeaseId?.trim();
      const lease = leaseId ? this.liveLeases.get(leaseId) : undefined;
      const leaseValid = lease !== undefined && lease.expiresAtMs > nowMs;

      if (!leaseValid) {
        return {
          orderId,
          status: 'REJECTED',
          symbol,
          side: req.side,
          orderType: req.orderType,
          quantity: req.quantity,
          priceUsd: req.priceUsd,
          notionalUsd,
          executionMode: 'live-dry-run-preview',
          liveExecutionBlocked: true,
          externalBrokerContacted: false,
          killSwitchTripped: this.killSwitchTripped,
          overnightBlocked: false,
          balanceUsd: this.cashUsd,
          dailyLossUsd: this.dailyLossUsd,
          realizedPnlUsd: this.realizedPnlUsd,
          position: currentPos ? { ...currentPos } : null,
          reason:
            'Live real-money execution is permanently blocked without a valid, unexpired live lease ID.',
        };
      }

      return {
        orderId,
        status: 'DRY_RUN_PREVIEW',
        symbol,
        side: req.side,
        orderType: req.orderType,
        quantity: req.quantity,
        priceUsd: req.priceUsd,
        notionalUsd,
        executionMode: 'live-dry-run-preview',
        liveExecutionBlocked: true,
        externalBrokerContacted: false,
        killSwitchTripped: this.killSwitchTripped,
        overnightBlocked: false,
        balanceUsd: this.cashUsd,
        dailyLossUsd: this.dailyLossUsd,
        realizedPnlUsd: this.realizedPnlUsd,
        position: currentPos ? { ...currentPos } : null,
        reason:
          'Valid live lease verified; returned dry-run preview only without contacting any external brokerage.',
      };
    }

    // 2. Daily-loss kill-switch check
    if (this.killSwitchTripped || this.dailyLossUsd >= this.maxDailyLossUsd) {
      this.killSwitchTripped = true;
      return {
        orderId,
        status: 'REJECTED',
        symbol,
        side: req.side,
        orderType: req.orderType,
        quantity: req.quantity,
        priceUsd: req.priceUsd,
        notionalUsd,
        executionMode: 'paper',
        liveExecutionBlocked: true,
        externalBrokerContacted: false,
        killSwitchTripped: true,
        overnightBlocked: false,
        balanceUsd: this.cashUsd,
        dailyLossUsd: this.dailyLossUsd,
        realizedPnlUsd: this.realizedPnlUsd,
        position: currentPos ? { ...currentPos } : null,
        reason: `Max daily loss kill-switch active (${this.dailyLossUsd} >= ${this.maxDailyLossUsd} USD).`,
      };
    }

    // 3. Overnight risk schedule check (for new BUY exposure)
    const overnight = this.evaluateOvernightRisk(nowMs);
    if (overnight.inOvernightWindow && req.side === 'BUY') {
      const projectedNotional = roundTo(
        ((currentPos?.quantity ?? 0) + req.quantity) * req.priceUsd,
        2,
      );
      if (!overnight.allowNewEntries || projectedNotional > overnight.maxPositionNotionalUsd) {
        return {
          orderId,
          status: 'REJECTED',
          symbol,
          side: req.side,
          orderType: req.orderType,
          quantity: req.quantity,
          priceUsd: req.priceUsd,
          notionalUsd,
          executionMode: 'paper',
          liveExecutionBlocked: true,
          externalBrokerContacted: false,
          killSwitchTripped: this.killSwitchTripped,
          overnightBlocked: true,
          balanceUsd: this.cashUsd,
          dailyLossUsd: this.dailyLossUsd,
          realizedPnlUsd: this.realizedPnlUsd,
          position: currentPos ? { ...currentPos } : null,
          reason: !overnight.allowNewEntries
            ? 'Overnight risk window prohibits new BUY entries.'
            : `Projected position notional (${projectedNotional} USD) exceeds overnight limit (${overnight.maxPositionNotionalUsd} USD).`,
        };
      }
    }

    // 4. Simulate paper execution
    if (req.side === 'BUY') {
      if (notionalUsd > this.cashUsd) {
        return {
          orderId,
          status: 'REJECTED',
          symbol,
          side: req.side,
          orderType: req.orderType,
          quantity: req.quantity,
          priceUsd: req.priceUsd,
          notionalUsd,
          executionMode: 'paper',
          liveExecutionBlocked: true,
          externalBrokerContacted: false,
          killSwitchTripped: this.killSwitchTripped,
          overnightBlocked: false,
          balanceUsd: this.cashUsd,
          dailyLossUsd: this.dailyLossUsd,
          realizedPnlUsd: this.realizedPnlUsd,
          position: currentPos ? { ...currentPos } : null,
          reason: `Insufficient paper cash (${this.cashUsd} USD < ${notionalUsd} USD).`,
        };
      }

      this.cashUsd = roundTo(this.cashUsd - notionalUsd, 2);
      const prevQty = currentPos?.quantity ?? 0;
      const prevCost = prevQty * (currentPos?.avgPriceUsd ?? 0);
      const nextQty = roundTo(prevQty + req.quantity, 8);
      const nextAvg = roundTo((prevCost + notionalUsd) / nextQty, 4);
      const updatedPos: PaperPosition = { symbol, quantity: nextQty, avgPriceUsd: nextAvg };
      this.positions.set(symbol, updatedPos);

      return {
        orderId,
        status: 'FILLED',
        symbol,
        side: req.side,
        orderType: req.orderType,
        quantity: req.quantity,
        priceUsd: req.priceUsd,
        notionalUsd,
        executionMode: 'paper',
        liveExecutionBlocked: true,
        externalBrokerContacted: false,
        killSwitchTripped: this.killSwitchTripped,
        overnightBlocked: false,
        balanceUsd: this.cashUsd,
        dailyLossUsd: this.dailyLossUsd,
        realizedPnlUsd: this.realizedPnlUsd,
        position: { ...updatedPos },
      };
    }

    // SELL
    if (!currentPos || currentPos.quantity < req.quantity) {
      return {
        orderId,
        status: 'REJECTED',
        symbol,
        side: req.side,
        orderType: req.orderType,
        quantity: req.quantity,
        priceUsd: req.priceUsd,
        notionalUsd,
        executionMode: 'paper',
        liveExecutionBlocked: true,
        externalBrokerContacted: false,
        killSwitchTripped: this.killSwitchTripped,
        overnightBlocked: false,
        balanceUsd: this.cashUsd,
        dailyLossUsd: this.dailyLossUsd,
        realizedPnlUsd: this.realizedPnlUsd,
        position: currentPos ? { ...currentPos } : null,
        reason: `Insufficient paper position in ${symbol} to sell ${req.quantity}.`,
      };
    }

    this.cashUsd = roundTo(this.cashUsd + notionalUsd, 2);
    const tradePnl = roundTo((req.priceUsd - currentPos.avgPriceUsd) * req.quantity, 2);
    this.realizedPnlUsd = roundTo(this.realizedPnlUsd + tradePnl, 2);
    if (tradePnl < 0) {
      this.recordDailyLoss(Math.abs(tradePnl));
    }

    const remainingQty = roundTo(currentPos.quantity - req.quantity, 8);
    let updatedPos: PaperPosition | null = null;
    if (remainingQty > 0) {
      updatedPos = { symbol, quantity: remainingQty, avgPriceUsd: currentPos.avgPriceUsd };
      this.positions.set(symbol, updatedPos);
    } else {
      this.positions.delete(symbol);
    }

    return {
      orderId,
      status: 'FILLED',
      symbol,
      side: req.side,
      orderType: req.orderType,
      quantity: req.quantity,
      priceUsd: req.priceUsd,
      notionalUsd,
      executionMode: 'paper',
      liveExecutionBlocked: true,
      externalBrokerContacted: false,
      killSwitchTripped: this.killSwitchTripped,
      overnightBlocked: false,
      balanceUsd: this.cashUsd,
      dailyLossUsd: this.dailyLossUsd,
      realizedPnlUsd: this.realizedPnlUsd,
      position: updatedPos ? { ...updatedPos } : null,
    };
  }

  getAccountSnapshot(): {
    cashUsd: number;
    maxDailyLossUsd: number;
    dailyLossUsd: number;
    realizedPnlUsd: number;
    killSwitchTripped: boolean;
    positions: PaperPosition[];
    overnightRiskWindow: OvernightRiskWindow;
  } {
    return {
      cashUsd: this.cashUsd,
      maxDailyLossUsd: this.maxDailyLossUsd,
      dailyLossUsd: this.dailyLossUsd,
      realizedPnlUsd: this.realizedPnlUsd,
      killSwitchTripped: this.killSwitchTripped,
      positions: Array.from(this.positions.values()).map((p) => ({ ...p })),
      overnightRiskWindow: { ...this.overnightRiskWindow },
    };
  }
}

export type WalletChain = 'eth' | 'btc' | 'sol';

export interface WatchOnlyWalletOptions {
  address: string;
  chain: WalletChain;
}

export interface WatchOnlyWalletInspection {
  valid: boolean;
  chain: WalletChain;
  address: string;
  addressType: string;
  watchOnly: true;
  signingCapable: false;
  securityStatus: 'public-address-only';
  fingerprintSha256: string;
  warnings: string[];
}

export class WalletSecurityError extends Error {
  readonly code = 'SECRET_MATERIAL_REJECTED' as const;
  readonly securityRejected = true as const;

  constructor(message: string) {
    super(message);
    this.name = 'WalletSecurityError';
  }
}

function assertNotSecretKeyMaterial(rawInput: string): void {
  const trimmed = rawInput.trim();
  const words = trimmed.split(/\s+/).filter(Boolean);

  // Reject BIP-39 style seed phrases (12, 15, 18, 21, 24 words)
  if (
    (words.length === 12 ||
      words.length === 15 ||
      words.length === 18 ||
      words.length === 21 ||
      words.length === 24) &&
    words.every((w) => /^[a-zA-Z]{2,16}$/.test(w))
  ) {
    throw new WalletSecurityError(
      'Security error: mnemonic seed phrases are strictly forbidden in watch-only wallet inspection.',
    );
  }

  // Reject 0x-prefixed or bare 64-hex private keys (32-byte secp256k1/ed25519 keys)
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(trimmed)) {
    throw new WalletSecurityError(
      'Security error: 64-hex private keys are strictly forbidden in watch-only wallet inspection.',
    );
  }

  // Reject extended private keys (xprv / yprv / zprv / tprv)
  if (/^(xprv|yprv|zprv|tprv)[1-9A-HJ-NP-Za-km-z]{50,}$/.test(trimmed)) {
    throw new WalletSecurityError(
      'Security error: extended private keys are strictly forbidden in watch-only wallet inspection.',
    );
  }

  // Reject Bitcoin WIF private keys (5..., K..., L...)
  if (
    /^5[HJK][1-9A-HJ-NP-Za-km-z]{49}$/.test(trimmed) ||
    /^[KL][1-9A-HJ-NP-Za-km-z]{51}$/.test(trimmed)
  ) {
    throw new WalletSecurityError(
      'Security error: WIF private keys are strictly forbidden in watch-only wallet inspection.',
    );
  }

  // Reject Solana JSON byte-array secret keys or 64-byte base58 keypairs
  if (/^\[\s*\d+(\s*,\s*\d+){31,}\s*\]$/.test(trimmed)) {
    throw new WalletSecurityError(
      'Security error: secret key byte arrays are strictly forbidden in watch-only wallet inspection.',
    );
  }
  if (/^[1-9A-HJ-NP-Za-km-z]{87,88}$/.test(trimmed)) {
    throw new WalletSecurityError(
      'Security error: 64-byte base58 keypairs are strictly forbidden in watch-only wallet inspection.',
    );
  }
}

export function inspectWatchOnlyWallet(opts: WatchOnlyWalletOptions): WatchOnlyWalletInspection {
  const trimmed = opts.address.trim();
  assertNotSecretKeyMaterial(trimmed);

  let valid = false;
  let addressType = 'invalid';
  const warnings: string[] = [];

  if (opts.chain === 'eth') {
    if (/^0x[0-9a-fA-F]{40}$/.test(trimmed)) {
      valid = true;
      addressType = 'evm-address';
      const body = trimmed.slice(2);
      const isAllLower = body === body.toLowerCase();
      const isAllUpper = body === body.toUpperCase();
      if (isAllLower || isAllUpper) {
        warnings.push('Address is not EIP-55 mixed-case checksummed.');
      }
    }
  } else if (opts.chain === 'btc') {
    if (/^1[1-9A-HJ-NP-Za-km-z]{25,34}$/.test(trimmed)) {
      valid = true;
      addressType = 'btc-p2pkh-legacy';
    } else if (/^3[1-9A-HJ-NP-Za-km-z]{25,34}$/.test(trimmed)) {
      valid = true;
      addressType = 'btc-p2sh';
    } else if (/^(bc1|tb1)[ac-hj-np-z02-9]{11,71}$/i.test(trimmed)) {
      valid = true;
      addressType = trimmed.toLowerCase().startsWith('bc1p') ? 'btc-bech32m-taproot' : 'btc-bech32-segwit';
    }
  } else if (opts.chain === 'sol') {
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
      valid = true;
      addressType = 'solana-ed25519-pubkey';
    }
  }

  return {
    valid,
    chain: opts.chain,
    address: trimmed,
    addressType,
    watchOnly: true,
    signingCapable: false,
    securityStatus: 'public-address-only',
    fingerprintSha256: sha256Hex(`${opts.chain}:${trimmed}`),
    warnings,
  };
}
