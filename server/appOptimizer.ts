import fs from 'node:fs';
import path from 'node:path';
import type {
  AppSettings,
  ContextLimit,
  Effort,
  ModelPerformanceStat,
  WorkloadProfile,
} from '../shared/types.js';

export const OVERSIZED_CHUNK_BYTES = 500 * 1024; // 500 KB

export const FORBIDDEN_SAFE_KEYS: ReadonlySet<keyof AppSettings> = new Set<keyof AppSettings>([
  'blockOutside',
  'allowPaidModels',
  'dailyLimit',
  'monthlyLimit',
  'askBeforeRead',
  'commandSandbox',
]);

const ALLOWED_SAFE_KEYS: ReadonlySet<keyof AppSettings> = new Set<keyof AppSettings>([
  'maxParallelTurns',
  'contextLimit',
  'workloadProfile',
  'effort',
  'fastMode',
  'autoSwitchModels',
  'dailyChecks',
  'autoUpdateFromGithub',
]);

export type BundleAssetKind = 'js' | 'css' | 'font' | 'asset';

export interface BundleChunkInfo {
  file: string;
  sizeBytes: number;
  sizeKb: number;
  kind: BundleAssetKind;
}

export interface BuildBundleAnalysis {
  built: boolean;
  distDir: string;
  totalFiles: number;
  totalBytes: number;
  totalKb: number;
  breakdown: {
    jsBytes: number;
    cssBytes: number;
    fontBytes: number;
    otherBytes: number;
  };
  topChunks: BundleChunkInfo[];
  oversizedChunks: BundleChunkInfo[];
  recommendations: string[];
}

export type OptimizerPillarId = 'models' | 'responses' | 'building' | 'runtime';
export type QuantizationTier = 'Q4_K_M' | 'Q5_K_M' | 'Q8_0';

export interface OptimizerPillar {
  id: OptimizerPillarId;
  title: string;
  score: number;
  status: 'optimal' | 'good' | 'attention';
  summary: string;
  metrics: Record<string, string | number | boolean | null>;
  recommendations: string[];
}

export interface InstalledModelSummary {
  name: string;
  sizeBytes?: number;
  cloud?: string;
}

export interface AppOptimizationInput {
  settings: AppSettings;
  modelStats: ModelPerformanceStat[];
  totalRamBytes: number;
  cpuCores: number;
  distDir: string;
  installedModels?: InstalledModelSummary[];
}

export interface AppOptimizationReport {
  scannedAt: string;
  overallScore: number;
  hardware: {
    totalRamBytes: number;
    totalRamGb: number;
    cpuCores: number;
    recommendedQuantization: QuantizationTier;
    recommendedMaxParallelTurns: number;
    recommendedContextLimit: ContextLimit;
    recommendedWorkloadProfile: WorkloadProfile;
    recommendedEffort: Effort;
  };
  bundle: BuildBundleAnalysis;
  pillars: {
    models: OptimizerPillar;
    responses: OptimizerPillar;
    building: OptimizerPillar;
    runtime: OptimizerPillar;
  };
  safePatch: Partial<AppSettings>;
  safePatchKeys: Array<keyof AppSettings>;
  recommendations: string[];
}

export interface SafeOptimizationResult {
  previousSnapshot: Partial<AppSettings>;
  nextPatch: Partial<AppSettings>;
  appliedKeys: Array<keyof AppSettings>;
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function pillarStatus(score: number): 'optimal' | 'good' | 'attention' {
  if (score >= 85) return 'optimal';
  if (score >= 65) return 'good';
  return 'attention';
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function classifyBundleFile(filePath: string): BundleAssetKind {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') return 'js';
  if (ext === '.css') return 'css';
  if (ext === '.woff' || ext === '.woff2' || ext === '.ttf' || ext === '.otf' || ext === '.eot') return 'font';
  return 'asset';
}

function walkFiles(rootDir: string, currentDir: string, out: BundleChunkInfo[]): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      walkFiles(rootDir, fullPath, out);
    } else if (entry.isFile()) {
      try {
        const stat = fs.statSync(fullPath);
        const rel = path.relative(rootDir, fullPath).split(path.sep).join('/');
        out.push({
          file: rel,
          sizeBytes: stat.size,
          sizeKb: round1(stat.size / 1024),
          kind: classifyBundleFile(fullPath),
        });
      } catch {
        // Skip unreadable files
      }
    }
  }
}

