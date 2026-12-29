import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calculator,
  CheckCircle2,
  FileCheck2,
  Link2,
  Palette,
  Scale,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

interface SaasEconomicsReport {
  mrr: number;
  arr: number;
  ltv: number;
  ltvToCacRatio: number;
  paybackMonths: number | null;
  healthBand: 'healthy' | 'watch' | 'unsustainable';
}

interface EcommerceMarginReport {
  netProfitPerUnit: number;
  netMarginPct: number;
  breakEvenRoas: number | null;
}

interface DescriptiveStatsReport {
  count: number;
  mean: number;
  median: number;
  min: number;
  max: number;
  stdDevSample: number;
  p95: number;
}

interface PearsonCorrelationReport {
  r: number;
  slope: number;
  intercept: number;
}

interface ContrastReport {
  ratio: number;
  aaNormal: boolean;
  aaLarge: boolean;
  aaaNormal: boolean;
}

interface CreativeSafetyReport {
  allowed: boolean;
  flags: string[];
  reason: string;
}

interface GlossaryReport {
  compliant: boolean;
  missingTerms: Array<{ source: string; expectedTarget: string }>;
}

interface ContractClauseReport {
  jurisdiction: string;
  flags: Array<{ clause: string; risk: 'medium' | 'high'; note: string }>;
  disclaimer: string;
}

type CustodyAction = 'collected' | 'transferred' | 'inspected' | 'archived';

interface CustodyEvent {
  seq: number;
  evidenceId: string;
  actor: string;
  action: CustodyAction;
  artifactSha256: string;
  prevChainHash: string;
  chainHash: string;
  at: string;
}

interface CustodyResponse {
  event: CustodyEvent;
  chain: { valid: boolean; count: number; brokenAtSeq?: number };
}

function parseNumberSeries(raw: string): { values: number[]; error?: string } {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) {
    return { values: [], error: 'Enter at least one numeric value.' };
  }
  const values: number[] = [];
  for (const token of tokens) {
    const num = Number(token);
    if (!Number.isFinite(num)) {
      return { values: [], error: `Invalid numeric value: "${token}".` };
    }
    values.push(num);
  }
  return { values };
}

function parseGlossaryLines(raw: string): Record<string, string> {
  const glossary: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const sepIndex = trimmed.indexOf('=');
    const colonIndex = trimmed.indexOf(':');
    const idx = sepIndex >= 0 ? sepIndex : colonIndex;
    if (idx <= 0) continue;
    const source = trimmed.slice(0, idx).trim();
    const target = trimmed.slice(idx + 1).trim();
    if (source && target) {
      glossary[source] = target;
    }
  }
  return glossary;
}

function normalizeHexColor(hex: string): string {
  const clean = hex.trim().replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(clean) ? `#${clean}` : '#000000';
}

