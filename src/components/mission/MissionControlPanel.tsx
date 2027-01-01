/**
 * Mission Control: the control room. A status strip with live facts, the tabs, and one tab at a time.
 * Each tab lives in its own module in this folder; this file only holds what they share.
 */
import { useCallback, useMemo, useState, type KeyboardEvent } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  FileCheck2,
  GitBranch,
  Info,
  LayoutGrid,
  Lock,
  OctagonX,
  Route,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { Ring, Tabs } from '../../ui';
import { MissionSuitesTab } from '../MissionSuitesTab';
import { type BannerState, type Notify } from './format';
import { RefreshButton, StatusTile } from './parts';
import { useOverview } from './useOverview';
import { SafetyTab } from './SafetyTab';
import { PrivacyTab } from './PrivacyTab';
import { EvidenceTab } from './EvidenceTab';
import { RiskTab } from './RiskTab';

export interface MissionControlPanelProps {
  onToast?: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

type MissionTabId = 'overview' | 'privacy' | 'evidence' | 'risk' | 'suites';

const TABS: ReadonlyArray<{ id: MissionTabId; label: string; icon: typeof Activity }> = [
  { id: 'overview', label: 'Safety', icon: Activity },
  { id: 'privacy', label: 'Privacy and memory', icon: Lock },
  { id: 'evidence', label: 'Code checks', icon: FileCheck2 },
  { id: 'risk', label: 'Trading practice', icon: Scale },
  { id: 'suites', label: 'Tools', icon: LayoutGrid },
];

const BANNER_ICON = { good: CheckCircle2, bad: AlertTriangle, warn: AlertTriangle, neutral: Info } as const;

const stagger = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.05, delayChildren: 0.04 } },
};
const rise = {
  hidden: { opacity: 0, y: 10 },
  shown: { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 420, damping: 34 } },
};

