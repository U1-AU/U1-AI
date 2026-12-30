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
  { id: 'optimizer', label: 'Tune-up', icon: Gauge },
  { id: 'coding', label: 'Coding help', icon: Terminal },
  { id: 'realtime', label: 'Voice and camera', icon: Mic },
  { id: 'hardware', label: 'Devices and mesh', icon: Cpu },
  { id: 'ecosystem', label: 'Ecosystem and store', icon: Globe },
  { id: 'security', label: 'Security and storage', icon: ShieldCheck },
  { id: 'studio', label: 'Studio and research', icon: FlaskConical },
  { id: 'ops', label: 'Work and routines', icon: Activity },
  { id: 'life', label: 'Life and learning', icon: HeartPulse },
  { id: 'business', label: 'Business and legal', icon: Briefcase },
  { id: 'enterprise', label: 'Company and devices', icon: Building2 },
  { id: 'workspace', label: 'Live workspace', icon: Layers },
  { id: 'media', label: 'Media and data', icon: Sparkles },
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
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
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
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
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
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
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
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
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
      <div role="tablist" aria-label="Tools" className="mc-tablist">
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
            <h3>Test U1&rsquo;s defences</h3>
          </div>
          <button type="button" className="mc-btn mc-btn-primary" disabled={advBusy} onClick={() => void runAdversarial()}>
            {advBusy ? 'Testing…' : 'Run the tests'}
          </button>
        </header>
        <p className="mc-hint">Tries common tricks on U1, like hidden instructions, leaking private info, risky commands and fake links, to make sure it says no.</p>
        {advError && <div className="mc-callout" data-tone="bad" role="alert">{advError}</div>}
        {advReport && (
          <div className="mc-form">
            <span className="mc-badge" data-tone={advReport.allPassed ? 'good' : 'bad'}>
              {advReport.allPassed ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
              {advReport.passed} of {advReport.total} tests passed
            </span>
            <ul className="mc-sublist">
              {advReport.checks.map((c) => (
                <li key={c.id}>
                  <strong>{c.passed ? 'Passed' : 'Failed'}</strong>: {c.attackClass}
                </li>
              ))}
            </ul>
            <details className="mc-advanced">
              <summary>Advanced</summary>
              <ul className="mc-sublist mc-mono">
                {advReport.checks.map((c) => (
                  <li key={`${c.id}-detail`}>
                    {c.id} · {c.guard} · {c.observed}
                  </li>
                ))}
              </ul>
              <span className="mc-hint">Ran {new Date(advReport.ranAt).toLocaleString()}</span>
            </details>
          </div>
        )}
      </article>

      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <ShieldAlert size={16} aria-hidden="true" />
            <h3>Check a link</h3>
          </div>
        </header>
        <form className="mc-form" onSubmit={(e) => void checkUrl(e)}>
          <label className="mc-field">
            <span>Link to check</span>
            <input className="mc-input" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={urlBusy}>
              {urlBusy ? 'Checking…' : 'Check link'}
            </button>
          </div>
        </form>
        {urlError && <div className="mc-callout" data-tone="bad" role="alert">{urlError}</div>}
        {urlReport && (
          <div className="mc-callout" data-tone={urlReport.safe ? 'good' : 'bad'}>
            <strong>{urlReport.safe ? 'Looks safe' : `Be careful: ${urlReport.riskLevel.toLowerCase()} risk`}</strong>
            <span>{urlReport.findings.length === 0 ? 'No signs of a fake or look-alike site.' : urlReport.findings.map((f) => f.detail).join(' ')}</span>
          </div>
        )}
      </article>

      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <FileCode2 size={16} aria-hidden="true" />
            <h3>What U1 is built from, and disk space</h3>
          </div>
        </header>
        <p className="mc-hint">List the parts U1 is made of, or look for duplicate files in your project. Nothing is deleted.</p>
        <div className="mc-actions">
          <button type="button" className="mc-btn" disabled={sbomBusy} onClick={() => void loadSbom()}>
            {sbomBusy ? 'Listing…' : 'List U1’s parts'}
          </button>
          <button type="button" className="mc-btn" disabled={storageBusy} onClick={() => void runStorageScan()}>
            <HardDrive size={14} aria-hidden="true" />
            {storageBusy ? 'Looking…' : 'Find duplicate files'}
          </button>
        </div>
        {sbomError && <div className="mc-callout" data-tone="bad" role="alert">{sbomError}</div>}
        {sbom && (
          <div className="mc-callout" data-tone="good">
            <strong>{sbom.metadata.component.name} {sbom.metadata.component.version} uses {sbom.componentCount} parts</strong>
            <details className="mc-advanced">
              <summary>Advanced</summary>
              <span className="mc-mono">{sbom.bomFormat} {sbom.specVersion} · made {new Date(sbom.metadata.timestamp).toLocaleString()}</span>
            </details>
          </div>
        )}
        {storageError && <div className="mc-callout" data-tone="bad" role="alert">{storageError}</div>}
        {storage && (
          <div className="mc-callout">
            <strong>{storage.totalFiles} files, {(storage.totalBytes / 1024).toFixed(1)} KB in all</strong>
            <span>{storage.duplicateGroups.length} set(s) of duplicates. Removing them would free {(storage.reclaimableBytes / 1024).toFixed(1)} KB.</span>
            <details className="mc-advanced">
              <summary>Advanced</summary>
              <span className="mc-mono">Folder: {storage.root}</span>
            </details>
          </div>
        )}
      </article>

      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Leaf size={16} aria-hidden="true" />
            <h3>Energy use</h3>
          </div>
        </header>
        <p className="mc-hint">Roughly how much power a job uses and the carbon that makes where you live.</p>
        <form className="mc-form" onSubmit={(e) => void runEnergy(e)}>
          <div className="mc-grid-stats">
            <label className="mc-field">
              <span>Power (watts)</span>
              <input className="mc-input" type="number" min="0" value={watts} onChange={(e) => setWatts(e.target.value)} />
            </label>
            <label className="mc-field">
              <span>How long (minutes)</span>
              <input className="mc-input" type="number" min="0" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </label>
            <label className="mc-field">
              <span>Where you are</span>
              <select className="mc-input" value={region} onChange={(e) => setRegion(e.target.value)}>
                {['AU', 'US', 'EU', 'UK', 'NZ', 'JP', 'GLOBAL'].map((r) => (
                  <option key={r} value={r}>{r === 'GLOBAL' ? 'Anywhere else' : r}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary">Estimate</button>
          </div>
        </form>
        {energy && (
          <div className="mc-callout">
            <strong>{energy.energyKwh} kWh · {energy.estimatedCo2Grams} g CO₂e</strong>
            <span>Power where you are ({energy.region}) makes about {energy.gridIntensityGPerKwh} g of carbon per kWh.</span>
          </div>
        )}
      </article>
      </div>
      )}
    </div>
  );
}
