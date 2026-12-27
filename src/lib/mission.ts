import type { AnalyticsTotals, OutsideConnection, Project, Spending } from '../../shared/types';
import type { EvidenceVerdict } from '../../shared/raceEvidence';
import { request } from './local';

export interface WorkspaceSummary {
  path: string;
  name: string;
  exists: boolean;
  isRepo: boolean;
  branch: string | null;
  dirtyCount: number;
  lastCommit: string | null;
}

export interface ScheduledTaskSummary {
  id: string;
  title: string;
  enabled?: boolean;
  paused?: boolean;
  lastRunAt?: number;
  lastError?: string;
  nextRunAt?: number;
}

export interface EvidenceSummary {
  id: string;
  root: string;
  projectName: string;
  task: string;
  base: string;
  createdAt: number;
  isolation: 'macos-seatbelt' | 'none' | 'unknown';
  kept: number | null;
  entries: Array<{
    model: string;
    state: string;
    verdict: EvidenceVerdict;
    label: string;
    verificationFiles: string[];
    durationMs: number | null;
    fileCount: number;
  }>;
}

export interface MemoryConflict {
  id: string;
  category: 'preference' | 'hardware' | 'project' | 'style';
  first: { id: string; text: string; source: 'auto' | 'manual' };
  second: { id: string; text: string; source: 'auto' | 'manual' };
  reason: string;
}

export interface RouterRecommendation {
  mode: 'fast' | 'balanced' | 'reasoning' | 'coding' | 'privacy' | 'local-only';
  label: string;
  cloudAllowed: boolean;
  policyNote: string;
  selected: {
    model: string;
    provider: string;
    local: boolean;
    score: number;
    reasons: string[];
    avgTokPerSec: number | null;
    passRate: number | null;
    sizeBytes: number;
  } | null;
  candidates: Array<{
    model: string;
    provider: string;
    local: boolean;
    score: number;
    reasons: string[];
  }>;
  excludedCount: number;
}

export interface MissionOverview {
  generatedAt: number;
  workspaces: WorkspaceSummary[];
  projects: Project[];
  activeTurns: number;
  pendingApprovals: number;
  scheduledTasks: ScheduledTaskSummary[];
  activeDownloads: number;
  evidence: EvidenceSummary[];
  privacy: {
    blockOutside: boolean;
    autoLearnMemory: boolean;
    commandSandbox: boolean;
    sandboxAvailable: boolean;
    connectionsTotal: number;
    connectionsBlocked: number;
    connectionsAllowed: number;
    recentConnections: OutsideConnection[];
    mcpTotal: number;
    mcpEnabled: number;
    mcpOnline: number;
    memoryCount: number;
    conflictCount: number;
    conflicts: MemoryConflict[];
  };
  usage: {
    spending: Spending;
    totals30d: AnalyticsTotals;
  };
  hardware: {
    chip: string;
    totalRamBytes: number;
    thermalThrottledPct: number | null;
    engineOnline: boolean;
    provider: string;
  };
  router: RouterRecommendation[];
}

export type FusionRole = 'research' | 'plan' | 'implement' | 'security-review' | 'verify';

export interface FusionPlan {
  goal: string;
  privacyBoundary: 'local-only' | 'cloud-permitted';
  projectId: string | null;
  stages: Array<{
    role: FusionRole;
    title: string;
    assignedModel: string | null;
    destination: 'local' | 'cloud' | 'unassigned';
    sharedCategories: string[];
    blockedReason: string | null;
    handoffRule: string;
  }>;
  hasBlockedStage: boolean;
  notice: string;
}

export const missionApi = {
  overview: () => request<MissionOverview>('/api/mission/overview'),
  fusionPlan: (body: {
    goal: string;
    projectId?: string | null;
    includeFiles: boolean;
    includeMemory: boolean;
    stages: Array<{ role: FusionRole; model?: string }>;
  }) => request<FusionPlan>('/api/mission/fusion-plan', 'POST', body),
  exportMemories: () => request<Record<string, unknown>>('/api/memories/export'),
  clearMemories: () => request<{ ok: boolean }>('/api/memories', 'DELETE', { confirm: true }),
  exportPassport: (raceId: string) =>
    request<{ manifestFormat: string; schemaVersion: number; evidence: unknown; sha256: string }>(
      `/api/races/${encodeURIComponent(raceId)}/passport`,
    ),
};
