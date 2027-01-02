import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gauge,
  HardDrive,
  Package,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Zap,
} from 'lucide-react';

interface BundleChunkInfo {
  file: string;
  sizeBytes: number;
  sizeKb: number;
  kind: 'js' | 'css' | 'font' | 'asset';
}

interface BuildBundleAnalysis {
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

interface OptimizerPillar {
  id: 'models' | 'responses' | 'building' | 'runtime';
  title: string;
  score: number;
  status: 'optimal' | 'good' | 'attention';
  summary: string;
  metrics: Record<string, string | number | boolean | null>;
  recommendations: string[];
}

interface OptimizerReport {
  scannedAt: string;
  overallScore: number;
  canRevert?: boolean;
  hardware: {
    totalRamBytes: number;
    totalRamGb: number;
    cpuCores: number;
    recommendedQuantization: 'Q4_K_M' | 'Q5_K_M' | 'Q8_0';
    recommendedMaxParallelTurns: number;
    recommendedContextLimit: number;
    recommendedWorkloadProfile: string;
    recommendedEffort: string;
  };
  bundle: BuildBundleAnalysis;
  pillars: {
    models: OptimizerPillar;
    responses: OptimizerPillar;
    building: OptimizerPillar;
    runtime: OptimizerPillar;
  };
  safePatch: Record<string, unknown>;
  safePatchKeys: string[];
  recommendations: string[];
}

function scoreTone(score: number): 'good' | 'warn' | 'bad' {
  if (score >= 85) return 'good';
  if (score >= 65) return 'warn';
  return 'bad';
}

function formatKb(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function AppOptimizerPanel() {
  const [report, setReport] = useState<OptimizerReport | null>(null);
  const [canRevert, setCanRevert] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<'scan' | 'apply' | 'revert' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadReport = useCallback(async () => {
    setBusyAction('scan');
    setError('');
    try {
      const res = await fetch('/api/optimizer/report');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const parsed = data as OptimizerReport;
      setReport(parsed);
      setCanRevert(Boolean(parsed.canRevert));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setBusyAction(null);
    }
  }, []);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleApply = async () => {
    setBusyAction('apply');
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/optimizer/apply', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const applied = Array.isArray(data.applied) ? (data.applied as string[]) : [];
      if (data.report) setReport(data.report as OptimizerReport);
      setCanRevert(Boolean(data.canRevert));
      setNotice(
        applied.length > 0
          ? `Applied safe tuning to: ${applied.join(', ')}. You can revert with one click.`
          : 'All safe optimization settings are already aligned with this hardware.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevert = async () => {
    setBusyAction('revert');
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/optimizer/revert', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.report) setReport(data.report as OptimizerReport);
      setCanRevert(Boolean(data.canRevert));
      const skipped = Array.isArray(data.skipped) ? data.skipped as string[] : [];
      setNotice(
        (data.reverted
          ? 'Reverted unchanged optimization settings.'
          : 'No optimization settings were reverted.') +
        (skipped.length ? ` Your later changes were preserved: ${skipped.join(', ')}.` : ''),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const pendingKeys = report?.safePatchKeys ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Gauge size={16} aria-hidden="true" />
            <h3>Full-App Optimizer</h3>
            {report && (
              <span className="mc-badge" data-tone={scoreTone(report.overallScore)}>
                {report.overallScore >= 85 ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                Score {report.overallScore}/100
              </span>
            )}
          </div>
          <div className="mc-actions">
            <button
              type="button"
              className="mc-btn"
              disabled={busyAction !== null}
              onClick={() => void loadReport()}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {busyAction === 'scan' ? 'Scanning…' : 'Re-Scan App'}
            </button>
            <button
              type="button"
              className="mc-btn mc-btn-primary"
              disabled={busyAction !== null || loading || pendingKeys.length === 0}
              onClick={() => void handleApply()}
            >
              <Sparkles size={14} aria-hidden="true" />
              {busyAction === 'apply'
                ? 'Applying…'
                : pendingKeys.length > 0
                  ? `Apply Safe Optimizations (${pendingKeys.length})`
                  : 'Apply Safe Optimizations'}
            </button>
            <button
              type="button"
              className="mc-btn"
              disabled={busyAction !== null || !canRevert}
              onClick={() => void handleRevert()}
            >
              <RotateCcw size={14} aria-hidden="true" />
              {busyAction === 'revert' ? 'Reverting…' : 'Revert Last Tune'}
            </button>
          </div>
        </header>

        <p className="mc-hint">
          Measures live RAM, CPU, model telemetry, and real <code className="mc-mono">dist/</code> bundle sizes. Safe tuning is reversible and never modifies safety or spend limits.
        </p>

        {error && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="mc-callout" data-tone="good" role="status">
            {notice}
          </div>
        )}

        {loading && !report && (
          <div className="mc-callout">Scanning live hardware, model telemetry, and build output…</div>
        )}

        {report && (
          <>
            <div className="mc-grid-stats">
              <div className="mc-callout">
                <strong>{report.hardware.totalRamGb} GB RAM · {report.hardware.cpuCores} Cores</strong>
                <span>Host telemetry</span>
              </div>
              <div className="mc-callout">
                <strong className="mc-mono">{report.hardware.recommendedQuantization}</strong>
                <span>Recommended quant tier</span>
              </div>
              <div className="mc-callout">
                <strong>{report.hardware.recommendedMaxParallelTurns} parallel · {report.hardware.recommendedContextLimit} ctx</strong>
                <span>Optimal runtime target</span>
              </div>
              <div className="mc-callout">
                <strong>{report.bundle.built ? `${report.bundle.totalKb} KB` : 'Not built'}</strong>
                <span>Measured <code className="mc-mono">dist/</code> bundle</span>
              </div>
            </div>

            {pendingKeys.length > 0 && (
              <div className="mc-callout" data-tone="warn">
                <strong>Pending safe patch ({pendingKeys.length} keys)</strong>
                <span className="mc-mono">
                  {pendingKeys.map((k) => `${k}=${String(report.safePatch[k])}`).join(' · ')}
                </span>
              </div>
            )}
          </>
        )}
      </article>

      {report && (
        <div className="mc-grid">
          {/* Pillar 1: Models */}
          <article className="mc-card">
            <header className="mc-card-head">
              <div className="mc-card-title">
                <Cpu size={16} aria-hidden="true" />
                <h3>Models</h3>
              </div>
              <span className="mc-badge" data-tone={scoreTone(report.pillars.models.score)}>
                {report.pillars.models.score}/100
              </span>
            </header>
            <p className="mc-hint">{report.pillars.models.summary}</p>
            <div className="mc-grid-stats">
              <div className="mc-callout">
                <strong>{String(report.pillars.models.metrics.localModels ?? 0)} local</strong>
                <span>Largest: {String(report.pillars.models.metrics.largestLocalGb ?? 0)} GB</span>
              </div>
              <div className="mc-callout">
                <strong>{String(report.pillars.models.metrics.maxParallelTurns ?? 1)} / {String(report.pillars.models.metrics.recommendedMaxParallelTurns ?? 1)}</strong>
                <span>Parallel turns (now / target)</span>
              </div>
              <div className="mc-callout">
                <strong>{report.pillars.models.metrics.autoSwitchModels ? 'Enabled' : 'Disabled'}</strong>
                <span>Auto chat↔code switch</span>
              </div>
            </div>
            <ul className="mc-sublist">
              {report.pillars.models.recommendations.map((rec, idx) => (
                <li key={idx}>{rec}</li>
              ))}
            </ul>
          </article>

          {/* Pillar 2: Responses */}
          <article className="mc-card">
            <header className="mc-card-head">
              <div className="mc-card-title">
                <Zap size={16} aria-hidden="true" />
                <h3>Responses</h3>
              </div>
              <span className="mc-badge" data-tone={scoreTone(report.pillars.responses.score)}>
                {report.pillars.responses.score}/100
              </span>
            </header>
            <p className="mc-hint">{report.pillars.responses.summary}</p>
            <div className="mc-grid-stats">
              <div className="mc-callout">
                <strong>
                  {report.pillars.responses.metrics.measuredAvgTokPerSec !== null
                    ? `${String(report.pillars.responses.metrics.measuredAvgTokPerSec)} tok/s`
                    : 'No runs yet'}
                </strong>
                <span>{String(report.pillars.responses.metrics.recordedTurns ?? 0)} measured turns</span>
              </div>
              <div className="mc-callout">
                <strong>
                  {report.pillars.responses.metrics.learnedWinRatePct !== null
                    ? `${String(report.pillars.responses.metrics.learnedWinRatePct)}%`
                    : 'N/A'}
                </strong>
                <span>Learned win rate</span>
              </div>
              <div className="mc-callout">
                <strong className="mc-mono">
                  {String(report.pillars.responses.metrics.workloadProfile ?? 'custom')} · {String(report.pillars.responses.metrics.effort ?? 'medium')}
                </strong>
                <span>
                  Ctx: {String(report.pillars.responses.metrics.contextLimit === 0 ? 'auto' : report.pillars.responses.metrics.contextLimit)} · Fast: {report.pillars.responses.metrics.fastMode ? 'on' : 'off'}
                </span>
              </div>
            </div>
            <ul className="mc-sublist">
              {report.pillars.responses.recommendations.map((rec, idx) => (
                <li key={idx}>{rec}</li>
              ))}
            </ul>
          </article>

          {/* Pillar 3: Building & Bundles */}
          <article className="mc-card">
            <header className="mc-card-head">
              <div className="mc-card-title">
                <Package size={16} aria-hidden="true" />
                <h3>Building & Bundles</h3>
              </div>
              <span className="mc-badge" data-tone={scoreTone(report.pillars.building.score)}>
                {report.pillars.building.score}/100
              </span>
            </header>
            <p className="mc-hint">{report.pillars.building.summary}</p>
            {report.bundle.built ? (
              <>
                <div className="mc-grid-stats">
                  <div className="mc-callout">
                    <strong>{formatKb(report.bundle.breakdown.jsBytes)}</strong>
                    <span>JS payload</span>
                  </div>
                  <div className="mc-callout">
                    <strong>{formatKb(report.bundle.breakdown.cssBytes)}</strong>
                    <span>CSS payload</span>
                  </div>
                  <div className="mc-callout">
                    <strong>{formatKb(report.bundle.breakdown.fontBytes)}</strong>
                    <span>Fonts</span>
                  </div>
                </div>
                {report.bundle.topChunks.length > 0 && (
                  <ul className="mc-sublist">
                    {report.bundle.topChunks.map((chunk) => (
                      <li key={chunk.file}>
                        <code className="mc-mono">{chunk.file}</code> — <strong>{chunk.sizeKb} KB</strong>{' '}
                        {chunk.sizeBytes > 500 * 1024 && (
                          <span className="mc-badge" data-tone="warn">&gt;500 KB</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <div className="mc-callout" data-tone="warn">
                <strong>No dist/ build found</strong>
                <span>Run <code className="mc-mono">npm run build</code> to inspect real production chunks.</span>
              </div>
            )}
            <ul className="mc-sublist">
              {report.pillars.building.recommendations.map((rec, idx) => (
                <li key={idx}>{rec}</li>
              ))}
            </ul>
          </article>

          {/* Pillar 4: Runtime & Storage */}
          <article className="mc-card">
            <header className="mc-card-head">
              <div className="mc-card-title">
                <HardDrive size={16} aria-hidden="true" />
                <h3>Runtime & Storage</h3>
              </div>
              <span className="mc-badge" data-tone={scoreTone(report.pillars.runtime.score)}>
                {report.pillars.runtime.score}/100
              </span>
            </header>
            <p className="mc-hint">{report.pillars.runtime.summary}</p>
            <div className="mc-grid-stats">
              <div className="mc-callout">
                <strong>{report.hardware.cpuCores} cores</strong>
                <span>Concurrency cap: {String(report.pillars.runtime.metrics.maxParallelTurns ?? 1)}</span>
              </div>
              <div className="mc-callout">
                <strong>{report.pillars.runtime.metrics.dailyChecks ? 'Active' : 'Paused'}</strong>
                <span>Daily health checks</span>
              </div>
              <div className="mc-callout">
                <strong>{report.pillars.runtime.metrics.autoUpdateFromGithub ? 'Enabled' : 'Disabled'}</strong>
                <span>GitHub auto-update</span>
              </div>
            </div>
            <ul className="mc-sublist">
              {report.pillars.runtime.recommendations.map((rec, idx) => (
                <li key={idx}>
                  <Activity size={12} aria-hidden="true" style={{ marginRight: '4px', verticalAlign: 'middle' }} />
                  {rec}
                </li>
              ))}
            </ul>
          </article>
        </div>
      )}
    </div>
  );
}
