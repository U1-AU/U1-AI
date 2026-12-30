import { lazy, Suspense, useState, type FormEvent } from 'react';
import {
  Activity,
  Briefcase,
  Building2,
  CheckCircle2,
  Cpu,
  FileCode2,
  FlaskConical,
  Gauge,
  Globe,
  HardDrive,
  HeartPulse,
  Layers,
  Leaf,
  Mic,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  XCircle,
} from 'lucide-react';

const StudioResearchSuitePanel = lazy(() =>
  import('./suites/StudioResearchSuitePanel').then((m) => ({ default: m.StudioResearchSuitePanel })),
);
const OpsIntelSuitePanel = lazy(() =>
  import('./suites/OpsIntelSuitePanel').then((m) => ({ default: m.OpsIntelSuitePanel })),
);
const LifeLearningSuitePanel = lazy(() =>
  import('./suites/LifeLearningSuitePanel').then((m) => ({ default: m.LifeLearningSuitePanel })),
);
const BusinessStatsSuitePanel = lazy(() =>
  import('./suites/BusinessStatsSuitePanel').then((m) => ({ default: m.BusinessStatsSuitePanel })),
);
const EnterpriseEcosystemSuitePanel = lazy(() =>
  import('./suites/EnterpriseEcosystemSuitePanel').then((m) => ({ default: m.EnterpriseEcosystemSuitePanel })),
);
const FloatingWorkspacePanel = lazy(() =>
  import('./suites/FloatingWorkspaceOverlay').then((m) => ({ default: m.FloatingWorkspacePanel })),
);
const MediaDataGovernancePanel = lazy(() =>
  import('./suites/MediaDataGovernancePanel').then((m) => ({ default: m.MediaDataGovernancePanel })),
);
const AppOptimizerPanel = lazy(() =>
  import('./suites/AppOptimizerPanel').then((m) => ({ default: m.AppOptimizerPanel })),
);
const CodingAssistantPanel = lazy(() =>
  import('./suites/CodingAssistantPanel').then((m) => ({ default: m.CodingAssistantPanel })),
);
const RealtimeMultimodalPanel = lazy(() =>
  import('./suites/RealtimeMultimodalPanel').then((m) => ({ default: m.RealtimeMultimodalPanel })),
);
const HardwareMeshPanel = lazy(() =>
  import('./suites/HardwareMeshPanel').then((m) => ({ default: m.HardwareMeshPanel })),
);
const EcosystemPlatformPanel = lazy(() =>
  import('./suites/EcosystemPlatformPanel').then((m) => ({ default: m.EcosystemPlatformPanel })),
);

type SuiteSection =
  | 'optimizer'
  | 'coding'
  | 'realtime'
  | 'hardware'
  | 'ecosystem'
  | 'security'
  | 'studio'
  | 'ops'
  | 'life'
  | 'business'
  | 'enterprise'
  | 'workspace'
  | 'media';

const SUITE_SECTIONS: Array<{ id: SuiteSection; label: string; icon: typeof ShieldCheck }> = [
  { id: 'optimizer', label: 'App Optimizer', icon: Gauge },
  { id: 'coding', label: 'Coding Assistant', icon: Terminal },
  { id: 'realtime', label: 'Voice & Camera', icon: Mic },
  { id: 'hardware', label: 'Devices & Mesh', icon: Cpu },
  { id: 'ecosystem', label: 'Ecosystem & Store', icon: Globe },
  { id: 'security', label: 'Security & Storage', icon: ShieldCheck },
  { id: 'studio', label: 'Studio & Research', icon: FlaskConical },
  { id: 'ops', label: 'Ops & Workflows', icon: Activity },
  { id: 'life', label: 'Life & Learning', icon: HeartPulse },
  { id: 'business', label: 'Business & Legal', icon: Briefcase },
  { id: 'enterprise', label: 'Enterprise & Device', icon: Building2 },
  { id: 'workspace', label: 'Live Workspace & Media', icon: Layers },
  { id: 'media', label: 'Media, Data & Governance', icon: Sparkles },
];

interface AdversarialReport {
  ranAt: string;
  total: number;
  passed: number;
  failed: number;
  allPassed: boolean;
  checks: Array<{ id: string; guard: string; attackClass: string; passed: boolean; observed: string }>;
}

interface UrlSafetyReport {
  url: string;
  safe: boolean;
  riskLevel: string;
  findings: Array<{ code: string; severity: string; detail: string }>;
}

interface SbomSummary {
  bomFormat: string;
  specVersion: string;
  componentCount: number;
  metadata: { timestamp: string; component: { name: string; version: string } };
}

