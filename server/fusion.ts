import { fitsMemory, runsOnline, cloudProviderOf } from '../shared/models.js';
import { searchesOnly, tagsOfInstalled } from '../shared/modelTags.js';
import type {
  AppSettings,
  HardwareProfile,
  InstalledModel,
  ModelPerformanceStat,
  Project,
} from '../shared/types.js';
import { isThisComputer } from './connections.js';

export const ROUTER_MODES = [
  'fast',
  'balanced',
  'reasoning',
  'coding',
  'privacy',
  'local-only',
] as const;

export type RouterMode = (typeof ROUTER_MODES)[number];

export interface RouterCandidate {
  model: string;
  provider: string;
  local: boolean;
  score: number;
  reasons: string[];
  avgTokPerSec: number | null;
  passRate: number | null;
  sizeBytes: number;
}

export interface RouterRecommendation {
  mode: RouterMode;
  label: string;
  cloudAllowed: boolean;
  policyNote: string;
  selected: RouterCandidate | null;
  candidates: RouterCandidate[];
  excludedCount: number;
}

const MODE_LABELS: Record<RouterMode, string> = {
  fast: 'Fast',
  balanced: 'Balanced',
  reasoning: 'Deep reasoning',
  coding: 'Coding',
  privacy: 'Privacy-first',
  'local-only': 'Local only',
};

