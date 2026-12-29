import { useEffect, useState, type FormEvent } from 'react';
import {
  Bug,
  ClipboardList,
  ListChecks,
  Pin,
  Presentation,
  RefreshCw,
  Scale,
  TrendingUp,
  UserCheck,
} from 'lucide-react';

interface ScenarioProjection {
  name: string;
  months: number;
  baseCaseFinal: number;
  conservativeFinal: number;
  optimisticFinal: number;
  totalContributed: number;
  disclaimer: string;
}

interface RankedOpportunity {
  id: string;
  title: string;
  impact: number;
  effort: number;
  confidence: number;
  risk: number;
  score: number;
}

interface ExtractedActionItem {
  owner: string;
  task: string;
  dueHint?: string;
}

interface SlideOutline {
  slideNumber: number;
  title: string;
  bullets: string[];
}

interface DefectCluster {
  signature: string;
  component: string;
  errorCode: string;
  count: number;
  highestSeverity: 'low' | 'medium' | 'high' | 'critical';
}

interface NegotiationAnalysis {
  role: 'buyer' | 'seller';
  zopaExists: boolean;
  recommendedCounter: number;
  walkAwayThreshold: number;
  concessionSteps: number[];
}

interface ClipboardItem {
  id: string;
  content: string;
  contentType: 'text' | 'code' | 'url' | 'json';
  redactedSecretsCount: number;
  pinned: boolean;
  createdAt: number;
  expiresAt: number | null;
}

type TwinDomain = 'schedule' | 'communication' | 'coding' | 'finance' | 'general';

interface ApprovedHabitFact {
  id: string;
  domain: TwinDomain;
  statement: string;
  approvedByUser: boolean;
  confidence: number;
  updatedAt: string;
}

const DEFAULT_OPPORTUNITIES_JSON = JSON.stringify(
  [
    {
      id: 'opp-1',
      title: 'Automated Local SBOM Verification',
      impact: 9,
      effort: 3,
      confidence: 0.9,
      risk: 2,
    },
    {
      id: 'opp-2',
      title: 'Zero-Trust Preview Sandbox Hardening',
      impact: 8,
      effort: 4,
      confidence: 0.85,
      risk: 2,
    },
    {
      id: 'opp-3',
      title: 'Multi-Region Cold Archive Migration',
      impact: 7,
      effort: 8,
      confidence: 0.6,
      risk: 6,
    },
  ],
  null,
  2,
);

const DEFAULT_TRANSCRIPT = [
  'Weekly Ops Review — 2026-12-29',
  '- ACTION (Priya): Ship verified CycloneDX SBOM artifact by Friday',
  '- TODO (Marcus): Tune defect clustering severity thresholds due Jan 4',
  '- FOLLOW-UP (Alex): Share vendor BATNA summary by Tuesday',
].join('\n');

const DEFAULT_OUTLINE_SECTIONS = [
  'Operational Posture | 99.95% local worker uptime | Deterministic scenario engine live',
  'Risk & Quality | Defect clusters triaged by severity | DLP clipboard redaction enforced',
  'Next Actions | Approve digital twin habits | Finalize Q1 negotiation guardrails',
].join('\n');

const DEFAULT_DEFECTS_JSON = JSON.stringify(
  [
    {
      component: 'mcp-bridge',
      errorCode: 'ETIMEDOUT',
      severity: 'high',
      message: 'Tool worker handshake exceeded 5s budget',
    },
    {
      component: 'mcp-bridge',
      errorCode: 'ETIMEDOUT',
      severity: 'critical',
      message: 'Repeated timeout during batch sync',
    },
    {
      component: 'artifact-preview',
      errorCode: 'CSP_BLOCK',
      severity: 'medium',
      message: 'Blocked external script tag in draft preview',
    },
    {
      component: 'indexer',
      errorCode: 'ENOENT',
      severity: 'low',
      message: 'Transient temp file removed before stat',
    },
    {
      component: 'artifact-preview',
      errorCode: 'CSP_BLOCK',
      severity: 'high',
      message: 'Inline event handler rejected in strict mode',
    },
  ],
  null,
  2,
);

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function formatMoney(value: number): string {
  return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function parseOutlineSections(raw: string): Array<{ heading: string; points: string[] }> {
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) throw new Error('Sections JSON must be an array.');
    return parsed as Array<{ heading: string; points: string[] }>;
  }
  return trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [heading, ...points] = line.split('|').map((p) => p.trim());
      return {
        heading: heading || 'Section',
        points: points.filter(Boolean),
      };
    });
}

