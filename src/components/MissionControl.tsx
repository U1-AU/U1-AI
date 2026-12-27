import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Download,
  FileCheck2,
  FolderOpen,
  GitBranch,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AppSettings } from '../../shared/types';
import {
  missionApi,
  type FusionPlan,
  type FusionRole,
  type MissionOverview,
} from '../lib/mission';
import type { DockTab } from './ChatHeader';
import { sure } from './Sure';

type Tab = 'overview' | 'evidence' | 'privacy' | 'router';
type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

const TABS: Array<[Tab, string, typeof Activity]> = [
  ['overview', 'Overview', Activity],
  ['evidence', 'Evidence Lab', FileCheck2],
  ['privacy', 'Privacy Lens', ShieldCheck],
  ['router', 'Router & Fusion', Sparkles],
];

const ALL_ROLES: Array<[FusionRole, string]> = [
  ['research', 'Research'],
  ['plan', 'Plan'],
  ['implement', 'Implement'],
  ['security-review', 'Security review'],
  ['verify', 'Verify'],
];

function downloadJson(filename: string, data: unknown) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}

function fmtUsd(value: number | undefined | null): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Unknown';
  return `$${value.toFixed(value < 0.1 && value > 0 ? 4 : 2)}`;
}

export function MissionControl({
  settings,
  activeModel,
  onUpdateSettings,
  onSelectModel,
  onOpenFolder,
  onOpenDock,
  onToast,
}: {
  settings: AppSettings;
  activeModel: string;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onSelectModel: (name: string) => void;
  onOpenFolder?: (dirPath: string) => Promise<void>;
  onOpenDock?: (tab: DockTab) => void;
  onToast: Toast;
}) {
  const [tab, setTab] = useState<Tab>('overview');
  const [data, setData] = useState<MissionOverview | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Evidence filter
  const [verdictFilter, setVerdictFilter] = useState<string>('all');

  // Fusion contract preview
  const [goal, setGoal] = useState('');
  const [projectId, setProjectId] = useState('');
  const [includeFiles, setIncludeFiles] = useState(true);
  const [includeMemory, setIncludeMemory] = useState(false);
  const [roles, setRoles] = useState<FusionRole[]>(['plan', 'implement', 'security-review', 'verify']);
  const [plan, setPlan] = useState<FusionPlan | null>(null);
  const [planning, setPlanning] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await missionApi.overview());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleRole = (role: FusionRole) => {
    setRoles((prev) =>
      prev.includes(role) ? (prev.length > 1 ? prev.filter((r) => r !== role) : prev) : [...prev, role],
    );
  };

  const previewPlan = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!goal.trim()) return;
    setPlanning(true);
    try {
      const result = await missionApi.fusionPlan({
        goal: goal.trim(),
        projectId: projectId || null,
        includeFiles,
        includeMemory,
        stages: roles.map((role) => ({ role })),
      });
      setPlan(result);
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setPlanning(false);
    }
  };

  const exportPassport = async (id: string) => {
    try {
      const doc = await missionApi.exportPassport(id);
      downloadJson(`u1-evidence-${id}.json`, doc);
      onToast(`Exported Evidence Passport (${doc.sha256.slice(0, 12)}…)`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const exportMemories = async () => {
    try {
      const bundle = await missionApi.exportMemories();
      downloadJson('u1-cortex-memories.json', bundle);
      onToast('Exported Cortex memory bundle', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const clearMemories = async () => {
    const ok = await sure(
      'Delete all saved Cortex memories?',
      'Delete all',
      'This removes every manual and learned memory from this computer. Export them first if you want a backup.',
    );
    if (!ok) return;
    try {
      await missionApi.clearMemories();
      onToast('Cleared all Cortex memories', 'success');
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const filteredEvidence = (data?.evidence ?? []).filter(
    (item) => verdictFilter === 'all' || item.entries.some((entry) => entry.verdict === verdictFilter),
  );

  return (
    <div className="models extensions mission">
      <div role="tablist" className="panel-tabs" aria-label="Mission Control sections">
        {TABS.map(([id, label, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            <Icon /> {label}
          </button>
        ))}
      </div>

      <div className="panel-scroll custom-scroll">
        <div className="ext">
          <div className="ext-bar">
            <p className="muted" style={{ margin: 0, flex: 1 }}>
              {data
                ? `Real local status updated ${new Date(data.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}.`
                : 'Loading live status from this computer…'}
            </p>
            <button type="button" className="btn" disabled={loading} onClick={() => void load()}>
              {loading ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}
              Refresh
            </button>
          </div>

          {error && (
            <p role="alert" className="muted">
              {error}
            </p>
          )}

          {!data && !error && (
            <div className="hub-grid">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="hub-card skeleton" />
              ))}
            </div>
          )}

          {data && tab === 'overview' && (
            <>
              <div className="hub-grid mission-grid-2">
                <article className="hub-card found">
                  <b>Active work</b>
                  <small>{data.hardware.engineOnline ? `Engine online (${data.hardware.provider})` : 'Local engine offline'}</small>
                  <p>
                    {data.activeTurns} running · {data.pendingApprovals} waiting approval · {data.activeDownloads} downloading
                  </p>
                  <p>
                    {onOpenDock && (
                      <button type="button" className="link" onClick={() => onOpenDock('inbox')}>
                        Open Inbox
                      </button>
                    )}
                  </p>
                </article>
                <article className="hub-card found">
                  <b>30-day usage</b>
                  <small>Actual counts stored locally</small>
                  <p>
                    {data.usage.totals30d.answers} answers · {data.usage.totals30d.edits} edits · {data.usage.totals30d.commands} commands
                  </p>
                  <p>
                    <small>Cloud cost: {fmtUsd(data.usage.totals30d.cost)}</small>
                    {onOpenDock && (
                      <button type="button" className="link" onClick={() => onOpenDock('analytics')}>
                        Analytics
                      </button>
                    )}
                  </p>
                </article>
                <article className="hub-card found">
                  <b>Privacy & isolation</b>
                  <small>
                    {data.privacy.sandboxAvailable && data.privacy.commandSandbox
                      ? 'macOS command sandbox active'
                      : 'Command sandbox unavailable or off'}
                  </small>
                  <p>
                    {data.privacy.blockOutside ? 'Outside connections blocked' : 'Outside connections allowed'} · {data.privacy.connectionsBlocked} blocked
                  </p>
                  <p>
                    <button type="button" className="link" onClick={() => setTab('privacy')}>
                      Open Privacy Lens
                    </button>
                  </p>
                </article>
                <article className="hub-card found">
                  <b>Hardware</b>
                  <small>{data.hardware.chip}</small>
                  <p>
                    {Math.round(data.hardware.totalRamBytes / 1024 ** 3)} GB RAM
                    {data.hardware.thermalThrottledPct !== null
                      ? ` · CPU limit ${data.hardware.thermalThrottledPct}%`
                      : ''}
                  </p>
                  <p>
                    {onOpenDock && (
                      <button type="button" className="link" onClick={() => onOpenDock('models')}>
                        Manage Models
                      </button>
                    )}
                  </p>
                </article>
              </div>

              <h3>Workspaces</h3>
              {data.workspaces.length === 0 ? (
                <p className="muted">No recent project folders yet. Open a folder in Code to track Git status here.</p>
              ) : (
                <ul className="connections">
                  {data.workspaces.map((ws) => (
                    <li key={ws.path} style={{ justifyContent: 'space-between', textAlign: 'left' }}>
                      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <b>{ws.name}</b>
                          {ws.isRepo && ws.branch && (
                            <span className="tag" data-kind="can">
                              <GitBranch style={{ width: 11, height: 11, display: 'inline', marginRight: 3 }} />
                              {ws.branch}
                            </span>
                          )}
                          {ws.isRepo && (
                            <span className="tag">
                              {ws.dirtyCount === 0 ? 'Clean' : `${ws.dirtyCount} uncommitted`}
                            </span>
                          )}
                          {!ws.exists && <span className="tag" data-kind="limit">Missing on disk</span>}
                        </span>
                        <small>{ws.path.replace(/^\/Users\/[^/]+/, '~')}</small>
                        {ws.lastCommit && <small>{ws.lastCommit}</small>}
                      </span>
                      {ws.exists && onOpenFolder && (
                        <button type="button" className="btn" onClick={() => void onOpenFolder(ws.path)}>
                          <FolderOpen /> Open in Code
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <h3>Scheduled tasks</h3>
              {data.scheduledTasks.length === 0 ? (
                <p className="muted">No scheduled tasks configured.</p>
              ) : (
                <ul className="connections">
                  {data.scheduledTasks.map((task) => (
                    <li key={task.id} style={{ justifyContent: 'space-between', textAlign: 'left' }}>
                      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                        <b>{task.title}</b>
                        <small>
                          {task.paused ? 'Paused' : task.enabled === false ? 'Disabled' : 'Scheduled'}
                          {task.lastError ? ` · Error: ${task.lastError}` : ''}
                        </small>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {data && tab === 'evidence' && (
            <>
              <p className="muted">
                Evidence Passports recorded from real model races. A passing test command is evidence, not proof that an application is bug-free.
              </p>
              <div className="chips" role="group" aria-label="Filter by evidence verdict">
                {[
                  ['all', 'All'],
                  ['improved', 'Fail → pass'],
                  ['passed', 'Pass → pass'],
                  ['regression', 'Regression'],
                  ['review-verification', 'Review verification'],
                  ['incomplete', 'Incomplete'],
                ].map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={verdictFilter === id} onClick={() => setVerdictFilter(id)}>
                    {label}
                  </button>
                ))}
              </div>
              {filteredEvidence.length === 0 ? (
                <p className="muted">No Evidence Passports match this filter yet. Run a comparison in Code → Race to generate verified records.</p>
              ) : (
                <div className="hub-grid">
                  {filteredEvidence.map((item) => (
                    <article key={item.id} className="hub-card found">
                      <b>{item.projectName}</b>
                      <small>
                        <code title={item.base}>{item.base.slice(0, 10)}</code> · {item.isolation} ·{' '}
                        {new Date(item.createdAt).toLocaleDateString()}
                      </small>
                      <p>{item.task}</p>
                      <div className="tags" style={{ width: '100%' }}>
                        {item.entries.map((entry, idx) => (
                          <span
                            key={`${item.id}-${idx}`}
                            className="tag"
                            data-kind={entry.verdict === 'improved' || entry.verdict === 'passed' ? 'can' : entry.verdict === 'regression' || entry.verdict === 'failed' ? 'limit' : undefined}
                            title={`${entry.model}: ${entry.fileCount} files`}
                          >
                            {entry.model}: {entry.label}
                          </span>
                        ))}
                      </div>
                      <p style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <button type="button" className="btn" onClick={() => void exportPassport(item.id)}>
                          <Download /> Export JSON
                        </button>
                        {onOpenFolder && (
                          <button type="button" className="link" onClick={() => void onOpenFolder(item.root)}>
                            Open repo
                          </button>
                        )}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}

          {data && tab === 'privacy' && (
            <>
              <div className="hub-grid">
                <article className="hub-card found">
                  <b>Outside network</b>
                  <small>{data.privacy.connectionsAllowed} allowed · {data.privacy.connectionsBlocked} blocked</small>
                  <p>When blocked, cloud providers, web search, downloads, and remote connectors are stopped.</p>
                  <button
                    type="button"
                    className={settings.blockOutside ? 'btn primary' : 'btn'}
                    onClick={() =>
                      void onUpdateSettings({ blockOutside: !settings.blockOutside }).then(() => load())
                    }
                  >
                    {settings.blockOutside ? 'Blocked (click to allow)' : 'Allowed (click to block)'}
                  </button>
                </article>
                <article className="hub-card found">
                  <b>Cortex memory learning</b>
                  <small>
                    {data.privacy.memoryCount} saved · {data.privacy.conflictCount} potential conflict{data.privacy.conflictCount === 1 ? '' : 's'}
                  </small>
                  <p>Automatic learning stays off unless opted in, and never runs on isolated or local-only projects.</p>
                  <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={settings.autoLearnMemory ? 'btn primary' : 'btn'}
                      onClick={() =>
                        void onUpdateSettings({ autoLearnMemory: !settings.autoLearnMemory }).then(() => load())
                      }
                    >
                      {settings.autoLearnMemory ? 'On (click to pause)' : 'Off (click to opt in)'}
                    </button>
                    <button type="button" className="btn" onClick={() => void exportMemories()}>
                      <Download /> Export
                    </button>
                    {data.privacy.memoryCount > 0 && (
                      <button type="button" className="btn quiet" onClick={() => void clearMemories()}>
                        <Trash2 /> Clear
                      </button>
                    )}
                  </p>
                </article>
                <article className="hub-card found">
                  <b>Connectors & sandbox</b>
                  <small>
                    {data.privacy.mcpOnline}/{data.privacy.mcpEnabled} enabled connectors online ({data.privacy.mcpTotal} total)
                  </small>
                  <p>
                    {data.privacy.sandboxAvailable && data.privacy.commandSandbox
                      ? 'Approved commands and race checks run inside the macOS Seatbelt sandbox.'
                      : 'Isolation is unavailable or turned off. Automatic race checks fail closed.'}
                  </p>
                  {onOpenDock && (
                    <button type="button" className="link" onClick={() => onOpenDock('plugins')}>
                      Manage connectors
                    </button>
                  )}
                </article>
              </div>

              {data.privacy.conflicts.length > 0 && (
                <>
                  <h3>Potential memory conflicts</h3>
                  <ul className="connections">
                    {data.privacy.conflicts.map((conflict) => (
                      <li key={conflict.id} style={{ justifyContent: 'space-between', textAlign: 'left' }}>
                        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                          <b>{conflict.reason} ({conflict.category})</b>
                          <small>1. “{conflict.first.text}”</small>
                          <small>2. “{conflict.second.text}”</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              <h3>Recent outside connections</h3>
              {data.privacy.recentConnections.length === 0 ? (
                <p className="muted">No outbound requests recorded yet in this session.</p>
              ) : (
                <ul className="connections">
                  {data.privacy.recentConnections.map((conn, index) => (
                    <li key={`${conn.at}-${index}`} style={{ justifyContent: 'space-between', textAlign: 'left' }}>
                      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <b>{conn.host}</b>
                          <span className="tag" data-kind={conn.result === 'blocked' ? 'limit' : 'can'}>
                            {conn.result}
                          </span>
                        </span>
                        <small>{conn.purpose} · {new Date(conn.at).toLocaleTimeString()}</small>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {data && tab === 'router' && (
            <>
              <p className="muted">
                Ranks installed models strictly within active privacy rules, RAM fit, capabilities, and measured reliability. Local-only content is never silently routed to cloud.
              </p>
              <div className="hub-grid">
                {data.router.map((rec) => (
                  <article key={rec.mode} className="hub-card found">
                    <b>
                      {rec.label}{' '}
                      <span className="tag" data-kind={rec.cloudAllowed ? undefined : 'can'}>
                        {rec.cloudAllowed ? 'Local + Cloud' : 'Local only'}
                      </span>
                    </b>
                    <small>{rec.policyNote}</small>
                    {rec.selected ? (
                      <>
                        <p>
                          Recommended: <b>{rec.selected.model}</b>
                          <br />
                          <small>{rec.selected.reasons.slice(0, 3).join(' · ')}</small>
                        </p>
                        <p style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          {rec.selected.model === activeModel ? (
                            <small>In use</small>
                          ) : (
                            <button type="button" className="btn primary" onClick={() => onSelectModel(rec.selected!.model)}>
                              Use model
                            </button>
                          )}
                          <small>{rec.excludedCount} excluded</small>
                        </p>
                      </>
                    ) : (
                      <p className="muted">No eligible model fits this policy right now.</p>
                    )}
                  </article>
                ))}
              </div>

              <h3>Fusion handoff contract preview</h3>
              <form className="mission-fusion-form" onSubmit={(e) => void previewPlan(e)}>
                <label>
                  Task goal
                  <input
                    required
                    minLength={3}
                    placeholder="e.g. Fix session refresh timeout and verify regression test"
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                  />
                </label>
                {data.projects.length > 0 && (
                  <label>
                    Project privacy scope
                    <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                      <option value="">Default workspace policy</option>
                      {data.projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}{p.localOnly ? ' (local only)' : p.isolated ? ' (isolated)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="chips" role="group" aria-label="Handoff stages">
                  {ALL_ROLES.map(([role, label]) => (
                    <button key={role} type="button" aria-pressed={roles.includes(role)} onClick={() => toggleRole(role)}>
                      {label}
                    </button>
                  ))}
                </div>
                <div className="mission-checks">
                  <label>
                    <input type="checkbox" checked={includeFiles} onChange={(e) => setIncludeFiles(e.target.checked)} />
                    Include selected file excerpts
                  </label>
                  <label>
                    <input type="checkbox" checked={includeMemory} onChange={(e) => setIncludeMemory(e.target.checked)} />
                    Include approved memories
                  </label>
                </div>
                <button className="btn primary" disabled={planning || goal.trim().length < 3}>
                  {planning ? 'Checking policy…' : 'Preview handoff contract'}
                </button>
              </form>

              {plan && (
                <div style={{ marginTop: 14 }}>
                  <p className="muted">
                    Boundary: <b>{plan.privacyBoundary}</b> · {plan.notice}
                  </p>
                  <ul className="connections">
                    {plan.stages.map((stage) => (
                      <li key={stage.role} style={{ justifyContent: 'space-between', textAlign: 'left' }}>
                        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <b>{stage.title}</b>
                            <span className="tag" data-kind={stage.blockedReason ? 'limit' : stage.destination === 'local' ? 'can' : undefined}>
                              {stage.assignedModel ? `${stage.assignedModel} (${stage.destination})` : 'No eligible model'}
                            </span>
                          </span>
                          <small>Shared: {stage.sharedCategories.join(', ')}</small>
                          <small>{stage.blockedReason ?? stage.handoffRule}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