export function analyzeBuildBundle(distDir: string): BuildBundleAnalysis {
  const emptyResult: BuildBundleAnalysis = {
    built: false,
    distDir,
    totalFiles: 0,
    totalBytes: 0,
    totalKb: 0,
    breakdown: {
      jsBytes: 0,
      cssBytes: 0,
      fontBytes: 0,
      otherBytes: 0,
    },
    topChunks: [],
    oversizedChunks: [],
    recommendations: [
      'Run `npm run build` to generate a production bundle in dist/ for real chunk and size measurements.',
    ],
  };

  if (!distDir || !fs.existsSync(distDir)) {
    return emptyResult;
  }

  let rootStat: fs.Stats;
  try {
    rootStat = fs.statSync(distDir);
  } catch {
    return emptyResult;
  }
  if (!rootStat.isDirectory()) {
    return emptyResult;
  }

  const chunks: BundleChunkInfo[] = [];
  walkFiles(distDir, distDir, chunks);

  if (chunks.length === 0) {
    return emptyResult;
  }

  let totalBytes = 0;
  let jsBytes = 0;
  let cssBytes = 0;
  let fontBytes = 0;
  let otherBytes = 0;

  for (const chunk of chunks) {
    totalBytes += chunk.sizeBytes;
    if (chunk.kind === 'js') jsBytes += chunk.sizeBytes;
    else if (chunk.kind === 'css') cssBytes += chunk.sizeBytes;
    else if (chunk.kind === 'font') fontBytes += chunk.sizeBytes;
    else otherBytes += chunk.sizeBytes;
  }

  chunks.sort((a, b) => b.sizeBytes - a.sizeBytes || a.file.localeCompare(b.file));
  const topChunks = chunks.slice(0, 5);
  const oversizedChunks = chunks.filter((c) => c.sizeBytes > OVERSIZED_CHUNK_BYTES);

  const recommendations: string[] = [];
  if (oversizedChunks.length > 0) {
    const names = oversizedChunks
      .slice(0, 3)
      .map((c) => `${c.file} (${c.sizeKb} KB)`)
      .join(', ');
    recommendations.push(
      `${oversizedChunks.length} chunk(s) exceed 500 KB (${names}). Split heavy views with React.lazy() or Vite manualChunks.`,
    );
  }
  if (jsBytes > 2 * 1024 * 1024) {
    recommendations.push(
      `Total JS payload is ${round1(jsBytes / (1024 * 1024))} MB. Defer secondary panels to reduce initial parse and startup time.`,
    );
  }
  if (cssBytes > 250 * 1024) {
    recommendations.push(
      `Total CSS payload is ${round1(cssBytes / 1024)} KB. Audit unused rules or split route-specific stylesheets.`,
    );
  }
  if (recommendations.length === 0) {
    recommendations.push('All measured dist/ chunks are under 500 KB with a lean JS/CSS footprint.');
  }

  return {
    built: true,
    distDir,
    totalFiles: chunks.length,
    totalBytes,
    totalKb: round1(totalBytes / 1024),
    breakdown: {
      jsBytes,
      cssBytes,
      fontBytes,
      otherBytes,
    },
    topChunks,
    oversizedChunks,
    recommendations,
  };
}

export function sanitizeSafePatch(patch: Partial<AppSettings>): Partial<AppSettings> {
  const safe: Partial<AppSettings> = {};
  for (const [rawKey, value] of Object.entries(patch)) {
    const key = rawKey as keyof AppSettings;
    if (value === undefined) continue;
    if (FORBIDDEN_SAFE_KEYS.has(key)) continue;
    if (!ALLOWED_SAFE_KEYS.has(key)) continue;
    (safe as Record<string, unknown>)[key] = value;
  }
  return safe;
}