export function MissionControlPanel({ onToast }: MissionControlPanelProps) {
  const [activeTab, setActiveTab] = useState<MissionTabId>('overview');
  // A tab is built the first time it is opened, then kept so its forms keep what you typed.
  const [opened, setOpened] = useState<ReadonlySet<MissionTabId>>(() => new Set(['overview']));
  const [banner, setBanner] = useState<BannerState>({ tone: 'neutral', message: 'Everything here is up to date.' });
  const overview = useOverview();
  const { trustStatus, graphs, benchmarks, modelsTracked, totalSamples, policies, activeDefaultPolicy } = overview;

  const notify = useCallback<Notify>(
    (message, kind = 'info') => {
      setBanner({ tone: kind === 'success' ? 'good' : kind === 'error' ? 'bad' : 'neutral', message });
      onToast?.(message, kind);
    },
    [onToast],
  );

  const openTab = (id: MissionTabId) => {
    setActiveTab(id);
    setOpened((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  };

  // Arrow keys, Home and End move between tabs, as a tab list should.
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.findIndex((tab) => tab.id === activeTab);
    const next =
      event.key === 'ArrowRight' ? (index + 1) % TABS.length
      : event.key === 'ArrowLeft' ? (index - 1 + TABS.length) % TABS.length
      : event.key === 'Home' ? 0
      : event.key === 'End' ? TABS.length - 1
      : null;
    if (next === null) return;
    event.preventDefault();
    openTab(TABS[next].id);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons[next]?.focus();
    buttons[next]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const stopped = trustStatus?.emergencyStop.engaged === true;
  const running = graphs.filter((graph) => graph.status === 'active').length;
  const waiting = graphs.reduce((sum, graph) => sum + (graph.nodeCounts.awaiting_approval ?? 0), 0);
  const successShare = useMemo(() => {
    const samples = benchmarks.reduce((sum, b) => sum + b.sampleCount, 0);
    return samples ? benchmarks.reduce((sum, b) => sum + b.successCount, 0) / samples : null;
  }, [benchmarks]);
  const policyInUse = policies.find((policy) => policy.name === activeDefaultPolicy)?.label ?? activeDefaultPolicy;
  const BannerIcon = BANNER_ICON[banner.tone];

  return (
    <section className="mc-root" aria-label="Mission Control">
      <motion.div className="mc-status" variants={stagger} initial="hidden" animate="shown">
        <motion.div variants={rise}>
          <StatusTile
            icon={stopped ? OctagonX : ShieldCheck}
            label="Safety"
            value={trustStatus ? (stopped ? 'Stopped' : 'All good') : '—'}
            note={trustStatus ? (trustStatus.privacyLens.dlpEnabled ? 'Private info check is on' : 'Private info check is off') : 'Loading'}
            tone={trustStatus ? (stopped ? 'bad' : 'aqua') : 'neutral'}
          />
        </motion.div>
        <motion.div variants={rise}>
          <StatusTile
            icon={GitBranch}
            label="Plans running"
            value={running}
            note={waiting > 0 ? `${waiting} ${waiting === 1 ? 'step waits' : 'steps wait'} for your OK` : graphs.length ? `${graphs.length} in all` : 'None yet'}
            tone={waiting > 0 ? 'ember' : running > 0 ? 'aqua' : 'neutral'}
            live={running > 0}
          />
        </motion.div>
        <motion.div variants={rise}>
          <StatusTile
            icon={Brain}
            label="Things U1 remembers"
            value={trustStatus ? (trustStatus.cortex.enabled ? trustStatus.cortex.activeEntries : 'Off') : '—'}
            note={trustStatus?.cortex.conflictCount ? `${trustStatus.cortex.conflictCount} disagree` : 'No disagreements'}
            tone={trustStatus?.cortex.conflictCount ? 'ember' : 'iris'}
          />
        </motion.div>
        <motion.div variants={rise} className="mc-status-models">
          <StatusTile
            icon={Route}
            label="Models measured"
            value={modelsTracked}
            note={policyInUse ? `Picking by ${policyInUse.toLowerCase()}` : `${totalSamples} jobs so far`}
            tone="iris"
          />
          <Ring share={successShare ?? 0} size={46} label="Share of jobs that worked" tone={successShare === null ? 'neutral' : undefined}>
            {successShare === null ? '–' : `${Math.round(successShare * 100)}%`}
          </Ring>
        </motion.div>
      </motion.div>

      <div className="mc-bar">
        <div onKeyDown={onTabKey}>
          <Tabs
            value={activeTab}
            onChange={openTab}
            label="Mission Control sections"
            className="mc-tabs"
            items={TABS.map((tab) => ({ ...tab, count: tab.id === 'overview' ? waiting : undefined }))}
          />
        </div>
        <div className="mc-bar-end">
          <p className="mc-status-banner" role="status" aria-live="polite" data-tone={banner.tone}>
            <BannerIcon size={14} aria-hidden="true" />
            <span>{banner.message}</span>
          </p>
          <RefreshButton busy={overview.busy} onClick={() => void overview.refreshOverview()} />
        </div>
      </div>

      {TABS.filter((tab) => tab.id !== 'suites' && opened.has(tab.id)).map((tab) => (
        <div key={tab.id} role="tabpanel" aria-label={tab.label} className="mc-tabpanel" hidden={activeTab !== tab.id}>
          {tab.id === 'overview' && <SafetyTab overview={overview} notify={notify} />}
          {tab.id === 'privacy' && <PrivacyTab overview={overview} notify={notify} />}
          {tab.id === 'evidence' && <EvidenceTab notify={notify} />}
          {tab.id === 'risk' && <RiskTab notify={notify} />}
        </div>
      ))}
      {activeTab === 'suites' && (
        <div role="tabpanel" aria-label="Tools" className="mc-tabpanel">
          <MissionSuitesTab />
        </div>
      )}
    </section>
  );
}
