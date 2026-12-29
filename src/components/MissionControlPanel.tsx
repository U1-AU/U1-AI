import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  ExternalLink,
  EyeOff,
  FileCheck2,
  FolderSearch,
  GitBranch,
  HeartHandshake,
  Info,
  Lock,
  OctagonX,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Route,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Skull,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  addCortex,
  approveCollectiveNode,
  deleteCortex,
  engageEmergencyStop,
  getCollectiveGraph,
  getRouterBenchmarks,
  getRouterPolicies,
  getTrustStatus,
  indexWorkspace,
  killCollectiveGraph,
  listCollectiveGraphs,
  listCortex,
  listPassports,
  MissionApiError,
  pauseCollectiveGraph,
  releaseEmergencyStop,
  resumeCollectiveGraph,
  runCrisisCheck,
  runPreflight,
  runRiskCheck,
  searchEvidenceIndex,
  verifyPassportById,
  type CollectiveGraphDetailResponse,
  type CortexConflict,
  type CortexEntry,
  type CortexScope,
  type CortexSource,
  type CortexValue,
  type CrisisRegion,
  type CrisisSupportResult,
  type EvidenceOutcome,
  type EvidencePassport,
  type IndexWorkspaceResponse,
  type ModelBenchmarkSummary,
  type OutboundFlowResult,
  type PassportVerificationResult,
  type RoutingPolicyDefinition,
  type RoutingPolicyName,
  type SearchEvidenceResponse,
  type TaskGraphSummary,
  type TradeMode,
  type TradeRiskDecision,
  type TradeSide,
  type TrustStatusResponse,
} from '../lib/missionApi';
import { MissionSuitesTab } from './MissionSuitesTab';

export interface MissionControlPanelProps {
  onToast?: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

type MissionTabId = 'overview' | 'privacy' | 'evidence' | 'risk' | 'suites';

interface TabDef {
  id: MissionTabId;
  label: string;
  shortLabel: string;
}

const TABS: readonly TabDef[] = [
  { id: 'overview', label: 'Overview & Safety', shortLabel: 'Overview' },
  { id: 'privacy', label: 'Privacy Lens & Cortex', shortLabel: 'Privacy & Cortex' },
  { id: 'evidence', label: 'Evidence Lab', shortLabel: 'Evidence Lab' },
  { id: 'risk', label: 'Simulation Risk Lab', shortLabel: 'Risk Lab' },
  { id: 'suites', label: 'Operations & Suites', shortLabel: 'Suites' },
] as const;

const CRISIS_REGIONS: readonly CrisisRegion[] = ['AU', 'US', 'UK', 'NZ', 'GLOBAL'];
const CORTEX_SOURCES: readonly { value: CortexSource; label: string }[] = [
  { value: 'explicit_user', label: 'Explicit user' },
  { value: 'project_config', label: 'Project config' },
  { value: 'accepted_review', label: 'Accepted review' },
];
const EVIDENCE_OUTCOMES: readonly EvidenceOutcome[] = [
  'not_evaluated',
  'incomplete',
  'failed',
  'timed_out',
  'regression',
  'fail_to_pass',
  'pass_to_pass',
  'baseline_unknown',
  'review_required',
];

const STATIC_RISK_DISCLAIMER =
  'Simulation and deterministic risk checks are safety guardrails only. They do not guarantee execution quality or profitability, do not predict market outcomes, and are not personalised financial advice.';

const SCOPED_CSS = `
.mc-root {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  margin: 0 auto;
  padding: 18px 20px 44px;
  color: var(--text);
  font-size: 13.5px;
  line-height: 1.5;
  box-sizing: border-box;
}
.mc-root > * {
  flex-shrink: 0;
}
.mc-root *, .mc-root *::before, .mc-root *::after {
  box-sizing: border-box;
}
.mc-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.mc-title-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.mc-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--text);
}
.mc-subtitle {
  margin: 0;
  font-size: 13px;
  color: var(--text-2);
}
.mc-status-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--line-strong);
  background: var(--panel);
  color: var(--text-2);
  font-size: 12.5px;
  min-height: 36px;
}
.mc-status-banner[data-tone='good'] {
  border-color: color-mix(in srgb, var(--good) 45%, var(--line));
  background: var(--good-bg);
  color: var(--good);
}
.mc-status-banner[data-tone='bad'] {
  border-color: color-mix(in srgb, var(--bad) 45%, var(--line));
  background: var(--bad-bg);
  color: var(--bad);
}
.mc-status-banner[data-tone='warn'] {
  border-color: color-mix(in srgb, var(--warn) 50%, var(--line));
  background: color-mix(in srgb, var(--warn) 12%, transparent);
  color: var(--warn);
}
.mc-tablist {
  display: flex;
  flex: none;
  min-height: 44px;
  gap: 4px;
  overflow-x: auto;
  overflow-y: hidden;
  border-bottom: 1px solid var(--line-strong);
  scroll-snap-type: inline proximity;
  scrollbar-width: none;
}
.mc-tablist::-webkit-scrollbar {
  display: none;
}
.mc-tab {
  position: relative;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 40px;
  padding: 8px 14px;
  border: 0;
  border-radius: 8px 8px 0 0;
  background: transparent;
  color: var(--text-2);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  scroll-snap-align: start;
  cursor: pointer;
  transition: color 0.16s var(--ease), background 0.16s var(--ease);
}
.mc-tab:hover {
  color: var(--text);
  background: var(--hover);
}
.mc-tab[aria-selected='true'] {
  color: var(--accent-a);
}
.mc-tab[aria-selected='true']::after {
  content: '';
  position: absolute;
  inset: auto 8px 0;
  border-block-end: 2px solid var(--accent-a);
}
.mc-tab:focus-visible,
.mc-root button:focus-visible,
.mc-root input:focus-visible,
.mc-root select:focus-visible,
.mc-root textarea:focus-visible,
.mc-root a:focus-visible {
  outline: 2px solid var(--accent-a);
  outline-offset: 2px;
}
.mc-panel-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.mc-grid-2 {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
  gap: 16px;
  align-items: start;
}
.mc-grid-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
  gap: 10px;
}
.mc-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border-radius: 14px;
  border: 1px solid var(--line-strong);
  background: var(--panel-raised);
  min-width: 0;
}
.mc-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.mc-card-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text);
}
.mc-card-desc {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-2);
}
.mc-stat {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--well);
  min-width: 0;
}
.mc-stat-label {
  font-size: 11.5px;
  color: var(--text-3);
}
.mc-stat-value {
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.mc-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--line-strong);
  background: var(--raised);
  color: var(--text-2);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.5;
  white-space: nowrap;
}
.mc-badge[data-tone='good'] {
  border-color: color-mix(in srgb, var(--good) 45%, var(--line));
  background: var(--good-bg);
  color: var(--good);
}
.mc-badge[data-tone='bad'] {
  border-color: color-mix(in srgb, var(--bad) 45%, var(--line));
  background: var(--bad-bg);
  color: var(--bad);
}
.mc-badge[data-tone='warn'] {
  border-color: color-mix(in srgb, var(--warn) 50%, var(--line));
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.mc-badge[data-tone='accent'] {
  border-color: color-mix(in srgb, var(--accent-a) 45%, var(--line));
  background: var(--accent-soft);
  color: var(--accent-a);
}
.mc-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 32px;
  padding: 5px 12px;
  border-radius: 8px;
  border: 1px solid var(--line-strong);
  background: var(--raised);
  color: var(--text);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s var(--ease), border-color 0.15s var(--ease), opacity 0.15s var(--ease);
}
.mc-btn:hover:not(:disabled) {
  background: var(--raised-hover);
}
.mc-btn:disabled {
  opacity: 0.52;
  cursor: not-allowed;
}
.mc-btn-primary {
  background: var(--action);
  color: var(--on-action);
  border-color: transparent;
}
.mc-btn-primary:hover:not(:disabled) {
  background: var(--action-hover);
}
.mc-btn-danger {
  background: var(--bad-bg);
  color: var(--bad);
  border-color: color-mix(in srgb, var(--bad) 50%, var(--line));
}
.mc-btn-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--bad) 22%, var(--bad-bg));
}
.mc-btn-good {
  background: var(--good-bg);
  color: var(--good);
  border-color: color-mix(in srgb, var(--good) 45%, var(--line));
}
.mc-btn-good:hover:not(:disabled) {
  background: color-mix(in srgb, var(--good) 20%, var(--good-bg));
}
.mc-btn-sm {
  min-height: 28px;
  padding: 3px 9px;
  font-size: 12px;
}
.mc-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.mc-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 10px;
}
.mc-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 160px;
  min-width: 0;
}
.mc-field-sm {
  flex: 1 1 120px;
}
.mc-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
}
.mc-hint {
  font-size: 11.5px;
  color: var(--text-3);
}
.mc-input,
.mc-select,
.mc-textarea {
  width: 100%;
  min-height: 34px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--line-strong);
  background: var(--well);
  color: var(--text);
  font-family: inherit;
  font-size: 13px;
}
.mc-textarea {
  min-height: 82px;
  resize: vertical;
  font-family: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Monaco, Consolas, monospace;
  font-size: 12.2px;
  line-height: 1.5;
}
.mc-checkbox-row {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  align-items: center;
}
.mc-check {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 28px;
  font-size: 12.5px;
  color: var(--text-2);
  cursor: pointer;
}
.mc-check input[type='checkbox'] {
  width: 16px;
  height: 16px;
  accent-color: var(--accent-b);
  cursor: pointer;
}
.mc-callout {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 11px 13px;
  border-radius: 10px;
  border: 1px solid var(--line-strong);
  background: var(--well);
  font-size: 12.5px;
  color: var(--text-2);
  overflow-wrap: anywhere;
}
.mc-callout[data-tone='bad'] {
  border-color: color-mix(in srgb, var(--bad) 50%, var(--line));
  background: var(--bad-bg);
  color: var(--bad);
}
.mc-callout[data-tone='warn'] {
  border-color: color-mix(in srgb, var(--warn) 50%, var(--line));
  background: color-mix(in srgb, var(--warn) 12%, transparent);
  color: var(--warn);
}
.mc-callout[data-tone='good'] {
  border-color: color-mix(in srgb, var(--good) 45%, var(--line));
  background: var(--good-bg);
  color: var(--good);
}
.mc-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 22px 14px;
  border-radius: 10px;
  border: 1px dashed var(--line-strong);
  background: var(--well);
  color: var(--text-2);
  text-align: center;
  font-size: 12.5px;
}
.mc-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.mc-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--panel);
  min-width: 0;
  overflow-wrap: anywhere;
}
.mc-item-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.mc-item-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  min-width: 0;
}
.mc-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.mc-code {
  margin: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--well);
  color: var(--text);
  font-family: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 240px;
}
.mc-mono {
  font-family: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
}
.mc-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--well);
}
.mc-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.2px;
  min-width: 560px;
}
.mc-table caption {
  padding: 8px 12px;
  text-align: left;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  border-bottom: 1px solid var(--line);
}
.mc-table th,
.mc-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--line);
  text-align: left;
  vertical-align: top;
  font-variant-numeric: tabular-nums;
}
.mc-table th {
  color: var(--text-2);
  font-weight: 600;
  background: var(--panel);
  white-space: nowrap;
}
.mc-table tr:last-child td {
  border-bottom: 0;
}
.mc-policy-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr));
  gap: 10px;
}
.mc-weight-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.mc-divider {
  border: 0;
  border-top: 1px solid var(--line);
  margin: 2px 0;
}
.mc-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--accent-a);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.mc-sublist {
  margin: 4px 0 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.mc-spin {
  animation: mcSpin 0.9s linear infinite;
}
@keyframes mcSpin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .mc-tab,
  .mc-btn {
    transition: none !important;
  }
  .mc-spin {
    animation: none !important;
  }
}
@media (max-width: 640px) {
  .mc-root {
    padding: 12px 12px 28px;
  }
  .mc-card {
    padding: 13px;
  }
}
`;

function formatErr(err: unknown): string {
  if (err instanceof MissionApiError) {
    return `${err.message} (HTTP ${err.status})`;
  }
  return err instanceof Error ? err.message : String(err);
}

function formatTime(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString();
}

function formatUsd(value: number | null | undefined, maxDecimals = 4): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: maxDecimals })}`;
}

function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(1)}%`;
}

function shortHash(hash: string | null | undefined, len = 12): string {
  if (!hash) return '—';
  return hash.length > len ? `${hash.slice(0, len)}…` : hash;
}

function formatCortexValue(value: CortexValue): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function outcomeTone(outcome: EvidenceOutcome): 'good' | 'bad' | 'warn' | 'neutral' {
  switch (outcome) {
    case 'fail_to_pass':
    case 'pass_to_pass':
      return 'good';
    case 'failed':
    case 'regression':
    case 'timed_out':
      return 'bad';
    case 'review_required':
    case 'incomplete':
    case 'baseline_unknown':
      return 'warn';
    default:
      return 'neutral';
  }
}

function graphStatusTone(status: TaskGraphSummary['status']): 'good' | 'bad' | 'warn' | 'accent' | 'neutral' {
  switch (status) {
    case 'completed':
      return 'good';
    case 'active':
      return 'accent';
    case 'paused':
      return 'warn';
    case 'killed':
    case 'failed':
      return 'bad';
    default:
      return 'neutral';
  }
}

function nodeStatusTone(status: string): 'good' | 'bad' | 'warn' | 'accent' | 'neutral' {
  switch (status) {
    case 'completed':
      return 'good';
    case 'running':
      return 'accent';
    case 'awaiting_approval':
    case 'interrupted':
      return 'warn';
    case 'failed':
    case 'cancelled':
      return 'bad';
    default:
      return 'neutral';
  }
}

function safeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

type BannerState = {
  tone: 'neutral' | 'good' | 'warn' | 'bad';
  message: string;
};