function deriveHardwareProfile(totalRamBytes: number, cpuCores: number) {
  const safeRamBytes = Math.max(0, Number.isFinite(totalRamBytes) ? totalRamBytes : 0);
  const safeCores = Math.max(1, Math.floor(Number.isFinite(cpuCores) ? cpuCores : 1));
  const totalRamGb = round1(safeRamBytes / (1024 ** 3));

  let recommendedQuantization: QuantizationTier = 'Q4_K_M';
  if (totalRamGb >= 32) recommendedQuantization = 'Q8_0';
  else if (totalRamGb >= 16) recommendedQuantization = 'Q5_K_M';

  let recommendedMaxParallelTurns = 1;
  if (totalRamGb >= 48 && safeCores >= 12) recommendedMaxParallelTurns = 4;
  else if (totalRamGb >= 32 && safeCores >= 8) recommendedMaxParallelTurns = 3;
  else if (totalRamGb >= 16 && safeCores >= 6) recommendedMaxParallelTurns = 2;

  let recommendedContextLimit: ContextLimit = 8192;
  if (totalRamGb >= 64) recommendedContextLimit = 65536;
  else if (totalRamGb >= 32) recommendedContextLimit = 32768;
  else if (totalRamGb >= 16) recommendedContextLimit = 16384;

  let recommendedWorkloadProfile: WorkloadProfile = 'quiet';
  if (totalRamGb >= 32) recommendedWorkloadProfile = 'focused';
  else if (totalRamGb >= 16) recommendedWorkloadProfile = 'balanced';

  let recommendedEffort: Effort = 'low';
  if (totalRamGb >= 32) recommendedEffort = 'high';
  else if (totalRamGb >= 16) recommendedEffort = 'medium';

  return {
    totalRamBytes: safeRamBytes,
    totalRamGb,
    cpuCores: safeCores,
    recommendedQuantization,
    recommendedMaxParallelTurns,
    recommendedContextLimit,
    recommendedWorkloadProfile,
    recommendedEffort,
  };
}