function engineIsLocal(settings: AppSettings): boolean {
  const url = settings.provider === 'local_api' ? settings.localApiUrl : settings.ollamaUrl;
  try {
    return isThisComputer(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function recommendModels(
  mode: RouterMode,
  input: {
    installed: InstalledModel[];
    stats: ModelPerformanceStat[];
    hardware: HardwareProfile;
    settings: AppSettings;
    project?: Project | null;
  },
): RouterRecommendation {
  const localEngine = engineIsLocal(input.settings);
  const privacyLock = Boolean(
    input.settings.blockOutside ||
    input.project?.localOnly ||
    mode === 'local-only' ||
    mode === 'privacy',
  );
  const cloudAllowed = !privacyLock;
  const statMap = new Map(input.stats.map((s) => [s.model, s]));
  const ramBytes = input.hardware.totalRamBytes || 16 * 1024 ** 3;

  let excludedCount = 0;
  const candidates: RouterCandidate[] = [];

  for (const model of input.installed) {
    const tags = tagsOfInstalled(model);
    if (searchesOnly(tags)) {
      excludedCount += 1;
      continue;
    }
    const isCloud = Boolean(model.cloud || model.remote || runsOnline(model.name) || !localEngine);
    if (isCloud && !cloudAllowed) {
      excludedCount += 1;
      continue;
    }
    if (!isCloud && model.sizeBytes > 0 && !fitsMemory(model.sizeBytes, ramBytes)) {
      excludedCount += 1;
      continue;
    }

    const tagIds = new Set(tags.map((t) => t.id));
    const stat = statMap.get(model.name);
    const reasons: string[] = [];
    let score = 50;

    if (!isCloud) {
      score += 12;
      reasons.push('Runs on this computer');
    } else {
      reasons.push(`Uses ${cloudProviderOf(model.name) ?? 'cloud'} (outside network)`);
    }

    if (mode === 'fast') {
      if (model.sizeBytes > 0 && model.sizeBytes <= 6 * 1024 ** 3) {
        score += 20;
        reasons.push('Compact size for quicker replies');
      }
      if (stat?.avgTokPerSec) {
        score += Math.min(20, stat.avgTokPerSec);
        reasons.push(`Measured ${stat.avgTokPerSec} tok/s`);
      }
      if (model.loaded) {
        score += 10;
        reasons.push('Already loaded in memory');
      }
    } else if (mode === 'coding') {
      if (tagIds.has('code')) {
        score += 24;
        reasons.push('Built for programming');
      }
      if (tagIds.has('tools')) {
        score += 14;
        reasons.push('Supports tool calling');
      }
    } else if (mode === 'reasoning') {
      if (tagIds.has('reasoning')) {
        score += 26;
        reasons.push('Reasoning / thinking capability');
      }
      if (model.sizeBytes >= 7 * 1024 ** 3) {
        score += 10;
        reasons.push('Larger model capacity');
      }
    } else if (mode === 'privacy' || mode === 'local-only') {
      score += 25;
      reasons.push('Keeps prompts and context on this device');
      if (tagIds.has('tools')) score += 6;
    } else {
      // balanced
      if (tagIds.has('tools')) {
        score += 12;
        reasons.push('Supports tools');
      }
      if (tagIds.has('vision')) {
        score += 6;
        reasons.push('Supports images');
      }
      if (model.loaded) {
        score += 6;
        reasons.push('Already loaded in memory');
      }
    }

    const totalTests = (stat?.testsPassed ?? 0) + (stat?.testsFailed ?? 0);
    const passRate = totalTests > 0 ? Number(((stat!.testsPassed ?? 0) / totalTests).toFixed(2)) : null;
    if (passRate !== null) {
      score += Math.round((passRate - 0.5) * 20);
      reasons.push(`Observed check pass rate ${Math.round(passRate * 100)}% (${totalTests} runs)`);
    }
    const netVotes = (stat?.upVotes ?? 0) - (stat?.downVotes ?? 0);
    if (netVotes !== 0) {
      score += Math.max(-10, Math.min(10, netVotes * 2));
      reasons.push(`Feedback ${netVotes > 0 ? '+' : ''}${netVotes}`);
    }

    candidates.push({
      model: model.name,
      provider: isCloud ? (cloudProviderOf(model.name) ?? input.settings.provider) : 'local',
      local: !isCloud,
      score,
      reasons,
      avgTokPerSec: stat?.avgTokPerSec || null,
      passRate,
      sizeBytes: model.sizeBytes,
    });
  }

  candidates.sort((a, b) => b.score - a.score || a.model.localeCompare(b.model));

  let policyNote = cloudAllowed
    ? 'Eligible local and configured cloud models are compared.'
    : input.settings.blockOutside
      ? 'Outside connections are blocked in Settings — cloud models excluded.'
      : input.project?.localOnly
        ? 'This project is set to stay on this computer — cloud models excluded.'
        : 'This routing mode keeps prompts on this computer — cloud models excluded.';

  if (!candidates.length && !localEngine && privacyLock) {
    policyNote = 'Active engine address is not local and outside transfer is blocked. Switch to local Ollama.';
  }

  return {
    mode,
    label: MODE_LABELS[mode],
    cloudAllowed,
    policyNote,
    selected: candidates[0] ?? null,
    candidates: candidates.slice(0, 6),
    excludedCount,
  };
}

export type FusionRole = 'research' | 'plan' | 'implement' | 'security-review' | 'verify';

export interface FusionStageInput {
  role: FusionRole;
  model?: string;
}

export interface FusionStageContract {
  role: FusionRole;
  title: string;
  assignedModel: string | null;
  destination: 'local' | 'cloud' | 'unassigned';
  sharedCategories: string[];
  blockedReason: string | null;
  handoffRule: string;
}

export interface FusionPlan {
  goal: string;
  privacyBoundary: 'local-only' | 'cloud-permitted';
  projectId: string | null;
  stages: FusionStageContract[];
  hasBlockedStage: boolean;
  notice: string;
}

const ROLE_META: Record<FusionRole, { title: string; routeMode: RouterMode; handoffRule: string }> = {
  research: {
    title: 'Research & requirements',
    routeMode: 'balanced',
    handoffRule: 'Produces concise sourced requirements before planning.',
  },
  plan: {
    title: 'Architecture & plan',
    routeMode: 'reasoning',
    handoffRule: 'Defines minimal scope, file list, and acceptance checks.',
  },
  implement: {
    title: 'Implementation',
    routeMode: 'coding',
    handoffRule: 'Proposes reviewable diffs only within the approved workspace.',
  },
  'security-review': {
    title: 'Security & privacy review',
    routeMode: 'reasoning',
    handoffRule: 'Inspects diff for secret leaks, injection, SSRF, and scope creep.',
  },
  verify: {
    title: 'Independent verification',
    routeMode: 'fast',
    handoffRule: 'Runs checks on starting commit and candidate; flags edited tests.',
  },
};

/**
 * Builds a reviewable multi-model handoff contract before any model call happens,
 * making exact data categories and privacy boundaries explicit.
 */
export function buildFusionPlan(input: {
  goal: string;
  stages: FusionStageInput[];
  settings: AppSettings;
  project?: Project | null;
  installed: InstalledModel[];
  stats: ModelPerformanceStat[];
  hardware: HardwareProfile;
  includeFiles: boolean;
  includeMemory: boolean;
}): FusionPlan {
  const localEngine = engineIsLocal(input.settings);
  const privacyBoundary: FusionPlan['privacyBoundary'] =
    input.settings.blockOutside || input.project?.localOnly ? 'local-only' : 'cloud-permitted';

  const sharedCategories = [
    'Task goal',
    ...(input.includeFiles ? ['Selected project file paths & excerpts'] : []),
    ...(input.includeMemory && !input.project?.isolated ? ['Approved non-secret preferences'] : []),
  ];

  const stages: FusionStageContract[] = input.stages.map((stage) => {
    const meta = ROLE_META[stage.role];
    const mode = privacyBoundary === 'local-only' ? 'local-only' : meta.routeMode;
    const recommendation = recommendModels(mode, {
      installed: input.installed,
      stats: input.stats,
      hardware: input.hardware,
      settings: input.settings,
      project: input.project,
    });
    const requested = stage.model?.trim();
    const chosen = requested || recommendation.selected?.model || null;
    if (!chosen) {
      return {
        role: stage.role,
        title: meta.title,
        assignedModel: null,
        destination: 'unassigned',
        sharedCategories,
        blockedReason: 'No eligible model is installed for this policy.',
        handoffRule: meta.handoffRule,
      };
    }
    const installedMatch = input.installed.find((m) => m.name === chosen);
    const isCloud = Boolean(installedMatch?.cloud || installedMatch?.remote || runsOnline(chosen) || !localEngine);
    const blocked = isCloud && privacyBoundary === 'local-only';
    return {
      role: stage.role,
      title: meta.title,
      assignedModel: chosen,
      destination: isCloud ? 'cloud' : 'local',
      sharedCategories:
        stage.role === 'security-review' || stage.role === 'verify'
          ? [...sharedCategories, 'Candidate diff & check metadata']
          : sharedCategories,
      blockedReason: blocked
        ? 'Blocked by privacy policy: local-only mode prevents sending context to a cloud model.'
        : null,
      handoffRule: meta.handoffRule,
    };
  });

  return {
    goal: input.goal.trim().slice(0, 500),
    privacyBoundary,
    projectId: input.project?.id ?? null,
    stages,
    hasBlockedStage: stages.some((s) => Boolean(s.blockedReason)),
    notice:
      'Preview only — no model call or outbound request is sent until you start a task or race with explicit approval.',
  };
}