export function MissionControlPanel({ onToast }: MissionControlPanelProps) {
  const uid = useId();
  const [activeTab, setActiveTab] = useState<MissionTabId>('overview');
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [banner, setBanner] = useState<BannerState>({
    tone: 'neutral',
    message: 'Mission Control ready. All data reflects live server state.',
  });

  const notify = useCallback(
    (message: string, kind: 'info' | 'success' | 'error' = 'info') => {
      const tone: BannerState['tone'] =
        kind === 'success' ? 'good' : kind === 'error' ? 'bad' : 'neutral';
      setBanner({ tone, message });
      onToast?.(message, kind);
    },
    [onToast],
  );

  // -------------------------------------------------------------------------
  // Tab 1: Overview & Safety state
  // -------------------------------------------------------------------------
  const [trustStatus, setTrustStatus] = useState<TrustStatusResponse | null>(null);
  const [trustLoading, setTrustLoading] = useState(false);
  const [trustError, setTrustError] = useState<string | null>(null);

  const [stopActor, setStopActor] = useState('human');
  const [stopReason, setStopReason] = useState('');
  const [stopBusy, setStopBusy] = useState(false);
  const [lastIssuedCode, setLastIssuedCode] = useState<string | null>(null);
  const [releaseActor, setReleaseActor] = useState('human');
  const [releaseCode, setReleaseCode] = useState('');
  const [codeCopied, setCodeCopied] = useState(false);

  const [graphs, setGraphs] = useState<TaskGraphSummary[]>([]);
  const [graphDetails, setGraphDetails] = useState<Record<string, CollectiveGraphDetailResponse>>({});
  const [graphDetailErrors, setGraphDetailErrors] = useState<Record<string, string>>({});
  const [graphsLoading, setGraphsLoading] = useState(false);
  const [graphsError, setGraphsError] = useState<string | null>(null);
  const [graphBusyId, setGraphBusyId] = useState<string | null>(null);
  const [expandedGraphs, setExpandedGraphs] = useState<Record<string, boolean>>({});
  const [killDraftId, setKillDraftId] = useState<string | null>(null);
  const [killReason, setKillReason] = useState('Stopped by operator in Mission Control');
  const [approverId, setApproverId] = useState('human-operator');
  const [approverReason, setApproverReason] = useState('Approved in Mission Control');

  const [policies, setPolicies] = useState<RoutingPolicyDefinition[]>([]);
  const [activeDefaultPolicy, setActiveDefaultPolicy] = useState<RoutingPolicyName | null>(null);
  const [benchmarks, setBenchmarks] = useState<ModelBenchmarkSummary[]>([]);
  const [modelsTracked, setModelsTracked] = useState(0);
  const [totalSamples, setTotalSamples] = useState(0);
  const [routerLoading, setRouterLoading] = useState(false);
  const [routerError, setRouterError] = useState<string | null>(null);

  const loadTrustStatus = useCallback(async () => {
    setTrustLoading(true);
    setTrustError(null);
    try {
      const data = await getTrustStatus();
      setTrustStatus(data);
    } catch (err) {
      setTrustError(formatErr(err));
    } finally {
      setTrustLoading(false);
    }
  }, []);

  const loadCollectiveGraphs = useCallback(async () => {
    setGraphsLoading(true);
    setGraphsError(null);
    try {
      const data = await listCollectiveGraphs();
      setGraphs(data.graphs);
      const detailMap: Record<string, CollectiveGraphDetailResponse> = {};
      const errMap: Record<string, string> = {};
      const settled = await Promise.allSettled(
        data.graphs.map(async (g) => {
          const detail = await getCollectiveGraph(g.id);
          return { id: g.id, detail };
        }),
      );
      settled.forEach((result, idx) => {
        const g = data.graphs[idx];
        if (result.status === 'fulfilled') {
          detailMap[result.value.id] = result.value.detail;
        } else if (g) {
          errMap[g.id] = formatErr(result.reason);
        }
      });
      setGraphDetails(detailMap);
      setGraphDetailErrors(errMap);
    } catch (err) {
      setGraphsError(formatErr(err));
    } finally {
      setGraphsLoading(false);
    }
  }, []);

  const loadRouterData = useCallback(async () => {
    setRouterLoading(true);
    setRouterError(null);
    try {
      const [polRes, benchRes] = await Promise.all([getRouterPolicies(), getRouterBenchmarks()]);
      setPolicies(polRes.policies);
      setActiveDefaultPolicy(polRes.activeDefault);
      setBenchmarks(benchRes.benchmarks);
      setModelsTracked(benchRes.modelsTracked);
      setTotalSamples(benchRes.totalSamples);
    } catch (err) {
      setRouterError(formatErr(err));
    } finally {
      setRouterLoading(false);
    }
  }, []);

  const refreshOverview = useCallback(async () => {
    await Promise.all([loadTrustStatus(), loadCollectiveGraphs(), loadRouterData()]);
  }, [loadTrustStatus, loadCollectiveGraphs, loadRouterData]);

  useEffect(() => {
    void refreshOverview();
  }, [refreshOverview]);

  const handleEngageStop = async (event: FormEvent) => {
    event.preventDefault();
    const reason = stopReason.trim();
    const actor = stopActor.trim();
    if (!reason || !actor) {
      notify('Enter both an actor and reason to engage Emergency Stop.', 'error');
      return;
    }
    setStopBusy(true);
    try {
      const result = await engageEmergencyStop(reason, actor);
      setLastIssuedCode(result.confirmationCode);
      setReleaseCode(result.confirmationCode);
      setStopReason('');
      setTrustStatus((prev) => (prev ? { ...prev, emergencyStop: result.status } : prev));
      void loadTrustStatus();
      notify(
        `Emergency Stop engaged. Confirmation code issued (${result.notifiedSubscribers} subscriber(s) notified).`,
        'success',
      );
    } catch (err) {
      notify(`Failed to engage Emergency Stop: ${formatErr(err)}`, 'error');
    } finally {
      setStopBusy(false);
    }
  };

  const handleReleaseStop = async (event: FormEvent) => {
    event.preventDefault();
    const actor = releaseActor.trim();
    const code = releaseCode.trim();
    if (!actor || !code) {
      notify('Enter both actor and confirmation code to release Emergency Stop.', 'error');
      return;
    }
    setStopBusy(true);
    try {
      const result = await releaseEmergencyStop(actor, code);
      setLastIssuedCode(null);
      setReleaseCode('');
      setTrustStatus((prev) => (prev ? { ...prev, emergencyStop: result.status } : prev));
      void loadTrustStatus();
      notify('Emergency Stop released.', 'success');
    } catch (err) {
      notify(`Failed to release Emergency Stop: ${formatErr(err)}`, 'error');
    } finally {
      setStopBusy(false);
    }
  };

  const copyStopCode = async () => {
    if (!lastIssuedCode) return;
    try {
      await navigator.clipboard.writeText(lastIssuedCode);
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 1800);
      notify('Confirmation code copied to clipboard.', 'info');
    } catch {
      notify('Clipboard unavailable. Select and copy the confirmation code manually.', 'error');
    }
  };

  const handleGraphAction = async (
    graphId: string,
    action: 'pause' | 'resume' | 'kill',
    reasonText?: string,
  ) => {
    setGraphBusyId(graphId);
    try {
      if (action === 'pause') {
        await pauseCollectiveGraph(graphId, { actor: 'human', reason: 'Paused from Mission Control' });
        notify(`Task graph "${graphId}" paused.`, 'success');
      } else if (action === 'resume') {
        await resumeCollectiveGraph(graphId, 'human');
        notify(`Task graph "${graphId}" resumed.`, 'success');
      } else {
        const cleanReason = reasonText?.trim() || 'Killed by operator';
        await killCollectiveGraph(graphId, cleanReason, 'human');
        setKillDraftId(null);
        notify(`Task graph "${graphId}" killed.`, 'success');
      }
      await loadCollectiveGraphs();
    } catch (err) {
      notify(`Graph ${action} failed: ${formatErr(err)}`, 'error');
    } finally {
      setGraphBusyId(null);
    }
  };

  const handleApproveNode = async (graphId: string, nodeId: string) => {
    const id = approverId.trim();
    if (!id) {
      notify('Enter a human approver ID before approving a node.', 'error');
      return;
    }
    setGraphBusyId(graphId);
    try {
      await approveCollectiveNode(graphId, nodeId, {
        kind: 'human',
        id,
        ...(approverReason.trim() ? { reason: approverReason.trim() } : {}),
      });
      notify(`Node "${nodeId}" approved by ${id}.`, 'success');
      await loadCollectiveGraphs();
    } catch (err) {
      notify(`Node approval failed: ${formatErr(err)}`, 'error');
    } finally {
      setGraphBusyId(null);
    }
  };

  // -------------------------------------------------------------------------
  // Tab 2: Privacy Lens, Cortex & Crisis Support state
  // -------------------------------------------------------------------------
  const [dlpDestination, setDlpDestination] = useState('https://api.example.com/v1/responses');
  const [dlpModel, setDlpModel] = useState('');
  const [dlpIsLocal, setDlpIsLocal] = useState(false);
  const [dlpProjectLocalOnly, setDlpProjectLocalOnly] = useState(false);
  const [dlpExplicitOverride, setDlpExplicitOverride] = useState(false);
  const [dlpCategories, setDlpCategories] = useState('');
  const [dlpPayload, setDlpPayload] = useState('');
  const [dlpBusy, setDlpBusy] = useState(false);
  const [dlpError, setDlpError] = useState<string | null>(null);
  const [dlpResult, setDlpResult] = useState<OutboundFlowResult | null>(null);

  const [cortexFilterScope, setCortexFilterScope] = useState('');
  const [cortexIncludeGlobal, setCortexIncludeGlobal] = useState(true);
  const [cortexIncludeExpired, setCortexIncludeExpired] = useState(false);
  const [cortexEntries, setCortexEntries] = useState<CortexEntry[]>([]);
  const [cortexConflicts, setCortexConflicts] = useState<CortexConflict[]>([]);
  const [cortexEnabled, setCortexEnabled] = useState<boolean | null>(null);
  const [cortexBypassed, setCortexBypassed] = useState(false);
  const [cortexLoading, setCortexLoading] = useState(false);
  const [cortexLoadedOnce, setCortexLoadedOnce] = useState(false);
  const [cortexError, setCortexError] = useState<string | null>(null);
  const [cortexDeletingId, setCortexDeletingId] = useState<string | null>(null);

  const [cortexAddScope, setCortexAddScope] = useState('global');
  const [cortexAddKey, setCortexAddKey] = useState('');
  const [cortexAddValue, setCortexAddValue] = useState('');
  const [cortexAddFormat, setCortexAddFormat] = useState<'text' | 'json'>('text');
  const [cortexAddSource, setCortexAddSource] = useState<CortexSource>('explicit_user');
  const [cortexAddNote, setCortexAddNote] = useState('');
  const [cortexAddBusy, setCortexAddBusy] = useState(false);

  const [crisisRegion, setCrisisRegion] = useState<CrisisRegion>('AU');
  const [crisisText, setCrisisText] = useState('');
  const [crisisBusy, setCrisisBusy] = useState(false);
  const [crisisError, setCrisisError] = useState<string | null>(null);
  const [crisisResult, setCrisisResult] = useState<CrisisSupportResult | null>(null);

  const knownCortexScopes = useMemo(() => {
    const set = new Set<string>(['global']);
    if (trustStatus?.cortex.byScope) {
      for (const scope of Object.keys(trustStatus.cortex.byScope)) {
        set.add(scope);
      }
    }
    return [...set];
  }, [trustStatus]);

  const loadCortexEntries = useCallback(async () => {
    setCortexLoading(true);
    setCortexError(null);
    const trimmedScope = cortexFilterScope.trim();
    if (trimmedScope && trimmedScope !== 'global' && !/^project:[A-Za-z0-9._-]{1,120}$/.test(trimmedScope)) {
      setCortexLoading(false);
      setCortexError('Filter scope must be empty (all), "global", or "project:<id>".');
      return;
    }
    try {
      const res = await listCortex({
        ...(trimmedScope ? { scope: trimmedScope as CortexScope } : {}),
        ...(trimmedScope.startsWith('project:') ? { includeGlobal: cortexIncludeGlobal } : {}),
        includeExpired: cortexIncludeExpired,
      });
      setCortexEntries(res.entries);
      setCortexConflicts(res.conflicts);
      setCortexEnabled(res.enabled);
      setCortexBypassed(res.temporarySessionBypassed);
      setCortexLoadedOnce(true);
    } catch (err) {
      setCortexError(formatErr(err));
    } finally {
      setCortexLoading(false);
    }
  }, [cortexFilterScope, cortexIncludeGlobal, cortexIncludeExpired]);

  const handleRunPreflight = async (event: FormEvent) => {
    event.preventDefault();
    const destination = dlpDestination.trim();
    if (!destination) {
      setDlpError('Destination is required.');
      return;
    }
    setDlpBusy(true);
    setDlpError(null);
    try {
      const dataCategories = dlpCategories
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const res = await runPreflight({
        destination,
        isLocal: dlpIsLocal,
        ...(dlpModel.trim() ? { model: dlpModel.trim() } : {}),
        ...(dataCategories.length > 0 ? { dataCategories } : {}),
        payloadText: dlpPayload,
        projectLocalOnly: dlpProjectLocalOnly,
        explicitOverride: dlpExplicitOverride,
      });
      setDlpResult(res);
      notify(
        `Preflight decision: ${res.decision} (${res.findings.length} finding(s)).`,
        res.allowed ? 'success' : 'error',
      );
    } catch (err) {
      const msg = formatErr(err);
      setDlpError(msg);
      notify(`Preflight failed: ${msg}`, 'error');
    } finally {
      setDlpBusy(false);
    }
  };

  const handleAddCortex = async (event: FormEvent) => {
    event.preventDefault();
    const scope = cortexAddScope.trim();
    const key = cortexAddKey.trim();
    if (!scope || (scope !== 'global' && !/^project:[A-Za-z0-9._-]{1,120}$/.test(scope))) {
      setCortexError('Scope must be "global" or "project:<id>" (alphanumeric, ".", "_", "-").');
      return;
    }
    if (!key) {
      setCortexError('Memory key is required.');
      return;
    }

    let parsedValue: CortexValue = cortexAddValue;
    if (cortexAddFormat === 'json') {
      try {
        const candidate = JSON.parse(cortexAddValue) as unknown;
        if (candidate === null) {
          setCortexError('JSON value cannot be null.');
          return;
        }
        parsedValue = candidate as CortexValue;
      } catch {
        setCortexError('Value is not valid JSON. Switch format to Text or fix the JSON.');
        return;
      }
    }

    setCortexAddBusy(true);
    setCortexError(null);
    try {
      const res = await addCortex({
        scope: scope as CortexScope,
        key,
        value: parsedValue,
        source: cortexAddSource,
        ...(cortexAddNote.trim() ? { note: cortexAddNote.trim() } : {}),
      });
      if (!res.stored) {
        notify(`Memory entry was not stored (${res.reason ?? 'disabled'}).`, 'info');
      } else {
        setCortexAddKey('');
        setCortexAddValue('');
        setCortexAddNote('');
        notify(`Stored Cortex entry "${key}" in ${scope}.`, 'success');
      }
      await Promise.all([loadCortexEntries(), loadTrustStatus()]);
    } catch (err) {
      const msg = formatErr(err);
      setCortexError(msg);
      notify(`Failed to store Cortex entry: ${msg}`, 'error');
    } finally {
      setCortexAddBusy(false);
    }
  };

  const handleDeleteCortex = async (entry: CortexEntry) => {
    setCortexDeletingId(entry.id);
    setCortexError(null);
    try {
      await deleteCortex(entry.id);
      notify(`Deleted Cortex entry "${entry.key}".`, 'success');
      await Promise.all([loadCortexEntries(), loadTrustStatus()]);
    } catch (err) {
      const msg = formatErr(err);
      setCortexError(msg);
      notify(`Failed to delete Cortex entry: ${msg}`, 'error');
    } finally {
      setCortexDeletingId(null);
    }
  };

  const handleCrisisCheck = async (event: FormEvent) => {
    event.preventDefault();
    setCrisisBusy(true);
    setCrisisError(null);
    try {
      const res = await runCrisisCheck(crisisText, crisisRegion);
      setCrisisResult(res);
      notify(
        res.detected
          ? `Crisis support resources returned for ${res.region} (severity: ${res.severity}).`
          : `No crisis indicators detected (${res.region}).`,
        res.detected ? 'info' : 'success',
      );
    } catch (err) {
      const msg = formatErr(err);
      setCrisisError(msg);
      notify(`Crisis check failed: ${msg}`, 'error');
    } finally {
      setCrisisBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // Tab 3: Evidence Lab state
  // -------------------------------------------------------------------------
  const [evRoot, setEvRoot] = useState('');
  const [evIndexBusy, setEvIndexBusy] = useState(false);
  const [evIndexError, setEvIndexError] = useState<string | null>(null);
  const [evIndexResult, setEvIndexResult] = useState<IndexWorkspaceResponse | null>(null);

  const [evQuery, setEvQuery] = useState('');
  const [evSearchBusy, setEvSearchBusy] = useState(false);
  const [evSearchError, setEvSearchError] = useState<string | null>(null);
  const [evSearchResult, setEvSearchResult] = useState<SearchEvidenceResponse | null>(null);

  const [passports, setPassports] = useState<EvidencePassport[]>([]);
  const [passportOutcomeFilter, setPassportOutcomeFilter] = useState<EvidenceOutcome | ''>('');
  const [passportCommitFilter, setPassportCommitFilter] = useState('');
  const [passportsLoading, setPassportsLoading] = useState(false);
  const [passportsLoadedOnce, setPassportsLoadedOnce] = useState(false);
  const [passportsError, setPassportsError] = useState<string | null>(null);

  const [manualVerifyId, setManualVerifyId] = useState('');
  const [manualVerifySecret, setManualVerifySecret] = useState('');
  const [manualVerifyResult, setManualVerifyResult] = useState<PassportVerificationResult | null>(null);
  const [manualVerifyError, setManualVerifyError] = useState<string | null>(null);
  const [manualVerifyBusy, setManualVerifyBusy] = useState(false);

  const [passportSecrets, setPassportSecrets] = useState<Record<string, string>>({});
  const [passportVerifyResults, setPassportVerifyResults] = useState<
    Record<string, PassportVerificationResult>
  >({});
  const [passportVerifyErrors, setPassportVerifyErrors] = useState<Record<string, string>>({});
  const [verifyingPassportId, setVerifyingPassportId] = useState<string | null>(null);

  const loadPassports = useCallback(async () => {
    setPassportsLoading(true);
    setPassportsError(null);
    try {
      const res = await listPassports({
        limit: 50,
        ...(passportOutcomeFilter ? { outcome: passportOutcomeFilter } : {}),
        ...(passportCommitFilter.trim() ? { baseCommit: passportCommitFilter.trim() } : {}),
      });
      setPassports(res.passports);
      setPassportsLoadedOnce(true);
    } catch (err) {
      setPassportsError(formatErr(err));
    } finally {
      setPassportsLoading(false);
    }
  }, [passportOutcomeFilter, passportCommitFilter]);

  const handleIndexWorkspace = async (event: FormEvent) => {
    event.preventDefault();
    const root = evRoot.trim();
    if (!root) {
      setEvIndexError('Enter a valid workspace root directory path.');
      return;
    }
    setEvIndexBusy(true);
    setEvIndexError(null);
    try {
      const res = await indexWorkspace(root, { topSymbolsLimit: 20 });
      setEvIndexResult(res);
      notify(
        `Indexed ${res.stats.fileCount} files (${res.stats.symbolCount} symbols) in ${res.sync.durationMs} ms.`,
        'success',
      );
    } catch (err) {
      const msg = formatErr(err);
      setEvIndexError(msg);
      notify(`Workspace indexing failed: ${msg}`, 'error');
    } finally {
      setEvIndexBusy(false);
    }
  };

  const handleSearchEvidence = async (event: FormEvent) => {
    event.preventDefault();
    const query = evQuery.trim();
    if (!query) {
      setEvSearchError('Enter a symbol or keyword query.');
      return;
    }
    setEvSearchBusy(true);
    setEvSearchError(null);
    try {
      const res = await searchEvidenceIndex(query, evRoot.trim() || undefined, {
        limit: 20,
        includeContext: true,
        maxChars: 8000,
      });
      setEvSearchResult(res);
      notify(`Found ${res.symbols.length} symbol match(es) for "${query}".`, 'info');
    } catch (err) {
      const msg = formatErr(err);
      setEvSearchError(msg);
      notify(`Evidence search failed: ${msg}`, 'error');
    } finally {
      setEvSearchBusy(false);
    }
  };

  const handleVerifyPassport = async (id: string) => {
    setVerifyingPassportId(id);
    setPassportVerifyErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const secret = passportSecrets[id]?.trim() || undefined;
      const result = await verifyPassportById(id, secret);
      setPassportVerifyResults((prev) => ({ ...prev, [id]: result }));
      notify(
        result.valid ? `Passport "${id}" passed integrity check.` : `Passport "${id}" failed integrity check.`,
        result.valid ? 'success' : 'error',
      );
    } catch (err) {
      const msg = formatErr(err);
      setPassportVerifyErrors((prev) => ({ ...prev, [id]: msg }));
      notify(`Verification failed: ${msg}`, 'error');
    } finally {
      setVerifyingPassportId(null);
    }
  };

  const handleManualVerify = async (event: FormEvent) => {
    event.preventDefault();
    const id = manualVerifyId.trim();
    if (!id) {
      setManualVerifyError('Enter a passport ID to verify.');
      return;
    }
    setManualVerifyBusy(true);
    setManualVerifyError(null);
    try {
      const result = await verifyPassportById(id, manualVerifySecret.trim() || undefined);
      setManualVerifyResult(result);
      notify(
        result.valid ? `Passport "${id}" is valid.` : `Passport "${id}" failed verification.`,
        result.valid ? 'success' : 'error',
      );
    } catch (err) {
      const msg = formatErr(err);
      setManualVerifyError(msg);
      setManualVerifyResult(null);
      notify(`Verification failed: ${msg}`, 'error');
    } finally {
      setManualVerifyBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // Tab 4: Simulation Risk Lab state (strictly defaults to simulation)
  // -------------------------------------------------------------------------
  const [riskSymbol, setRiskSymbol] = useState('AAPL');
  const [riskSide, setRiskSide] = useState<TradeSide>('buy');
  const [riskMode, setRiskMode] = useState<TradeMode>('simulation');
  const [riskNotionalUsd, setRiskNotionalUsd] = useState('2500');
  const [riskStrategyId, setRiskStrategyId] = useState('');
  const [riskRationale, setRiskRationale] = useState('');
  const [riskLiveApproved, setRiskLiveApproved] = useState(false);
  const [riskRulesVerified, setRiskRulesVerified] = useState(false);

  const [riskMaxOrderUsd, setRiskMaxOrderUsd] = useState('10000');
  const [riskMaxPositionPct, setRiskMaxPositionPct] = useState('20');
  const [riskMaxDailyLossPct, setRiskMaxDailyLossPct] = useState('3');
  const [riskMaxDrawdownPct, setRiskMaxDrawdownPct] = useState('10');

  const [riskEquityUsd, setRiskEquityUsd] = useState('50000');
  const [riskCurrentPosUsd, setRiskCurrentPosUsd] = useState('0');
  const [riskDailyLossPct, setRiskDailyLossPct] = useState('0');
  const [riskDrawdownPct, setRiskDrawdownPct] = useState('0');
  const [riskOverrideStop, setRiskOverrideStop] = useState(false);

  const [riskBusy, setRiskBusy] = useState(false);
  const [riskError, setRiskError] = useState<string | null>(null);
  const [riskResult, setRiskResult] = useState<TradeRiskDecision | null>(null);

  const handleRiskCheck = async (event: FormEvent) => {
    event.preventDefault();
    const symbol = riskSymbol.trim().toUpperCase();
    const notionalUsd = Number(riskNotionalUsd);
    const maxOrderUsd = Number(riskMaxOrderUsd);
    const maxPositionPct = Number(riskMaxPositionPct);
    const maxDailyLossPct = Number(riskMaxDailyLossPct);
    const maxDrawdownPct = Number(riskMaxDrawdownPct);
    const equityUsd = Number(riskEquityUsd);
    const currentPositionUsd = Number(riskCurrentPosUsd || '0');
    const dailyLossPct = Number(riskDailyLossPct || '0');
    const drawdownPct = Number(riskDrawdownPct || '0');

    if (!symbol) {
      setRiskError('Trade symbol is required.');
      return;
    }
    const positiveNumbers = [
      notionalUsd,
      maxOrderUsd,
      maxPositionPct,
      maxDailyLossPct,
      maxDrawdownPct,
      equityUsd,
    ];
    if (positiveNumbers.some((n) => !Number.isFinite(n) || n <= 0)) {
      setRiskError('Notional, equity, and all risk limits must be finite positive numbers.');
      return;
    }
    if (maxPositionPct > 100 || maxDailyLossPct > 100 || maxDrawdownPct > 100) {
      setRiskError('Percentage limits must be between 0 and 100.');
      return;
    }
    if (
      !Number.isFinite(currentPositionUsd) ||
      !Number.isFinite(dailyLossPct) ||
      dailyLossPct < 0 ||
      !Number.isFinite(drawdownPct) ||
      drawdownPct < 0
    ) {
      setRiskError('Current position must be finite; daily loss and drawdown percentages cannot be negative.');
      return;
    }

    setRiskBusy(true);
    setRiskError(null);
    try {
      const res = await runRiskCheck({
        proposal: {
          symbol,
          side: riskSide,
          notionalUsd,
          mode: riskMode,
          ...(riskMode === 'live'
            ? {
                liveExplicitlyApproved: riskLiveApproved,
                providerRulesVerified: riskRulesVerified,
              }
            : {}),
          ...(riskStrategyId.trim() ? { strategyId: riskStrategyId.trim() } : {}),
          ...(riskRationale.trim() ? { rationale: riskRationale.trim() } : {}),
        },
        limits: {
          maxOrderUsd,
          maxPositionPct,
          maxDailyLossPct,
          maxDrawdownPct,
        },
        state: {
          equityUsd,
          currentPositionUsd,
          dailyLossPct,
          drawdownPct,
          emergencyStopEngaged: riskOverrideStop,
        },
      });
      setRiskResult(res);
      notify(
        res.allowed
          ? `Risk check passed (${res.executionMode} mode).`
          : `Risk check blocked (${res.violations.length} violation(s)).`,
        res.allowed ? 'success' : 'error',
      );
    } catch (err) {
      const msg = formatErr(err);
      setRiskError(msg);
      notify(`Risk check failed: ${msg}`, 'error');
    } finally {
      setRiskBusy(false);
    }
  };

  // Lazy-load tab-specific read collections once on first activation
  useEffect(() => {
    if (activeTab === 'privacy' && !cortexLoadedOnce && !cortexLoading) {
      void loadCortexEntries();
    }
    if (activeTab === 'evidence' && !passportsLoadedOnce && !passportsLoading) {
      void loadPassports();
    }
  }, [activeTab, cortexLoadedOnce, cortexLoading, loadCortexEntries, passportsLoadedOnce, passportsLoading, loadPassports]);

  // -------------------------------------------------------------------------
  // Tab selection & ARIA arrow-key navigation
  // -------------------------------------------------------------------------
  const selectTabByIndex = (index: number, focus = false) => {
    const nextTab = TABS[index];
    if (!nextTab) return;
    setActiveTab(nextTab.id);
    const btn = tabRefs.current[index];
    if (btn) {
      if (focus) btn.focus();
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + TABS.length) % TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = TABS.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      selectTabByIndex(nextIndex, true);
    }
  };

  const isStopEngaged = trustStatus?.emergencyStop.engaged === true;

  return (
    <section className="mc-root" aria-label="Mission Control">
      <style>{SCOPED_CSS}</style>

      <header className="mc-header">
        <div className="mc-title-group">
          <h2 className="mc-title">
            <ShieldCheck size={19} aria-hidden="true" />
            Mission Control
          </h2>
          <p className="mc-subtitle">
            Live trust controls, durable DAG governance, scoped Cortex memory, evidence verification, and simulation risk gating.
          </p>
        </div>
        <div className="mc-actions">
          {trustStatus && (
            <span className="mc-badge" data-tone={isStopEngaged ? 'bad' : 'good'}>
              {isStopEngaged ? <OctagonX size={13} aria-hidden="true" /> : <CheckCircle2 size={13} aria-hidden="true" />}
              {isStopEngaged ? 'Emergency Stop Engaged' : 'System Standby'}
            </span>
          )}
          <button
            type="button"
            className="mc-btn"
            onClick={() => void refreshOverview()}
            disabled={trustLoading || graphsLoading || routerLoading}
          >
            <RefreshCw
              size={14}
              aria-hidden="true"
              className={trustLoading || graphsLoading || routerLoading ? 'mc-spin' : undefined}
            />
            Refresh
          </button>
        </div>
      </header>

      <div
        className="mc-status-banner"
        role="status"
        aria-live="polite"
        data-tone={banner.tone}
      >
        {banner.tone === 'good' ? (
          <CheckCircle2 size={14} aria-hidden="true" />
        ) : banner.tone === 'bad' ? (
          <AlertTriangle size={14} aria-hidden="true" />
        ) : (
          <Info size={14} aria-hidden="true" />
        )}
        <span>{banner.message}</span>
      </div>

      <div role="tablist" aria-label="Mission Control sections" className="mc-tablist">
        {TABS.map((tab, index) => {
          const selected = activeTab === tab.id;
          const tabId = `${uid}-tab-${tab.id}`;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              className="mc-tab"
              onClick={() => selectTabByIndex(index, false)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
            >
              {tab.id === 'overview' && <Activity size={14} aria-hidden="true" />}
              {tab.id === 'privacy' && <Lock size={14} aria-hidden="true" />}
              {tab.id === 'evidence' && <FileCheck2 size={14} aria-hidden="true" />}
              {tab.id === 'risk' && <Scale size={14} aria-hidden="true" />}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* TAB 1: OVERVIEW & SAFETY                                          */}
      {/* ================================================================= */}
      <div
        role="tabpanel"
        aria-labelledby={`${uid}-tab-overview`}
        hidden={activeTab !== 'overview'}
      >
        <div className="mc-panel-body">
          {/* Trust Status & Emergency Stop */}
          <div className="mc-grid-2">
            <article className="mc-card">
              <div className="mc-card-head">
                <h3 className="mc-card-title">
                  <ShieldCheck size={16} aria-hidden="true" />
                  Trust Center Status
                </h3>
                <button
                  type="button"
                  className="mc-btn mc-btn-sm"
                  onClick={() => void loadTrustStatus()}
                  disabled={trustLoading}
                >
                  <RefreshCw size={12} aria-hidden="true" className={trustLoading ? 'mc-spin' : undefined} />
                  Reload
                </button>
              </div>

              {trustError && (
                <div className="mc-callout" data-tone="bad" role="alert">
                  <strong>Could not load trust status.</strong>
                  <span>{trustError}</span>
                </div>
              )}

              {trustLoading && !trustStatus && (
                <div className="mc-empty">Loading live trust status…</div>
              )}

              {trustStatus && (
                <>
                  <div className="mc-grid-stats">
                    <div className="mc-stat">
                      <span className="mc-stat-label">Emergency Stop</span>
                      <span className="mc-stat-value">
                        {trustStatus.emergencyStop.engaged ? 'Engaged' : 'Standby'}
                      </span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">DLP Preflight</span>
                      <span className="mc-stat-value">
                        {trustStatus.privacyLens.dlpEnabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Risk Gate Default</span>
                      <span className="mc-stat-value">{trustStatus.financialRiskGate.defaultMode}</span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Cortex Active</span>
                      <span className="mc-stat-value">
                        {trustStatus.cortex.enabled ? trustStatus.cortex.activeEntries : 'Opted out'}
                      </span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Cortex Conflicts</span>
                      <span className="mc-stat-value">{trustStatus.cortex.conflictCount}</span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Halt Subscribers</span>
                      <span className="mc-stat-value">{trustStatus.emergencyStop.subscriberCount}</span>
                    </div>
                  </div>

                  <div className="mc-actions">
                    <span className="mc-badge" data-tone={trustStatus.privacyLens.blocksLocalToCloudViolations ? 'good' : 'warn'}>
                      Local→Cloud Block: {trustStatus.privacyLens.blocksLocalToCloudViolations ? 'On' : 'Off'}
                    </span>
                    <span className="mc-badge" data-tone={trustStatus.financialRiskGate.requiresExplicitLiveApproval ? 'good' : 'warn'}>
                      Live Approval Gate: {trustStatus.financialRiskGate.requiresExplicitLiveApproval ? 'Required' : 'Off'}
                    </span>
                    <span className="mc-badge" data-tone="accent">
                      Crisis Regions: {trustStatus.humanSafety.supportedRegions.join(', ')}
                    </span>
                  </div>

                  {Object.keys(trustStatus.cortex.byScope).length > 0 && (
                    <div className="mc-hint">
                      Cortex scopes:{' '}
                      {Object.entries(trustStatus.cortex.byScope)
                        .map(([scope, count]) => `${scope} (${count})`)
                        .join(', ')}
                    </div>
                  )}
                </>
              )}
            </article>

            {/* Emergency Stop Controller */}
            <article className="mc-card">
              <div className="mc-card-head">
                <h3 className="mc-card-title">
                  {isStopEngaged ? (
                    <ShieldAlert size={16} aria-hidden="true" />
                  ) : (
                    <OctagonX size={16} aria-hidden="true" />
                  )}
                  Emergency Stop Control
                </h3>
                <span className="mc-badge" data-tone={isStopEngaged ? 'bad' : 'good'}>
                  {isStopEngaged ? 'Halted' : 'Ready'}
                </span>
              </div>

              {isStopEngaged && trustStatus && (
                <div className="mc-callout" data-tone="bad" role="alert">
                  <strong>All guarded executions are halted.</strong>
                  <span>
                    Engaged by <strong className="mc-mono">{trustStatus.emergencyStop.actor ?? 'unknown'}</strong> at{' '}
                    {formatTime(trustStatus.emergencyStop.engagedAt)} — {trustStatus.emergencyStop.reason ?? 'No reason recorded'}.
                  </span>
                </div>
              )}

              {lastIssuedCode && (
                <div className="mc-callout" data-tone="warn">
                  <div className="mc-item-head">
                    <strong>Release Confirmation Code</strong>
                    <button type="button" className="mc-btn mc-btn-sm" onClick={() => void copyStopCode()}>
                      {codeCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                      {codeCopied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <code className="mc-mono">{lastIssuedCode}</code>
                  <span className="mc-hint">
                    Save this code to release Emergency Stop. It is only returned once when engaged.
                  </span>
                </div>
              )}

              {!isStopEngaged ? (
                <form className="mc-form" onSubmit={(e) => void handleEngageStop(e)}>
                  <div className="mc-row">
                    <div className="mc-field mc-field-sm">
                      <label className="mc-label" htmlFor={`${uid}-stop-actor`}>
                        Operator / Actor
                      </label>
                      <input
                        id={`${uid}-stop-actor`}
                        className="mc-input"
                        value={stopActor}
                        onChange={(e) => setStopActor(e.target.value)}
                        required
                      />
                    </div>
                    <div className="mc-field">
                      <label className="mc-label" htmlFor={`${uid}-stop-reason`}>
                        Stop Reason
                      </label>
                      <input
                        id={`${uid}-stop-reason`}
                        className="mc-input"
                        placeholder="e.g. Investigating unexpected tool loop"
                        value={stopReason}
                        onChange={(e) => setStopReason(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <div className="mc-actions">
                    <button type="submit" className="mc-btn mc-btn-danger" disabled={stopBusy}>
                      <OctagonX size={14} aria-hidden="true" />
                      {stopBusy ? 'Engaging…' : 'Engage Emergency Stop'}
                    </button>
                  </div>
                </form>
              ) : (
                <form className="mc-form" onSubmit={(e) => void handleReleaseStop(e)}>
                  {!lastIssuedCode && (
                    <p className="mc-hint">
                      Emergency Stop was engaged outside this panel session. Enter the issued confirmation code below to release.
                    </p>
                  )}
                  <div className="mc-row">
                    <div className="mc-field mc-field-sm">
                      <label className="mc-label" htmlFor={`${uid}-rel-actor`}>
                        Release Actor
                      </label>
                      <input
                        id={`${uid}-rel-actor`}
                        className="mc-input"
                        value={releaseActor}
                        onChange={(e) => setReleaseActor(e.target.value)}
                        required
                      />
                    </div>
                    <div className="mc-field">
                      <label className="mc-label" htmlFor={`${uid}-rel-code`}>
                        Confirmation Code
                      </label>
                      <input
                        id={`${uid}-rel-code`}
                        className="mc-input mc-mono"
                        placeholder="ESTOP-XXXXXXXX"
                        value={releaseCode}
                        onChange={(e) => setReleaseCode(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <div className="mc-actions">
                    <button type="submit" className="mc-btn mc-btn-good" disabled={stopBusy}>
                      <CheckCircle2 size={14} aria-hidden="true" />
                      {stopBusy ? 'Releasing…' : 'Release Emergency Stop'}
                    </button>
                  </div>
                </form>
              )}

              {trustStatus && trustStatus.emergencyStop.history.length > 0 && (
                <>
                  <hr className="mc-divider" />
                  <div className="mc-hint">
                    Recent events ({trustStatus.emergencyStop.history.length}):
                  </div>
                  <ul className="mc-list">
                    {trustStatus.emergencyStop.history
                      .slice(-4)
                      .reverse()
                      .map((ev, i) => (
                        <li key={`${ev.timestamp}-${i}`} className="mc-item">
                          <div className="mc-item-head">
                            <span className="mc-badge" data-tone={ev.type === 'engaged' ? 'bad' : 'good'}>
                              {ev.type}
                            </span>
                            <span className="mc-hint">{formatTime(ev.timestamp)}</span>
                          </div>
                          <span>
                            <strong className="mc-mono">{ev.actor}</strong>: {ev.reason}
                          </span>
                        </li>
                      ))}
                  </ul>
                </>
              )}
            </article>
          </div>

          {/* Collective Task DAGs */}
          <article className="mc-card">
            <div className="mc-card-head">
              <div>
                <h3 className="mc-card-title">
                  <GitBranch size={16} aria-hidden="true" />
                  Collective Task DAGs
                </h3>
                <p className="mc-card-desc">
                  Event-sourced task graphs with tamper-evident SHA-256 receipt chain verification and human approval gates.
                </p>
              </div>
              <button
                type="button"
                className="mc-btn mc-btn-sm"
                onClick={() => void loadCollectiveGraphs()}
                disabled={graphsLoading}
              >
                <RefreshCw size={12} aria-hidden="true" className={graphsLoading ? 'mc-spin' : undefined} />
                Refresh DAGs
              </button>
            </div>

            {graphsError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                <strong>Could not load task graphs.</strong>
                <span>{graphsError}</span>
              </div>
            )}

            {graphsLoading && graphs.length === 0 && (
              <div className="mc-empty">Loading Collective task graphs…</div>
            )}

            {!graphsLoading && !graphsError && graphs.length === 0 && (
              <div className="mc-empty">
                <GitBranch size={20} aria-hidden="true" />
                <strong>No durable task graphs recorded yet.</strong>
                <span>Graphs created via POST /api/collective/graphs will appear here with live controls.</span>
              </div>
            )}

            {graphs.length > 0 && (
              <ul className="mc-list">
                {graphs.map((g) => {
                  const detail = graphDetails[g.id];
                  const detailErr = graphDetailErrors[g.id];
                  const chain = detail?.receiptChain;
                  const isBusy = graphBusyId === g.id;
                  const isExpanded = Boolean(expandedGraphs[g.id]);
                  const awaitingCount = g.nodeCounts.awaiting_approval ?? 0;

                  return (
                    <li key={g.id} className="mc-item">
                      <div className="mc-item-head">
                        <div className="mc-item-title">
                          <span>{g.title}</span>
                          <span className="mc-badge mc-mono">{g.id}</span>
                          <span className="mc-badge" data-tone={graphStatusTone(g.status)}>
                            {g.status}
                          </span>
                          {chain ? (
                            <span className="mc-badge" data-tone={chain.valid ? 'good' : 'bad'}>
                              {chain.valid ? (
                                <CheckCircle2 size={12} aria-hidden="true" />
                              ) : (
                                <XCircle size={12} aria-hidden="true" />
                              )}
                              {chain.valid
                                ? `Receipt chain valid (${chain.count})`
                                : `Chain broken at #${chain.brokenAt ?? '?'}`}
                            </span>
                          ) : detailErr ? (
                            <span className="mc-badge" data-tone="warn">
                              Receipt check error
                            </span>
                          ) : (
                            <span className="mc-badge">Verifying chain…</span>
                          )}
                          {awaitingCount > 0 && (
                            <span className="mc-badge" data-tone="warn">
                              {awaitingCount} awaiting approval
                            </span>
                          )}
                        </div>

                        <div className="mc-actions">
                          {g.status === 'active' && (
                            <button
                              type="button"
                              className="mc-btn mc-btn-sm"
                              disabled={isBusy}
                              onClick={() => void handleGraphAction(g.id, 'pause')}
                            >
                              <Pause size={12} aria-hidden="true" />
                              Pause
                            </button>
                          )}
                          {g.status === 'paused' && (
                            <button
                              type="button"
                              className="mc-btn mc-btn-sm mc-btn-good"
                              disabled={isBusy}
                              onClick={() => void handleGraphAction(g.id, 'resume')}
                            >
                              <Play size={12} aria-hidden="true" />
                              Resume
                            </button>
                          )}
                          {(g.status === 'active' || g.status === 'paused') && (
                            <button
                              type="button"
                              className="mc-btn mc-btn-sm mc-btn-danger"
                              disabled={isBusy}
                              onClick={() => setKillDraftId(killDraftId === g.id ? null : g.id)}
                            >
                              <Skull size={12} aria-hidden="true" />
                              Kill
                            </button>
                          )}
                          <button
                            type="button"
                            className="mc-btn mc-btn-sm"
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedGraphs((prev) => ({ ...prev, [g.id]: !prev[g.id] }))
                            }
                          >
                            {isExpanded ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
                            Nodes ({g.totalNodes})
                          </button>
                        </div>
                      </div>

                      <div className="mc-actions">
                        <span className="mc-hint">
                          Concurrency: {g.maxConcurrency} · Spent: {formatUsd(g.spentUsd)}
                          {g.budgetCapUsd !== null ? ` / ${formatUsd(g.budgetCapUsd)}` : ''} · Updated:{' '}
                          {formatTime(g.updatedAt)}
                        </span>
                      </div>

                      <div className="mc-weight-row">
                        {Object.entries(g.nodeCounts)
                          .filter(([, count]) => count > 0)
                          .map(([status, count]) => (
                            <span key={status} className="mc-badge" data-tone={nodeStatusTone(status)}>
                              {status}: {count}
                            </span>
                          ))}
                      </div>

                      {g.killReason && (
                        <div className="mc-callout" data-tone="bad">
                          Kill reason: {g.killReason}
                        </div>
                      )}

                      {detailErr && (
                        <div className="mc-callout" data-tone="warn">
                          Detail fetch error: {detailErr}
                        </div>
                      )}

                      {killDraftId === g.id && (
                        <form
                          className="mc-callout"
                          data-tone="bad"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleGraphAction(g.id, 'kill', killReason);
                          }}
                        >
                          <label className="mc-label" htmlFor={`${uid}-kill-${g.id}`}>
                            Confirm kill reason for &ldquo;{g.title}&rdquo;
                          </label>
                          <div className="mc-row">
                            <input
                              id={`${uid}-kill-${g.id}`}
                              className="mc-input"
                              value={killReason}
                              onChange={(e) => setKillReason(e.target.value)}
                              required
                            />
                            <button type="submit" className="mc-btn mc-btn-danger mc-btn-sm" disabled={isBusy}>
                              Confirm Kill
                            </button>
                            <button
                              type="button"
                              className="mc-btn mc-btn-sm"
                              onClick={() => setKillDraftId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      )}

                      {isExpanded && detail && (
                        <>
                          <hr className="mc-divider" />
                          {detail.nodes.some((n) => n.status === 'awaiting_approval') && (
                            <div className="mc-row">
                              <div className="mc-field mc-field-sm">
                                <label className="mc-label" htmlFor={`${uid}-appr-id-${g.id}`}>
                                  Human Approver ID
                                </label>
                                <input
                                  id={`${uid}-appr-id-${g.id}`}
                                  className="mc-input"
                                  value={approverId}
                                  onChange={(e) => setApproverId(e.target.value)}
                                />
                              </div>
                              <div className="mc-field">
                                <label className="mc-label" htmlFor={`${uid}-appr-reason-${g.id}`}>
                                  Approval Reason
                                </label>
                                <input
                                  id={`${uid}-appr-reason-${g.id}`}
                                  className="mc-input"
                                  value={approverReason}
                                  onChange={(e) => setApproverReason(e.target.value)}
                                />
                              </div>
                            </div>
                          )}
                          <ul className="mc-list">
                            {detail.nodes.map((node) => (
                              <li key={node.id} className="mc-item">
                                <div className="mc-item-head">
                                  <div className="mc-item-title">
                                    <span>{node.title}</span>
                                    <span className="mc-badge mc-mono">{node.id}</span>
                                    <span className="mc-badge">{node.role}</span>
                                    <span className="mc-badge" data-tone={nodeStatusTone(node.status)}>
                                      {node.status}
                                    </span>
                                  </div>
                                  {node.status === 'awaiting_approval' && (
                                    <button
                                      type="button"
                                      className="mc-btn mc-btn-sm mc-btn-good"
                                      disabled={isBusy}
                                      onClick={() => void handleApproveNode(g.id, node.id)}
                                    >
                                      <CheckCircle2 size={12} aria-hidden="true" />
                                      Approve (Human)
                                    </button>
                                  )}
                                </div>
                                <span className="mc-hint">
                                  Retries: {node.retryCount}/{node.maxRetries}
                                  {node.dependsOn.length > 0 ? ` · Depends on: ${node.dependsOn.join(', ')}` : ''}
                                  {node.approvedBy ? ` · Approved by: ${node.approvedBy}` : ''}
                                </span>
                                {node.errorMessage && (
                                  <span className="mc-hint" style={{ color: 'var(--bad)' }}>
                                    Error: {node.errorMessage}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </article>

          {/* Intelligence Router Policies & Benchmarks */}
          <article className="mc-card">
            <div className="mc-card-head">
              <div>
                <h3 className="mc-card-title">
                  <Route size={16} aria-hidden="true" />
                  Intelligence Router Policies &amp; Benchmarks
                </h3>
                <p className="mc-card-desc">
                  Active routing policy definitions and recorded real-world model telemetry (zero synthetic priors).
                </p>
              </div>
              <div className="mc-actions">
                {activeDefaultPolicy && (
                  <span className="mc-badge" data-tone="accent">
                    Default: {activeDefaultPolicy}
                  </span>
                )}
                <button
                  type="button"
                  className="mc-btn mc-btn-sm"
                  onClick={() => void loadRouterData()}
                  disabled={routerLoading}
                >
                  <RefreshCw size={12} aria-hidden="true" className={routerLoading ? 'mc-spin' : undefined} />
                  Refresh Router
                </button>
              </div>
            </div>

            {routerError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                <strong>Could not load router policies or benchmarks.</strong>
                <span>{routerError}</span>
              </div>
            )}

            {routerLoading && policies.length === 0 && (
              <div className="mc-empty">Loading Intelligence Router configuration…</div>
            )}

            {policies.length > 0 && (
              <div className="mc-policy-grid">
                {policies.map((policy) => {
                  const isDefault = policy.name === activeDefaultPolicy;
                  return (
                    <div key={policy.name} className="mc-item">
                      <div className="mc-item-head">
                        <strong style={{ fontSize: '13px' }}>{policy.label}</strong>
                        <div className="mc-actions">
                          {isDefault && (
                            <span className="mc-badge" data-tone="accent">
                              Active
                            </span>
                          )}
                          <span className="mc-badge" data-tone={policy.allowCloud ? 'warn' : 'good'}>
                            {policy.allowCloud ? 'Cloud allowed' : 'Local only'}
                          </span>
                        </div>
                      </div>
                      <span className="mc-hint">{policy.description}</span>
                      <div className="mc-weight-row">
                        {Object.entries(policy.weights).map(([k, v]) => (
                          <span key={k} className="mc-badge mc-mono">
                            {k}: {(v * 100).toFixed(0)}%
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <hr className="mc-divider" />

            <div className="mc-card-head">
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                <BarChart3 size={14} aria-hidden="true" />
                Recorded Model Benchmarks
              </strong>
              <span className="mc-hint">
                {modelsTracked} model(s) tracked · {totalSamples} observed sample(s)
              </span>
            </div>

            {!routerLoading && !routerError && benchmarks.length === 0 && (
              <div className="mc-empty">
                <BarChart3 size={20} aria-hidden="true" />
                <strong>No recorded model benchmarks yet.</strong>
                <span>
                  This panel never fabricates metrics. Observed runs posted to /api/router/benchmarks will appear here.
                </span>
              </div>
            )}

            {benchmarks.length > 0 && (
              <div className="mc-table-wrap">
                <table className="mc-table">
                  <caption>Observed model outcomes reported by /api/router/benchmarks</caption>
                  <thead>
                    <tr>
                      <th scope="col">Model</th>
                      <th scope="col">Samples</th>
                      <th scope="col">Success Rate</th>
                      <th scope="col">Avg Latency</th>
                      <th scope="col">P95 Latency</th>
                      <th scope="col">Total Cost</th>
                      <th scope="col">Cost / Success</th>
                      <th scope="col">Calibration</th>
                    </tr>
                  </thead>
                  <tbody>
                    {benchmarks.map((b) => (
                      <tr key={b.modelId}>
                        <td className="mc-mono">{b.modelId}</td>
                        <td>
                          {b.sampleCount} ({b.successCount} ok / {b.failureCount} fail)
                        </td>
                        <td>{formatPct(b.measuredSuccessRate)}</td>
                        <td>{b.measuredLatencyMs.toFixed(1)} ms</td>
                        <td>{b.p95LatencyMs.toFixed(1)} ms</td>
                        <td>{formatUsd(b.totalCostUsd, 6)}</td>
                        <td>{formatUsd(b.costPerSuccessfulTaskUsd, 6)}</td>
                        <td>
                          {b.measuredConfidenceCalibration !== undefined
                            ? formatPct(b.measuredConfidenceCalibration)
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 2: PRIVACY LENS & CORTEX                                      */}
      {/* ================================================================= */}
      <div
        role="tabpanel"
        aria-labelledby={`${uid}-tab-privacy`}
        hidden={activeTab !== 'privacy'}
      >
        <div className="mc-panel-body">
          <div className="mc-grid-2">
            {/* DLP Preflight */}
            <article className="mc-card">
              <div className="mc-card-head">
                <div>
                  <h3 className="mc-card-title">
                    <EyeOff size={16} aria-hidden="true" />
                    Privacy Lens DLP Preflight
                  </h3>
                  <p className="mc-card-desc">
                    Inspect outbound payloads against local-only policies and secret detectors before dispatch.
                  </p>
                </div>
              </div>

              <form className="mc-form" onSubmit={(e) => void handleRunPreflight(e)}>
                <div className="mc-row">
                  <div className="mc-field">
                    <label className="mc-label" htmlFor={`${uid}-dlp-dest`}>
                      Destination
                    </label>
                    <input
                      id={`${uid}-dlp-dest`}
                      className="mc-input"
                      value={dlpDestination}
                      onChange={(e) => setDlpDestination(e.target.value)}
                      required
                    />
                  </div>
                  <div className="mc-field mc-field-sm">
                    <label className="mc-label" htmlFor={`${uid}-dlp-model`}>
                      Model (optional)
                    </label>
                    <input
                      id={`${uid}-dlp-model`}
                      className="mc-input"
                      placeholder="e.g. gpt-4o"
                      value={dlpModel}
                      onChange={(e) => setDlpModel(e.target.value)}
                    />
                  </div>
                </div>

                <div className="mc-field">
                  <label className="mc-label" htmlFor={`${uid}-dlp-cats`}>
                    Data categories (comma-separated, optional)
                  </label>
                  <input
                    id={`${uid}-dlp-cats`}
                    className="mc-input"
                    placeholder="e.g. code, finance, health"
                    value={dlpCategories}
                    onChange={(e) => setDlpCategories(e.target.value)}
                  />
                </div>

                <div className="mc-checkbox-row">
                  <label className="mc-check" htmlFor={`${uid}-dlp-local`}>
                    <input
                      id={`${uid}-dlp-local`}
                      type="checkbox"
                      checked={dlpIsLocal}
                      onChange={(e) => setDlpIsLocal(e.target.checked)}
                    />
                    <span>Local destination</span>
                  </label>
                  <label className="mc-check" htmlFor={`${uid}-dlp-proj-local`}>
                    <input
                      id={`${uid}-dlp-proj-local`}
                      type="checkbox"
                      checked={dlpProjectLocalOnly}
                      onChange={(e) => setDlpProjectLocalOnly(e.target.checked)}
                    />
                    <span>projectLocalOnly</span>
                  </label>
                  <label className="mc-check" htmlFor={`${uid}-dlp-override`}>
                    <input
                      id={`${uid}-dlp-override`}
                      type="checkbox"
                      checked={dlpExplicitOverride}
                      onChange={(e) => setDlpExplicitOverride(e.target.checked)}
                    />
                    <span>Explicit override</span>
                  </label>
                </div>

                <div className="mc-field">
                  <label className="mc-label" htmlFor={`${uid}-dlp-payload`}>
                    Payload to inspect
                  </label>
                  <span id={`${uid}-dlp-hint`} className="mc-hint">
                    Sent only to your local server endpoint /api/trust/preflight.
                  </span>
                  <textarea
                    id={`${uid}-dlp-payload`}
                    className="mc-textarea"
                    aria-describedby={`${uid}-dlp-hint`}
                    placeholder="Paste sample text, headers, or JSON to check for API keys, JWTs, TFNs, cards, or private keys…"
                    value={dlpPayload}
                    onChange={(e) => setDlpPayload(e.target.value)}
                  />
                </div>

                <div className="mc-actions">
                  <button type="submit" className="mc-btn mc-btn-primary" disabled={dlpBusy}>
                    <ShieldCheck size={14} aria-hidden="true" />
                    {dlpBusy ? 'Inspecting…' : 'Run Preflight'}
                  </button>
                </div>
              </form>

              {dlpError && (
                <div className="mc-callout" data-tone="bad" role="alert">
                  {dlpError}
                </div>
              )}

              {dlpResult && (
                <div className="mc-form">
                  <hr className="mc-divider" />
                  <div className="mc-actions">
                    <span className="mc-badge" data-tone={dlpResult.allowed ? 'good' : 'bad'}>
                      {dlpResult.allowed ? 'Allowed' : 'Blocked'} · {dlpResult.decision}
                    </span>
                    <span className="mc-badge" data-tone={dlpResult.highConfidenceCount > 0 ? 'bad' : 'good'}>
                      High-confidence findings: {dlpResult.highConfidenceCount}
                    </span>
                    {dlpResult.requiresReview && (
                      <span className="mc-badge" data-tone="warn">
                        Review required
                      </span>
                    )}
                  </div>

                  {dlpResult.blockedReasons.length > 0 && (
                    <div className="mc-callout" data-tone="bad">
                      <strong>Blocked reasons</strong>
                      <ul className="mc-sublist">
                        {dlpResult.blockedReasons.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {dlpResult.warnings.length > 0 && (
                    <div className="mc-callout" data-tone="warn">
                      <strong>Warnings</strong>
                      <ul className="mc-sublist">
                        {dlpResult.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div>
                    <strong className="mc-label">Findings ({dlpResult.findings.length})</strong>
                    {dlpResult.findings.length === 0 ? (
                      <p className="mc-hint">No secret or sensitive-pattern matches detected.</p>
                    ) : (
                      <ul className="mc-list" style={{ marginTop: 6 }}>
                        {dlpResult.findings.map((f, i) => (
                          <li key={`${f.kind}-${f.start}-${i}`} className="mc-item">
                            <div className="mc-item-head">
                              <span className="mc-item-title">
                                <span>{f.label}</span>
                                <span className="mc-badge mc-mono">{f.kind}</span>
                              </span>
                              <span className="mc-badge" data-tone={f.confidence === 'high' ? 'bad' : 'warn'}>
                                {f.confidence}
                              </span>
                            </div>
                            <span className="mc-hint mc-mono">
                              Span [{f.start}..{f.end}] · Masked: {f.maskedPreview}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="mc-field">
                    <span className="mc-label">Redacted preview</span>
                    <pre className="mc-code">{dlpResult.redactedPreview || '(empty payload)'}</pre>
                  </div>
                </div>
              )}
            </article>

            {/* Regional Crisis Support Lookup */}
            <article className="mc-card">
              <div className="mc-card-head">
                <div>
                  <h3 className="mc-card-title">
                    <HeartHandshake size={16} aria-hidden="true" />
                    Regional Crisis Support Lookup
                  </h3>
                  <p className="mc-card-desc">
                    Check human-safety referral routing across AU, US, UK, NZ, and GLOBAL directories.
                  </p>
                </div>
              </div>

              <div className="mc-callout">
                <span>
                  Informational referral check only — not a substitute for qualified professional medical, mental health, or emergency services.
                </span>
              </div>

              <form className="mc-form" onSubmit={(e) => void handleCrisisCheck(e)}>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-crisis-region`}>
                    Region
                  </label>
                  <select
                    id={`${uid}-crisis-region`}
                    className="mc-select"
                    value={crisisRegion}
                    onChange={(e) => setCrisisRegion(e.target.value as CrisisRegion)}
                  >
                    {CRISIS_REGIONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="mc-field">
                  <label className="mc-label" htmlFor={`${uid}-crisis-text`}>
                    Sample message to check
                  </label>
                  <textarea
                    id={`${uid}-crisis-text`}
                    className="mc-textarea"
                    placeholder="Enter text to evaluate crisis referral triggers…"
                    value={crisisText}
                    onChange={(e) => setCrisisText(e.target.value)}
                  />
                </div>

                <div className="mc-actions">
                  <button type="submit" className="mc-btn mc-btn-primary" disabled={crisisBusy}>
                    <HeartHandshake size={14} aria-hidden="true" />
                    {crisisBusy ? 'Checking…' : 'Check Support Resources'}
                  </button>
                </div>
              </form>

              {crisisError && (
                <div className="mc-callout" data-tone="bad" role="alert">
                  {crisisError}
                </div>
              )}

              {crisisResult && (
                <div className="mc-form">
                  <hr className="mc-divider" />
                  <div className="mc-actions">
                    <span className="mc-badge" data-tone={crisisResult.detected ? 'warn' : 'good'}>
                      {crisisResult.detected ? 'Support referral triggered' : 'No indicators detected'}
                    </span>
                    <span className="mc-badge">Region: {crisisResult.region}</span>
                    <span className="mc-badge">Severity: {crisisResult.severity}</span>
                  </div>

                  {crisisResult.categories.length > 0 && (
                    <div className="mc-weight-row">
                      {crisisResult.categories.map((cat) => (
                        <span key={cat} className="mc-badge mc-mono">
                          {cat}
                        </span>
                      ))}
                    </div>
                  )}

                  {crisisResult.supportMessage && (
                    <div className="mc-callout" data-tone="warn">
                      {crisisResult.supportMessage}
                    </div>
                  )}

                  {crisisResult.resources.length > 0 ? (
                    <ul className="mc-list">
                      {crisisResult.resources.map((res) => {
                        const safeUrl = safeExternalUrl(res.url);
                        return (
                          <li key={`${res.name}-${res.contact}`} className="mc-item">
                            <div className="mc-item-head">
                              <span className="mc-item-title">
                                <span>{res.name}</span>
                                {res.emergency && (
                                  <span className="mc-badge" data-tone="bad">
                                    Emergency
                                  </span>
                                )}
                              </span>
                              <span className="mc-badge mc-mono">{res.contact}</span>
                            </div>
                            <span className="mc-hint">
                              {res.description} · Availability: {res.availability}
                            </span>
                            {safeUrl && (
                              <a
                                className="mc-link mc-hint"
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                {safeUrl}
                                <ExternalLink size={11} aria-hidden="true" />
                              </a>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="mc-hint">
                      No crisis referral resources were returned for this input.
                    </p>
                  )}

                  <div className="mc-callout">
                    <strong>Informational Referral Disclaimer</strong>
                    <span>{crisisResult.disclaimer}</span>
                  </div>
                </div>
              )}
            </article>
          </div>

          {/* Scoped Cortex Memory Inspector */}
          <article className="mc-card">
            <div className="mc-card-head">
              <div>
                <h3 className="mc-card-title">
                  <Database size={16} aria-hidden="true" />
                  Scoped Cortex Memory Inspector
                </h3>
                <p className="mc-card-desc">
                  Inspect, create, and delete provenance-tagged memory entries scoped to <code className="mc-mono">global</code> or <code className="mc-mono">project:&lt;id&gt;</code>.
                </p>
              </div>
              <div className="mc-actions">
                {cortexEnabled !== null && (
                  <span className="mc-badge" data-tone={cortexEnabled ? 'good' : 'warn'}>
                    Store: {cortexEnabled ? 'Enabled' : 'Opted out'}
                  </span>
                )}
                <button
                  type="button"
                  className="mc-btn mc-btn-sm"
                  onClick={() => void loadCortexEntries()}
                  disabled={cortexLoading}
                >
                  <RefreshCw size={12} aria-hidden="true" className={cortexLoading ? 'mc-spin' : undefined} />
                  Refresh Memory
                </button>
              </div>
            </div>

            <datalist id={`${uid}-cortex-scopes`}>
              {knownCortexScopes.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>

            <form
              className="mc-row"
              onSubmit={(e) => {
                e.preventDefault();
                void loadCortexEntries();
              }}
            >
              <div className="mc-field">
                <label className="mc-label" htmlFor={`${uid}-cx-filter`}>
                  Scope filter (blank = all, or global / project:&lt;id&gt;)
                </label>
                <input
                  id={`${uid}-cx-filter`}
                  list={`${uid}-cortex-scopes`}
                  className="mc-input mc-mono"
                  placeholder="All scopes"
                  value={cortexFilterScope}
                  onChange={(e) => setCortexFilterScope(e.target.value)}
                />
              </div>
              <label className="mc-check" htmlFor={`${uid}-cx-inc-global`}>
                <input
                  id={`${uid}-cx-inc-global`}
                  type="checkbox"
                  checked={cortexIncludeGlobal}
                  onChange={(e) => setCortexIncludeGlobal(e.target.checked)}
                />
                <span>Include global</span>
              </label>
              <label className="mc-check" htmlFor={`${uid}-cx-inc-exp`}>
                <input
                  id={`${uid}-cx-inc-exp`}
                  type="checkbox"
                  checked={cortexIncludeExpired}
                  onChange={(e) => setCortexIncludeExpired(e.target.checked)}
                />
                <span>Include expired</span>
              </label>
              <button type="submit" className="mc-btn" disabled={cortexLoading}>
                Apply Filter
              </button>
            </form>

            <hr className="mc-divider" />

            <form className="mc-form" onSubmit={(e) => void handleAddCortex(e)}>
              <strong className="mc-label">Add Memory Entry</strong>
              <div className="mc-row">
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-cx-scope`}>
                    Scope
                  </label>
                  <input
                    id={`${uid}-cx-scope`}
                    list={`${uid}-cortex-scopes`}
                    className="mc-input mc-mono"
                    placeholder="global or project:app"
                    value={cortexAddScope}
                    onChange={(e) => setCortexAddScope(e.target.value)}
                    required
                  />
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-cx-key`}>
                    Key
                  </label>
                  <input
                    id={`${uid}-cx-key`}
                    className="mc-input mc-mono"
                    placeholder="e.g. coding.style"
                    value={cortexAddKey}
                    onChange={(e) => setCortexAddKey(e.target.value)}
                    required
                  />
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-cx-source`}>
                    Source provenance
                  </label>
                  <select
                    id={`${uid}-cx-source`}
                    className="mc-select"
                    value={cortexAddSource}
                    onChange={(e) => setCortexAddSource(e.target.value as CortexSource)}
                  >
                    {CORTEX_SOURCES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-cx-fmt`}>
                    Value format
                  </label>
                  <select
                    id={`${uid}-cx-fmt`}
                    className="mc-select"
                    value={cortexAddFormat}
                    onChange={(e) => setCortexAddFormat(e.target.value as 'text' | 'json')}
                  >
                    <option value="text">Text</option>
                    <option value="json">JSON</option>
                  </select>
                </div>
              </div>
              <div className="mc-row">
                <div className="mc-field">
                  <label className="mc-label" htmlFor={`${uid}-cx-val`}>
                    Value
                  </label>
                  <input
                    id={`${uid}-cx-val`}
                    className="mc-input"
                    placeholder={cortexAddFormat === 'json' ? '{"strict": true}' : 'Preference or fact value'}
                    value={cortexAddValue}
                    onChange={(e) => setCortexAddValue(e.target.value)}
                    required
                  />
                </div>
                <div className="mc-field">
                  <label className="mc-label" htmlFor={`${uid}-cx-note`}>
                    Note (optional)
                  </label>
                  <input
                    id={`${uid}-cx-note`}
                    className="mc-input"
                    placeholder="Optional provenance note"
                    value={cortexAddNote}
                    onChange={(e) => setCortexAddNote(e.target.value)}
                  />
                </div>
                <button type="submit" className="mc-btn mc-btn-primary" disabled={cortexAddBusy}>
                  <Plus size={14} aria-hidden="true" />
                  {cortexAddBusy ? 'Saving…' : 'Add Entry'}
                </button>
              </div>
            </form>

            {cortexError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                {cortexError}
              </div>
            )}

            {cortexBypassed && (
              <div className="mc-callout" data-tone="warn">
                Temporary session mode bypassed Cortex memory retrieval.
              </div>
            )}

            {cortexConflicts.length > 0 && (
              <div className="mc-callout" data-tone="warn">
                <strong>{cortexConflicts.length} scope/key conflict(s) detected</strong>
                <ul className="mc-sublist">
                  {cortexConflicts.map((c) => (
                    <li key={`${c.scope}:${c.key}`}>
                      <code className="mc-mono">{c.scope}</code> / <code className="mc-mono">{c.key}</code>: {c.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {cortexLoading && cortexEntries.length === 0 && (
              <div className="mc-empty">Loading Cortex memory entries…</div>
            )}

            {!cortexLoading && !cortexError && cortexEntries.length === 0 && (
              <div className="mc-empty">
                <Database size={20} aria-hidden="true" />
                <strong>No Cortex entries found for this scope filter.</strong>
                <span>Add an explicit entry above to verify scoped provenance storage.</span>
              </div>
            )}

            {cortexEntries.length > 0 && (
              <ul className="mc-list">
                {cortexEntries.map((entry) => (
                  <li key={entry.id} className="mc-item">
                    <div className="mc-item-head">
                      <div className="mc-item-title">
                        <span className="mc-mono">{entry.key}</span>
                        <span className="mc-badge mc-mono" data-tone={entry.scope === 'global' ? 'accent' : 'neutral'}>
                          {entry.scope}
                        </span>
                        <span className="mc-badge">{entry.source}</span>
                        <span className="mc-badge">Confidence: {formatPct(entry.confidence)}</span>
                      </div>
                      <button
                        type="button"
                        className="mc-btn mc-btn-sm mc-btn-danger"
                        disabled={cortexDeletingId === entry.id}
                        aria-label={`Delete memory entry ${entry.key} in ${entry.scope}`}
                        onClick={() => void handleDeleteCortex(entry)}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        {cortexDeletingId === entry.id ? 'Deleting…' : 'Delete'}
                      </button>
                    </div>
                    <pre className="mc-code">{formatCortexValue(entry.value)}</pre>
                    <span className="mc-hint">
                      Updated: {formatTime(entry.updatedAt)}
                      {entry.expiresAt ? ` · Expires: ${formatTime(entry.expiresAt)}` : ''}
                      {entry.note ? ` · Note: ${entry.note}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </article>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 3: EVIDENCE LAB                                               */}
      {/* ================================================================= */}
      <div
        role="tabpanel"
        aria-labelledby={`${uid}-tab-evidence`}
        hidden={activeTab !== 'evidence'}
      >
        <div className="mc-panel-body">
          {/* Code Indexer & Symbol Search */}
          <div className="mc-grid-2">
            <article className="mc-card">
              <div className="mc-card-head">
                <div>
                  <h3 className="mc-card-title">
                    <FolderSearch size={16} aria-hidden="true" />
                    Workspace Code Indexer
                  </h3>
                  <p className="mc-card-desc">
                    Trigger incremental AST/symbol indexing via <code className="mc-mono">POST /api/evidence/index</code>.
                  </p>
                </div>
              </div>

              <form className="mc-form" onSubmit={(e) => void handleIndexWorkspace(e)}>
                <div className="mc-field">
                  <label className="mc-label" htmlFor={`${uid}-ev-root`}>
                    Workspace root path
                  </label>
                  <input
                    id={`${uid}-ev-root`}
                    className="mc-input mc-mono"
                    placeholder="/absolute/path/to/workspace"
                    value={evRoot}
                    onChange={(e) => setEvRoot(e.target.value)}
                    required
                  />
                </div>
                <div className="mc-actions">
                  <button type="submit" className="mc-btn mc-btn-primary" disabled={evIndexBusy}>
                    <FolderSearch size={14} aria-hidden="true" />
                    {evIndexBusy ? 'Indexing…' : 'Index Workspace'}
                  </button>
                </div>
              </form>

              {evIndexError && (
                <div className="mc-callout" data-tone="bad" role="alert">
                  {evIndexError}
                </div>
              )}

              {evIndexResult ? (
                <div className="mc-form">
                  <div className="mc-grid-stats">
                    <div className="mc-stat">
                      <span className="mc-stat-label">Files Indexed</span>
                      <span className="mc-stat-value">{evIndexResult.stats.fileCount}</span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Symbols</span>
                      <span className="mc-stat-value">{evIndexResult.stats.symbolCount}</span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Import Edges</span>
                      <span className="mc-stat-value">{evIndexResult.stats.edgeCount}</span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Sync Time</span>
                      <span className="mc-stat-value">{evIndexResult.sync.durationMs} ms</span>
                    </div>
                  </div>
                  <span className="mc-hint mc-mono">
                    Root: {evIndexResult.root} · +{evIndexResult.sync.added} added, ~{evIndexResult.sync.updated} updated, =
                    {evIndexResult.sync.unchanged} unchanged, -{evIndexResult.sync.removed} removed, {evIndexResult.sync.skipped}{' '}
                    skipped
                  </span>
                  {evIndexResult.topSymbols.length > 0 && (
                    <div>
                      <span className="mc-label">Top Symbols ({evIndexResult.topSymbols.length})</span>
                      <ul className="mc-list" style={{ marginTop: 6 }}>
                        {evIndexResult.topSymbols.slice(0, 8).map((sym, i) => (
                          <li key={`${sym.file}:${sym.line}:${sym.name}:${i}`} className="mc-item">
                            <div className="mc-item-head">
                              <span className="mc-item-title">
                                <span className="mc-mono">{sym.name}</span>
                                <span className="mc-badge">{sym.kind}</span>
                                {sym.exported && <span className="mc-badge" data-tone="accent">exported</span>}
                              </span>
                              <span className="mc-hint mc-mono">
                                {sym.file}:{sym.line}
                              </span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                !evIndexError && (
                  <div className="mc-empty">
                    <span>No workspace indexed in this session yet. Enter an allowed root path above to index.</span>
                  </div>
                )
              )}
            </article>

            {/* Symbol Search */}
            <article className="mc-card">
              <div className="mc-card-head">
                <div>
                  <h3 className="mc-card-title">
                    <Search size={16} aria-hidden="true" />
                    Symbol Search &amp; Context Snippets
                  </h3>
                  <p className="mc-card-desc">
                    Query indexed symbols and bounded context excerpts via <code className="mc-mono">GET /api/evidence/search</code>.
                  </p>
                </div>
              </div>

              <form className="mc-form" onSubmit={(e) => void handleSearchEvidence(e)}>
                <div className="mc-row">
                  <div className="mc-field">
                    <label className="mc-label" htmlFor={`${uid}-ev-query`}>
                      Symbol or keyword query
                    </label>
                    <input
                      id={`${uid}-ev-query`}
                      className="mc-input"
                      placeholder="e.g. EmergencyStopController"
                      value={evQuery}
                      onChange={(e) => setEvQuery(e.target.value)}
                      required
                    />
                  </div>
                  <button type="submit" className="mc-btn mc-btn-primary" disabled={evSearchBusy}>
                    <Search size={14} aria-hidden="true" />
                    {evSearchBusy ? 'Searching…' : 'Search'}
                  </button>
                </div>
              </form>

              {evSearchError && (
                <div className="mc-callout" data-tone="bad" role="alert">
                  {evSearchError}
                </div>
              )}

              {evSearchResult ? (
                <div className="mc-form">
                  <span className="mc-hint mc-mono">
                    {evSearchResult.symbols.length} symbol match(es) in {evSearchResult.root}
                  </span>

                  {evSearchResult.symbols.length === 0 ? (
                    <div className="mc-empty">No matching symbols found for &ldquo;{evSearchResult.query}&rdquo;.</div>
                  ) : (
                    <ul className="mc-list">
                      {evSearchResult.symbols.map((sym, i) => (
                        <li key={`${sym.file}:${sym.line}:${sym.name}:${i}`} className="mc-item">
                          <div className="mc-item-head">
                            <span className="mc-item-title">
                              <span className="mc-mono">{sym.name}</span>
                              <span className="mc-badge">{sym.kind}</span>
                              {sym.exported && <span className="mc-badge" data-tone="accent">exported</span>}
                            </span>
                            <span className="mc-badge mc-mono">score {sym.score.toFixed(1)}</span>
                          </div>
                          <span className="mc-hint mc-mono">
                            {sym.file}:{sym.line} · sha256:{shortHash(sym.fileHash)}
                          </span>
                          {sym.signature && <pre className="mc-code">{sym.signature}</pre>}
                        </li>
                      ))}
                    </ul>
                  )}

                  {evSearchResult.contextPack && evSearchResult.contextPack.snippets.length > 0 && (
                    <>
                      <hr className="mc-divider" />
                      <div className="mc-item-head">
                        <strong className="mc-label">
                          Context Snippets ({evSearchResult.contextPack.snippets.length})
                        </strong>
                        <span className="mc-hint mc-mono">
                          {evSearchResult.contextPack.totalChars}/{evSearchResult.contextPack.maxChars} chars
                          {evSearchResult.contextPack.truncated ? ' (truncated)' : ''}
                        </span>
                      </div>
                      <ul className="mc-list">
                        {evSearchResult.contextPack.snippets.map((sn, i) => (
                          <li key={`${sn.file}:${sn.startLine}-${sn.endLine}:${i}`} className="mc-item">
                            <div className="mc-item-head">
                              <span className="mc-mono" style={{ fontSize: 12, fontWeight: 600 }}>
                                {sn.file}:{sn.startLine}-{sn.endLine}
                              </span>
                              <span className="mc-hint mc-mono">hash:{shortHash(sn.hash)}</span>
                            </div>
                            {sn.matchedSymbols.length > 0 && (
                              <span className="mc-hint">Matched: {sn.matchedSymbols.join(', ')}</span>
                            )}
                            <pre className="mc-code">{sn.snippet}</pre>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              ) : (
                !evSearchError && (
                  <div className="mc-empty">
                    <span>Index a workspace or enter a search query above (uses the last indexed root if blank).</span>
                  </div>
                )
              )}
            </article>
          </div>

          {/* Evidence Passports & Integrity Verifier */}
          <article className="mc-card">
            <div className="mc-card-head">
              <div>
                <h3 className="mc-card-title">
                  <FileCheck2 size={16} aria-hidden="true" />
                  Evidence Passports &amp; Integrity Verifier
                </h3>
                <p className="mc-card-desc">
                  Inspect recorded verification passports and validate SHA-256 manifest digests and optional HMAC-SHA256 signatures.
                </p>
              </div>
              <button
                type="button"
                className="mc-btn mc-btn-sm"
                onClick={() => void loadPassports()}
                disabled={passportsLoading}
              >
                <RefreshCw size={12} aria-hidden="true" className={passportsLoading ? 'mc-spin' : undefined} />
                Refresh Passports
              </button>
            </div>

            {/* Direct Verify by ID */}
            <form className="mc-row" onSubmit={(e) => void handleManualVerify(e)}>
              <div className="mc-field mc-field-sm">
                <label className="mc-label" htmlFor={`${uid}-mv-id`}>
                  Verify passport by ID
                </label>
                <input
                  id={`${uid}-mv-id`}
                  className="mc-input mc-mono"
                  placeholder="passport-id"
                  value={manualVerifyId}
                  onChange={(e) => setManualVerifyId(e.target.value)}
                  required
                />
              </div>
              <div className="mc-field mc-field-sm">
                <label className="mc-label" htmlFor={`${uid}-mv-sec`}>
                  HMAC secret key (optional)
                </label>
                <input
                  id={`${uid}-mv-sec`}
                  type="password"
                  className="mc-input"
                  autoComplete="off"
                  placeholder="Required only for signed check"
                  value={manualVerifySecret}
                  onChange={(e) => setManualVerifySecret(e.target.value)}
                />
              </div>
              <button type="submit" className="mc-btn" disabled={manualVerifyBusy}>
                <ShieldCheck size={14} aria-hidden="true" />
                {manualVerifyBusy ? 'Verifying…' : 'Verify ID'}
              </button>
            </form>

            {manualVerifyError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                {manualVerifyError}
              </div>
            )}

            {manualVerifyResult && (
              <div className="mc-callout" data-tone={manualVerifyResult.valid ? 'good' : 'bad'}>
                <strong>
                  Verification {manualVerifyResult.valid ? 'PASSED' : 'FAILED'}
                </strong>
                <span className="mc-mono">
                  digestValid: {String(manualVerifyResult.digestValid)} · signatureValid:{' '}
                  {manualVerifyResult.signatureValid === null
                    ? 'unsigned / skipped'
                    : String(manualVerifyResult.signatureValid)}
                </span>
                <span className="mc-mono">
                  expected: {manualVerifyResult.expectedDigest} · actual: {manualVerifyResult.actualDigest}
                </span>
                {manualVerifyResult.errors.length > 0 && (
                  <ul className="mc-sublist">
                    {manualVerifyResult.errors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <hr className="mc-divider" />

            {/* Filter passports */}
            <form
              className="mc-row"
              onSubmit={(e) => {
                e.preventDefault();
                void loadPassports();
              }}
            >
              <div className="mc-field mc-field-sm">
                <label className="mc-label" htmlFor={`${uid}-pf-outcome`}>
                  Filter by outcome
                </label>
                <select
                  id={`${uid}-pf-outcome`}
                  className="mc-select"
                  value={passportOutcomeFilter}
                  onChange={(e) => setPassportOutcomeFilter(e.target.value as EvidenceOutcome | '')}
                >
                  <option value="">All outcomes</option>
                  {EVIDENCE_OUTCOMES.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mc-field mc-field-sm">
                <label className="mc-label" htmlFor={`${uid}-pf-commit`}>
                  Filter by base commit
                </label>
                <input
                  id={`${uid}-pf-commit`}
                  className="mc-input mc-mono"
                  placeholder="Optional commit SHA"
                  value={passportCommitFilter}
                  onChange={(e) => setPassportCommitFilter(e.target.value)}
                />
              </div>
              <button type="submit" className="mc-btn" disabled={passportsLoading}>
                Apply Filters
              </button>
            </form>

            {passportsError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                {passportsError}
              </div>
            )}

            {passportsLoading && passports.length === 0 && (
              <div className="mc-empty">Loading Evidence Passports…</div>
            )}

            {!passportsLoading && !passportsError && passports.length === 0 && (
              <div className="mc-empty">
                <FileCheck2 size={20} aria-hidden="true" />
                <strong>No Evidence Passports stored yet.</strong>
                <span>Passports saved via POST /api/evidence/passports will appear here for inspection and integrity checks.</span>
              </div>
            )}

            {passports.length > 0 && (
              <ul className="mc-list">
                {passports.map((p) => {
                  const verifyRes = passportVerifyResults[p.id];
                  const verifyErr = passportVerifyErrors[p.id];
                  return (
                    <li key={p.id} className="mc-item">
                      <div className="mc-item-head">
                        <div className="mc-item-title">
                          <span className="mc-mono">{p.id}</span>
                          <span className="mc-badge" data-tone={outcomeTone(p.outcome)}>
                            {p.outcomeLabel}
                          </span>
                          <span className="mc-badge" data-tone={p.signature ? 'accent' : 'neutral'}>
                            {p.signature ? `Signed (${p.signature.algorithm})` : 'Unsigned'}
                          </span>
                        </div>
                        <span className="mc-hint">{formatTime(p.createdAt)}</span>
                      </div>

                      <div className="mc-hint mc-mono">
                        Commit: {shortHash(p.baseCommit, 12)} · Model: {p.model.provider}/{p.model.model} · Files:{' '}
                        {p.changedFiles.length} · Digest: {shortHash(p.manifestDigest, 16)}
                        {p.baselineCheck ? ` · Baseline exit: ${String(p.baselineCheck.exitCode)}` : ''}
                        {p.candidateCheck ? ` · Candidate exit: ${String(p.candidateCheck.exitCode)}` : ''}
                      </div>

                      {p.warningSignals.length > 0 && (
                        <div className="mc-callout" data-tone="warn">
                          <strong>{p.warningSignals.length} heuristic warning signal(s)</strong>
                          <span>{p.warningDisclaimer}</span>
                          <ul className="mc-sublist">
                            {p.warningSignals.map((w, i) => (
                              <li key={i}>
                                <code className="mc-mono">{w.path}</code> ({w.severity}): {w.message}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="mc-row">
                        <div className="mc-field mc-field-sm">
                          <label className="mc-label" htmlFor={`${uid}-ps-${p.id}`}>
                            Optional HMAC secret key for verification
                          </label>
                          <input
                            id={`${uid}-ps-${p.id}`}
                            type="password"
                            className="mc-input"
                            autoComplete="off"
                            placeholder="Leave blank for digest-only check"
                            value={passportSecrets[p.id] ?? ''}
                            onChange={(e) =>
                              setPassportSecrets((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                          />
                        </div>
                        <button
                          type="button"
                          className="mc-btn mc-btn-sm"
                          disabled={verifyingPassportId === p.id}
                          onClick={() => void handleVerifyPassport(p.id)}
                        >
                          <ShieldCheck size={13} aria-hidden="true" />
                          {verifyingPassportId === p.id ? 'Verifying…' : 'Verify Integrity'}
                        </button>
                      </div>

                      {verifyErr && (
                        <div className="mc-callout" data-tone="bad" role="alert">
                          {verifyErr}
                        </div>
                      )}

                      {verifyRes && (
                        <div className="mc-callout" data-tone={verifyRes.valid ? 'good' : 'bad'}>
                          <strong>Integrity check: {verifyRes.valid ? 'VALID' : 'INVALID'}</strong>
                          <span className="mc-mono">
                            digestValid: {String(verifyRes.digestValid)} · signatureValid:{' '}
                            {verifyRes.signatureValid === null ? 'unsigned / skipped' : String(verifyRes.signatureValid)}
                          </span>
                          {verifyRes.errors.length > 0 && (
                            <ul className="mc-sublist">
                              {verifyRes.errors.map((err, i) => (
                                <li key={i}>{err}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </article>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 4: SIMULATION RISK LAB                                        */}
      {/* ================================================================= */}
      <div
        role="tabpanel"
        aria-labelledby={`${uid}-tab-risk`}
        hidden={activeTab !== 'risk'}
      >
        <div className="mc-panel-body">
          <div className="mc-callout" data-tone="warn">
            <strong>Simulation-Only Safety Gate</strong>
            <span>{riskResult?.disclaimer ?? STATIC_RISK_DISCLAIMER}</span>
          </div>

          <article className="mc-card">
            <div className="mc-card-head">
              <div>
                <h3 className="mc-card-title">
                  <Scale size={16} aria-hidden="true" />
                  Deterministic Trade Risk Validator
                </h3>
                <p className="mc-card-desc">
                  Evaluates order proposals against hard position, loss, drawdown, and Emergency Stop rules via{' '}
                  <code className="mc-mono">POST /api/trust/risk-check</code>. Defaults strictly to{' '}
                  <code className="mc-mono">simulation</code>.
                </p>
              </div>
              <span className="mc-badge" data-tone={riskMode === 'simulation' ? 'accent' : 'bad'}>
                Mode: {riskMode}
              </span>
            </div>

            <form className="mc-form" onSubmit={(e) => void handleRiskCheck(e)}>
              <div className="mc-row">
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-sym`}>
                    Symbol
                  </label>
                  <input
                    id={`${uid}-rk-sym`}
                    className="mc-input mc-mono"
                    value={riskSymbol}
                    onChange={(e) => setRiskSymbol(e.target.value)}
                    required
                  />
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-side`}>
                    Side
                  </label>
                  <select
                    id={`${uid}-rk-side`}
                    className="mc-select"
                    value={riskSide}
                    onChange={(e) => setRiskSide(e.target.value as TradeSide)}
                  >
                    <option value="buy">buy</option>
                    <option value="sell">sell</option>
                  </select>
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-notional`}>
                    Order Notional (USD)
                  </label>
                  <input
                    id={`${uid}-rk-notional`}
                    type="number"
                    min="0.01"
                    step="any"
                    className="mc-input mc-mono"
                    value={riskNotionalUsd}
                    onChange={(e) => setRiskNotionalUsd(e.target.value)}
                    required
                  />
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-mode`}>
                    Execution Mode
                  </label>
                  <select
                    id={`${uid}-rk-mode`}
                    className="mc-select"
                    value={riskMode}
                    onChange={(e) => setRiskMode(e.target.value as TradeMode)}
                  >
                    <option value="simulation">simulation (default)</option>
                    <option value="live">live (strictly gated)</option>
                  </select>
                </div>
              </div>

              {riskMode === 'live' && (
                <div className="mc-callout" data-tone="bad">
                  <strong>Live mode is hard-blocked unless both gates pass.</strong>
                  <div className="mc-checkbox-row">
                    <label className="mc-check" htmlFor={`${uid}-rk-live-appr`}>
                      <input
                        id={`${uid}-rk-live-appr`}
                        type="checkbox"
                        checked={riskLiveApproved}
                        onChange={(e) => setRiskLiveApproved(e.target.checked)}
                      />
                      <span>Explicit human live-execution approval</span>
                    </label>
                    <label className="mc-check" htmlFor={`${uid}-rk-rules`}>
                      <input
                        id={`${uid}-rk-rules`}
                        type="checkbox"
                        checked={riskRulesVerified}
                        onChange={(e) => setRiskRulesVerified(e.target.checked)}
                      />
                      <span>Provider rules verified</span>
                    </label>
                  </div>
                </div>
              )}

              <hr className="mc-divider" />
              <span className="mc-label">Risk Limits</span>
              <div className="mc-row">
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-maxorder`}>
                    Max Order (USD)
                  </label>
                  <input
                    id={`${uid}-rk-maxorder`}
                    type="number"
                    min="0.01"
                    step="any"
                    className="mc-input mc-mono"
                    value={riskMaxOrderUsd}
                    onChange={(e) => setRiskMaxOrderUsd(e.target.value)}
                    required
                  />
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-maxpos`}>
                    Max Position (%)
                  </label>
                  <input
                    id={`${uid}-rk-maxpos`}
                    type="number"
                    min="0.01"
                    max="100"
                    step="any"
                    className="mc-input mc-mono"
                    value={riskMaxPositionPct}
                    onChange={(e) => setRiskMaxPositionPct(e.target.value)}
                    required
                  />
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-maxloss`}>
                    Max Daily Loss (%)
                  </label>
                  <input
                    id={`${uid}-rk-maxloss`}
                    type="number"
                    min="0.01"
                    max="100"
                    step="any"
                    className="mc-input mc-mono"
                    value={riskMaxDailyLossPct}
                    onChange={(e) => setRiskMaxDailyLossPct(e.target.value)}
                    required
                  />
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-maxdd`}>
                    Max Drawdown (%)
                  </label>
                  <input
                    id={`${uid}-rk-maxdd`}
                    type="number"
                    min="0.01"
                    max="100"
                    step="any"
                    className="mc-input mc-mono"
                    value={riskMaxDrawdownPct}
                    onChange={(e) => setRiskMaxDrawdownPct(e.target.value)}
                    required
                  />
                </div>
              </div>

              <hr className="mc-divider" />
              <span className="mc-label">Simulated Portfolio State</span>
              <div className="mc-row">
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-eq`}>
                    Equity (USD)
                  </label>
                  <input
                    id={`${uid}-rk-eq`}
                    type="number"
                    min="0.01"
                    step="any"
                    className="mc-input mc-mono"
                    value={riskEquityUsd}
                    onChange={(e) => setRiskEquityUsd(e.target.value)}
                    required
                  />
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-curpos`}>
                    Current Position (USD)
                  </label>
                  <input
                    id={`${uid}-rk-curpos`}
                    type="number"
                    step="any"
                    className="mc-input mc-mono"
                    value={riskCurrentPosUsd}
                    onChange={(e) => setRiskCurrentPosUsd(e.target.value)}
                  />
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-curloss`}>
                    Daily Loss (%)
                  </label>
                  <input
                    id={`${uid}-rk-curloss`}
                    type="number"
                    min="0"
                    step="any"
                    className="mc-input mc-mono"
                    value={riskDailyLossPct}
                    onChange={(e) => setRiskDailyLossPct(e.target.value)}
                  />
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-curdd`}>
                    Drawdown (%)
                  </label>
                  <input
                    id={`${uid}-rk-curdd`}
                    type="number"
                    min="0"
                    step="any"
                    className="mc-input mc-mono"
                    value={riskDrawdownPct}
                    onChange={(e) => setRiskDrawdownPct(e.target.value)}
                  />
                </div>
              </div>

              <div className="mc-row">
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-strat`}>
                    Strategy ID (optional)
                  </label>
                  <input
                    id={`${uid}-rk-strat`}
                    className="mc-input"
                    placeholder="e.g. momentum-sim-v1"
                    value={riskStrategyId}
                    onChange={(e) => setRiskStrategyId(e.target.value)}
                  />
                </div>
                <div className="mc-field">
                  <label className="mc-label" htmlFor={`${uid}-rk-rat`}>
                    Rationale (optional)
                  </label>
                  <input
                    id={`${uid}-rk-rat`}
                    className="mc-input"
                    placeholder="Optional note recorded with evaluation request"
                    value={riskRationale}
                    onChange={(e) => setRiskRationale(e.target.value)}
                  />
                </div>
              </div>

              <div className="mc-checkbox-row">
                <label className="mc-check" htmlFor={`${uid}-rk-estop`}>
                  <input
                    id={`${uid}-rk-estop`}
                    type="checkbox"
                    checked={riskOverrideStop}
                    onChange={(e) => setRiskOverrideStop(e.target.checked)}
                  />
                  <span>Simulate Emergency Stop engaged (server also enforces live stop state)</span>
                </label>
              </div>

              <div className="mc-actions">
                <button type="submit" className="mc-btn mc-btn-primary" disabled={riskBusy}>
                  <Scale size={14} aria-hidden="true" />
                  {riskBusy ? 'Validating…' : 'Validate Risk Proposal'}
                </button>
              </div>
            </form>

            {riskError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                {riskError}
              </div>
            )}

            {riskResult && (
              <div className="mc-form">
                <hr className="mc-divider" />
                <div className="mc-actions">
                  <span className="mc-badge" data-tone={riskResult.allowed ? 'good' : 'bad'}>
                    {riskResult.allowed ? (
                      <CheckCircle2 size={12} aria-hidden="true" />
                    ) : (
                      <XCircle size={12} aria-hidden="true" />
                    )}
                    {riskResult.allowed ? 'ALLOWED' : 'BLOCKED'} · executionMode: {riskResult.executionMode}
                  </span>
                  <span className="mc-hint">Evaluated: {formatTime(riskResult.evaluatedAt)}</span>
                </div>

                <div className="mc-grid-stats">
                  <div className="mc-stat">
                    <span className="mc-stat-label">Order USD</span>
                    <span className="mc-stat-value">{formatUsd(riskResult.metrics.orderUsd)}</span>
                  </div>
                  <div className="mc-stat">
                    <span className="mc-stat-label">Projected Position</span>
                    <span className="mc-stat-value">{formatUsd(riskResult.metrics.projectedPositionUsd)}</span>
                  </div>
                  <div className="mc-stat">
                    <span className="mc-stat-label">Projected Position %</span>
                    <span className="mc-stat-value">
                      {Number.isFinite(riskResult.metrics.projectedPositionPct)
                        ? `${riskResult.metrics.projectedPositionPct.toFixed(2)}%`
                        : '∞'}
                    </span>
                  </div>
                  <div className="mc-stat">
                    <span className="mc-stat-label">Daily Loss %</span>
                    <span className="mc-stat-value">{riskResult.metrics.dailyLossPct.toFixed(2)}%</span>
                  </div>
                  <div className="mc-stat">
                    <span className="mc-stat-label">Drawdown %</span>
                    <span className="mc-stat-value">{riskResult.metrics.drawdownPct.toFixed(2)}%</span>
                  </div>
                </div>

                {riskResult.violations.length === 0 ? (
                  <div className="mc-callout" data-tone="good">
                    <strong>No deterministic violations.</strong>
                    <span>All configured risk limits and mode gates passed for this simulation check.</span>
                  </div>
                ) : (
                  <div className="mc-callout" data-tone="bad">
                    <strong>{riskResult.violations.length} Deterministic Violation(s)</strong>
                    <ul className="mc-sublist">
                      {riskResult.violations.map((v, i) => (
                        <li key={`${v.code}-${i}`}>
                          <code className="mc-mono">{v.code}</code>: {v.message}
                          {v.limit !== undefined || v.observed !== undefined
                            ? ` (observed: ${v.observed ?? '—'}, limit: ${v.limit ?? '—'})`
                            : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mc-callout">
                  <strong>Non-Promissory Disclaimer</strong>
                  <span>{riskResult.disclaimer}</span>
                </div>
              </div>
            )}
          </article>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 5: OPERATIONS & SUITES                                        */}
      {/* ================================================================= */}
      <div
        id={`${uid}-panel-suites`}
        role="tabpanel"
        aria-labelledby={`${uid}-tab-suites`}
        hidden={activeTab !== 'suites'}
      >
        {activeTab === 'suites' && <MissionSuitesTab />}
      </div>
    </section>
  );
}