export function analyzeAppOptimization(opts: AppOptimizationInput): AppOptimizationReport {
  const { settings, modelStats, distDir } = opts;
  const installedModels = Array.isArray(opts.installedModels) ? opts.installedModels : [];
  const hardware = deriveHardwareProfile(opts.totalRamBytes, opts.cpuCores);
  const rawSafePatch: Partial<AppSettings> = {};

  // 1) Models Pillar
  const localModels = installedModels.filter((m) => !m.cloud);
  const cloudModels = installedModels.filter((m) => Boolean(m.cloud));
  const ramBudgetBytes = hardware.totalRamBytes * 0.6;
  const sizedLocal = localModels.filter((m) => typeof m.sizeBytes === 'number' && m.sizeBytes > 0);
  const largestLocalBytes = sizedLocal.reduce((max, m) => Math.max(max, m.sizeBytes ?? 0), 0);
  const oversizedLocal = sizedLocal.filter((m) => (m.sizeBytes ?? 0) > ramBudgetBytes);

  let modelsScore = 100;
  const modelRecs: string[] = [];

  if (oversizedLocal.length > 0) {
    modelsScore -= Math.min(35, oversizedLocal.length * 15);
    const names = oversizedLocal.slice(0, 3).map((m) => m.name).join(', ');
    modelRecs.push(
      `${oversizedLocal.length} local model(s) exceed 60% of system RAM (${names}). Prefer ${hardware.recommendedQuantization} quantizations to avoid swap thrashing.`,
    );
  }
  if (settings.maxParallelTurns > hardware.recommendedMaxParallelTurns) {
    modelsScore -= 20;
    modelRecs.push(
      `maxParallelTurns is ${settings.maxParallelTurns}, above the ${hardware.recommendedMaxParallelTurns}-turn sweet spot for ${hardware.totalRamGb} GB RAM / ${hardware.cpuCores} cores.`,
    );
    rawSafePatch.maxParallelTurns = hardware.recommendedMaxParallelTurns;
  } else if (
    hardware.totalRamGb >= 32 &&
    hardware.cpuCores >= 8 &&
    settings.maxParallelTurns < hardware.recommendedMaxParallelTurns
  ) {
    modelsScore -= 10;
    modelRecs.push(
      `System has ${hardware.totalRamGb} GB RAM and ${hardware.cpuCores} cores; raising maxParallelTurns from ${settings.maxParallelTurns} to ${hardware.recommendedMaxParallelTurns} improves throughput.`,
    );
    rawSafePatch.maxParallelTurns = hardware.recommendedMaxParallelTurns;
  }

  if (settings.autoSwitchModels !== true) {
    modelsScore -= 10;
    modelRecs.push('Enable automatic chat↔code model switching so coding tasks route to specialized models.');
    rawSafePatch.autoSwitchModels = true;
  }

  if (installedModels.length === 0) {
    modelRecs.push(
      `No installed local models detected during scan. Recommended quantization for ${hardware.totalRamGb} GB RAM is ${hardware.recommendedQuantization}.`,
    );
  } else if (modelRecs.length === 0) {
    modelRecs.push(
      `Installed models fit within ${hardware.totalRamGb} GB RAM (${hardware.recommendedQuantization} tier) with optimal parallel turns.`,
    );
  }

  const modelsPillar: OptimizerPillar = {
    id: 'models',
    title: 'Models',
    score: clampScore(modelsScore),
    status: pillarStatus(clampScore(modelsScore)),
    summary: `${localModels.length} local · ${cloudModels.length} cloud · ${hardware.recommendedQuantization} target`,
    metrics: {
      localModels: localModels.length,
      cloudModels: cloudModels.length,
      oversizedLocalModels: oversizedLocal.length,
      largestLocalGb: largestLocalBytes > 0 ? round1(largestLocalBytes / (1024 ** 3)) : 0,
      recommendedQuantization: hardware.recommendedQuantization,
      maxParallelTurns: settings.maxParallelTurns,
      recommendedMaxParallelTurns: hardware.recommendedMaxParallelTurns,
      autoSwitchModels: Boolean(settings.autoSwitchModels),
    },
    recommendations: modelRecs,
  };

  // 2) Responses Pillar
  let totalTurns = 0;
  let weightedTokSecSum = 0;
  let weightedTokSecTurns = 0;
  let positiveOutcomes = 0;
  let totalOutcomes = 0;

  for (const stat of modelStats) {
    const turns = Math.max(0, stat.turns || 0);
    totalTurns += turns;
    if (turns > 0 && typeof stat.avgTokPerSec === 'number' && stat.avgTokPerSec > 0) {
      weightedTokSecSum += stat.avgTokPerSec * turns;
      weightedTokSecTurns += turns;
    }
    const pos =
      (stat.upVotes || 0) +
      (stat.editsKept || 0) +
      (stat.testsPassed || 0) +
      (stat.racesWon || 0);
    const neg =
      (stat.downVotes || 0) +
      (stat.editsRejected || 0) +
      (stat.testsFailed || 0) +
      (stat.racesLost || 0);
    positiveOutcomes += pos;
    totalOutcomes += pos + neg;
  }

  const measuredAvgTokPerSec =
    weightedTokSecTurns > 0 ? round1(weightedTokSecSum / weightedTokSecTurns) : null;
  const learnedWinRate =
    totalOutcomes > 0 ? round1((positiveOutcomes / totalOutcomes) * 100) : null;

  let responsesScore = 100;
  const responseRecs: string[] = [];

  if (settings.contextLimit > hardware.recommendedContextLimit) {
    responsesScore -= 25;
    responseRecs.push(
      `Context limit (${settings.contextLimit}) exceeds the recommended ${hardware.recommendedContextLimit} tokens for ${hardware.totalRamGb} GB RAM, increasing KV-cache pressure.`,
    );
    rawSafePatch.contextLimit = hardware.recommendedContextLimit;
  } else if (
    hardware.totalRamGb >= 32 &&
    settings.contextLimit > 0 &&
    settings.contextLimit < 16384
  ) {
    responsesScore -= 10;
    responseRecs.push(
      `Context limit is capped at ${settings.contextLimit} on a ${hardware.totalRamGb} GB host; raising to ${hardware.recommendedContextLimit} preserves longer coding context.`,
    );
    rawSafePatch.contextLimit = hardware.recommendedContextLimit;
  }

  if (hardware.totalRamGb < 16 && settings.workloadProfile === 'focused') {
    responsesScore -= 15;
    responseRecs.push(
      'Workload profile is set to "focused" on <16 GB RAM; switching to "quiet" prevents background memory contention.',
    );
    rawSafePatch.workloadProfile = 'quiet';
  } else if (!settings.workloadProfile || settings.workloadProfile === 'custom') {
    responsesScore -= 5;
    responseRecs.push(
      `Set workload profile to "${hardware.recommendedWorkloadProfile}" to align concurrency and response latency with this machine.`,
    );
    rawSafePatch.workloadProfile = hardware.recommendedWorkloadProfile;
  }

  if (
    hardware.totalRamGb < 16 &&
    (settings.effort === 'high' || settings.effort === 'xhigh' || settings.effort === 'max')
  ) {
    responsesScore -= 15;
    responseRecs.push(
      `Reasoning effort "${settings.effort}" adds latency on ${hardware.totalRamGb} GB RAM; use "low" or "medium" for faster replies.`,
    );
    rawSafePatch.effort = 'low';
  }

  if (settings.fastMode && settings.blockOutside) {
    responsesScore -= 5;
    responseRecs.push('fastMode only applies to cloud models and has no effect while outside connections are blocked.');
    rawSafePatch.fastMode = false;
  }

  if (measuredAvgTokPerSec !== null && measuredAvgTokPerSec < 12) {
    responsesScore -= 15;
    responseRecs.push(
      `Measured throughput is ${measuredAvgTokPerSec} tok/s across ${totalTurns} turns. Consider ${hardware.recommendedQuantization} models or lower reasoning effort.`,
    );
  }

  if (learnedWinRate !== null && learnedWinRate < 50) {
    responsesScore -= 10;
    responseRecs.push(
      `Recorded win/keep rate is ${learnedWinRate}% across ${totalOutcomes} outcomes. Consider switching default model or enabling auto-switch.`,
    );
  }

  if (responseRecs.length === 0) {
    responseRecs.push(
      measuredAvgTokPerSec !== null
        ? `Response pipeline is well-tuned (${measuredAvgTokPerSec} tok/s measured across ${totalTurns} turns).`
        : 'Response settings match system RAM; live tok/s and win-rate telemetry will populate as turns run.',
    );
  }

  const responsesPillar: OptimizerPillar = {
    id: 'responses',
    title: 'Responses',
    score: clampScore(responsesScore),
    status: pillarStatus(clampScore(responsesScore)),
    summary:
      measuredAvgTokPerSec !== null
        ? `${measuredAvgTokPerSec} tok/s · ${learnedWinRate !== null ? `${learnedWinRate}% win rate` : 'no votes yet'}`
        : `No turns recorded · profile ${settings.workloadProfile ?? 'custom'} · effort ${settings.effort}`,
    metrics: {
      measuredAvgTokPerSec,
      recordedTurns: totalTurns,
      learnedWinRatePct: learnedWinRate,
      recordedOutcomes: totalOutcomes,
      contextLimit: settings.contextLimit,
      recommendedContextLimit: hardware.recommendedContextLimit,
      workloadProfile: settings.workloadProfile ?? 'custom',
      effort: settings.effort,
      fastMode: settings.fastMode,
    },
    recommendations: responseRecs,
  };

  // 3) Building & Bundles Pillar
  const bundle = analyzeBuildBundle(distDir);
  let buildingScore = 100;
  if (!bundle.built) {
    buildingScore = 55;
  } else {
    buildingScore -= Math.min(45, bundle.oversizedChunks.length * 15);
    if (bundle.breakdown.jsBytes > 2 * 1024 * 1024) buildingScore -= 10;
    if (bundle.breakdown.cssBytes > 250 * 1024) buildingScore -= 5;
  }

  const buildingPillar: OptimizerPillar = {
    id: 'building',
    title: 'Building & Bundles',
    score: clampScore(buildingScore),
    status: pillarStatus(clampScore(buildingScore)),
    summary: bundle.built
      ? `${bundle.totalKb} KB across ${bundle.totalFiles} files · ${bundle.oversizedChunks.length} >500 KB`
      : 'No production dist/ build detected',
    metrics: {
      built: bundle.built,
      totalFiles: bundle.totalFiles,
      totalKb: bundle.totalKb,
      jsKb: round1(bundle.breakdown.jsBytes / 1024),
      cssKb: round1(bundle.breakdown.cssBytes / 1024),
      fontKb: round1(bundle.breakdown.fontBytes / 1024),
      oversizedChunksCount: bundle.oversizedChunks.length,
    },
    recommendations: bundle.recommendations,
  };

  // 4) Runtime & Storage Pillar
  let runtimeScore = 100;
  const runtimeRecs: string[] = [];

  if (settings.maxParallelTurns > hardware.cpuCores) {
    runtimeScore -= 25;
    runtimeRecs.push(
      `Parallel turns (${settings.maxParallelTurns}) exceed available CPU cores (${hardware.cpuCores}), causing thread contention.`,
    );
    rawSafePatch.maxParallelTurns = hardware.recommendedMaxParallelTurns;
  } else if (hardware.cpuCores <= 4 && settings.maxParallelTurns > 1) {
    runtimeScore -= 15;
    runtimeRecs.push(
      `On ${hardware.cpuCores} CPU cores, keeping maxParallelTurns at 1 avoids UI and inference stalls.`,
    );
    rawSafePatch.maxParallelTurns = 1;
  }

  if (!settings.dailyChecks) {
    runtimeScore -= 10;
    runtimeRecs.push('Enable dailyChecks so background health and drift diagnostics run automatically.');
    rawSafePatch.dailyChecks = true;
  }

  if (settings.autoUpdateFromGithub !== true) {
    runtimeScore -= 10;
    if (!settings.blockOutside) {
      runtimeRecs.push('Enable autoUpdateFromGithub to stay current with verified fixes when online.');
      rawSafePatch.autoUpdateFromGithub = true;
    } else {
      runtimeRecs.push('autoUpdateFromGithub is off while offline mode (blockOutside) is enabled.');
    }
  }

  if (runtimeRecs.length === 0) {
    runtimeRecs.push(
      `CPU concurrency (${settings.maxParallelTurns}/${hardware.cpuCores} cores) and upkeep checks are healthy.`,
    );
  }

  const runtimePillar: OptimizerPillar = {
    id: 'runtime',
    title: 'Runtime & Storage',
    score: clampScore(runtimeScore),
    status: pillarStatus(clampScore(runtimeScore)),
    summary: `${hardware.cpuCores} CPU cores · daily checks ${settings.dailyChecks ? 'on' : 'off'} · GitHub sync ${settings.autoUpdateFromGithub ? 'on' : 'off'}`,
    metrics: {
      cpuCores: hardware.cpuCores,
      totalRamGb: hardware.totalRamGb,
      maxParallelTurns: settings.maxParallelTurns,
      dailyChecks: settings.dailyChecks,
      autoUpdateFromGithub: Boolean(settings.autoUpdateFromGithub),
    },
    recommendations: runtimeRecs,
  };

  // Sanitize and deduplicate no-op changes from safePatch
  const sanitized = sanitizeSafePatch(rawSafePatch);
  const safePatch: Partial<AppSettings> = {};
  const safePatchKeys: Array<keyof AppSettings> = [];
  for (const [rawKey, value] of Object.entries(sanitized)) {
    const key = rawKey as keyof AppSettings;
    if (settings[key] !== value) {
      (safePatch as Record<string, unknown>)[key] = value;
      safePatchKeys.push(key);
    }
  }

  const overallScore = clampScore(
    (modelsPillar.score + responsesPillar.score + buildingPillar.score + runtimePillar.score) / 4,
  );

  const recommendations = [
    ...modelsPillar.recommendations,
    ...responsesPillar.recommendations,
    ...buildingPillar.recommendations,
    ...runtimePillar.recommendations,
  ];

  return {
    scannedAt: new Date().toISOString(),
    overallScore,
    hardware,
    bundle,
    pillars: {
      models: modelsPillar,
      responses: responsesPillar,
      building: buildingPillar,
      runtime: runtimePillar,
    },
    safePatch,
    safePatchKeys,
    recommendations,
  };
}

export function applySafeOptimization(
  current: AppSettings,
  patch: Partial<AppSettings>,
): SafeOptimizationResult {
  const sanitized = sanitizeSafePatch(patch);
  const previousSnapshot: Partial<AppSettings> = {};
  const nextPatch: Partial<AppSettings> = {};
  const appliedKeys: Array<keyof AppSettings> = [];

  for (const [rawKey, value] of Object.entries(sanitized)) {
    const key = rawKey as keyof AppSettings;
    if (current[key] === value) continue;
    (previousSnapshot as Record<string, unknown>)[key] = current[key];
    (nextPatch as Record<string, unknown>)[key] = value;
    appliedKeys.push(key);
  }

  return {
    previousSnapshot,
    nextPatch,
    appliedKeys,
  };
}
