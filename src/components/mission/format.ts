/** Plain words and numbers for Mission Control: formatting, tones and the fixed lists its forms offer. */
import {
  MissionApiError,
  type CortexSource,
  type CortexValue,
  type CrisisRegion,
  type EvidenceOutcome,
  type TaskGraphSummary,
} from '../../lib/missionApi';

/** Tells the person what just happened, in the banner and as a toast. */
export type Notify = (message: string, kind?: 'info' | 'success' | 'error') => void;

export const CRISIS_REGIONS: readonly CrisisRegion[] = ['AU', 'US', 'UK', 'NZ', 'GLOBAL'];
export const CORTEX_SOURCES: readonly { value: CortexSource; label: string }[] = [
  { value: 'explicit_user', label: 'You told U1' },
  { value: 'project_config', label: 'Project settings' },
  { value: 'accepted_review', label: 'A review you accepted' },
];
export const EVIDENCE_OUTCOMES: readonly EvidenceOutcome[] = [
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

export const STATIC_RISK_DISCLAIMER =
  'Practice runs and these checks are safety rails only. They cannot promise a good trade or a profit, they do not predict the market, and they are not financial advice.';

export const PROJECT_SCOPE = /^project:[A-Za-z0-9._-]{1,120}$/;

export function formatErr(err: unknown): string {
  if (err instanceof MissionApiError) {
    return err.message;
  }
  return err instanceof Error ? err.message : String(err);
}

export function formatTime(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString();
}

export function formatUsd(value: number | null | undefined, maxDecimals = 4): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: maxDecimals })}`;
}

export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(1)}%`;
}

export function shortHash(hash: string | null | undefined, len = 12): string {
  if (!hash) return '—';
  return hash.length > len ? `${hash.slice(0, len)}…` : hash;
}

export function formatCortexValue(value: CortexValue): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function outcomeTone(outcome: EvidenceOutcome): 'good' | 'bad' | 'warn' | 'neutral' {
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

export function graphStatusTone(status: TaskGraphSummary['status']): 'good' | 'bad' | 'warn' | 'accent' | 'neutral' {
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

export function nodeStatusTone(status: string): 'good' | 'bad' | 'warn' | 'accent' | 'neutral' {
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

export function safeExternalUrl(raw?: string): string | null {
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
export function plainStatus(value: string | null | undefined): string {
  if (!value) return '—';
  const known = PLAIN_STATUS[value];
  if (known) return known;
  const words = value.replace(/[_-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export type BannerState = {
  tone: 'neutral' | 'good' | 'warn' | 'bad';
  message: string;
};
