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
import '../styles/next-mission.css';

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
  { id: 'overview', label: 'Safety', shortLabel: 'Safety' },
  { id: 'privacy', label: 'Privacy and memory', shortLabel: 'Privacy' },
  { id: 'evidence', label: 'Code checks', shortLabel: 'Code checks' },
  { id: 'risk', label: 'Trading practice', shortLabel: 'Trading' },
  { id: 'suites', label: 'Tools', shortLabel: 'Tools' },
] as const;

const CRISIS_REGIONS: readonly CrisisRegion[] = ['AU', 'US', 'UK', 'NZ', 'GLOBAL'];
const CORTEX_SOURCES: readonly { value: CortexSource; label: string }[] = [
  { value: 'explicit_user', label: 'You told U1' },
  { value: 'project_config', label: 'Project settings' },
  { value: 'accepted_review', label: 'A review you accepted' },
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
  'Practice runs and these checks are safety rails only. They cannot promise a good trade or a profit, they do not predict the market, and they are not financial advice.';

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
    return err.message;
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

const PLAIN_STATUS: Record<string, string> = {
  active: 'Running',
  running: 'Running',
  paused: 'Paused',
  completed: 'Done',
  killed: 'Stopped',
  failed: 'Failed',
  cancelled: 'Cancelled',
  pending: 'Waiting',
  queued: 'Waiting',
  ready: 'Ready',
  blocked: 'Blocked',
  interrupted: 'Interrupted',
  awaiting_approval: 'Needs your OK',
  engaged: 'Stopped',
  released: 'Released',
  simulation: 'Practice',
  live: 'Real money',
  allow: 'Allowed',
  block: 'Blocked',
  warn: 'Allowed with a warning',
  not_evaluated: 'Not checked',
  incomplete: 'Incomplete',
  timed_out: 'Ran out of time',
  regression: 'Broke something',
  fail_to_pass: 'Fixed',
  pass_to_pass: 'Still working',
  baseline_unknown: 'No before picture',
  review_required: 'Needs a review',
};

/** Turns a raw status word into plain words for people. */
function plainStatus(value: string | null | undefined): string {
  if (!value) return '—';
  const known = PLAIN_STATUS[value];
  if (known) return known;
  const words = value.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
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
    message: 'Everything here is up to date.',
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
  const [killReason, setKillReason] = useState('Stopped from Mission Control');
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
      notify('Say why you are stopping U1 first.', 'error');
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
        'U1 is stopped. Keep the unlock code shown below so you can start it again.',
        'success',
      );
    } catch (err) {
      notify(`Could not stop U1: ${formatErr(err)}`, 'error');
    } finally {
      setStopBusy(false);
    }
  };

  const handleReleaseStop = async (event: FormEvent) => {
    event.preventDefault();
    const actor = releaseActor.trim();
    const code = releaseCode.trim();
    if (!actor || !code) {
      notify('Enter the unlock code to start U1 again.', 'error');
      return;
    }
    setStopBusy(true);
    try {
      const result = await releaseEmergencyStop(actor, code);
      setLastIssuedCode(null);
      setReleaseCode('');
      setTrustStatus((prev) => (prev ? { ...prev, emergencyStop: result.status } : prev));
      void loadTrustStatus();
      notify('U1 is running again.', 'success');
    } catch (err) {
      notify(`Could not start U1 again: ${formatErr(err)}`, 'error');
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
      notify('Unlock code copied.', 'info');
    } catch {
      notify('Could not copy. Select the unlock code and copy it yourself.', 'error');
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
        notify('Plan paused.', 'success');
      } else if (action === 'resume') {
        await resumeCollectiveGraph(graphId, 'human');
        notify('Plan running again.', 'success');
      } else {
        const cleanReason = reasonText?.trim() || 'Stopped from Mission Control';
        await killCollectiveGraph(graphId, cleanReason, 'human');
        setKillDraftId(null);
        notify('Plan stopped for good.', 'success');
      }
      await loadCollectiveGraphs();
    } catch (err) {
      notify(`Could not ${action === 'kill' ? 'stop' : action} the plan: ${formatErr(err)}`, 'error');
    } finally {
      setGraphBusyId(null);
    }
  };

  const handleApproveNode = async (graphId: string, nodeId: string) => {
    const id = approverId.trim();
    if (!id) {
      notify('Add your name under Advanced before you approve a step.', 'error');
      return;
    }
    setGraphBusyId(graphId);
    try {
      await approveCollectiveNode(graphId, nodeId, {
        kind: 'human',
        id,
        ...(approverReason.trim() ? { reason: approverReason.trim() } : {}),
      });
      notify('Step approved.', 'success');
      await loadCollectiveGraphs();
    } catch (err) {
      notify(`Could not approve the step: ${formatErr(err)}`, 'error');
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
      setCortexError('Leave the filter empty to see everything, or type global, or project: followed by a project name.');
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
      setDlpError('Enter where the text would be sent.');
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
        res.allowed
          ? `Safe to send${res.findings.length ? `, with ${res.findings.length} thing(s) to note` : ''}.`
          : `Not safe to send: ${res.findings.length} problem(s) found.`,
        res.allowed ? 'success' : 'error',
      );
    } catch (err) {
      const msg = formatErr(err);
      setDlpError(msg);
      notify(`Could not check the text: ${msg}`, 'error');
    } finally {
      setDlpBusy(false);
    }
  };

  const handleAddCortex = async (event: FormEvent) => {
    event.preventDefault();
    const scope = cortexAddScope.trim();
    const key = cortexAddKey.trim();
    if (!scope || (scope !== 'global' && !/^project:[A-Za-z0-9._-]{1,120}$/.test(scope))) {
      setCortexError('Choose where this applies: global, or project: followed by a project name (letters, numbers, dots, dashes).');
      return;
    }
    if (!key) {
      setCortexError('Give the memory a short name.');
      return;
    }

    let parsedValue: CortexValue = cortexAddValue;
    if (cortexAddFormat === 'json') {
      try {
        const candidate = JSON.parse(cortexAddValue) as unknown;
        if (candidate === null) {
          setCortexError('The structured value cannot be empty.');
          return;
        }
        parsedValue = candidate as CortexValue;
      } catch {
        setCortexError('That structured value has a typo. Switch to plain text or fix it.');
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
        notify(`U1 did not save this memory (${res.reason ?? 'memory is turned off'}).`, 'info');
      } else {
        setCortexAddKey('');
        setCortexAddValue('');
        setCortexAddNote('');
        notify(`Saved "${key}" to memory.`, 'success');
      }
      await Promise.all([loadCortexEntries(), loadTrustStatus()]);
    } catch (err) {
      const msg = formatErr(err);
      setCortexError(msg);
      notify(`Could not save to memory: ${msg}`, 'error');
    } finally {
      setCortexAddBusy(false);
    }
  };

  const handleDeleteCortex = async (entry: CortexEntry) => {
    setCortexDeletingId(entry.id);
    setCortexError(null);
    try {
      await deleteCortex(entry.id);
      notify(`Forgot "${entry.key}".`, 'success');
      await Promise.all([loadCortexEntries(), loadTrustStatus()]);
    } catch (err) {
      const msg = formatErr(err);
      setCortexError(msg);
      notify(`Could not forget that memory: ${msg}`, 'error');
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
          ? 'Support contacts are shown below.'
          : 'No signs that someone needs urgent help.',
        res.detected ? 'info' : 'success',
      );
    } catch (err) {
      const msg = formatErr(err);
      setCrisisError(msg);
      notify(`Could not run the check: ${msg}`, 'error');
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
      setEvIndexError('Enter the folder that holds your project.');
      return;
    }
    setEvIndexBusy(true);
    setEvIndexError(null);
    try {
      const res = await indexWorkspace(root, { topSymbolsLimit: 20 });
      setEvIndexResult(res);
      notify(
        `Read ${res.stats.fileCount} files.`,
        'success',
      );
    } catch (err) {
      const msg = formatErr(err);
      setEvIndexError(msg);
      notify(`Could not read the project: ${msg}`, 'error');
    } finally {
      setEvIndexBusy(false);
    }
  };

  const handleSearchEvidence = async (event: FormEvent) => {
    event.preventDefault();
    const query = evQuery.trim();
    if (!query) {
      setEvSearchError('Type a word or a name to look for.');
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
      notify(`Found ${res.symbols.length} match(es) for "${query}".`, 'info');
    } catch (err) {
      const msg = formatErr(err);
      setEvSearchError(msg);
      notify(`Search did not work: ${msg}`, 'error');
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
        result.valid ? 'This record has not been changed.' : 'This record may have been changed.',
        result.valid ? 'success' : 'error',
      );
    } catch (err) {
      const msg = formatErr(err);
      setPassportVerifyErrors((prev) => ({ ...prev, [id]: msg }));
      notify(`Could not check the record: ${msg}`, 'error');
    } finally {
      setVerifyingPassportId(null);
    }
  };

  const handleManualVerify = async (event: FormEvent) => {
    event.preventDefault();
    const id = manualVerifyId.trim();
    if (!id) {
      setManualVerifyError('Enter the record number to check.');
      return;
    }
    setManualVerifyBusy(true);
    setManualVerifyError(null);
    try {
      const result = await verifyPassportById(id, manualVerifySecret.trim() || undefined);
      setManualVerifyResult(result);
      notify(
        result.valid ? 'This record has not been changed.' : 'This record may have been changed.',
        result.valid ? 'success' : 'error',
      );
    } catch (err) {
      const msg = formatErr(err);
      setManualVerifyError(msg);
      setManualVerifyResult(null);
      notify(`Could not check the record: ${msg}`, 'error');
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
      setRiskError('Enter a ticker, such as AAPL.');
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
      setRiskError('Trade size, account size and every limit need to be numbers above zero.');
      return;
    }
    if (maxPositionPct > 100 || maxDailyLossPct > 100 || maxDrawdownPct > 100) {
      setRiskError('Percent limits need to be between 0 and 100.');
      return;
    }
    if (
      !Number.isFinite(currentPositionUsd) ||
      !Number.isFinite(dailyLossPct) ||
      dailyLossPct < 0 ||
      !Number.isFinite(drawdownPct) ||
      drawdownPct < 0
    ) {
      setRiskError('Check the numbers: today\'s loss and the drop from the peak cannot be below zero.');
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
          ? `This trade is within your limits (${plainStatus(res.executionMode).toLowerCase()}).`
          : `This trade breaks ${res.violations.length} of your limits.`,
        res.allowed ? 'success' : 'error',
      );
    } catch (err) {
      const msg = formatErr(err);
      setRiskError(msg);
      notify(`Could not run the check: ${msg}`, 'error');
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
            Safety switches, approvals, memory and a record of what U1 did.
          </p>
        </div>
        <div className="mc-actions">
          {trustStatus && (
            <span className="mc-badge" data-tone={isStopEngaged ? 'bad' : 'good'}>
              {isStopEngaged ? <OctagonX size={13} aria-hidden="true" /> : <CheckCircle2 size={13} aria-hidden="true" />}
              {isStopEngaged ? 'U1 is stopped' : 'All good'}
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
                  Safety at a glance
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
                  <strong>Could not load the safety summary.</strong>
                  <span>{trustError}</span>
                </div>
              )}

              {trustLoading && !trustStatus && (
                <div className="mc-empty">Loading…</div>
              )}

              {trustStatus && (
                <>
                  <div className="mc-grid-stats">
                    <div className="mc-stat">
                      <span className="mc-stat-label">Emergency stop</span>
                      <span className="mc-stat-value">
                        {trustStatus.emergencyStop.engaged ? 'On, U1 is stopped' : 'Off'}
                      </span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Private info check</span>
                      <span className="mc-stat-value">
                        {trustStatus.privacyLens.dlpEnabled ? 'On' : 'Off'}
                      </span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Trading starts in</span>
                      <span className="mc-stat-value">{plainStatus(trustStatus.financialRiskGate.defaultMode)}</span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Things U1 remembers</span>
                      <span className="mc-stat-value">
                        {trustStatus.cortex.enabled ? trustStatus.cortex.activeEntries : 'Memory off'}
                      </span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Memories that disagree</span>
                      <span className="mc-stat-value">{trustStatus.cortex.conflictCount}</span>
                    </div>
                  </div>

                  <div className="mc-actions">
                    <span className="mc-badge" data-tone={trustStatus.privacyLens.blocksLocalToCloudViolations ? 'good' : 'warn'}>
                      {trustStatus.privacyLens.blocksLocalToCloudViolations
                        ? 'Local-only work stays on this computer'
                        : 'Local-only work can reach the cloud'}
                    </span>
                    <span className="mc-badge" data-tone={trustStatus.financialRiskGate.requiresExplicitLiveApproval ? 'good' : 'warn'}>
                      {trustStatus.financialRiskGate.requiresExplicitLiveApproval
                        ? 'Real-money trades need your OK'
                        : 'Real-money trades do not ask first'}
                    </span>
                  </div>

                  <details className="mc-advanced">
                    <summary>Advanced</summary>
                    <div className="mc-advanced-body">
                      <span>People and apps told when U1 stops: {trustStatus.emergencyStop.subscriberCount}</span>
                      <span>Support contacts for: {trustStatus.humanSafety.supportedRegions.join(', ')}</span>
                      {Object.keys(trustStatus.cortex.byScope).length > 0 && (
                        <span>
                          Memory by place:{' '}
                          {Object.entries(trustStatus.cortex.byScope)
                            .map(([scope, count]) => `${scope} (${count})`)
                            .join(', ')}
                        </span>
                      )}
                    </div>
                  </details>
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
                  Emergency stop
                </h3>
                <span className="mc-badge" data-tone={isStopEngaged ? 'bad' : 'good'}>
                  {isStopEngaged ? 'Stopped' : 'Ready'}
                </span>
              </div>

              {isStopEngaged && trustStatus && (
                <div className="mc-callout" data-tone="bad" role="alert">
                  <strong>U1 has stopped everything it was doing.</strong>
                  <span>
                    Stopped {formatTime(trustStatus.emergencyStop.engagedAt)}: {trustStatus.emergencyStop.reason ?? 'no reason given'}.
                    {trustStatus.emergencyStop.actor ? ` By ${trustStatus.emergencyStop.actor}.` : ''}
                  </span>
                </div>
              )}

              {lastIssuedCode && (
                <div className="mc-callout" data-tone="warn">
                  <div className="mc-item-head">
                    <strong>Your unlock code</strong>
                    <button type="button" className="mc-btn mc-btn-sm" onClick={() => void copyStopCode()}>
                      {codeCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                      {codeCopied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <code className="mc-mono">{lastIssuedCode}</code>
                  <span className="mc-hint">
                    Keep this code. You need it to start U1 again, and it is only shown once.
                  </span>
                </div>
              )}

              {!isStopEngaged ? (
                <form className="mc-form" onSubmit={(e) => void handleEngageStop(e)}>
                  <p className="mc-card-desc">
                    Stops everything U1 is doing right away. You get a code to start it again.
                  </p>
                  <div className="mc-field">
                    <label className="mc-label" htmlFor={`${uid}-stop-reason`}>
                      Why are you stopping U1?
                    </label>
                    <input
                      id={`${uid}-stop-reason`}
                      className="mc-input"
                      placeholder="For example, it keeps repeating the same step"
                      value={stopReason}
                      onChange={(e) => setStopReason(e.target.value)}
                      required
                    />
                  </div>
                  <details className="mc-advanced">
                    <summary>Advanced</summary>
                    <div className="mc-field mc-field-sm">
                      <label className="mc-label" htmlFor={`${uid}-stop-actor`}>
                        Who is stopping it
                      </label>
                      <input
                        id={`${uid}-stop-actor`}
                        className="mc-input"
                        value={stopActor}
                        onChange={(e) => setStopActor(e.target.value)}
                      />
                    </div>
                  </details>
                  <div className="mc-actions">
                    <button type="submit" className="mc-btn mc-btn-danger" disabled={stopBusy}>
                      <OctagonX size={14} aria-hidden="true" />
                      {stopBusy ? 'Stopping…' : 'Stop U1 now'}
                    </button>
                  </div>
                </form>
              ) : (
                <form className="mc-form" onSubmit={(e) => void handleReleaseStop(e)}>
                  {!lastIssuedCode && (
                    <p className="mc-hint">
                      U1 was stopped somewhere else. Enter the unlock code you were given to start it again.
                    </p>
                  )}
                  <div className="mc-field">
                    <label className="mc-label" htmlFor={`${uid}-rel-code`}>
                      Unlock code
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
                  <details className="mc-advanced">
                    <summary>Advanced</summary>
                    <div className="mc-field mc-field-sm">
                      <label className="mc-label" htmlFor={`${uid}-rel-actor`}>
                        Who is starting it again
                      </label>
                      <input
                        id={`${uid}-rel-actor`}
                        className="mc-input"
                        value={releaseActor}
                        onChange={(e) => setReleaseActor(e.target.value)}
                      />
                    </div>
                  </details>
                  <div className="mc-actions">
                    <button type="submit" className="mc-btn mc-btn-good" disabled={stopBusy}>
                      <CheckCircle2 size={14} aria-hidden="true" />
                      {stopBusy ? 'Starting…' : 'Start U1 again'}
                    </button>
                  </div>
                </form>
              )}

              {trustStatus && trustStatus.emergencyStop.history.length > 0 && (
                <>
                  <hr className="mc-divider" />
                  <div className="mc-hint">
                    Recent stops and starts
                  </div>
                  <ul className="mc-list">
                    {trustStatus.emergencyStop.history
                      .slice(-4)
                      .reverse()
                      .map((ev, i) => (
                        <li key={`${ev.timestamp}-${i}`} className="mc-item">
                          <div className="mc-item-head">
                            <span className="mc-badge" data-tone={ev.type === 'engaged' ? 'bad' : 'good'}>
                              {plainStatus(ev.type)}
                            </span>
                            <span className="mc-hint">{formatTime(ev.timestamp)}</span>
                          </div>
                          <span>
                            {ev.reason}
                            {ev.actor ? <span className="mc-hint"> · by {ev.actor}</span> : null}
                          </span>
                        </li>
                      ))}
                  </ul>
                </>
              )}
            </article>
          </div>

          {/* Shared task plans (collective task graphs) */}
          <article className="mc-card">
            <div className="mc-card-head">
              <div>
                <h3 className="mc-card-title">
                  <GitBranch size={16} aria-hidden="true" />
                  Shared task plans
                </h3>
                <p className="mc-card-desc">
                  Bigger jobs U1 splits into steps. Pause or stop a plan, and approve steps that wait for you.
                </p>
              </div>
              <button
                type="button"
                className="mc-btn mc-btn-sm"
                onClick={() => void loadCollectiveGraphs()}
                disabled={graphsLoading}
              >
                <RefreshCw size={12} aria-hidden="true" className={graphsLoading ? 'mc-spin' : undefined} />
                Refresh
              </button>
            </div>

            {graphsError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                <strong>Could not load your plans.</strong>
                <span>{graphsError}</span>
              </div>
            )}

            {graphsLoading && graphs.length === 0 && (
              <div className="mc-empty">Loading plans…</div>
            )}

            {!graphsLoading && !graphsError && graphs.length === 0 && (
              <div className="mc-empty">
                <GitBranch size={20} aria-hidden="true" />
                <strong>No plans yet.</strong>
                <span>When U1 splits a big job into steps, the plan shows up here.</span>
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
                          <span className="mc-badge" data-tone={graphStatusTone(g.status)}>
                            {plainStatus(g.status)}
                          </span>
                          {chain && !chain.valid && (
                            <span className="mc-badge" data-tone="bad">
                              <XCircle size={12} aria-hidden="true" />
                              History may have been changed
                            </span>
                          )}
                          {awaitingCount > 0 && (
                            <span className="mc-badge" data-tone="warn">
                              {awaitingCount} waiting for your OK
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
                              Stop for good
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
                            Steps ({g.totalNodes})
                          </button>
                        </div>
                      </div>

                      <div className="mc-actions">
                        <span className="mc-hint">
                          Spent {formatUsd(g.spentUsd)}
                          {g.budgetCapUsd !== null ? ` of ${formatUsd(g.budgetCapUsd)}` : ''} · Updated{' '}
                          {formatTime(g.updatedAt)}
                        </span>
                      </div>

                      <div className="mc-weight-row">
                        {Object.entries(g.nodeCounts)
                          .filter(([, count]) => count > 0)
                          .map(([status, count]) => (
                            <span key={status} className="mc-badge" data-tone={nodeStatusTone(status)}>
                              {plainStatus(status)}: {count}
                            </span>
                          ))}
                      </div>

                      {g.killReason && (
                        <div className="mc-callout" data-tone="bad">
                          Why it was stopped: {g.killReason}
                        </div>
                      )}

                      {detailErr && (
                        <div className="mc-callout" data-tone="warn">
                          Could not load the steps for this plan.
                        </div>
                      )}

                      <details className="mc-advanced">
                        <summary>Advanced</summary>
                        <div className="mc-advanced-body">
                          <span>Plan id: <code className="mc-mono">{g.id}</code></span>
                          <span>Steps that can run at once: {g.maxConcurrency}</span>
                          <span>
                            History check:{' '}
                            {chain
                              ? chain.valid
                                ? `${chain.count} receipts, none changed`
                                : `receipt chain broken at #${chain.brokenAt ?? '?'}`
                              : detailErr
                                ? 'could not run'
                                : 'checking…'}
                          </span>
                          {detailErr && <span>Error: {detailErr}</span>}
                        </div>
                      </details>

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
                            Stop &ldquo;{g.title}&rdquo; for good? It cannot be restarted. Say why:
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
                              Stop for good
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
                            <details className="mc-advanced">
                              <summary>Advanced: approval details</summary>
                              <div className="mc-row">
                                <div className="mc-field mc-field-sm">
                                  <label className="mc-label" htmlFor={`${uid}-appr-id-${g.id}`}>
                                    Your name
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
                                    Note
                                  </label>
                                  <input
                                    id={`${uid}-appr-reason-${g.id}`}
                                    className="mc-input"
                                    value={approverReason}
                                    onChange={(e) => setApproverReason(e.target.value)}
                                  />
                                </div>
                              </div>
                            </details>
                          )}
                          <ul className="mc-list">
                            {detail.nodes.map((node) => (
                              <li key={node.id} className="mc-item">
                                <div className="mc-item-head">
                                  <div className="mc-item-title">
                                    <span>{node.title}</span>
                                    <span className="mc-badge" data-tone={nodeStatusTone(node.status)}>
                                      {plainStatus(node.status)}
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
                                      Approve
                                    </button>
                                  )}
                                </div>
                                {node.approvedBy && (
                                  <span className="mc-hint">Approved by {node.approvedBy}</span>
                                )}
                                {node.errorMessage && (
                                  <span className="mc-hint" style={{ color: 'var(--bad)' }}>
                                    Something went wrong: {node.errorMessage}
                                  </span>
                                )}
                                <details className="mc-advanced">
                                  <summary>Advanced</summary>
                                  <div className="mc-advanced-body">
                                    <span>Step id: <code className="mc-mono">{node.id}</code></span>
                                    <span>Role: {node.role}</span>
                                    <span>Tries: {node.retryCount} of {node.maxRetries}</span>
                                    {node.dependsOn.length > 0 && <span>Waits for: {node.dependsOn.join(', ')}</span>}
                                  </div>
                                </details>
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

          {/* Model choice (Intelligence Router policies and benchmarks) */}
          <article className="mc-card">
            <div className="mc-card-head">
              <div>
                <h3 className="mc-card-title">
                  <Route size={16} aria-hidden="true" />
                  How U1 picks a model
                </h3>
                <p className="mc-card-desc">
                  The rules U1 uses to choose a model for each job, and how each model has really done so far.
                </p>
              </div>
              <div className="mc-actions">
                {activeDefaultPolicy && (
                  <span className="mc-badge" data-tone="accent">
                    In use: {policies.find((p) => p.name === activeDefaultPolicy)?.label ?? activeDefaultPolicy}
                  </span>
                )}
                <button
                  type="button"
                  className="mc-btn mc-btn-sm"
                  onClick={() => void loadRouterData()}
                  disabled={routerLoading}
                >
                  <RefreshCw size={12} aria-hidden="true" className={routerLoading ? 'mc-spin' : undefined} />
                  Refresh
                </button>
              </div>
            </div>

            {routerError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                <strong>Could not load model choice.</strong>
                <span>{routerError}</span>
              </div>
            )}

            {routerLoading && policies.length === 0 && (
              <div className="mc-empty">Loading…</div>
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
                              In use
                            </span>
                          )}
                          <span className="mc-badge" data-tone={policy.allowCloud ? 'warn' : 'good'}>
                            {policy.allowCloud ? 'Can use the cloud' : 'This computer only'}
                          </span>
                        </div>
                      </div>
                      <span className="mc-hint">{policy.description}</span>
                      <details className="mc-advanced">
                        <summary>Advanced</summary>
                        <div className="mc-weight-row">
                          {Object.entries(policy.weights).map(([k, v]) => (
                            <span key={k} className="mc-badge mc-mono">
                              {k}: {(v * 100).toFixed(0)}%
                            </span>
                          ))}
                        </div>
                      </details>
                    </div>
                  );
                })}
              </div>
            )}

            <hr className="mc-divider" />

            <div className="mc-card-head">
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                <BarChart3 size={14} aria-hidden="true" />
                How each model has done
              </strong>
              <span className="mc-hint">
                {modelsTracked} model(s) · {totalSamples} job(s) so far
              </span>
            </div>

            {!routerLoading && !routerError && benchmarks.length === 0 && (
              <div className="mc-empty">
                <BarChart3 size={20} aria-hidden="true" />
                <strong>Nothing to show yet.</strong>
                <span>
                  Results appear here once U1 has finished some real jobs. Nothing is made up.
                </span>
              </div>
            )}

            {benchmarks.length > 0 && (
              <div className="mc-table-wrap">
                <table className="mc-table">
                  <caption>Results from real jobs</caption>
                  <thead>
                    <tr>
                      <th scope="col">Model</th>
                      <th scope="col">Jobs</th>
                      <th scope="col">Worked</th>
                      <th scope="col">Usual wait</th>
                      <th scope="col">Slow wait</th>
                      <th scope="col">Total cost</th>
                      <th scope="col">Cost per good job</th>
                      <th scope="col">Sure when right</th>
                    </tr>
                  </thead>
                  <tbody>
                    {benchmarks.map((b) => (
                      <tr key={b.modelId}>
                        <td className="mc-mono">{b.modelId}</td>
                        <td>
                          {b.sampleCount} ({b.successCount} worked, {b.failureCount} did not)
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
                    Check text before it leaves
                  </h3>
                  <p className="mc-card-desc">
                    Paste some text and U1 looks for passwords, keys, card numbers and other private details before anything is sent.
                  </p>
                </div>
              </div>

              <form className="mc-form" onSubmit={(e) => void handleRunPreflight(e)}>
                <div className="mc-field">
                  <label className="mc-label" htmlFor={`${uid}-dlp-payload`}>
                    Text to check
                  </label>
                  <span id={`${uid}-dlp-hint`} className="mc-hint">
                    The check runs on this computer. Nothing is sent anywhere.
                  </span>
                  <textarea
                    id={`${uid}-dlp-payload`}
                    className="mc-textarea"
                    aria-describedby={`${uid}-dlp-hint`}
                    placeholder="Paste a message, a file or settings to check for passwords, keys, card numbers or tax file numbers…"
                    value={dlpPayload}
                    onChange={(e) => setDlpPayload(e.target.value)}
                  />
                </div>

                <details className="mc-advanced">
                  <summary>Advanced</summary>
                <div className="mc-row">
                  <div className="mc-field">
                    <label className="mc-label" htmlFor={`${uid}-dlp-dest`}>
                      Where it would be sent
                    </label>
                    <input
                      id={`${uid}-dlp-dest`}
                      className="mc-input"
                      value={dlpDestination}
                      onChange={(e) => setDlpDestination(e.target.value)}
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
                    Kinds of information, separated by commas (optional)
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
                    <span>It stays on this computer</span>
                  </label>
                  <label className="mc-check" htmlFor={`${uid}-dlp-proj-local`}>
                    <input
                      id={`${uid}-dlp-proj-local`}
                      type="checkbox"
                      checked={dlpProjectLocalOnly}
                      onChange={(e) => setDlpProjectLocalOnly(e.target.checked)}
                    />
                    <span>This project must stay on this computer</span>
                  </label>
                  <label className="mc-check" htmlFor={`${uid}-dlp-override`}>
                    <input
                      id={`${uid}-dlp-override`}
                      type="checkbox"
                      checked={dlpExplicitOverride}
                      onChange={(e) => setDlpExplicitOverride(e.target.checked)}
                    />
                    <span>I have said this is OK to send</span>
                  </label>
                </div>
                </details>

                <div className="mc-actions">
                  <button type="submit" className="mc-btn mc-btn-primary" disabled={dlpBusy}>
                    <ShieldCheck size={14} aria-hidden="true" />
                    {dlpBusy ? 'Checking…' : 'Check text'}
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
                      {dlpResult.allowed ? 'Safe to send' : 'Not safe to send'}
                    </span>
                    {dlpResult.highConfidenceCount > 0 && (
                      <span className="mc-badge" data-tone="bad">
                        {dlpResult.highConfidenceCount} clear match(es)
                      </span>
                    )}
                    {dlpResult.requiresReview && (
                      <span className="mc-badge" data-tone="warn">
                        Take a look first
                      </span>
                    )}
                  </div>

                  {dlpResult.blockedReasons.length > 0 && (
                    <div className="mc-callout" data-tone="bad">
                      <strong>Why it was stopped</strong>
                      <ul className="mc-sublist">
                        {dlpResult.blockedReasons.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {dlpResult.warnings.length > 0 && (
                    <div className="mc-callout" data-tone="warn">
                      <strong>Worth knowing</strong>
                      <ul className="mc-sublist">
                        {dlpResult.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div>
                    <strong className="mc-label">What U1 found ({dlpResult.findings.length})</strong>
                    {dlpResult.findings.length === 0 ? (
                      <p className="mc-hint">Nothing private found.</p>
                    ) : (
                      <ul className="mc-list" style={{ marginTop: 6 }}>
                        {dlpResult.findings.map((f, i) => (
                          <li key={`${f.kind}-${f.start}-${i}`} className="mc-item">
                            <div className="mc-item-head">
                              <span className="mc-item-title">
                                <span>{f.label}</span>
                              </span>
                              <span className="mc-badge" data-tone={f.confidence === 'high' ? 'bad' : 'warn'}>
                                {f.confidence === 'high' ? 'Clear match' : 'Possible match'}
                              </span>
                            </div>
                            <span className="mc-hint mc-mono">{f.maskedPreview}</span>
                            <details className="mc-advanced">
                              <summary>Advanced</summary>
                              <div className="mc-advanced-body mc-mono">
                                <span>Type: {f.kind}</span>
                                <span>Characters {f.start} to {f.end}</span>
                              </div>
                            </details>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="mc-field">
                    <span className="mc-label">Your text with private parts hidden</span>
                    <pre className="mc-code">{dlpResult.redactedPreview || '(no text)'}</pre>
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
                    Support contacts
                  </h3>
                  <p className="mc-card-desc">
                    See which help lines U1 would suggest if a message sounds like someone needs support.
                  </p>
                </div>
              </div>

              <div className="mc-callout">
                <span>
                  This only suggests where to get help. It does not replace a doctor, counsellor or emergency services.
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
                        {r === 'GLOBAL' ? 'Anywhere else' : r}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="mc-field">
                  <label className="mc-label" htmlFor={`${uid}-crisis-text`}>
                    Message to check
                  </label>
                  <textarea
                    id={`${uid}-crisis-text`}
                    className="mc-textarea"
                    placeholder="Type or paste a message…"
                    value={crisisText}
                    onChange={(e) => setCrisisText(e.target.value)}
                  />
                </div>

                <div className="mc-actions">
                  <button type="submit" className="mc-btn mc-btn-primary" disabled={crisisBusy}>
                    <HeartHandshake size={14} aria-hidden="true" />
                    {crisisBusy ? 'Checking…' : 'Find support contacts'}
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
                      {crisisResult.detected ? 'This message may need support' : 'No signs of urgent need'}
                    </span>
                    <span className="mc-badge">Region: {crisisResult.region === 'GLOBAL' ? 'anywhere' : crisisResult.region}</span>
                  </div>

                  <details className="mc-advanced">
                    <summary>Advanced</summary>
                    <div className="mc-advanced-body">
                      <span>How serious: {plainStatus(crisisResult.severity)}</span>
                      {crisisResult.categories.length > 0 && (
                        <div className="mc-weight-row">
                          {crisisResult.categories.map((cat) => (
                            <span key={cat} className="mc-badge mc-mono">
                              {cat}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </details>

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
                              {res.description} · {res.availability}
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
                      No support contacts for this message.
                    </p>
                  )}

                  <div className="mc-callout">
                    <strong>Please note</strong>
                    <span>{crisisResult.disclaimer}</span>
                  </div>
                </div>
              )}
            </article>
          </div>

          {/* What U1 remembers (Cortex memory) */}
          <article className="mc-card">
            <div className="mc-card-head">
              <div>
                <h3 className="mc-card-title">
                  <Database size={16} aria-hidden="true" />
                  What U1 remembers
                </h3>
                <p className="mc-card-desc">
                  See, add or forget the things U1 keeps in mind, for everything or for one project.
                </p>
              </div>
              <div className="mc-actions">
                {cortexEnabled !== null && (
                  <span className="mc-badge" data-tone={cortexEnabled ? 'good' : 'warn'}>
                    {cortexEnabled ? 'Memory on' : 'Memory off'}
                  </span>
                )}
                <button
                  type="button"
                  className="mc-btn mc-btn-sm"
                  onClick={() => void loadCortexEntries()}
                  disabled={cortexLoading}
                >
                  <RefreshCw size={12} aria-hidden="true" className={cortexLoading ? 'mc-spin' : undefined} />
                  Refresh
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
                  Show memories for (leave empty for all)
                </label>
                <input
                  id={`${uid}-cx-filter`}
                  list={`${uid}-cortex-scopes`}
                  className="mc-input mc-mono"
                  placeholder="Everything"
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
                <span>Include memories for everything</span>
              </label>
              <label className="mc-check" htmlFor={`${uid}-cx-inc-exp`}>
                <input
                  id={`${uid}-cx-inc-exp`}
                  type="checkbox"
                  checked={cortexIncludeExpired}
                  onChange={(e) => setCortexIncludeExpired(e.target.checked)}
                />
                <span>Include old ones</span>
              </label>
              <button type="submit" className="mc-btn" disabled={cortexLoading}>
                Show
              </button>
            </form>

            <hr className="mc-divider" />

            <form className="mc-form" onSubmit={(e) => void handleAddCortex(e)}>
              <strong className="mc-label">Add something to remember</strong>
              <div className="mc-row">
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-cx-scope`}>
                    Applies to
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
                    Name
                  </label>
                  <input
                    id={`${uid}-cx-key`}
                    className="mc-input mc-mono"
                    placeholder="For example, coding.style"
                    value={cortexAddKey}
                    onChange={(e) => setCortexAddKey(e.target.value)}
                    required
                  />
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-cx-source`}>
                    Where it came from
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
                    Kind
                  </label>
                  <select
                    id={`${uid}-cx-fmt`}
                    className="mc-select"
                    value={cortexAddFormat}
                    onChange={(e) => setCortexAddFormat(e.target.value as 'text' | 'json')}
                  >
                    <option value="text">Plain text</option>
                    <option value="json">Structured (JSON)</option>
                  </select>
                </div>
              </div>
              <div className="mc-row">
                <div className="mc-field">
                  <label className="mc-label" htmlFor={`${uid}-cx-val`}>
                    What to remember
                  </label>
                  <input
                    id={`${uid}-cx-val`}
                    className="mc-input"
                    placeholder={cortexAddFormat === 'json' ? '{"strict": true}' : 'A preference or a fact'}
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
                    placeholder="Why U1 should remember this"
                    value={cortexAddNote}
                    onChange={(e) => setCortexAddNote(e.target.value)}
                  />
                </div>
                <button type="submit" className="mc-btn mc-btn-primary" disabled={cortexAddBusy}>
                  <Plus size={14} aria-hidden="true" />
                  {cortexAddBusy ? 'Saving…' : 'Remember'}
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
                This is a temporary chat, so U1 is not using its memory.
              </div>
            )}

            {cortexConflicts.length > 0 && (
              <div className="mc-callout" data-tone="warn">
                <strong>{cortexConflicts.length} memory(ies) disagree with each other</strong>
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
              <div className="mc-empty">Loading memories…</div>
            )}

            {!cortexLoading && !cortexError && cortexEntries.length === 0 && (
              <div className="mc-empty">
                <Database size={20} aria-hidden="true" />
                <strong>Nothing remembered here yet.</strong>
                <span>Add something above and it shows up here.</span>
              </div>
            )}

            {cortexEntries.length > 0 && (
              <ul className="mc-list">
                {cortexEntries.map((entry) => (
                  <li key={entry.id} className="mc-item">
                    <div className="mc-item-head">
                      <div className="mc-item-title">
                        <span className="mc-mono">{entry.key}</span>
                        <span className="mc-badge" data-tone={entry.scope === 'global' ? 'accent' : 'neutral'}>
                          {entry.scope === 'global' ? 'Everything' : entry.scope.replace(/^project:/, 'Project ')}
                        </span>
                        <span className="mc-badge">
                          {CORTEX_SOURCES.find((s) => s.value === entry.source)?.label ?? plainStatus(entry.source)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="mc-btn mc-btn-sm mc-btn-danger"
                        disabled={cortexDeletingId === entry.id}
                        aria-label={`Forget ${entry.key}`}
                        onClick={() => void handleDeleteCortex(entry)}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        {cortexDeletingId === entry.id ? 'Forgetting…' : 'Forget'}
                      </button>
                    </div>
                    <pre className="mc-code">{formatCortexValue(entry.value)}</pre>
                    <span className="mc-hint">
                      Updated {formatTime(entry.updatedAt)}
                      {entry.expiresAt ? ` · Forgotten after ${formatTime(entry.expiresAt)}` : ''}
                      {entry.note ? ` · ${entry.note}` : ''}
                    </span>
                    <details className="mc-advanced">
                      <summary>Advanced</summary>
                      <div className="mc-advanced-body">
                        <span>Memory id: <code className="mc-mono">{entry.id}</code></span>
                        <span>Applies to: <code className="mc-mono">{entry.scope}</code></span>
                        <span>Source: <code className="mc-mono">{entry.source}</code></span>
                        <span>How sure U1 is: {formatPct(entry.confidence)}</span>
                      </div>
                    </details>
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
                    Read a project
                  </h3>
                  <p className="mc-card-desc">
                    U1 reads your project&rsquo;s code so it can find things and back up what it says.
                  </p>
                </div>
              </div>

              <form className="mc-form" onSubmit={(e) => void handleIndexWorkspace(e)}>
                <div className="mc-field">
                  <label className="mc-label" htmlFor={`${uid}-ev-root`}>
                    Project folder
                  </label>
                  <input
                    id={`${uid}-ev-root`}
                    className="mc-input mc-mono"
                    placeholder="For example, /Users/you/Projects/my-app"
                    value={evRoot}
                    onChange={(e) => setEvRoot(e.target.value)}
                    required
                  />
                </div>
                <div className="mc-actions">
                  <button type="submit" className="mc-btn mc-btn-primary" disabled={evIndexBusy}>
                    <FolderSearch size={14} aria-hidden="true" />
                    {evIndexBusy ? 'Reading…' : 'Read project'}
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
                      <span className="mc-stat-label">Files read</span>
                      <span className="mc-stat-value">{evIndexResult.stats.fileCount}</span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Names found</span>
                      <span className="mc-stat-value">{evIndexResult.stats.symbolCount}</span>
                    </div>
                    <div className="mc-stat">
                      <span className="mc-stat-label">Took</span>
                      <span className="mc-stat-value">{(evIndexResult.sync.durationMs / 1000).toFixed(1)} s</span>
                    </div>
                  </div>
                  <span className="mc-hint">
                    {evIndexResult.sync.added} new, {evIndexResult.sync.updated} changed, {evIndexResult.sync.removed} removed
                  </span>
                  <details className="mc-advanced">
                    <summary>Advanced</summary>
                    <div className="mc-advanced-body mc-mono">
                      <span>Folder: {evIndexResult.root}</span>
                      <span>Links between files: {evIndexResult.stats.edgeCount}</span>
                      <span>
                        Unchanged {evIndexResult.sync.unchanged} · skipped {evIndexResult.sync.skipped} · {evIndexResult.sync.durationMs} ms
                      </span>
                    </div>
                  </details>
                  {evIndexResult.topSymbols.length > 0 && (
                    <div>
                      <span className="mc-label">Most used names ({evIndexResult.topSymbols.length})</span>
                      <ul className="mc-list" style={{ marginTop: 6 }}>
                        {evIndexResult.topSymbols.slice(0, 8).map((sym, i) => (
                          <li key={`${sym.file}:${sym.line}:${sym.name}:${i}`} className="mc-item">
                            <div className="mc-item-head">
                              <span className="mc-item-title">
                                <span className="mc-mono">{sym.name}</span>
                                <span className="mc-badge">{sym.kind}</span>
                                {sym.exported && <span className="mc-badge" data-tone="accent">shared</span>}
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
                    <span>No project read yet. Enter a project folder above.</span>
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
                    Search the project
                  </h3>
                  <p className="mc-card-desc">
                    Find a name or word in the project you read, with the lines of code around it.
                  </p>
                </div>
              </div>

              <form className="mc-form" onSubmit={(e) => void handleSearchEvidence(e)}>
                <div className="mc-row">
                  <div className="mc-field">
                    <label className="mc-label" htmlFor={`${uid}-ev-query`}>
                      What to look for
                    </label>
                    <input
                      id={`${uid}-ev-query`}
                      className="mc-input"
                      placeholder="For example, EmergencyStopController"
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
                    {evSearchResult.symbols.length} match(es)
                  </span>

                  {evSearchResult.symbols.length === 0 ? (
                    <div className="mc-empty">Nothing found for &ldquo;{evSearchResult.query}&rdquo;.</div>
                  ) : (
                    <ul className="mc-list">
                      {evSearchResult.symbols.map((sym, i) => (
                        <li key={`${sym.file}:${sym.line}:${sym.name}:${i}`} className="mc-item">
                          <div className="mc-item-head">
                            <span className="mc-item-title">
                              <span className="mc-mono">{sym.name}</span>
                              <span className="mc-badge">{sym.kind}</span>
                              {sym.exported && <span className="mc-badge" data-tone="accent">shared</span>}
                            </span>
                          </div>
                          <span className="mc-hint mc-mono">
                            {sym.file}:{sym.line}
                          </span>
                          {sym.signature && <pre className="mc-code">{sym.signature}</pre>}
                          <details className="mc-advanced">
                            <summary>Advanced</summary>
                            <div className="mc-advanced-body mc-mono">
                              <span>Match score {sym.score.toFixed(1)}</span>
                              <span>File fingerprint {shortHash(sym.fileHash)}</span>
                            </div>
                          </details>
                        </li>
                      ))}
                    </ul>
                  )}

                  {evSearchResult.contextPack && evSearchResult.contextPack.snippets.length > 0 && (
                    <>
                      <hr className="mc-divider" />
                      <div className="mc-item-head">
                        <strong className="mc-label">
                          Code around the matches ({evSearchResult.contextPack.snippets.length})
                        </strong>
                        {evSearchResult.contextPack.truncated && (
                          <span className="mc-hint">Some was left out to keep it short</span>
                        )}
                      </div>
                      <ul className="mc-list">
                        {evSearchResult.contextPack.snippets.map((sn, i) => (
                          <li key={`${sn.file}:${sn.startLine}-${sn.endLine}:${i}`} className="mc-item">
                            <div className="mc-item-head">
                              <span className="mc-mono" style={{ fontSize: 12, fontWeight: 600 }}>
                                {sn.file}:{sn.startLine}-{sn.endLine}
                              </span>
                              <span className="mc-hint mc-mono" title={`Fingerprint ${sn.hash}`}>{shortHash(sn.hash, 8)}</span>
                            </div>
                            {sn.matchedSymbols.length > 0 && (
                              <span className="mc-hint">Matches: {sn.matchedSymbols.join(', ')}</span>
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
                    <span>Read a project, then search it here.</span>
                  </div>
                )
              )}
            </article>
          </div>

          {/* Work records (evidence passports) and the check that they were not changed */}
          <article className="mc-card">
            <div className="mc-card-head">
              <div>
                <h3 className="mc-card-title">
                  <FileCheck2 size={16} aria-hidden="true" />
                  Work records
                </h3>
                <p className="mc-card-desc">
                  A record of each code change U1 made and whether the tests passed. Check that a record has not been changed since.
                </p>
              </div>
              <button
                type="button"
                className="mc-btn mc-btn-sm"
                onClick={() => void loadPassports()}
                disabled={passportsLoading}
              >
                <RefreshCw size={12} aria-hidden="true" className={passportsLoading ? 'mc-spin' : undefined} />
                Refresh
              </button>
            </div>

            {/* Check one record by its number */}
            <details className="mc-advanced">
              <summary>Advanced: check a record by its number</summary>
              <form className="mc-row" onSubmit={(e) => void handleManualVerify(e)}>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-mv-id`}>
                    Record number
                  </label>
                  <input
                    id={`${uid}-mv-id`}
                    className="mc-input mc-mono"
                    placeholder="passport-id"
                    value={manualVerifyId}
                    onChange={(e) => setManualVerifyId(e.target.value)}
                  />
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-mv-sec`}>
                    Signing key (optional)
                  </label>
                  <input
                    id={`${uid}-mv-sec`}
                    type="password"
                    className="mc-input"
                    autoComplete="off"
                    placeholder="Only for signed records"
                    value={manualVerifySecret}
                    onChange={(e) => setManualVerifySecret(e.target.value)}
                  />
                </div>
                <button type="submit" className="mc-btn" disabled={manualVerifyBusy}>
                  <ShieldCheck size={14} aria-hidden="true" />
                  {manualVerifyBusy ? 'Checking…' : 'Check record'}
                </button>
              </form>
            </details>

            {manualVerifyError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                {manualVerifyError}
              </div>
            )}

            {manualVerifyResult && (
              <div className="mc-callout" data-tone={manualVerifyResult.valid ? 'good' : 'bad'}>
                <strong>
                  {manualVerifyResult.valid ? 'This record has not been changed.' : 'This record may have been changed.'}
                </strong>
                {manualVerifyResult.errors.length > 0 && (
                  <ul className="mc-sublist">
                    {manualVerifyResult.errors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                )}
                <details className="mc-advanced">
                  <summary>Advanced</summary>
                  <div className="mc-advanced-body mc-mono">
                    <span>Contents match: {manualVerifyResult.digestValid ? 'yes' : 'no'}</span>
                    <span>
                      Signature:{' '}
                      {manualVerifyResult.signatureValid === null
                        ? 'not signed or not checked'
                        : manualVerifyResult.signatureValid
                          ? 'good'
                          : 'does not match'}
                    </span>
                    <span>Expected {manualVerifyResult.expectedDigest}</span>
                    <span>Found {manualVerifyResult.actualDigest}</span>
                  </div>
                </details>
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
                  Show
                </label>
                <select
                  id={`${uid}-pf-outcome`}
                  className="mc-select"
                  value={passportOutcomeFilter}
                  onChange={(e) => setPassportOutcomeFilter(e.target.value as EvidenceOutcome | '')}
                >
                  <option value="">All results</option>
                  {EVIDENCE_OUTCOMES.map((o) => (
                    <option key={o} value={o}>
                      {plainStatus(o)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mc-field mc-field-sm">
                <label className="mc-label" htmlFor={`${uid}-pf-commit`}>
                  Starting version (optional)
                </label>
                <input
                  id={`${uid}-pf-commit`}
                  className="mc-input mc-mono"
                  placeholder="Commit id"
                  value={passportCommitFilter}
                  onChange={(e) => setPassportCommitFilter(e.target.value)}
                />
              </div>
              <button type="submit" className="mc-btn" disabled={passportsLoading}>
                Show
              </button>
            </form>

            {passportsError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                {passportsError}
              </div>
            )}

            {passportsLoading && passports.length === 0 && (
              <div className="mc-empty">Loading records…</div>
            )}

            {!passportsLoading && !passportsError && passports.length === 0 && (
              <div className="mc-empty">
                <FileCheck2 size={20} aria-hidden="true" />
                <strong>No work records yet.</strong>
                <span>When U1 changes code and runs the tests, a record shows up here.</span>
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
                          <span>{p.changedFiles.length} file(s) changed</span>
                          <span className="mc-badge" data-tone={outcomeTone(p.outcome)}>
                            {p.outcomeLabel}
                          </span>
                          {p.signature && (
                            <span className="mc-badge" data-tone="accent">
                              Signed
                            </span>
                          )}
                        </div>
                        <span className="mc-hint">{formatTime(p.createdAt)}</span>
                      </div>

                      <div className="mc-hint">
                        Made with {p.model.model}
                      </div>

                      {p.warningSignals.length > 0 && (
                        <div className="mc-callout" data-tone="warn">
                          <strong>{p.warningSignals.length} thing(s) worth a second look</strong>
                          <span>{p.warningDisclaimer}</span>
                          <ul className="mc-sublist">
                            {p.warningSignals.map((w, i) => (
                              <li key={i}>
                                <code className="mc-mono">{w.path}</code>: {w.message}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="mc-actions">
                        <button
                          type="button"
                          className="mc-btn mc-btn-sm"
                          disabled={verifyingPassportId === p.id}
                          onClick={() => void handleVerifyPassport(p.id)}
                        >
                          <ShieldCheck size={13} aria-hidden="true" />
                          {verifyingPassportId === p.id ? 'Checking…' : 'Check it was not changed'}
                        </button>
                      </div>

                      <details className="mc-advanced">
                        <summary>Advanced</summary>
                        <div className="mc-advanced-body mc-mono">
                          <span>Record number: {p.id}</span>
                          <span>Starting version: {shortHash(p.baseCommit, 12)}</span>
                          <span>Model: {p.model.provider}/{p.model.model}</span>
                          <span>Fingerprint: {shortHash(p.manifestDigest, 16)}</span>
                          {p.signature && <span>Signed with {p.signature.algorithm}</span>}
                          {p.baselineCheck && <span>Tests before: exit {String(p.baselineCheck.exitCode)}</span>}
                          {p.candidateCheck && <span>Tests after: exit {String(p.candidateCheck.exitCode)}</span>}
                          {p.warningSignals.length > 0 && <span>Warning levels: {p.warningSignals.map((w) => w.severity).join(', ')}</span>}
                        </div>
                        <div className="mc-field mc-field-sm">
                          <label className="mc-label" htmlFor={`${uid}-ps-${p.id}`}>
                            Signing key (optional)
                          </label>
                          <input
                            id={`${uid}-ps-${p.id}`}
                            type="password"
                            className="mc-input"
                            autoComplete="off"
                            placeholder="Leave empty to check the contents only"
                            value={passportSecrets[p.id] ?? ''}
                            onChange={(e) =>
                              setPassportSecrets((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                          />
                        </div>
                      </details>

                      {verifyErr && (
                        <div className="mc-callout" data-tone="bad" role="alert">
                          {verifyErr}
                        </div>
                      )}

                      {verifyRes && (
                        <div className="mc-callout" data-tone={verifyRes.valid ? 'good' : 'bad'}>
                          <strong>{verifyRes.valid ? 'Not changed since it was made.' : 'This record may have been changed.'}</strong>
                          <span className="mc-hint">
                            Contents {verifyRes.digestValid ? 'match' : 'do not match'}
                            {verifyRes.signatureValid === null
                              ? ''
                              : verifyRes.signatureValid
                                ? ' · signature good'
                                : ' · signature does not match'}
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
            <strong>Practice only, no real money</strong>
            <span>{riskResult?.disclaimer ?? STATIC_RISK_DISCLAIMER}</span>
          </div>

          <article className="mc-card">
            <div className="mc-card-head">
              <div>
                <h3 className="mc-card-title">
                  <Scale size={16} aria-hidden="true" />
                  Check a trade against your limits
                </h3>
                <p className="mc-card-desc">
                  Before U1 places a trade, it checks the size, your losses today, the drop from your peak and the emergency stop.
                  It starts in practice mode.
                </p>
              </div>
              <span className="mc-badge" data-tone={riskMode === 'simulation' ? 'accent' : 'bad'}>
                {riskMode === 'simulation' ? 'Practice' : 'Real money'}
              </span>
            </div>

            <form className="mc-form" onSubmit={(e) => void handleRiskCheck(e)}>
              <div className="mc-row">
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-sym`}>
                    Ticker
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
                    Buy or sell
                  </label>
                  <select
                    id={`${uid}-rk-side`}
                    className="mc-select"
                    value={riskSide}
                    onChange={(e) => setRiskSide(e.target.value as TradeSide)}
                  >
                    <option value="buy">Buy</option>
                    <option value="sell">Sell</option>
                  </select>
                </div>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-notional`}>
                    Trade size (US dollars)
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
                    Mode
                  </label>
                  <select
                    id={`${uid}-rk-mode`}
                    className="mc-select"
                    value={riskMode}
                    onChange={(e) => setRiskMode(e.target.value as TradeMode)}
                  >
                    <option value="simulation">Practice (no real money)</option>
                    <option value="live">Real money (asks you first)</option>
                  </select>
                </div>
              </div>

              {riskMode === 'live' && (
                <div className="mc-callout" data-tone="bad">
                  <strong>Real-money trades stay blocked until you tick both boxes.</strong>
                  <div className="mc-checkbox-row">
                    <label className="mc-check" htmlFor={`${uid}-rk-live-appr`}>
                      <input
                        id={`${uid}-rk-live-appr`}
                        type="checkbox"
                        checked={riskLiveApproved}
                        onChange={(e) => setRiskLiveApproved(e.target.checked)}
                      />
                      <span>I approve trading with real money</span>
                    </label>
                    <label className="mc-check" htmlFor={`${uid}-rk-rules`}>
                      <input
                        id={`${uid}-rk-rules`}
                        type="checkbox"
                        checked={riskRulesVerified}
                        onChange={(e) => setRiskRulesVerified(e.target.checked)}
                      />
                      <span>I have checked my broker&rsquo;s rules allow this</span>
                    </label>
                  </div>
                </div>
              )}

              <hr className="mc-divider" />
              <span className="mc-label">Your limits</span>
              <div className="mc-row">
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-maxorder`}>
                    Largest trade (US dollars)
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
                    Most of your account in one stock (%)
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
                    Most you can lose in a day (%)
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
                    Largest drop from your peak (%)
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
              <span className="mc-label">Your account right now (practice numbers)</span>
              <div className="mc-row">
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-eq`}>
                    Account size (US dollars)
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
                    Already own in this stock (US dollars)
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
                    Lost today (%)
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
                    Down from your peak (%)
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

              <details className="mc-advanced">
                <summary>Advanced</summary>
              <div className="mc-row">
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rk-strat`}>
                    Strategy name (optional)
                  </label>
                  <input
                    id={`${uid}-rk-strat`}
                    className="mc-input"
                    placeholder="For example, momentum-sim-v1"
                    value={riskStrategyId}
                    onChange={(e) => setRiskStrategyId(e.target.value)}
                  />
                </div>
                <div className="mc-field">
                  <label className="mc-label" htmlFor={`${uid}-rk-rat`}>
                    Why this trade (optional)
                  </label>
                  <input
                    id={`${uid}-rk-rat`}
                    className="mc-input"
                    placeholder="A note kept with the check"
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
                  <span>Pretend the emergency stop is on (the real stop always counts)</span>
                </label>
              </div>
              </details>

              <div className="mc-actions">
                <button type="submit" className="mc-btn mc-btn-primary" disabled={riskBusy}>
                  <Scale size={14} aria-hidden="true" />
                  {riskBusy ? 'Checking…' : 'Check this trade'}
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
                    {riskResult.allowed ? 'Within your limits' : 'Blocked'} · {plainStatus(riskResult.executionMode)}
                  </span>
                  <span className="mc-hint">Checked {formatTime(riskResult.evaluatedAt)}</span>
                </div>

                <div className="mc-grid-stats">
                  <div className="mc-stat">
                    <span className="mc-stat-label">Trade size</span>
                    <span className="mc-stat-value">{formatUsd(riskResult.metrics.orderUsd)}</span>
                  </div>
                  <div className="mc-stat">
                    <span className="mc-stat-label">You would own</span>
                    <span className="mc-stat-value">{formatUsd(riskResult.metrics.projectedPositionUsd)}</span>
                  </div>
                  <div className="mc-stat">
                    <span className="mc-stat-label">Share of your account</span>
                    <span className="mc-stat-value">
                      {Number.isFinite(riskResult.metrics.projectedPositionPct)
                        ? `${riskResult.metrics.projectedPositionPct.toFixed(2)}%`
                        : '∞'}
                    </span>
                  </div>
                  <div className="mc-stat">
                    <span className="mc-stat-label">Lost today</span>
                    <span className="mc-stat-value">{riskResult.metrics.dailyLossPct.toFixed(2)}%</span>
                  </div>
                  <div className="mc-stat">
                    <span className="mc-stat-label">Down from peak</span>
                    <span className="mc-stat-value">{riskResult.metrics.drawdownPct.toFixed(2)}%</span>
                  </div>
                </div>

                {riskResult.violations.length === 0 ? (
                  <div className="mc-callout" data-tone="good">
                    <strong>Nothing breaks your limits.</strong>
                    <span>This trade fits every limit you set.</span>
                  </div>
                ) : (
                  <div className="mc-callout" data-tone="bad">
                    <strong>This trade breaks {riskResult.violations.length} limit(s)</strong>
                    <ul className="mc-sublist">
                      {riskResult.violations.map((v, i) => (
                        <li key={`${v.code}-${i}`}>
                          {v.message}
                          {v.limit !== undefined || v.observed !== undefined
                            ? ` (this trade: ${v.observed ?? '—'}, your limit: ${v.limit ?? '—'})`
                            : ''}
                        </li>
                      ))}
                    </ul>
                    <details className="mc-advanced">
                      <summary>Advanced</summary>
                      <div className="mc-advanced-body mc-mono">
                        {riskResult.violations.map((v, i) => (
                          <span key={`${v.code}-code-${i}`}>{v.code}</span>
                        ))}
                      </div>
                    </details>
                  </div>
                )}

                <div className="mc-callout">
                  <strong>Please note</strong>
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