interface StorageScanSummary {
  root: string;
  totalFiles: number;
  totalBytes: number;
  duplicateGroups: Array<{ sha256: string; sizeBytes: number; files: string[] }>;
  reclaimableBytes: number;
}

export function MissionSuitesTab() {
  const [section, setSection] = useState<SuiteSection>('optimizer');
  const [advReport, setAdvReport] = useState<AdversarialReport | null>(null);
  const [advBusy, setAdvBusy] = useState(false);
  const [advError, setAdvError] = useState('');

  const [urlInput, setUrlInput] = useState('https://github.com/U1-AU/U1-AI');
  const [urlReport, setUrlReport] = useState<UrlSafetyReport | null>(null);
  const [urlBusy, setUrlBusy] = useState(false);
  const [urlError, setUrlError] = useState('');

  const [sbom, setSbom] = useState<SbomSummary | null>(null);
  const [sbomBusy, setSbomBusy] = useState(false);
  const [sbomError, setSbomError] = useState('');

  const [storage, setStorage] = useState<StorageScanSummary | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [storageError, setStorageError] = useState('');

  const [watts, setWatts] = useState('45');
  const [minutes, setMinutes] = useState('60');
  const [region, setRegion] = useState('AU');
  const [energy, setEnergy] = useState<{ energyKwh: number; estimatedCo2Grams: number; gridIntensityGPerKwh: number; region: string } | null>(null);

  const runAdversarial = async () => {
    setAdvBusy(true);
    setAdvError('');
    try {
      const res = await fetch('/api/security-suite/adversarial-run', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAdvReport(data as AdversarialReport);
    } catch (err) {
      setAdvError(err instanceof Error ? err.message : String(err));
    } finally {
      setAdvBusy(false);
    }
  };

  const checkUrl = async (e: FormEvent) => {
    e.preventDefault();
    setUrlBusy(true);
    setUrlError('');
    try {
      const res = await fetch('/api/security-suite/url-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: urlInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setUrlReport(data as UrlSafetyReport);
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : String(err));
    } finally {
      setUrlBusy(false);
    }
  };

  const loadSbom = async () => {
    setSbomBusy(true);
    setSbomError('');
    try {
      const res = await fetch('/api/security-suite/sbom');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setSbom(data as SbomSummary);
    } catch (err) {
      setSbomError(err instanceof Error ? err.message : String(err));
    } finally {
      setSbomBusy(false);
    }
  };

  const runStorageScan = async () => {
    setStorageBusy(true);
    setStorageError('');
    try {
      const res = await fetch('/api/device/storage/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxFiles: 1500 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setStorage(data as StorageScanSummary);
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : String(err));
    } finally {
      setStorageBusy(false);
    }
  };

  const runEnergy = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/device/sustainability/estimate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          averageWatts: Number(watts) || 0,
          durationSeconds: (Number(minutes) || 0) * 60,
          region,
        }),
      });
      const data = await res.json();
      if (res.ok) setEnergy(data);
    } catch {
      // ignore transient error
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div role="tablist" aria-label="Operations and Suites sections" className="mc-tablist">
        {SUITE_SECTIONS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={section === id}
            className="mc-tab"
            onClick={() => setSection(id)}
          >
            <Icon size={14} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <Suspense fallback={<div className="mc-callout">Loading suite…</div>}>
        {section === 'optimizer' && <AppOptimizerPanel />}
        {section === 'coding' && <CodingAssistantPanel />}
        {section === 'realtime' && <RealtimeMultimodalPanel />}
        {section === 'hardware' && <HardwareMeshPanel />}
        {section === 'ecosystem' && <EcosystemPlatformPanel />}
        {section === 'studio' && <StudioResearchSuitePanel />}
        {section === 'ops' && <OpsIntelSuitePanel />}
        {section === 'life' && <LifeLearningSuitePanel />}
        {section === 'business' && <BusinessStatsSuitePanel />}
        {section === 'enterprise' && <EnterpriseEcosystemSuitePanel />}
        {section === 'workspace' && <FloatingWorkspacePanel />}
        {section === 'media' && <MediaDataGovernancePanel />}
      </Suspense>

      {section === 'security' && (
      <div className="mc-grid">
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <ShieldCheck size={16} aria-hidden="true" />
            <h3>Live Adversarial Guard Self-Test</h3>
          </div>
          <button type="button" className="mc-btn mc-btn-primary" disabled={advBusy} onClick={() => void runAdversarial()}>
            {advBusy ? 'Running…' : 'Run Real Guard Checks'}
          </button>
        </header>
        <p className="mc-hint">Exercises live production guards across prompt injection, DLP, shell risk, SSRF, DNS rebinding, and URL phishing.</p>
        {advError && <div className="mc-callout" data-tone="bad" role="alert">{advError}</div>}
        {advReport && (
          <div className="mc-form">
            <span className="mc-badge" data-tone={advReport.allPassed ? 'good' : 'bad'}>
              {advReport.allPassed ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
              {advReport.passed}/{advReport.total} real checks passed
            </span>
            <ul className="mc-sublist">
              {advReport.checks.map((c) => (
                <li key={c.id}>
                  <strong>{c.passed ? 'PASS' : 'FAIL'}</strong> — {c.attackClass} (<code className="mc-mono">{c.guard}</code>)
                </li>
              ))}
            </ul>
          </div>
        )}
      </article>

      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <ShieldAlert size={16} aria-hidden="true" />
            <h3>URL Phishing & Homograph Inspector</h3>
          </div>
        </header>
        <form className="mc-form" onSubmit={(e) => void checkUrl(e)}>
          <label className="mc-field">
            <span>URL to inspect</span>
            <input className="mc-input" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={urlBusy}>
              {urlBusy ? 'Checking…' : 'Analyze URL'}
            </button>
          </div>
        </form>
        {urlError && <div className="mc-callout" data-tone="bad" role="alert">{urlError}</div>}
        {urlReport && (
          <div className="mc-callout" data-tone={urlReport.safe ? 'good' : 'bad'}>
            <strong>{urlReport.safe ? 'SAFE' : `RISK: ${urlReport.riskLevel.toUpperCase()}`}</strong>
            <span>{urlReport.findings.length === 0 ? 'No phishing, homograph, or protocol red flags.' : urlReport.findings.map((f) => f.detail).join(' ')}</span>
          </div>
        )}
      </article>

      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <FileCode2 size={16} aria-hidden="true" />
            <h3>CycloneDX 1.5 SBOM & Read-Only Storage Hygiene</h3>
          </div>
        </header>
        <div className="mc-actions">
          <button type="button" className="mc-btn" disabled={sbomBusy} onClick={() => void loadSbom()}>
            {sbomBusy ? 'Generating…' : 'Generate SBOM'}
          </button>
          <button type="button" className="mc-btn" disabled={storageBusy} onClick={() => void runStorageScan()}>
            <HardDrive size={14} aria-hidden="true" />
            {storageBusy ? 'Scanning…' : 'Scan Workspace Storage'}
          </button>
        </div>
        {sbomError && <div className="mc-callout" data-tone="bad" role="alert">{sbomError}</div>}
        {sbom && (
          <div className="mc-callout" data-tone="good">
            <strong>{sbom.bomFormat} {sbom.specVersion}</strong>
            <span>{sbom.metadata.component.name} v{sbom.metadata.component.version} · {sbom.componentCount} production components inventoried.</span>
          </div>
        )}
        {storageError && <div className="mc-callout" data-tone="bad" role="alert">{storageError}</div>}
        {storage && (
          <div className="mc-callout">
            <strong>{storage.totalFiles} files · {(storage.totalBytes / 1024).toFixed(1)} KB (read-only)</strong>
            <span>Duplicate groups: {storage.duplicateGroups.length} · Reclaimable: {(storage.reclaimableBytes / 1024).toFixed(1)} KB.</span>
          </div>
        )}
      </article>

      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Leaf size={16} aria-hidden="true" />
            <h3>Compute Energy & Carbon Estimator</h3>
          </div>
        </header>
        <form className="mc-form" onSubmit={(e) => void runEnergy(e)}>
          <div className="mc-grid-stats">
            <label className="mc-field">
              <span>Watts</span>
              <input className="mc-input" type="number" min="0" value={watts} onChange={(e) => setWatts(e.target.value)} />
            </label>
            <label className="mc-field">
              <span>Minutes</span>
              <input className="mc-input" type="number" min="0" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </label>
            <label className="mc-field">
              <span>Region</span>
              <select className="mc-input" value={region} onChange={(e) => setRegion(e.target.value)}>
                {['AU', 'US', 'EU', 'UK', 'NZ', 'JP', 'GLOBAL'].map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary">Estimate Energy</button>
          </div>
        </form>
        {energy && (
          <div className="mc-callout">
            <strong>{energy.energyKwh} kWh · {energy.estimatedCo2Grams} g CO₂e</strong>
            <span>Grid intensity ({energy.region}): {energy.gridIntensityGPerKwh} g CO₂/kWh.</span>
          </div>
        )}
      </article>
      </div>
      )}
    </div>
  );
}