export function OpsIntelSuitePanel() {
  // --- a) Scenario & Opportunity Ranker ---
  const [scenarioName, setScenarioName] = useState('Infra Reserve Runway');
  const [initialValue, setInitialValue] = useState('25000');
  const [monthlyContribution, setMonthlyContribution] = useState('1500');
  const [annualGrowthRate, setAnnualGrowthRate] = useState('0.08');
  const [annualVolatility, setAnnualVolatility] = useState('0.04');
  const [scenarioMonths, setScenarioMonths] = useState('36');
  const [scenarioBusy, setScenarioBusy] = useState(false);
  const [scenarioError, setScenarioError] = useState('');
  const [scenarioResult, setScenarioResult] = useState<ScenarioProjection | null>(null);

  const [opportunitiesJson, setOpportunitiesJson] = useState(DEFAULT_OPPORTUNITIES_JSON);
  const [oppBusy, setOppBusy] = useState(false);
  const [oppError, setOppError] = useState('');
  const [rankedOpps, setRankedOpps] = useState<RankedOpportunity[] | null>(null);

  // --- b) Meeting Action Extractor & Presentation Outliner ---
  const [transcript, setTranscript] = useState(DEFAULT_TRANSCRIPT);
  const [actionsBusy, setActionsBusy] = useState(false);
  const [actionsError, setActionsError] = useState('');
  const [extractedActions, setExtractedActions] = useState<ExtractedActionItem[] | null>(null);

  const [deckTitle, setDeckTitle] = useState('Q1 Operational Intelligence Brief');
  const [sectionsInput, setSectionsInput] = useState(DEFAULT_OUTLINE_SECTIONS);
  const [outlineBusy, setOutlineBusy] = useState(false);
  const [outlineError, setOutlineError] = useState('');
  const [slides, setSlides] = useState<SlideOutline[] | null>(null);

  // --- c) Defect Clusterer & Negotiation Evaluator ---
  const [defectsJson, setDefectsJson] = useState(DEFAULT_DEFECTS_JSON);
  const [defectsBusy, setDefectsBusy] = useState(false);
  const [defectsError, setDefectsError] = useState('');
  const [clusters, setClusters] = useState<DefectCluster[] | null>(null);

  const [negRole, setNegRole] = useState<'buyer' | 'seller'>('buyer');
  const [targetPrice, setTargetPrice] = useState('42000');
  const [reservationPrice, setReservationPrice] = useState('52000');
  const [counterpartyOpening, setCounterpartyOpening] = useState('49500');
  const [negBusy, setNegBusy] = useState(false);
  const [negError, setNegError] = useState('');
  const [negResult, setNegResult] = useState<NegotiationAnalysis | null>(null);

  // --- d) Clipboard & Digital Twin Snapshot ---
  const [clipQuery, setClipQuery] = useState('');
  const [clipContent, setClipContent] = useState('Release verification checklist: SBOM, adversarial checks, APA export.');
  const [clipType, setClipType] = useState<ClipboardItem['contentType']>('text');
  const [clipPinned, setClipPinned] = useState(false);
  const [clipItems, setClipItems] = useState<ClipboardItem[]>([]);
  const [clipBusy, setClipBusy] = useState(false);
  const [clipError, setClipError] = useState('');

  const [twinDomain, setTwinDomain] = useState<TwinDomain>('communication');
  const [twinStatement, setTwinStatement] = useState('Prefer concise bullet updates with explicit UTC timestamps.');
  const [twinConfidence, setTwinConfidence] = useState('0.95');
  const [twinApproved, setTwinApproved] = useState(true);
  const [twinFacts, setTwinFacts] = useState<ApprovedHabitFact[]>([]);
  const [twinBusy, setTwinBusy] = useState(false);
  const [twinError, setTwinError] = useState('');

  const loadClipboard = async (query = clipQuery) => {
    setClipBusy(true);
    setClipError('');
    try {
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
      const res = await fetch(`/api/ops-intel/clipboard${qs}`);
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      setClipItems(Array.isArray(data.items) ? (data.items as ClipboardItem[]) : []);
    } catch (err) {
      setClipError(err instanceof Error ? err.message : String(err));
    } finally {
      setClipBusy(false);
    }
  };

  const loadDigitalTwin = async () => {
    setTwinBusy(true);
    setTwinError('');
    try {
      const res = await fetch('/api/ops-intel/digital-twin');
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      setTwinFacts(Array.isArray(data.facts) ? (data.facts as ApprovedHabitFact[]) : []);
    } catch (err) {
      setTwinError(err instanceof Error ? err.message : String(err));
    } finally {
      setTwinBusy(false);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [clipRes, twinRes] = await Promise.all([
          fetch('/api/ops-intel/clipboard'),
          fetch('/api/ops-intel/digital-twin'),
        ]);
        const [clipData, twinData] = await Promise.all([parseJsonSafe(clipRes), parseJsonSafe(twinRes)]);
        if (!active) return;
        if (clipRes.ok && Array.isArray(clipData.items)) {
          setClipItems(clipData.items as ClipboardItem[]);
        }
        if (twinRes.ok && Array.isArray(twinData.facts)) {
          setTwinFacts(twinData.facts as ApprovedHabitFact[]);
        }
      } catch {
        // Initial snapshots are optional; user can manually refresh.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const runScenario = async (e: FormEvent) => {
    e.preventDefault();
    setScenarioBusy(true);
    setScenarioError('');
    try {
      const res = await fetch('/api/ops-intel/scenario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: scenarioName,
          initialValue: Number(initialValue),
          monthlyContribution: Number(monthlyContribution),
          annualGrowthRate: Number(annualGrowthRate),
          annualVolatility: Number(annualVolatility),
          months: Number(scenarioMonths),
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      setScenarioResult(data as unknown as ScenarioProjection);
    } catch (err) {
      setScenarioError(err instanceof Error ? err.message : String(err));
    } finally {
      setScenarioBusy(false);
    }
  };

  const runOpportunityRank = async (e: FormEvent) => {
    e.preventDefault();
    setOppBusy(true);
    setOppError('');
    try {
      let candidates: unknown;
      try {
        candidates = JSON.parse(opportunitiesJson);
      } catch {
        throw new Error('Opportunities JSON is invalid. Please provide a valid JSON array.');
      }
      const res = await fetch('/api/ops-intel/opportunities/rank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ candidates }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      setRankedOpps(Array.isArray(data.ranked) ? (data.ranked as RankedOpportunity[]) : []);
    } catch (err) {
      setOppError(err instanceof Error ? err.message : String(err));
    } finally {
      setOppBusy(false);
    }
  };

  const runMeetingActions = async (e: FormEvent) => {
    e.preventDefault();
    setActionsBusy(true);
    setActionsError('');
    try {
      const res = await fetch('/api/ops-intel/meetings/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      setExtractedActions(Array.isArray(data.actions) ? (data.actions as ExtractedActionItem[]) : []);
    } catch (err) {
      setActionsError(err instanceof Error ? err.message : String(err));
    } finally {
      setActionsBusy(false);
    }
  };

  const runPresentationOutline = async (e: FormEvent) => {
    e.preventDefault();
    setOutlineBusy(true);
    setOutlineError('');
    try {
      const sections = parseOutlineSections(sectionsInput);
      const res = await fetch('/api/ops-intel/presentations/outline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: deckTitle, sections }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      setSlides(Array.isArray(data.slides) ? (data.slides as SlideOutline[]) : []);
    } catch (err) {
      setOutlineError(err instanceof Error ? err.message : String(err));
    } finally {
      setOutlineBusy(false);
    }
  };

  const runDefectCluster = async (e: FormEvent) => {
    e.preventDefault();
    setDefectsBusy(true);
    setDefectsError('');
    try {
      let events: unknown;
      try {
        events = JSON.parse(defectsJson);
      } catch {
        throw new Error('Defect events JSON is invalid. Please provide a valid JSON array.');
      }
      const res = await fetch('/api/ops-intel/defects/cluster', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      setClusters(Array.isArray(data.clusters) ? (data.clusters as DefectCluster[]) : []);
    } catch (err) {
      setDefectsError(err instanceof Error ? err.message : String(err));
    } finally {
      setDefectsBusy(false);
    }
  };

  const runNegotiationEval = async (e: FormEvent) => {
    e.preventDefault();
    setNegBusy(true);
    setNegError('');
    try {
      const res = await fetch('/api/ops-intel/negotiation/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: negRole,
          targetPrice: Number(targetPrice),
          reservationPrice: Number(reservationPrice),
          counterpartyOpening: Number(counterpartyOpening),
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      setNegResult(data as unknown as NegotiationAnalysis);
    } catch (err) {
      setNegError(err instanceof Error ? err.message : String(err));
    } finally {
      setNegBusy(false);
    }
  };

  const addClip = async (e: FormEvent) => {
    e.preventDefault();
    setClipBusy(true);
    setClipError('');
    try {
      const res = await fetch('/api/ops-intel/clipboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: clipContent,
          contentType: clipType,
          pinned: clipPinned,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      await loadClipboard(clipQuery);
    } catch (err) {
      setClipError(err instanceof Error ? err.message : String(err));
      setClipBusy(false);
    }
  };

  const saveTwinFact = async (e: FormEvent) => {
    e.preventDefault();
    setTwinBusy(true);
    setTwinError('');
    try {
      const res = await fetch('/api/ops-intel/digital-twin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: twinDomain,
          statement: twinStatement,
          approvedByUser: twinApproved,
          confidence: Number(twinConfidence),
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      await loadDigitalTwin();
    } catch (err) {
      setTwinError(err instanceof Error ? err.message : String(err));
      setTwinBusy(false);
    }
  };

  return (
    <div className="mc-grid mc-grid-2">
      {/* a) Scenario & Opportunity Ranker */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <TrendingUp size={16} aria-hidden="true" />
            <h3>Scenario Simulator &amp; Opportunity Ranker</h3>
          </div>
        </header>
        <p className="mc-hint">
          Run deterministic compound projections and rank candidate initiatives by impact, effort, confidence, and risk.
        </p>

        <form className="mc-form" onSubmit={(e) => void runScenario(e)}>
          <label className="mc-field">
            <span className="mc-label">Scenario Name</span>
            <input
              className="mc-input"
              value={scenarioName}
              onChange={(e) => setScenarioName(e.target.value)}
              required
            />
          </label>
          <div className="mc-grid-stats">
            <label className="mc-field">
              <span className="mc-label">Initial Value</span>
              <input
                className="mc-input"
                type="number"
                step="any"
                value={initialValue}
                onChange={(e) => setInitialValue(e.target.value)}
              />
            </label>
            <label className="mc-field">
              <span className="mc-label">Monthly Contrib.</span>
              <input
                className="mc-input"
                type="number"
                step="any"
                value={monthlyContribution}
                onChange={(e) => setMonthlyContribution(e.target.value)}
              />
            </label>
            <label className="mc-field">
              <span className="mc-label">Months (1–600)</span>
              <input
                className="mc-input"
                type="number"
                min={1}
                max={600}
                value={scenarioMonths}
                onChange={(e) => setScenarioMonths(e.target.value)}
              />
            </label>
          </div>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Annual Growth Rate (decimal, e.g. 0.08)</span>
              <input
                className="mc-input"
                type="number"
                step="0.01"
                value={annualGrowthRate}
                onChange={(e) => setAnnualGrowthRate(e.target.value)}
              />
            </label>
            <label className="mc-field">
              <span className="mc-label">Annual Volatility (decimal, e.g. 0.04)</span>
              <input
                className="mc-input"
                type="number"
                step="0.01"
                min={0}
                value={annualVolatility}
                onChange={(e) => setAnnualVolatility(e.target.value)}
              />
            </label>
          </div>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={scenarioBusy}>
              {scenarioBusy ? 'Simulating…' : 'Run Scenario Projection'}
            </button>
          </div>
        </form>

        {scenarioError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {scenarioError}
          </div>
        )}

        {scenarioResult && (
          <div className="mc-form">
            <div className="mc-grid-stats">
              <div className="mc-stat">
                <span className="mc-stat-label">Conservative</span>
                <span className="mc-stat-value">{formatMoney(scenarioResult.conservativeFinal)}</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Base Case ({scenarioResult.months}m)</span>
                <span className="mc-stat-value">{formatMoney(scenarioResult.baseCaseFinal)}</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Optimistic</span>
                <span className="mc-stat-value">{formatMoney(scenarioResult.optimisticFinal)}</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Total Contributed</span>
                <span className="mc-stat-value">{formatMoney(scenarioResult.totalContributed)}</span>
              </div>
            </div>
            <span className="mc-hint">{scenarioResult.disclaimer}</span>
          </div>
        )}

        <hr className="mc-divider" />

        <form className="mc-form" onSubmit={(e) => void runOpportunityRank(e)}>
          <label className="mc-field">
            <span className="mc-label">Opportunity Candidates (JSON array)</span>
            <textarea
              className="mc-textarea"
              rows={5}
              value={opportunitiesJson}
              onChange={(e) => setOpportunitiesJson(e.target.value)}
            />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={oppBusy}>
              {oppBusy ? 'Ranking…' : 'Rank Opportunities'}
            </button>
          </div>
        </form>

        {oppError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {oppError}
          </div>
        )}

        {rankedOpps && (
          <ul className="mc-list">
            {rankedOpps.map((opp, idx) => (
              <li key={opp.id} className="mc-item">
                <div className="mc-item-head">
                  <span className="mc-item-title">
                    <span className="mc-badge" data-tone={idx === 0 ? 'good' : 'accent'}>
                      #{idx + 1}
                    </span>
                    <span>{opp.title}</span>
                  </span>
                  <span className="mc-badge mc-mono" data-tone="good">
                    score {opp.score}
                  </span>
                </div>
                <span className="mc-hint">
                  impact {opp.impact} · effort {opp.effort} · conf {Math.round(opp.confidence * 100)}% · risk {opp.risk}
                </span>
              </li>
            ))}
          </ul>
        )}
      </article>

      {/* b) Meeting Action Extractor & Presentation Outliner */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <ListChecks size={16} aria-hidden="true" />
            <h3>Meeting Actions &amp; Presentation Outliner</h3>
          </div>
        </header>
        <p className="mc-hint">
          Extracts structured <code className="mc-mono">ACTION</code>/<code className="mc-mono">TODO</code>/
          <code className="mc-mono">FOLLOW-UP</code> owners from transcripts and builds slide deck outlines.
        </p>

        <form className="mc-form" onSubmit={(e) => void runMeetingActions(e)}>
          <label className="mc-field">
            <span className="mc-label">Meeting Transcript</span>
            <textarea
              className="mc-textarea"
              rows={4}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
            />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={actionsBusy}>
              {actionsBusy ? 'Extracting…' : 'Extract Meeting Actions'}
            </button>
          </div>
        </form>

        {actionsError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {actionsError}
          </div>
        )}

        {extractedActions && (
          extractedActions.length > 0 ? (
            <ul className="mc-list">
              {extractedActions.map((act, idx) => (
                <li key={`${act.owner}-${idx}`} className="mc-item">
                  <div className="mc-item-head">
                    <span className="mc-badge" data-tone="accent">
                      {act.owner}
                    </span>
                    {act.dueHint && (
                      <span className="mc-badge" data-tone="warn">
                        Due: {act.dueHint}
                      </span>
                    )}
                  </div>
                  <span className="mc-hint">{act.task}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mc-empty">No ACTION, TODO, or FOLLOW-UP lines matched in transcript.</div>
          )
        )}

        <hr className="mc-divider" />

        <form className="mc-form" onSubmit={(e) => void runPresentationOutline(e)}>
          <label className="mc-field">
            <span className="mc-label">Presentation Title</span>
            <input
              className="mc-input"
              value={deckTitle}
              onChange={(e) => setDeckTitle(e.target.value)}
              required
            />
          </label>
          <label className="mc-field">
            <span className="mc-label">Sections (Heading | bullet 1 | bullet 2 per line, or JSON)</span>
            <textarea
              className="mc-textarea"
              rows={4}
              value={sectionsInput}
              onChange={(e) => setSectionsInput(e.target.value)}
            />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={outlineBusy}>
              <Presentation size={14} aria-hidden="true" />
              {outlineBusy ? 'Building Deck…' : 'Build Slide Outline'}
            </button>
          </div>
        </form>

        {outlineError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {outlineError}
          </div>
        )}

        {slides && (
          <ul className="mc-list">
            {slides.map((slide) => (
              <li key={slide.slideNumber} className="mc-item">
                <div className="mc-item-title">
                  <span className="mc-badge">Slide {slide.slideNumber}</span>
                  <span>{slide.title}</span>
                </div>
                {slide.bullets.length > 0 && (
                  <ul className="mc-sublist">
                    {slide.bullets.map((b, i) => (
                      <li key={i} className="mc-hint">
                        {b}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </article>

      {/* c) Defect Clusterer & Negotiation Evaluator */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Bug size={16} aria-hidden="true" />
            <h3>Defect Clusterer &amp; Negotiation BATNA</h3>
          </div>
        </header>
        <p className="mc-hint">
          Groups recurring error telemetry by <code className="mc-mono">component::errorCode</code> and evaluates
          negotiation ZOPA &amp; concession ladders.
        </p>

        <form className="mc-form" onSubmit={(e) => void runDefectCluster(e)}>
          <label className="mc-field">
            <span className="mc-label">Defect Events (JSON array)</span>
            <textarea
              className="mc-textarea"
              rows={5}
              value={defectsJson}
              onChange={(e) => setDefectsJson(e.target.value)}
            />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={defectsBusy}>
              {defectsBusy ? 'Clustering…' : 'Cluster Defect Events'}
            </button>
          </div>
        </form>

        {defectsError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {defectsError}
          </div>
        )}

        {clusters && (
          <ul className="mc-list">
            {clusters.map((cluster) => (
              <li key={cluster.signature} className="mc-item">
                <div className="mc-item-head">
                  <code className="mc-mono">{cluster.signature}</code>
                  <div className="mc-actions">
                    <span className="mc-badge">{cluster.count} event(s)</span>
                    <span
                      className="mc-badge"
                      data-tone={
                        cluster.highestSeverity === 'critical' || cluster.highestSeverity === 'high'
                          ? 'bad'
                          : cluster.highestSeverity === 'medium'
                            ? 'warn'
                            : 'good'
                      }
                    >
                      {cluster.highestSeverity}
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <hr className="mc-divider" />

        <form className="mc-form" onSubmit={(e) => void runNegotiationEval(e)}>
          <div className="mc-grid-stats">
            <label className="mc-field">
              <span className="mc-label">Role</span>
              <select
                className="mc-select"
                value={negRole}
                onChange={(e) => setNegRole(e.target.value as 'buyer' | 'seller')}
              >
                <option value="buyer">buyer</option>
                <option value="seller">seller</option>
              </select>
            </label>
            <label className="mc-field">
              <span className="mc-label">Target Price</span>
              <input
                className="mc-input"
                type="number"
                step="any"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
              />
            </label>
            <label className="mc-field">
              <span className="mc-label">Reservation Price</span>
              <input
                className="mc-input"
                type="number"
                step="any"
                value={reservationPrice}
                onChange={(e) => setReservationPrice(e.target.value)}
              />
            </label>
            <label className="mc-field">
              <span className="mc-label">Counterparty Opening</span>
              <input
                className="mc-input"
                type="number"
                step="any"
                value={counterpartyOpening}
                onChange={(e) => setCounterpartyOpening(e.target.value)}
              />
            </label>
          </div>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={negBusy}>
              <Scale size={14} aria-hidden="true" />
              {negBusy ? 'Evaluating…' : 'Evaluate Negotiation Matrix'}
            </button>
          </div>
        </form>

        {negError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {negError}
          </div>
        )}

        {negResult && (
          <div className="mc-callout" data-tone={negResult.zopaExists ? 'good' : 'warn'}>
            <div className="mc-item-head">
              <strong>
                {negResult.zopaExists ? 'ZOPA EXISTS' : 'NO ZOPA — WALK-AWAY RISK'} ({negResult.role})
              </strong>
              <span className="mc-badge mc-mono" data-tone="accent">
                Counter: {formatMoney(negResult.recommendedCounter)}
              </span>
            </div>
            <span>
              Walk-away threshold: <strong className="mc-mono">{formatMoney(negResult.walkAwayThreshold)}</strong>
            </span>
            <span>
              Concession ladder:{' '}
              <code className="mc-mono">
                {negResult.concessionSteps.map((s) => formatMoney(s)).join(' → ')}
              </code>
            </span>
          </div>
        )}
      </article>

      {/* d) Clipboard & Digital Twin Snapshot */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <ClipboardList size={16} aria-hidden="true" />
            <h3>Smart Clipboard &amp; Digital Twin Snapshot</h3>
          </div>
          <button
            type="button"
            className="mc-btn mc-btn-sm"
            disabled={clipBusy || twinBusy}
            onClick={() => {
              void loadClipboard(clipQuery);
              void loadDigitalTwin();
            }}
          >
            <RefreshCw size={13} aria-hidden="true" className={clipBusy || twinBusy ? 'mc-spin' : undefined} />
            Sync
          </button>
        </header>
        <p className="mc-hint">
          Smart clipboard automatically redacts detected secrets via DLP; Digital Twin enforces explicit user approval
          before persisting any habit fact.
        </p>

        <form className="mc-form" onSubmit={(e) => void addClip(e)}>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">New Clipboard Entry</span>
              <input
                className="mc-input"
                value={clipContent}
                onChange={(e) => setClipContent(e.target.value)}
                required
              />
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Type</span>
              <select
                className="mc-select"
                value={clipType}
                onChange={(e) => setClipType(e.target.value as ClipboardItem['contentType'])}
              >
                <option value="text">text</option>
                <option value="code">code</option>
                <option value="url">url</option>
                <option value="json">json</option>
              </select>
            </label>
          </div>
          <div className="mc-row">
            <label className="mc-check">
              <input
                type="checkbox"
                checked={clipPinned}
                onChange={(e) => setClipPinned(e.target.checked)}
              />
              <span>Pin item (disable TTL expiration)</span>
            </label>
            <button type="submit" className="mc-btn mc-btn-primary mc-btn-sm" disabled={clipBusy}>
              {clipBusy ? 'Saving…' : 'Save Clip'}
            </button>
          </div>
        </form>

        <div className="mc-row">
          <label className="mc-field">
            <span className="mc-label">Filter Clipboard</span>
            <input
              className="mc-input"
              value={clipQuery}
              onChange={(e) => setClipQuery(e.target.value)}
              placeholder="Search saved clips…"
            />
          </label>
          <button
            type="button"
            className="mc-btn mc-btn-sm"
            disabled={clipBusy}
            onClick={() => void loadClipboard(clipQuery)}
          >
            Search
          </button>
        </div>

        {clipError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {clipError}
          </div>
        )}

        {clipItems.length > 0 ? (
          <ul className="mc-list">
            {clipItems.slice(0, 6).map((item) => (
              <li key={item.id} className="mc-item">
                <div className="mc-item-head">
                  <div className="mc-actions">
                    <span className="mc-badge">{item.contentType}</span>
                    {item.pinned && (
                      <span className="mc-badge" data-tone="accent">
                        <Pin size={11} aria-hidden="true" />
                        pinned
                      </span>
                    )}
                    {item.redactedSecretsCount > 0 && (
                      <span className="mc-badge" data-tone="warn">
                        {item.redactedSecretsCount} secret(s) redacted
                      </span>
                    )}
                  </div>
                </div>
                <span className="mc-hint">{item.content}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mc-empty">No clipboard entries stored yet.</div>
        )}

        <hr className="mc-divider" />

        <form className="mc-form" onSubmit={(e) => void saveTwinFact(e)}>
          <div className="mc-row">
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Twin Domain</span>
              <select
                className="mc-select"
                value={twinDomain}
                onChange={(e) => setTwinDomain(e.target.value as TwinDomain)}
              >
                <option value="communication">communication</option>
                <option value="schedule">schedule</option>
                <option value="coding">coding</option>
                <option value="finance">finance</option>
                <option value="general">general</option>
              </select>
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Confidence (0–1)</span>
              <input
                className="mc-input"
                type="number"
                step="0.05"
                min={0}
                max={1}
                value={twinConfidence}
                onChange={(e) => setTwinConfidence(e.target.value)}
              />
            </label>
          </div>
          <label className="mc-field">
            <span className="mc-label">Preference / Habit Statement</span>
            <input
              className="mc-input"
              value={twinStatement}
              onChange={(e) => setTwinStatement(e.target.value)}
              required
            />
          </label>
          <div className="mc-row">
            <label className="mc-check">
              <input
                type="checkbox"
                checked={twinApproved}
                onChange={(e) => setTwinApproved(e.target.checked)}
              />
              <span>Explicitly approved by user</span>
            </label>
            <button type="submit" className="mc-btn mc-btn-primary mc-btn-sm" disabled={twinBusy}>
              <UserCheck size={13} aria-hidden="true" />
              {twinBusy ? 'Saving…' : 'Upsert Twin Fact'}
            </button>
          </div>
        </form>

        {twinError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {twinError}
          </div>
        )}

        {twinFacts.length > 0 ? (
          <ul className="mc-list">
            {twinFacts.map((fact) => (
              <li key={fact.id} className="mc-item">
                <div className="mc-item-head">
                  <span className="mc-badge" data-tone="accent">
                    {fact.domain}
                  </span>
                  <span className="mc-badge" data-tone="good">
                    {Math.round(fact.confidence * 100)}% conf · approved
                  </span>
                </div>
                <span className="mc-hint">{fact.statement}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mc-empty">No approved Digital Twin facts stored yet.</div>
        )}
      </article>
    </div>
  );
}