function formatCurrency(value: number): string {
  return `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function BusinessStatsSuitePanel() {
  // 1. Business Calculators (SaaS & E-Commerce)
  const [bizMode, setBizMode] = useState<'saas' | 'ecom'>('saas');
  const [monthlyArpu, setMonthlyArpu] = useState('99');
  const [grossMarginPct, setGrossMarginPct] = useState('80');
  const [monthlyChurnPct, setMonthlyChurnPct] = useState('3');
  const [cac, setCac] = useState('450');
  const [activeCustomers, setActiveCustomers] = useState('120');
  const [saasReport, setSaasReport] = useState<SaasEconomicsReport | null>(null);
  const [saasBusy, setSaasBusy] = useState(false);

  const [retailPrice, setRetailPrice] = useState('65');
  const [unitCost, setUnitCost] = useState('18');
  const [shippingCost, setShippingCost] = useState('7');
  const [platformFeePct, setPlatformFeePct] = useState('12');
  const [adSpendPerUnit, setAdSpendPerUnit] = useState('10');
  const [ecomReport, setEcomReport] = useState<EcommerceMarginReport | null>(null);
  const [ecomBusy, setEcomBusy] = useState(false);
  const [bizError, setBizError] = useState('');

  // 2. Descriptive Statistics & Pearson Correlation
  const [descSeries, setDescSeries] = useState('12, 18, 22, 25, 29, 31, 40, 44');
  const [descReport, setDescReport] = useState<DescriptiveStatsReport | null>(null);
  const [descBusy, setDescBusy] = useState(false);

  const [corrX, setCorrX] = useState('10, 20, 30, 40, 50');
  const [corrY, setCorrY] = useState('14, 24, 33, 45, 52');
  const [corrReport, setCorrReport] = useState<PearsonCorrelationReport | null>(null);
  const [corrBusy, setCorrBusy] = useState(false);
  const [statsError, setStatsError] = useState('');

  // 3. Creative WCAG Contrast, Safety & Brand Glossary
  const [creativeMode, setCreativeMode] = useState<'contrast' | 'safety' | 'glossary'>('contrast');
  const [fgHex, setFgHex] = useState('#F8FAFC');
  const [bgHex, setBgHex] = useState('#0F172A');
  const [contrastReport, setContrastReport] = useState<ContrastReport | null>(null);
  const [contrastBusy, setContrastBusy] = useState(false);

  const [safetyPrompt, setSafetyPrompt] = useState(
    'Minimalist editorial product hero illustration of a modular solar weather station at sunrise.',
  );
  const [safetyReport, setSafetyReport] = useState<CreativeSafetyReport | null>(null);
  const [safetyBusy, setSafetyBusy] = useState(false);

  const [translatedText, setTranslatedText] = useState(
    'Notre espace de travail privé protège votre confidentialité sur chaque appareil.',
  );
  const [glossaryInput, setGlossaryInput] = useState('workspace=espace de travail\nprivacy=confidentialité');
  const [glossaryReport, setGlossaryReport] = useState<GlossaryReport | null>(null);
  const [glossaryBusy, setGlossaryBusy] = useState(false);
  const [creativeError, setCreativeError] = useState('');

  // 4. Legal Clause Risk Analyzer & Chain-of-Custody Hasher
  const [legalMode, setLegalMode] = useState<'clauses' | 'custody'>('clauses');
  const [jurisdiction, setJurisdiction] = useState('AU');
  const [contractText, setContractText] = useState(
    'This Agreement shall automatically renew for successive 12-month periods unless terminated 60 days prior. Supplier accepts unlimited liability for indirect damages.',
  );
  const [clauseReport, setClauseReport] = useState<ContractClauseReport | null>(null);
  const [clauseBusy, setClauseBusy] = useState(false);

  const [evidenceId, setEvidenceId] = useState('EVD-2026-001');
  const [custodyActor, setCustodyActor] = useState('compliance-reviewer');
  const [custodyAction, setCustodyAction] = useState<CustodyAction>('collected');
  const [artifactNote, setArtifactNote] = useState('Signed contract export bundle v1');
  const [artifactSha256, setArtifactSha256] = useState(
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  );
  const [custodyEvents, setCustodyEvents] = useState<CustodyEvent[]>([]);
  const [custodyChain, setCustodyChain] = useState<CustodyResponse['chain'] | null>(null);
  const [custodyBusy, setCustodyBusy] = useState(false);
  const [legalError, setLegalError] = useState('');

  const runSaasCalc = async (e: FormEvent) => {
    e.preventDefault();
    setSaasBusy(true);
    setBizError('');
    try {
      const res = await fetch('/api/business/saas-economics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monthlyArpu: Number(monthlyArpu),
          grossMarginPct: Number(grossMarginPct),
          monthlyChurnPct: Number(monthlyChurnPct),
          cac: Number(cac),
          activeCustomers: Math.round(Number(activeCustomers)),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setSaasReport(data as SaasEconomicsReport);
    } catch (err) {
      setBizError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaasBusy(false);
    }
  };

  const runEcomCalc = async (e: FormEvent) => {
    e.preventDefault();
    setEcomBusy(true);
    setBizError('');
    try {
      const res = await fetch('/api/business/ecommerce-margin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          retailPrice: Number(retailPrice),
          unitCost: Number(unitCost),
          shippingCost: Number(shippingCost),
          platformFeePct: Number(platformFeePct),
          adSpendPerUnit: adSpendPerUnit.trim() === '' ? undefined : Number(adSpendPerUnit),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setEcomReport(data as EcommerceMarginReport);
    } catch (err) {
      setBizError(err instanceof Error ? err.message : String(err));
    } finally {
      setEcomBusy(false);
    }
  };

  const runDescribeStats = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseNumberSeries(descSeries);
    if (parsed.error) {
      setStatsError(parsed.error);
      return;
    }
    setDescBusy(true);
    setStatsError('');
    try {
      const res = await fetch('/api/stats/describe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: parsed.values }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setDescReport(data as DescriptiveStatsReport);
    } catch (err) {
      setStatsError(err instanceof Error ? err.message : String(err));
    } finally {
      setDescBusy(false);
    }
  };

  const runCorrelation = async (e: FormEvent) => {
    e.preventDefault();
    const parsedX = parseNumberSeries(corrX);
    const parsedY = parseNumberSeries(corrY);
    if (parsedX.error) {
      setStatsError(`Series X: ${parsedX.error}`);
      return;
    }
    if (parsedY.error) {
      setStatsError(`Series Y: ${parsedY.error}`);
      return;
    }
    if (parsedX.values.length < 2 || parsedY.values.length < 2) {
      setStatsError('Enter at least 2 numeric values in both X and Y series.');
      return;
    }
    if (parsedX.values.length !== parsedY.values.length) {
      setStatsError(
        `Series length mismatch: X has ${parsedX.values.length} values, Y has ${parsedY.values.length} values.`,
      );
      return;
    }
    setCorrBusy(true);
    setStatsError('');
    try {
      const res = await fetch('/api/stats/correlation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ xs: parsedX.values, ys: parsedY.values }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setCorrReport(data as PearsonCorrelationReport);
    } catch (err) {
      setStatsError(err instanceof Error ? err.message : String(err));
    } finally {
      setCorrBusy(false);
    }
  };

  const runContrastCheck = async (e: FormEvent) => {
    e.preventDefault();
    setContrastBusy(true);
    setCreativeError('');
    try {
      const res = await fetch('/api/creative/contrast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ foregroundHex: fgHex.trim(), backgroundHex: bgHex.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setContrastReport(data as ContrastReport);
    } catch (err) {
      setCreativeError(err instanceof Error ? err.message : String(err));
    } finally {
      setContrastBusy(false);
    }
  };

  const runSafetyCheck = async (e: FormEvent) => {
    e.preventDefault();
    setSafetyBusy(true);
    setCreativeError('');
    try {
      const res = await fetch('/api/creative/safety-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: safetyPrompt.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setSafetyReport(data as CreativeSafetyReport);
    } catch (err) {
      setCreativeError(err instanceof Error ? err.message : String(err));
    } finally {
      setSafetyBusy(false);
    }
  };

  const runGlossaryCheck = async (e: FormEvent) => {
    e.preventDefault();
    const glossary = parseGlossaryLines(glossaryInput);
    if (Object.keys(glossary).length === 0) {
      setCreativeError('Add at least one glossary mapping in the format "source=expected target".');
      return;
    }
    setGlossaryBusy(true);
    setCreativeError('');
    try {
      const res = await fetch('/api/creative/glossary-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ translatedText: translatedText.trim(), glossary }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setGlossaryReport(data as GlossaryReport);
    } catch (err) {
      setCreativeError(err instanceof Error ? err.message : String(err));
    } finally {
      setGlossaryBusy(false);
    }
  };

  const runClauseAnalysis = async (e: FormEvent) => {
    e.preventDefault();
    if (!contractText.trim()) {
      setLegalError('Paste contract text to analyze.');
      return;
    }
    setClauseBusy(true);
    setLegalError('');
    try {
      const res = await fetch('/api/legal/clauses/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: contractText.trim(), jurisdiction }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setClauseReport(data as ContractClauseReport);
    } catch (err) {
      setLegalError(err instanceof Error ? err.message : String(err));
    } finally {
      setClauseBusy(false);
    }
  };

  const computeArtifactHash = async () => {
    if (!artifactNote.trim()) {
      setLegalError('Enter artifact text to hash into SHA-256.');
      return;
    }
    if (!globalThis.crypto?.subtle) {
      setLegalError('Web Crypto SHA-256 is unavailable in this browser context; paste a 64-char hex digest manually.');
      return;
    }
    setLegalError('');
    const bytes = new TextEncoder().encode(artifactNote);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    setArtifactSha256(hex);
  };

  const recordCustodyEvent = async (e: FormEvent) => {
    e.preventDefault();
    setCustodyBusy(true);
    setLegalError('');
    try {
      const res = await fetch('/api/legal/custody', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          evidenceId: evidenceId.trim(),
          actor: custodyActor.trim(),
          action: custodyAction,
          artifactSha256: artifactSha256.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const payload = data as CustodyResponse;
      setCustodyEvents((prev) => [payload.event, ...prev]);
      setCustodyChain(payload.chain);
    } catch (err) {
      setLegalError(err instanceof Error ? err.message : String(err));
    } finally {
      setCustodyBusy(false);
    }
  };

  const saasTone =
    saasReport?.healthBand === 'healthy' ? 'good' : saasReport?.healthBand === 'watch' ? 'warn' : 'bad';

  return (
    <div className="mc-grid-2">
      {/* Card A: SaaS Unit Economics & E-Commerce Margin Calculator */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Calculator size={16} aria-hidden="true" />
            <h3>SaaS Economics &amp; E-Commerce Margin</h3>
          </div>
          <div className="mc-actions">
            <button
              type="button"
              className={`mc-btn mc-btn-sm ${bizMode === 'saas' ? 'mc-btn-primary' : ''}`}
              onClick={() => {
                setBizMode('saas');
                setBizError('');
              }}
            >
              SaaS Unit Economics
            </button>
            <button
              type="button"
              className={`mc-btn mc-btn-sm ${bizMode === 'ecom' ? 'mc-btn-primary' : ''}`}
              onClick={() => {
                setBizMode('ecom');
                setBizError('');
              }}
            >
              E-Commerce Margin
            </button>
          </div>
        </header>

        {bizMode === 'saas' ? (
          <form className="mc-form" onSubmit={(e) => void runSaasCalc(e)}>
            <div className="mc-row">
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Monthly ARPU ($)</span>
                <input
                  className="mc-input"
                  type="number"
                  min="0.01"
                  step="any"
                  value={monthlyArpu}
                  onChange={(e) => setMonthlyArpu(e.target.value)}
                />
              </label>
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Gross Margin (%)</span>
                <input
                  className="mc-input"
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={grossMarginPct}
                  onChange={(e) => setGrossMarginPct(e.target.value)}
                />
              </label>
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Monthly Churn (%)</span>
                <input
                  className="mc-input"
                  type="number"
                  min="0.01"
                  max="100"
                  step="any"
                  value={monthlyChurnPct}
                  onChange={(e) => setMonthlyChurnPct(e.target.value)}
                />
              </label>
            </div>
            <div className="mc-row">
              <label className="mc-field mc-field-sm">
                <span className="mc-label">CAC ($)</span>
                <input
                  className="mc-input"
                  type="number"
                  min="0.01"
                  step="any"
                  value={cac}
                  onChange={(e) => setCac(e.target.value)}
                />
              </label>
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Active Customers</span>
                <input
                  className="mc-input"
                  type="number"
                  min="0"
                  step="1"
                  value={activeCustomers}
                  onChange={(e) => setActiveCustomers(e.target.value)}
                />
              </label>
            </div>
            <div className="mc-actions">
              <button type="submit" className="mc-btn mc-btn-primary" disabled={saasBusy}>
                {saasBusy ? 'Calculating…' : 'Compute SaaS Economics'}
              </button>
            </div>
          </form>
        ) : (
          <form className="mc-form" onSubmit={(e) => void runEcomCalc(e)}>
            <div className="mc-row">
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Retail Price ($)</span>
                <input
                  className="mc-input"
                  type="number"
                  min="0.01"
                  step="any"
                  value={retailPrice}
                  onChange={(e) => setRetailPrice(e.target.value)}
                />
              </label>
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Unit Cost ($)</span>
                <input
                  className="mc-input"
                  type="number"
                  min="0"
                  step="any"
                  value={unitCost}
                  onChange={(e) => setUnitCost(e.target.value)}
                />
              </label>
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Shipping ($)</span>
                <input
                  className="mc-input"
                  type="number"
                  min="0"
                  step="any"
                  value={shippingCost}
                  onChange={(e) => setShippingCost(e.target.value)}
                />
              </label>
            </div>
            <div className="mc-row">
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Platform Fee (%)</span>
                <input
                  className="mc-input"
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={platformFeePct}
                  onChange={(e) => setPlatformFeePct(e.target.value)}
                />
              </label>
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Ad Spend / Unit ($)</span>
                <input
                  className="mc-input"
                  type="number"
                  min="0"
                  step="any"
                  value={adSpendPerUnit}
                  onChange={(e) => setAdSpendPerUnit(e.target.value)}
                />
              </label>
            </div>
            <div className="mc-actions">
              <button type="submit" className="mc-btn mc-btn-primary" disabled={ecomBusy}>
                {ecomBusy ? 'Calculating…' : 'Compute E-Commerce Margin'}
              </button>
            </div>
          </form>
        )}

        {bizError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {bizError}
          </div>
        )}

        {bizMode === 'saas' && saasReport && (
          <div className="mc-form">
            <div className="mc-actions">
              <span className="mc-badge" data-tone={saasTone}>
                Health Band: {saasReport.healthBand.toUpperCase()}
              </span>
            </div>
            <div className="mc-grid-stats">
              <div className="mc-stat">
                <span className="mc-stat-label">MRR</span>
                <span className="mc-stat-value">{formatCurrency(saasReport.mrr)}</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">ARR</span>
                <span className="mc-stat-value">{formatCurrency(saasReport.arr)}</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">LTV</span>
                <span className="mc-stat-value">{formatCurrency(saasReport.ltv)}</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">LTV : CAC</span>
                <span className="mc-stat-value">{saasReport.ltvToCacRatio}x</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">CAC Payback</span>
                <span className="mc-stat-value">
                  {saasReport.paybackMonths === null ? '∞' : `${saasReport.paybackMonths} mo`}
                </span>
              </div>
            </div>
          </div>
        )}

        {bizMode === 'ecom' && ecomReport && (
          <div className="mc-grid-stats">
            <div className="mc-stat">
              <span className="mc-stat-label">Net Profit / Unit</span>
              <span className="mc-stat-value">{formatCurrency(ecomReport.netProfitPerUnit)}</span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">Net Margin</span>
              <span className="mc-stat-value">{ecomReport.netMarginPct}%</span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">Break-Even ROAS</span>
              <span className="mc-stat-value">
                {ecomReport.breakEvenRoas === null ? 'N/A (unprofitable)' : `${ecomReport.breakEvenRoas}x`}
              </span>
            </div>
          </div>
        )}
      </article>

      {/* Card B: Descriptive Statistics & Pearson Correlation */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <BarChart3 size={16} aria-hidden="true" />
            <h3>Descriptive Statistics &amp; Pearson Correlation</h3>
          </div>
        </header>

        <form className="mc-form" onSubmit={(e) => void runDescribeStats(e)}>
          <label className="mc-field">
            <span className="mc-label">Numeric Series (comma-separated)</span>
            <input
              className="mc-input mc-mono"
              value={descSeries}
              onChange={(e) => setDescSeries(e.target.value)}
              placeholder="12, 18, 22, 25, 29, 31"
            />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={descBusy}>
              {descBusy ? 'Computing…' : 'Describe Series'}
            </button>
          </div>
        </form>

        {descReport && (
          <div className="mc-grid-stats">
            <div className="mc-stat">
              <span className="mc-stat-label">Count</span>
              <span className="mc-stat-value">{descReport.count}</span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">Mean</span>
              <span className="mc-stat-value">{descReport.mean}</span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">Median</span>
              <span className="mc-stat-value">{descReport.median}</span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">Sample Std Dev</span>
              <span className="mc-stat-value">{descReport.stdDevSample}</span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">Min / Max</span>
              <span className="mc-stat-value">
                {descReport.min} / {descReport.max}
              </span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">P95</span>
              <span className="mc-stat-value">{descReport.p95}</span>
            </div>
          </div>
        )}

        <hr className="mc-divider" />

        <form className="mc-form" onSubmit={(e) => void runCorrelation(e)}>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Series X (comma-separated)</span>
              <input
                className="mc-input mc-mono"
                value={corrX}
                onChange={(e) => setCorrX(e.target.value)}
                placeholder="10, 20, 30, 40, 50"
              />
            </label>
            <label className="mc-field">
              <span className="mc-label">Series Y (comma-separated)</span>
              <input
                className="mc-input mc-mono"
                value={corrY}
                onChange={(e) => setCorrY(e.target.value)}
                placeholder="14, 24, 33, 45, 52"
              />
            </label>
          </div>
          <div className="mc-actions">
            <button type="submit" className="mc-btn" disabled={corrBusy}>
              {corrBusy ? 'Computing…' : 'Compute Pearson Correlation'}
            </button>
          </div>
        </form>

        {statsError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {statsError}
          </div>
        )}

        {corrReport && (
          <div className="mc-grid-stats">
            <div className="mc-stat">
              <span className="mc-stat-label">Pearson r</span>
              <span className="mc-stat-value">{corrReport.r}</span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">Slope</span>
              <span className="mc-stat-value">{corrReport.slope}</span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">Intercept</span>
              <span className="mc-stat-value">{corrReport.intercept}</span>
            </div>
          </div>
        )}
      </article>

      {/* Card C: Creative WCAG Contrast, Safety & Brand Glossary Check */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Palette size={16} aria-hidden="true" />
            <h3>Creative Contrast, Safety &amp; Brand Glossary</h3>
          </div>
          <div className="mc-actions">
            <button
              type="button"
              className={`mc-btn mc-btn-sm ${creativeMode === 'contrast' ? 'mc-btn-primary' : ''}`}
              onClick={() => {
                setCreativeMode('contrast');
                setCreativeError('');
              }}
            >
              WCAG Contrast
            </button>
            <button
              type="button"
              className={`mc-btn mc-btn-sm ${creativeMode === 'safety' ? 'mc-btn-primary' : ''}`}
              onClick={() => {
                setCreativeMode('safety');
                setCreativeError('');
              }}
            >
              Safety Check
            </button>
            <button
              type="button"
              className={`mc-btn mc-btn-sm ${creativeMode === 'glossary' ? 'mc-btn-primary' : ''}`}
              onClick={() => {
                setCreativeMode('glossary');
                setCreativeError('');
              }}
            >
              Glossary Check
            </button>
          </div>
        </header>

        {creativeMode === 'contrast' && (
          <form className="mc-form" onSubmit={(e) => void runContrastCheck(e)}>
            <div className="mc-row">
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Foreground Hex</span>
                <div className="mc-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                  <input
                    type="color"
                    aria-label="Foreground color picker"
                    value={normalizeHexColor(fgHex)}
                    onChange={(e) => setFgHex(e.target.value.toUpperCase())}
                    style={{ width: 36, height: 34, padding: 2, borderRadius: 6, border: '1px solid var(--line-strong)', background: 'transparent' }}
                  />
                  <input
                    className="mc-input mc-mono"
                    value={fgHex}
                    onChange={(e) => setFgHex(e.target.value)}
                    placeholder="#F8FAFC"
                  />
                </div>
              </label>
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Background Hex</span>
                <div className="mc-row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                  <input
                    type="color"
                    aria-label="Background color picker"
                    value={normalizeHexColor(bgHex)}
                    onChange={(e) => setBgHex(e.target.value.toUpperCase())}
                    style={{ width: 36, height: 34, padding: 2, borderRadius: 6, border: '1px solid var(--line-strong)', background: 'transparent' }}
                  />
                  <input
                    className="mc-input mc-mono"
                    value={bgHex}
                    onChange={(e) => setBgHex(e.target.value)}
                    placeholder="#0F172A"
                  />
                </div>
              </label>
            </div>

            <div
              className="mc-callout"
              style={{
                background: normalizeHexColor(bgHex),
                color: normalizeHexColor(fgHex),
              }}
            >
              <strong>Live Contrast Preview</strong>
              <span>The quick brown fox jumps over the lazy dog — 1234567890.</span>
            </div>

            <div className="mc-actions">
              <button type="submit" className="mc-btn mc-btn-primary" disabled={contrastBusy}>
                {contrastBusy ? 'Checking…' : 'Check WCAG Contrast'}
              </button>
            </div>
          </form>
        )}

        {creativeMode === 'safety' && (
          <form className="mc-form" onSubmit={(e) => void runSafetyCheck(e)}>
            <label className="mc-field">
              <span className="mc-label">Creative Brief / Generation Prompt</span>
              <textarea
                className="mc-textarea"
                value={safetyPrompt}
                onChange={(e) => setSafetyPrompt(e.target.value)}
                placeholder="Describe the artwork, campaign, or media brief..."
              />
            </label>
            <div className="mc-actions">
              <button type="submit" className="mc-btn mc-btn-primary" disabled={safetyBusy}>
                <ShieldCheck size={14} aria-hidden="true" />
                {safetyBusy ? 'Checking…' : 'Run Creative Safety Check'}
              </button>
            </div>
          </form>
        )}

        {creativeMode === 'glossary' && (
          <form className="mc-form" onSubmit={(e) => void runGlossaryCheck(e)}>
            <label className="mc-field">
              <span className="mc-label">Translated Copy</span>
              <textarea
                className="mc-textarea"
                value={translatedText}
                onChange={(e) => setTranslatedText(e.target.value)}
              />
            </label>
            <label className="mc-field">
              <span className="mc-label">Brand Glossary (one source=target pair per line)</span>
              <textarea
                className="mc-textarea"
                value={glossaryInput}
                onChange={(e) => setGlossaryInput(e.target.value)}
                placeholder="workspace=espace de travail"
              />
            </label>
            <div className="mc-actions">
              <button type="submit" className="mc-btn mc-btn-primary" disabled={glossaryBusy}>
                <FileCheck2 size={14} aria-hidden="true" />
                {glossaryBusy ? 'Verifying…' : 'Check Glossary Compliance'}
              </button>
            </div>
          </form>
        )}

        {creativeError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {creativeError}
          </div>
        )}

        {creativeMode === 'contrast' && contrastReport && (
          <div className="mc-form">
            <div className="mc-stat">
              <span className="mc-stat-label">Contrast Ratio</span>
              <span className="mc-stat-value">{contrastReport.ratio}:1</span>
            </div>
            <div className="mc-actions">
              <span className="mc-badge" data-tone={contrastReport.aaNormal ? 'good' : 'bad'}>
                {contrastReport.aaNormal ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                AA Normal (4.5:1)
              </span>
              <span className="mc-badge" data-tone={contrastReport.aaLarge ? 'good' : 'bad'}>
                {contrastReport.aaLarge ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                AA Large (3.0:1)
              </span>
              <span className="mc-badge" data-tone={contrastReport.aaaNormal ? 'good' : 'warn'}>
                {contrastReport.aaaNormal ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                AAA Normal (7.0:1)
              </span>
            </div>
          </div>
        )}

        {creativeMode === 'safety' && safetyReport && (
          <div className="mc-callout" data-tone={safetyReport.allowed ? 'good' : 'bad'}>
            <strong>{safetyReport.allowed ? 'ALLOWED' : 'BLOCKED'}</strong>
            <span>{safetyReport.reason}</span>
            {safetyReport.flags.length > 0 && (
              <div className="mc-actions">
                {safetyReport.flags.map((flag) => (
                  <span key={flag} className="mc-badge" data-tone="bad">
                    {flag}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {creativeMode === 'glossary' && glossaryReport && (
          <div className="mc-callout" data-tone={glossaryReport.compliant ? 'good' : 'warn'}>
            <strong>
              {glossaryReport.compliant
                ? 'Glossary Compliant'
                : `${glossaryReport.missingTerms.length} Missing Glossary Term${glossaryReport.missingTerms.length === 1 ? '' : 's'}`}
            </strong>
            {glossaryReport.compliant ? (
              <span>All required brand glossary targets appear in the translated text.</span>
            ) : (
              <ul className="mc-sublist">
                {glossaryReport.missingTerms.map((m) => (
                  <li key={`${m.source}-${m.expectedTarget}`}>
                    <code className="mc-mono">{m.source}</code> → expected{' '}
                    <strong>{m.expectedTarget}</strong>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </article>

      {/* Card D: Legal Clause Risk Analyzer & Chain-of-Custody Hasher */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Scale size={16} aria-hidden="true" />
            <h3>Legal Clause Analyzer &amp; Chain-of-Custody</h3>
          </div>
          <div className="mc-actions">
            <button
              type="button"
              className={`mc-btn mc-btn-sm ${legalMode === 'clauses' ? 'mc-btn-primary' : ''}`}
              onClick={() => {
                setLegalMode('clauses');
                setLegalError('');
              }}
            >
              Clause Risk
            </button>
            <button
              type="button"
              className={`mc-btn mc-btn-sm ${legalMode === 'custody' ? 'mc-btn-primary' : ''}`}
              onClick={() => {
                setLegalMode('custody');
                setLegalError('');
              }}
            >
              Chain of Custody
            </button>
          </div>
        </header>

        <div className="mc-callout" data-tone="warn" role="note">
          <strong>Informational Only — Not Legal Advice</strong>
          <span>
            Automated clause risk flags and custody hashes are informational tools only and do not constitute legal
            advice. Consult a qualified legal practitioner in your jurisdiction.
          </span>
        </div>

        {legalMode === 'clauses' ? (
          <form className="mc-form" onSubmit={(e) => void runClauseAnalysis(e)}>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Jurisdiction</span>
              <select
                className="mc-select"
                value={jurisdiction}
                onChange={(e) => setJurisdiction(e.target.value)}
              >
                {['AU', 'US', 'UK', 'EU', 'NZ', 'SG'].map((j) => (
                  <option key={j} value={j}>
                    {j}
                  </option>
                ))}
              </select>
            </label>
            <label className="mc-field">
              <span className="mc-label">Contract / Clause Excerpt</span>
              <textarea
                className="mc-textarea"
                value={contractText}
                onChange={(e) => setContractText(e.target.value)}
                placeholder="Paste contract text to scan for common risk patterns..."
              />
            </label>
            <div className="mc-actions">
              <button type="submit" className="mc-btn mc-btn-primary" disabled={clauseBusy}>
                {clauseBusy ? 'Analyzing…' : 'Analyze Clauses'}
              </button>
            </div>
          </form>
        ) : (
          <form className="mc-form" onSubmit={(e) => void recordCustodyEvent(e)}>
            <div className="mc-row">
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Evidence ID</span>
                <input
                  className="mc-input mc-mono"
                  value={evidenceId}
                  onChange={(e) => setEvidenceId(e.target.value)}
                />
              </label>
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Actor</span>
                <input
                  className="mc-input"
                  value={custodyActor}
                  onChange={(e) => setCustodyActor(e.target.value)}
                />
              </label>
              <label className="mc-field mc-field-sm">
                <span className="mc-label">Action</span>
                <select
                  className="mc-select"
                  value={custodyAction}
                  onChange={(e) => setCustodyAction(e.target.value as CustodyAction)}
                >
                  {(['collected', 'transferred', 'inspected', 'archived'] as const).map((act) => (
                    <option key={act} value={act}>
                      {act}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="mc-row">
              <label className="mc-field">
                <span className="mc-label">Artifact Text (optional local SHA-256 helper)</span>
                <input
                  className="mc-input"
                  value={artifactNote}
                  onChange={(e) => setArtifactNote(e.target.value)}
                  placeholder="Enter text to compute SHA-256 locally"
                />
              </label>
              <button type="button" className="mc-btn" onClick={() => void computeArtifactHash()}>
                Hash SHA-256
              </button>
            </div>

            <label className="mc-field">
              <span className="mc-label">Artifact SHA-256 (64 hex chars)</span>
              <input
                className="mc-input mc-mono"
                value={artifactSha256}
                onChange={(e) => setArtifactSha256(e.target.value)}
              />
            </label>

            <div className="mc-actions">
              <button type="submit" className="mc-btn mc-btn-primary" disabled={custodyBusy}>
                <Link2 size={14} aria-hidden="true" />
                {custodyBusy ? 'Recording…' : 'Append Custody Hash'}
              </button>
            </div>
          </form>
        )}

        {legalError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {legalError}
          </div>
        )}

        {legalMode === 'clauses' && clauseReport && (
          <div className="mc-form">
            {clauseReport.flags.length === 0 ? (
              <div className="mc-callout" data-tone="good">
                <strong>No standard risk patterns flagged ({clauseReport.jurisdiction})</strong>
                <span>{clauseReport.disclaimer}</span>
              </div>
            ) : (
              <>
                <ul className="mc-list">
                  {clauseReport.flags.map((flag) => (
                    <li key={flag.clause} className="mc-item">
                      <div className="mc-item-head">
                        <div className="mc-item-title">
                          <AlertTriangle size={14} aria-hidden="true" />
                          <code className="mc-mono">{flag.clause}</code>
                        </div>
                        <span className="mc-badge" data-tone={flag.risk === 'high' ? 'bad' : 'warn'}>
                          {flag.risk.toUpperCase()} RISK
                        </span>
                      </div>
                      <span className="mc-card-desc">{flag.note}</span>
                    </li>
                  ))}
                </ul>
                <span className="mc-hint">
                  Jurisdiction: {clauseReport.jurisdiction} · {clauseReport.disclaimer}
                </span>
              </>
            )}
          </div>
        )}

        {legalMode === 'custody' && custodyChain && (
          <div className="mc-form">
            <div className="mc-callout" data-tone={custodyChain.valid ? 'good' : 'bad'}>
              <strong>
                {custodyChain.valid ? 'HASH CHAIN VERIFIED' : `CHAIN BROKEN AT SEQ ${custodyChain.brokenAtSeq ?? '?'}`}
              </strong>
              <span>{custodyChain.count} total custody event{custodyChain.count === 1 ? '' : 's'} verified in ledger.</span>
            </div>
            <ul className="mc-list">
              {custodyEvents.slice(0, 5).map((ev) => (
                <li key={`${ev.seq}-${ev.chainHash}`} className="mc-item">
                  <div className="mc-item-head">
                    <div className="mc-item-title">
                      <span className="mc-badge" data-tone="accent">#{ev.seq}</span>
                      <span>{ev.evidenceId}</span>
                      <span className="mc-badge">{ev.action}</span>
                    </div>
                    <span className="mc-hint">{ev.actor}</span>
                  </div>
                  <span className="mc-hint mc-mono">Chain: {ev.chainHash.slice(0, 24)}…</span>
                  <span className="mc-hint mc-mono">Prev: {ev.prevChainHash.slice(0, 24)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </article>
    </div>
  );
}
