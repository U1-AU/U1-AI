import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  FileCheck2,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';

// ---------------------------------------------------------------------------
// API Types matching server/routes/{enterprise,deviceWorkspace,ecosystemResilience}.ts
// ---------------------------------------------------------------------------

type RbacRole = 'owner' | 'admin' | 'editor' | 'auditor' | 'viewer';
type RbacPermission =
  | 'chat:read'
  | 'chat:write'
  | 'settings:write'
  | 'secrets:manage'
  | 'audit:read'
  | 'billing:manage'
  | 'export:data'
  | 'security:contain'
  | 'admin:tenants';

type SovereigntyRegion = 'AU' | 'US' | 'EU' | 'UK' | 'APAC';
type LocalizationRegion = 'AU' | 'US' | 'UK' | 'EU' | 'NZ' | 'CA' | 'JP' | 'SG';
type FormatKind = 'currency' | 'number' | 'percent' | 'date';

interface RbacDecision {
  allowed: boolean;
  reason: string;
}

interface SovereigntyDecision {
  allowed: boolean;
  sourceRegion: SovereigntyRegion;
  destinationRegion: SovereigntyRegion;
  reason: string;
}

interface RegionProfile {
  region: LocalizationRegion;
  locale: string;
  currency: string;
  defaultTimeZone: string;
}

interface FormatRegionalResult {
  region: LocalizationRegion;
  locale: string;
  formatted: string;
}

interface ConsensusCandidateRow {
  id: string;
  model: string;
  answer: string;
  latencyMs: string;
  isLocal: boolean;
}

interface ConsensusResult {
  consensusReached: boolean;
  agreementRatio: number;
  selectedModel: string;
  selectedAnswer: string;
  dissentingModels: string[];
  normalizedGroups: Array<{ canonical: string; models: string[]; count: number }>;
}

interface ProfilerSummary {
  count: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

interface ScopedTokenPayload {
  jti: string;
  subject: string;
  scopes: string[];
  iat: number;
  exp: number;
}

interface IssuedCredentialResult {
  token: string;
  payload: ScopedTokenPayload;
}

interface VerifyCredentialResult {
  valid: boolean;
  reason?: string;
  payload?: ScopedTokenPayload;
}

interface BackupRoundTripResult {
  verified: boolean;
  originalSha256: string;
  restoredSha256: string;
  byteLength: number;
}

interface CrashDiagnosticResult {
  category:
    | 'out_of_memory'
    | 'port_in_use'
    | 'permission_denied'
    | 'network_unreachable'
    | 'unhandled_exception'
    | 'unknown';
  summary: string;
  stackFrames: string[];
  recommendedActions: string[];
}

interface SqliteTableSchema {
  name: string;
  columns: Array<{ name: string; type: string; notNull: boolean; pk: boolean }>;
  rowCount: number;
}

interface SqliteInspectResult {
  dbPath: string;
  readOnly: true;
  tables: SqliteTableSchema[];
}

interface PublicTokenRiskResult {
  symbol: string;
  riskTier: 'low' | 'elevated' | 'high' | 'extreme';
  redFlags: string[];
  simulationOnly: true;
  disclaimer: string;
}

const RBAC_ROLES: RbacRole[] = ['owner', 'admin', 'editor', 'auditor', 'viewer'];
const RBAC_PERMISSIONS: RbacPermission[] = [
  'chat:read',
  'chat:write',
  'settings:write',
  'secrets:manage',
  'audit:read',
  'billing:manage',
  'export:data',
  'security:contain',
  'admin:tenants',
];
const SOVEREIGNTY_REGIONS: SovereigntyRegion[] = ['AU', 'US', 'EU', 'UK', 'APAC'];
const DEFAULT_LOCALIZATION_REGIONS: LocalizationRegion[] = ['AU', 'US', 'UK', 'EU', 'NZ', 'CA', 'JP', 'SG'];

const DEFAULT_BACKUP_JSON = JSON.stringify(
  {
    schemaVersion: '3.0.0',
    tenantId: 'tenant-au',
    capturedAt: '2026-12-29T07:00:00Z',
    checkpoints: [
      { id: 'cp-01', scope: 'policies', records: 14 },
      { id: 'cp-02', scope: 'cortex', records: 42 },
    ],
  },
  null,
  2,
);

const DEFAULT_CRASH_LOG = [
  'Error: listen EADDRINUSE: address already in use 127.0.0.1:4321',
  '    at Server.setupListenHandle [as _listen2] (node:net:1937:16)',
  '    at listenInCluster (node:net:1994:12)',
  '    at Server.listen (node:net:2099:7)',
].join('\n');

async function fetchJsonWithAllowedStatuses<T>(
  url: string,
  init: RequestInit = {},
  allowedStatuses: number[] = [],
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers,
  });
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (!res.ok && !allowedStatuses.includes(res.status)) {
    const errObj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const message =
      errObj && typeof errObj.error === 'string' && errObj.error.trim()
        ? errObj.error
        : `Request failed (HTTP ${res.status})`;
    throw new Error(message);
  }
  return parsed as T;
}

function formatEpochSeconds(sec: number): string {
  return new Date(sec * 1000).toLocaleString();
}

function riskTierTone(tier: PublicTokenRiskResult['riskTier']): 'good' | 'warn' | 'bad' {
  if (tier === 'low') return 'good';
  if (tier === 'elevated') return 'warn';
  return 'bad';
}

export function EnterpriseEcosystemSuitePanel() {
  // -------------------------------------------------------------------------
  // Card A: Enterprise RBAC, Data Sovereignty & Locale Formatter
  // -------------------------------------------------------------------------
  const [principalId, setPrincipalId] = useState('ops-user-1');
  const [actorTenantId, setActorTenantId] = useState('tenant-au');
  const [resourceTenantId, setResourceTenantId] = useState('tenant-au');
  const [rbacRole, setRbacRole] = useState<RbacRole>('admin');
  const [rbacPermission, setRbacPermission] = useState<RbacPermission>('security:contain');
  const [explicitDeny, setExplicitDeny] = useState<RbacPermission | ''>('');
  const [rbacResult, setRbacResult] = useState<RbacDecision | null>(null);
  const [rbacBusy, setRbacBusy] = useState(false);
  const [rbacError, setRbacError] = useState('');

  const [sourceRegion, setSourceRegion] = useState<SovereigntyRegion>('AU');
  const [destRegion, setDestRegion] = useState<SovereigntyRegion>('EU');
  const [allowCrossRegion, setAllowCrossRegion] = useState(false);
  const [sovereigntyResult, setSovereigntyResult] = useState<SovereigntyDecision | null>(null);
  const [sovereigntyBusy, setSovereigntyBusy] = useState(false);
  const [sovereigntyError, setSovereigntyError] = useState('');

  const [regions, setRegions] = useState<RegionProfile[]>([]);
  const [regionsBusy, setRegionsBusy] = useState(false);
  const [regionsError, setRegionsError] = useState('');

  const [formatKind, setFormatKind] = useState<FormatKind>('currency');
  const [formatRegion, setFormatRegion] = useState<LocalizationRegion>('AU');
  const [formatValue, setFormatValue] = useState('12450.75');
  const [formatTimeZone, setFormatTimeZone] = useState('');
  const [formatResult, setFormatResult] = useState<FormatRegionalResult | null>(null);
  const [formatBusy, setFormatBusy] = useState(false);
  const [formatError, setFormatError] = useState('');

  // -------------------------------------------------------------------------
  // Card B: Multi-Model Consensus & Performance Span Profiler
  // -------------------------------------------------------------------------
  const [candidates, setCandidates] = useState<ConsensusCandidateRow[]>([
    {
      id: 'cand-1',
      model: 'ollama/qwen2.5-coder:14b',
      answer: 'Enable strict loopback binding and rotate the HMAC secret.',
      latencyMs: '185',
      isLocal: true,
    },
    {
      id: 'cand-2',
      model: 'claude-sonnet-4',
      answer: 'Enable strict loopback binding and rotate the HMAC secret!',
      latencyMs: '610',
      isLocal: false,
    },
    {
      id: 'cand-3',
      model: 'gpt-4.1',
      answer: 'Expose port 4321 publicly without authentication.',
      latencyMs: '540',
      isLocal: false,
    },
  ]);
  const [consensusResult, setConsensusResult] = useState<ConsensusResult | null>(null);
  const [consensusBusy, setConsensusBusy] = useState(false);
  const [consensusError, setConsensusError] = useState('');

  const [profilerFilter, setProfilerFilter] = useState('');
  const [profilerSummary, setProfilerSummary] = useState<ProfilerSummary | null>(null);
  const [profilerBusy, setProfilerBusy] = useState(false);
  const [profilerError, setProfilerError] = useState('');

  // -------------------------------------------------------------------------
  // Card C: Scoped HMAC Ephemeral Credentials & DR Backup Round-Trip Verifier
  // -------------------------------------------------------------------------
  const [credSubject, setCredSubject] = useState('mission-worker-6d');
  const [credScopes, setCredScopes] = useState('workspace:read, audit:read');
  const [credTtl, setCredTtl] = useState('300');
  const [issuedCred, setIssuedCred] = useState<IssuedCredentialResult | null>(null);
  const [issueBusy, setIssueBusy] = useState(false);
  const [issueError, setIssueError] = useState('');
  const [copiedToken, setCopiedToken] = useState(false);

  const [verifyTokenInput, setVerifyTokenInput] = useState('');
  const [verifyScopeInput, setVerifyScopeInput] = useState('audit:read');
  const [verifyResult, setVerifyResult] = useState<VerifyCredentialResult | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState('');

  const [drPayloadText, setDrPayloadText] = useState(DEFAULT_BACKUP_JSON);
  const [drResult, setDrResult] = useState<BackupRoundTripResult | null>(null);
  const [drBusy, setDrBusy] = useState(false);
  const [drError, setDrError] = useState('');

  // -------------------------------------------------------------------------
  // Card D: Crash Diagnostics, Read-Only SQLite Inspector & Token Risk Simulator
  // -------------------------------------------------------------------------
  const [crashLogText, setCrashLogText] = useState(DEFAULT_CRASH_LOG);
  const [crashResult, setCrashResult] = useState<CrashDiagnosticResult | null>(null);
  const [crashBusy, setCrashBusy] = useState(false);
  const [crashError, setCrashError] = useState('');

  const [sqlitePath, setSqlitePath] = useState('data/u1.sqlite');
  const [sqliteResult, setSqliteResult] = useState<SqliteInspectResult | null>(null);
  const [sqliteBusy, setSqliteBusy] = useState(false);
  const [sqliteError, setSqliteError] = useState('');

  const [tokenSymbol, setTokenSymbol] = useState('SIMTKN');
  const [tokenLiquidity, setTokenLiquidity] = useState('18000');
  const [tokenTop10Pct, setTokenTop10Pct] = useState('58');
  const [tokenSellTaxPct, setTokenSellTaxPct] = useState('12');
  const [tokenContractVerified, setTokenContractVerified] = useState(false);
  const [tokenMintRenounced, setTokenMintRenounced] = useState(false);
  const [tokenRiskResult, setTokenRiskResult] = useState<PublicTokenRiskResult | null>(null);
  const [tokenRiskBusy, setTokenRiskBusy] = useState(false);
  const [tokenRiskError, setTokenRiskError] = useState('');

  // -------------------------------------------------------------------------
  // Initial Data Loaders (GET /api/localization/regions & GET /api/ecosystem/profiler/summary)
  // -------------------------------------------------------------------------
  const loadRegions = useCallback(async () => {
    setRegionsBusy(true);
    setRegionsError('');
    try {
      const data = await fetchJsonWithAllowedStatuses<{ regions: RegionProfile[] }>('/api/localization/regions');
      setRegions(Array.isArray(data.regions) ? data.regions : []);
    } catch (err) {
      setRegionsError(err instanceof Error ? err.message : String(err));
    } finally {
      setRegionsBusy(false);
    }
  }, []);

  const loadProfilerSummary = useCallback(async (spanName?: string) => {
    setProfilerBusy(true);
    setProfilerError('');
    try {
      const trimmed = (spanName ?? '').trim();
      const query = trimmed ? `?name=${encodeURIComponent(trimmed)}` : '';
      const data = await fetchJsonWithAllowedStatuses<ProfilerSummary>(`/api/ecosystem/profiler/summary${query}`);
      setProfilerSummary(data);
    } catch (err) {
      setProfilerError(err instanceof Error ? err.message : String(err));
    } finally {
      setProfilerBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadRegions();
    void loadProfilerSummary();
  }, [loadRegions, loadProfilerSummary]);

  // -------------------------------------------------------------------------
  // Handlers: Card A
  // -------------------------------------------------------------------------
  const handleRbacCheck = async (e: FormEvent) => {
    e.preventDefault();
    setRbacBusy(true);
    setRbacError('');
    try {
      const payload: {
        principal: { id: string; tenantId: string; role: RbacRole; explicitDeny?: RbacPermission[] };
        permission: RbacPermission;
        resourceTenantId?: string;
      } = {
        principal: {
          id: principalId.trim(),
          tenantId: actorTenantId.trim(),
          role: rbacRole,
          ...(explicitDeny ? { explicitDeny: [explicitDeny] } : {}),
        },
        permission: rbacPermission,
      };
      if (resourceTenantId.trim()) {
        payload.resourceTenantId = resourceTenantId.trim();
      }
      const data = await fetchJsonWithAllowedStatuses<RbacDecision>(
        '/api/enterprise/rbac/check',
        { method: 'POST', body: JSON.stringify(payload) },
        [403],
      );
      setRbacResult(data);
    } catch (err) {
      setRbacError(err instanceof Error ? err.message : String(err));
    } finally {
      setRbacBusy(false);
    }
  };

  const handleSovereigntyCheck = async (e: FormEvent) => {
    e.preventDefault();
    setSovereigntyBusy(true);
    setSovereigntyError('');
    try {
      const data = await fetchJsonWithAllowedStatuses<SovereigntyDecision>(
        '/api/enterprise/sovereignty/check',
        {
          method: 'POST',
          body: JSON.stringify({
            sourceRegion,
            destinationRegion: destRegion,
            allowCrossRegionTransfer: allowCrossRegion,
          }),
        },
        [403],
      );
      setSovereigntyResult(data);
    } catch (err) {
      setSovereigntyError(err instanceof Error ? err.message : String(err));
    } finally {
      setSovereigntyBusy(false);
    }
  };

  const handleFormatKindChange = (nextKind: FormatKind) => {
    setFormatKind(nextKind);
    if (nextKind === 'date' && !Number.isNaN(Number(formatValue))) {
      setFormatValue('2026-12-29T07:00:00Z');
    } else if (nextKind === 'percent' && (formatKind === 'date' || Number(formatValue) > 10)) {
      setFormatValue('0.8425');
    } else if ((nextKind === 'currency' || nextKind === 'number') && formatKind === 'date') {
      setFormatValue('12450.75');
    }
  };

  const handleFormatValue = async (e: FormEvent) => {
    e.preventDefault();
    setFormatBusy(true);
    setFormatError('');
    try {
      const numericCandidate = Number(formatValue);
      const valueToSend: number | string =
        formatKind === 'date'
          ? formatValue.trim()
          : formatValue.trim() !== '' && Number.isFinite(numericCandidate)
            ? numericCandidate
            : formatValue.trim();

      const body: {
        kind: FormatKind;
        value: number | string;
        region: LocalizationRegion;
        timeZone?: string;
      } = {
        kind: formatKind,
        value: valueToSend,
        region: formatRegion,
      };
      if (formatKind === 'date' && formatTimeZone.trim()) {
        body.timeZone = formatTimeZone.trim();
      }
      const data = await fetchJsonWithAllowedStatuses<FormatRegionalResult>('/api/localization/format', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setFormatResult(data);
    } catch (err) {
      setFormatError(err instanceof Error ? err.message : String(err));
    } finally {
      setFormatBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // Handlers: Card B
  // -------------------------------------------------------------------------
  const addCandidateRow = () => {
    if (candidates.length >= 20) return;
    setCandidates((prev) => [
      ...prev,
      {
        id: `cand-${Date.now()}-${prev.length + 1}`,
        model: `model-${prev.length + 1}`,
        answer: '',
        latencyMs: '250',
        isLocal: false,
      },
    ]);
  };

  const updateCandidateRow = (id: string, patch: Partial<ConsensusCandidateRow>) => {
    setCandidates((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const removeCandidateRow = (id: string) => {
    setCandidates((prev) => (prev.length > 1 ? prev.filter((c) => c.id !== id) : prev));
  };

  const handleRunConsensus = async (e: FormEvent) => {
    e.preventDefault();
    setConsensusBusy(true);
    setConsensusError('');
    try {
      const payload = {
        candidates: candidates.map((c) => {
          const latencyNum = c.latencyMs.trim() !== '' ? Number(c.latencyMs) : undefined;
          return {
            model: c.model.trim(),
            answer: c.answer.trim(),
            ...(latencyNum !== undefined && Number.isFinite(latencyNum) && latencyNum >= 0
              ? { latencyMs: latencyNum }
              : {}),
            isLocal: c.isLocal,
          };
        }),
      };
      const data = await fetchJsonWithAllowedStatuses<ConsensusResult>('/api/ecosystem/consensus', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setConsensusResult(data);
    } catch (err) {
      setConsensusError(err instanceof Error ? err.message : String(err));
    } finally {
      setConsensusBusy(false);
    }
  };

  const handleRefreshProfiler = async (e: FormEvent) => {
    e.preventDefault();
    await loadProfilerSummary(profilerFilter);
  };

  // -------------------------------------------------------------------------
  // Handlers: Card C
  // -------------------------------------------------------------------------
  const handleIssueCredential = async (e: FormEvent) => {
    e.preventDefault();
    setIssueBusy(true);
    setIssueError('');
    setCopiedToken(false);
    try {
      const scopes = credScopes
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const ttlNum = Number(credTtl);
      const data = await fetchJsonWithAllowedStatuses<IssuedCredentialResult>('/api/ecosystem/credentials/issue', {
        method: 'POST',
        body: JSON.stringify({
          subject: credSubject.trim(),
          scopes,
          ...(Number.isFinite(ttlNum) ? { ttlSeconds: Math.floor(ttlNum) } : {}),
        }),
      });
      setIssuedCred(data);
      setVerifyTokenInput(data.token);
      if (data.payload.scopes[0]) {
        setVerifyScopeInput(data.payload.scopes[0]);
      }
    } catch (err) {
      setIssueError(err instanceof Error ? err.message : String(err));
    } finally {
      setIssueBusy(false);
    }
  };

  const handleCopyToken = async () => {
    if (!issuedCred?.token) return;
    try {
      await navigator.clipboard.writeText(issuedCred.token);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      // clipboard unavailable in restricted contexts
    }
  };

  const handleVerifyCredential = async (e: FormEvent) => {
    e.preventDefault();
    setVerifyBusy(true);
    setVerifyError('');
    try {
      const body: { token: string; requiredScope?: string } = {
        token: verifyTokenInput.trim(),
      };
      if (verifyScopeInput.trim()) {
        body.requiredScope = verifyScopeInput.trim();
      }
      const data = await fetchJsonWithAllowedStatuses<VerifyCredentialResult>(
        '/api/ecosystem/credentials/verify',
        { method: 'POST', body: JSON.stringify(body) },
        [401],
      );
      setVerifyResult(data);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : String(err));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleVerifyDrRoundTrip = async (e: FormEvent) => {
    e.preventDefault();
    setDrBusy(true);
    setDrError('');
    try {
      let parsedPayload: unknown;
      try {
        parsedPayload = JSON.parse(drPayloadText);
      } catch (parseErr) {
        throw new Error(`Invalid JSON payload: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`);
      }
      const data = await fetchJsonWithAllowedStatuses<BackupRoundTripResult>('/api/ecosystem/dr/verify-roundtrip', {
        method: 'POST',
        body: JSON.stringify(parsedPayload),
      });
      setDrResult(data);
    } catch (err) {
      setDrError(err instanceof Error ? err.message : String(err));
    } finally {
      setDrBusy(false);
    }
  };

  // -------------------------------------------------------------------------
  // Handlers: Card D
  // -------------------------------------------------------------------------
  const handleParseCrash = async (e: FormEvent) => {
    e.preventDefault();
    setCrashBusy(true);
    setCrashError('');
    try {
      const data = await fetchJsonWithAllowedStatuses<CrashDiagnosticResult>('/api/device/diagnostics/crash', {
        method: 'POST',
        body: JSON.stringify({ logText: crashLogText }),
      });
      setCrashResult(data);
    } catch (err) {
      setCrashError(err instanceof Error ? err.message : String(err));
    } finally {
      setCrashBusy(false);
    }
  };

  const handleInspectSqlite = async (e: FormEvent) => {
    e.preventDefault();
    setSqliteBusy(true);
    setSqliteError('');
    try {
      const data = await fetchJsonWithAllowedStatuses<SqliteInspectResult>('/api/device/sqlite/inspect', {
        method: 'POST',
        body: JSON.stringify({ dbPath: sqlitePath.trim() }),
      });
      setSqliteResult(data);
    } catch (err) {
      setSqliteError(err instanceof Error ? err.message : String(err));
    } finally {
      setSqliteBusy(false);
    }
  };

  const handleSimulateTokenRisk = async (e: FormEvent) => {
    e.preventDefault();
    setTokenRiskBusy(true);
    setTokenRiskError('');
    try {
      const data = await fetchJsonWithAllowedStatuses<PublicTokenRiskResult>('/api/ecosystem/public-token/risk', {
        method: 'POST',
        body: JSON.stringify({
          symbol: tokenSymbol.trim(),
          liquidityUsd: Number(tokenLiquidity),
          top10HolderPct: Number(tokenTop10Pct),
          contractVerified: tokenContractVerified,
          mintAuthorityRenounced: tokenMintRenounced,
          sellTaxPct: Number(tokenSellTaxPct),
        }),
      });
      setTokenRiskResult(data);
    } catch (err) {
      setTokenRiskError(err instanceof Error ? err.message : String(err));
    } finally {
      setTokenRiskBusy(false);
    }
  };

  const activeRegionProfile = regions.find((r) => r.region === formatRegion);
  const regionOptions: LocalizationRegion[] =
    regions.length > 0 ? regions.map((r) => r.region) : DEFAULT_LOCALIZATION_REGIONS;

  return (
    <div className="mc-grid-2">
      {/* ================================================================= */}
      {/* CARD A: Enterprise RBAC, Data Sovereignty & Locale Formatter      */}
      {/* ================================================================= */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div>
            <h3 className="mc-card-title">
              <ShieldCheck size={16} aria-hidden="true" />
              Enterprise RBAC, Data Sovereignty &amp; Locale Formatter
            </h3>
            <p className="mc-card-desc">
              Evaluate live tenant isolation, role permissions, cross-region sovereignty rules, and regional formatting profiles.
            </p>
          </div>
          <span className="mc-badge" data-tone="accent">
            <Globe size={12} aria-hidden="true" />
            {regions.length > 0 ? `${regions.length} regions` : 'Enterprise'}
          </span>
        </header>

        {/* RBAC Evaluation */}
        <form className="mc-form" onSubmit={(e) => void handleRbacCheck(e)}>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Principal ID</span>
              <input
                className="mc-input"
                value={principalId}
                onChange={(e) => setPrincipalId(e.target.value)}
                required
              />
            </label>
            <label className="mc-field">
              <span className="mc-label">Role</span>
              <select
                className="mc-select"
                value={rbacRole}
                onChange={(e) => setRbacRole(e.target.value as RbacRole)}
              >
                {RBAC_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Actor Tenant</span>
              <input
                className="mc-input"
                value={actorTenantId}
                onChange={(e) => setActorTenantId(e.target.value)}
                required
              />
            </label>
            <label className="mc-field">
              <span className="mc-label">Resource Tenant (optional)</span>
              <input
                className="mc-input"
                value={resourceTenantId}
                onChange={(e) => setResourceTenantId(e.target.value)}
                placeholder="Leave blank to skip scope check"
              />
            </label>
          </div>

          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Permission</span>
              <select
                className="mc-select"
                value={rbacPermission}
                onChange={(e) => setRbacPermission(e.target.value as RbacPermission)}
              >
                {RBAC_PERMISSIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <label className="mc-field">
              <span className="mc-label">Explicit Deny Override</span>
              <select
                className="mc-select"
                value={explicitDeny}
                onChange={(e) => setExplicitDeny(e.target.value as RbacPermission | '')}
              >
                <option value="">None</option>
                {RBAC_PERMISSIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={rbacBusy}>
              {rbacBusy ? 'Checking RBAC…' : 'Check RBAC Policy'}
            </button>
          </div>
        </form>

        {rbacError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {rbacError}
          </div>
        )}
        {rbacResult && (
          <div className="mc-callout" data-tone={rbacResult.allowed ? 'good' : 'bad'} aria-live="polite">
            <strong>
              {rbacResult.allowed ? 'RBAC ALLOWED' : 'RBAC DENIED'}
            </strong>
            <span>{rbacResult.reason}</span>
          </div>
        )}

        <hr className="mc-divider" />

        {/* Data Sovereignty Check */}
        <form className="mc-form" onSubmit={(e) => void handleSovereigntyCheck(e)}>
          <div className="mc-row">
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Source Region</span>
              <select
                className="mc-select"
                value={sourceRegion}
                onChange={(e) => setSourceRegion(e.target.value as SovereigntyRegion)}
              >
                {SOVEREIGNTY_REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Destination Region</span>
              <select
                className="mc-select"
                value={destRegion}
                onChange={(e) => setDestRegion(e.target.value as SovereigntyRegion)}
              >
                {SOVEREIGNTY_REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mc-checkbox-row">
            <label className="mc-check">
              <input
                type="checkbox"
                checked={allowCrossRegion}
                onChange={(e) => setAllowCrossRegion(e.target.checked)}
              />
              <span>Explicit cross-region transfer authorization</span>
            </label>
          </div>
          <div className="mc-actions">
            <button type="submit" className="mc-btn" disabled={sovereigntyBusy}>
              {sovereigntyBusy ? 'Evaluating…' : 'Check Data Sovereignty'}
            </button>
          </div>
        </form>

        {sovereigntyError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {sovereigntyError}
          </div>
        )}
        {sovereigntyResult && (
          <div className="mc-callout" data-tone={sovereigntyResult.allowed ? 'good' : 'bad'} aria-live="polite">
            <strong>
              {sovereigntyResult.allowed ? 'TRANSFER PERMITTED' : 'TRANSFER BLOCKED'} ({sovereigntyResult.sourceRegion} →{' '}
              {sovereigntyResult.destinationRegion})
            </strong>
            <span>{sovereigntyResult.reason}</span>
          </div>
        )}

        <hr className="mc-divider" />

        {/* Regional Locale Formatter */}
        <form className="mc-form" onSubmit={(e) => void handleFormatValue(e)}>
          <div className="mc-item-head">
            <span className="mc-label">Regional Locale Formatter</span>
            <button
              type="button"
              className="mc-btn mc-btn-sm"
              disabled={regionsBusy}
              onClick={() => void loadRegions()}
            >
              <RefreshCw size={12} aria-hidden="true" />
              {regionsBusy ? 'Loading…' : 'Reload Regions'}
            </button>
          </div>
          {regionsError && (
            <div className="mc-callout" data-tone="bad" role="alert">
              {regionsError}
            </div>
          )}
          <div className="mc-row">
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Region</span>
              <select
                className="mc-select"
                value={formatRegion}
                onChange={(e) => setFormatRegion(e.target.value as LocalizationRegion)}
              >
                {regionOptions.map((r) => {
                  const prof = regions.find((item) => item.region === r);
                  return (
                    <option key={r} value={r}>
                      {prof ? `${r} (${prof.locale} · ${prof.currency})` : r}
                    </option>
                  );
                })}
              </select>
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Format Kind</span>
              <select
                className="mc-select"
                value={formatKind}
                onChange={(e) => handleFormatKindChange(e.target.value as FormatKind)}
              >
                <option value="currency">currency</option>
                <option value="number">number</option>
                <option value="percent">percent</option>
                <option value="date">date</option>
              </select>
            </label>
          </div>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Value</span>
              <input
                className="mc-input mc-mono"
                value={formatValue}
                onChange={(e) => setFormatValue(e.target.value)}
                required
              />
            </label>
            {formatKind === 'date' && (
              <label className="mc-field">
                <span className="mc-label">Time Zone (optional)</span>
                <input
                  className="mc-input"
                  value={formatTimeZone}
                  onChange={(e) => setFormatTimeZone(e.target.value)}
                  placeholder={activeRegionProfile?.defaultTimeZone ?? 'Australia/Sydney'}
                />
              </label>
            )}
          </div>
          {activeRegionProfile && (
            <p className="mc-hint">
              Active profile: <code className="mc-mono">{activeRegionProfile.locale}</code> · Currency{' '}
              <code className="mc-mono">{activeRegionProfile.currency}</code> · Default TZ{' '}
              <code className="mc-mono">{activeRegionProfile.defaultTimeZone}</code>
            </p>
          )}
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={formatBusy}>
              {formatBusy ? 'Formatting…' : 'Format Value'}
            </button>
          </div>
        </form>

        {formatError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {formatError}
          </div>
        )}
        {formatResult && (
          <div className="mc-callout" data-tone="good" aria-live="polite">
            <strong className="mc-mono">{formatResult.formatted}</strong>
            <span>
              Region {formatResult.region} · Locale <code className="mc-mono">{formatResult.locale}</code>
            </span>
          </div>
        )}
      </article>

      {/* ================================================================= */}
      {/* CARD B: Multi-Model Consensus & Performance Span Profiler         */}
      {/* ================================================================= */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div>
            <h3 className="mc-card-title">
              <Scale size={16} aria-hidden="true" />
              Multi-Model Consensus &amp; Performance Span Profiler
            </h3>
            <p className="mc-card-desc">
              Synthesize majority agreement across local/cloud candidates and inspect live high-resolution span latency percentiles.
            </p>
          </div>
        </header>

        {/* Multi-Model Consensus */}
        <form className="mc-form" onSubmit={(e) => void handleRunConsensus(e)}>
          <div className="mc-item-head">
            <span className="mc-label">Candidate Answers ({candidates.length}/20)</span>
            <button
              type="button"
              className="mc-btn mc-btn-sm"
              disabled={candidates.length >= 20}
              onClick={addCandidateRow}
            >
              <Plus size={12} aria-hidden="true" />
              Add Candidate
            </button>
          </div>

          <ul className="mc-list">
            {candidates.map((cand, index) => (
              <li key={cand.id} className="mc-item">
                <div className="mc-row">
                  <label className="mc-field">
                    <span className="mc-label">Model #{index + 1}</span>
                    <input
                      className="mc-input mc-mono"
                      value={cand.model}
                      onChange={(e) => updateCandidateRow(cand.id, { model: e.target.value })}
                      required
                    />
                  </label>
                  <label className="mc-field mc-field-sm">
                    <span className="mc-label">Latency (ms)</span>
                    <input
                      className="mc-input mc-mono"
                      type="number"
                      min="0"
                      value={cand.latencyMs}
                      onChange={(e) => updateCandidateRow(cand.id, { latencyMs: e.target.value })}
                    />
                  </label>
                </div>
                <label className="mc-field">
                  <span className="mc-label">Answer</span>
                  <input
                    className="mc-input"
                    value={cand.answer}
                    onChange={(e) => updateCandidateRow(cand.id, { answer: e.target.value })}
                    required
                  />
                </label>
                <div className="mc-item-head">
                  <label className="mc-check">
                    <input
                      type="checkbox"
                      checked={cand.isLocal}
                      onChange={(e) => updateCandidateRow(cand.id, { isLocal: e.target.checked })}
                    />
                    <span>Local model (tie-break preference)</span>
                  </label>
                  <button
                    type="button"
                    className="mc-btn mc-btn-sm"
                    disabled={candidates.length <= 1}
                    onClick={() => removeCandidateRow(cand.id)}
                    aria-label={`Remove candidate ${index + 1}`}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={consensusBusy}>
              {consensusBusy ? 'Synthesizing…' : 'Synthesize Consensus'}
            </button>
          </div>
        </form>

        {consensusError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {consensusError}
          </div>
        )}
        {consensusResult && (
          <div className="mc-callout" data-tone={consensusResult.consensusReached ? 'good' : 'warn'} aria-live="polite">
            <div className="mc-item-head">
              <strong>
                {consensusResult.consensusReached ? 'CONSENSUS REACHED' : 'NO STRICT MAJORITY'} ·{' '}
                {(consensusResult.agreementRatio * 100).toFixed(1)}% agreement
              </strong>
              <span className="mc-badge mc-mono">{consensusResult.selectedModel}</span>
            </div>
            <span>Selected answer: {consensusResult.selectedAnswer}</span>
            {consensusResult.dissentingModels.length > 0 && (
              <span className="mc-hint">Dissenting: {consensusResult.dissentingModels.join(', ')}</span>
            )}
            <ul className="mc-sublist">
              {consensusResult.normalizedGroups.map((g) => (
                <li key={g.canonical}>
                  <strong>{g.count} vote{g.count === 1 ? '' : 's'}</strong> ({g.models.join(', ')}):{' '}
                  <code className="mc-mono">{g.canonical}</code>
                </li>
              ))}
            </ul>
          </div>
        )}

        <hr className="mc-divider" />

        {/* Performance Span Profiler */}
        <form className="mc-form" onSubmit={(e) => void handleRefreshProfiler(e)}>
          <div className="mc-item-head">
            <span className="mc-card-title">
              <Activity size={15} aria-hidden="true" />
              Performance Span Profiler
            </span>
          </div>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Span Name Filter (optional)</span>
              <input
                className="mc-input mc-mono"
                value={profilerFilter}
                onChange={(e) => setProfilerFilter(e.target.value)}
                placeholder="All recorded spans"
              />
            </label>
            <button type="submit" className="mc-btn" disabled={profilerBusy}>
              <RefreshCw size={13} aria-hidden="true" />
              {profilerBusy ? 'Refreshing…' : 'Query Spans'}
            </button>
          </div>
        </form>

        {profilerError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {profilerError}
          </div>
        )}
        {profilerSummary && (
          <div className="mc-grid-stats" aria-live="polite">
            <div className="mc-stat">
              <span className="mc-stat-label">Recorded Spans</span>
              <span className="mc-stat-value">{profilerSummary.count}</span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">Avg Latency</span>
              <span className="mc-stat-value">{profilerSummary.avgMs} ms</span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">P95 Latency</span>
              <span className="mc-stat-value">{profilerSummary.p95Ms} ms</span>
            </div>
            <div className="mc-stat">
              <span className="mc-stat-label">Max Latency</span>
              <span className="mc-stat-value">{profilerSummary.maxMs} ms</span>
            </div>
          </div>
        )}
      </article>

      {/* ================================================================= */}
      {/* CARD C: Scoped HMAC Ephemeral Credentials & DR Backup Verifier    */}
      {/* ================================================================= */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div>
            <h3 className="mc-card-title">
              <KeyRound size={16} aria-hidden="true" />
              Scoped HMAC Credentials &amp; DR Round-Trip Verifier
            </h3>
            <p className="mc-card-desc">
              Mint short-lived HMAC-SHA256 tokens, validate signatures and required scopes, and prove deterministic backup round-trips.
            </p>
          </div>
        </header>

        {/* Issue Ephemeral Credential */}
        <form className="mc-form" onSubmit={(e) => void handleIssueCredential(e)}>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Subject</span>
              <input
                className="mc-input mc-mono"
                value={credSubject}
                onChange={(e) => setCredSubject(e.target.value)}
                required
              />
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">TTL (5–3600s)</span>
              <input
                className="mc-input mc-mono"
                type="number"
                min="5"
                max="3600"
                value={credTtl}
                onChange={(e) => setCredTtl(e.target.value)}
                required
              />
            </label>
          </div>
          <label className="mc-field">
            <span className="mc-label">Scopes (comma-separated)</span>
            <input
              className="mc-input mc-mono"
              value={credScopes}
              onChange={(e) => setCredScopes(e.target.value)}
              placeholder="workspace:read, audit:read"
              required
            />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={issueBusy}>
              {issueBusy ? 'Issuing…' : 'Issue Ephemeral Token'}
            </button>
          </div>
        </form>

        {issueError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {issueError}
          </div>
        )}
        {issuedCred && (
          <div className="mc-callout" data-tone="good" aria-live="polite">
            <div className="mc-item-head">
              <strong>Issued HMAC Token</strong>
              <button type="button" className="mc-btn mc-btn-sm" onClick={() => void handleCopyToken()}>
                {copiedToken ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                {copiedToken ? 'Copied' : 'Copy Token'}
              </button>
            </div>
            <pre className="mc-code">{issuedCred.token}</pre>
            <span className="mc-hint">
              JTI <code className="mc-mono">{issuedCred.payload.jti}</code> · Expires{' '}
              {formatEpochSeconds(issuedCred.payload.exp)}
            </span>
          </div>
        )}

        {/* Verify Ephemeral Credential */}
        <form className="mc-form" onSubmit={(e) => void handleVerifyCredential(e)}>
          <label className="mc-field">
            <span className="mc-label">Token to Verify</span>
            <input
              className="mc-input mc-mono"
              value={verifyTokenInput}
              onChange={(e) => setVerifyTokenInput(e.target.value)}
              placeholder="Paste HMAC token from above…"
              required
            />
          </label>
          <label className="mc-field">
            <span className="mc-label">Required Scope (optional)</span>
            <input
              className="mc-input mc-mono"
              value={verifyScopeInput}
              onChange={(e) => setVerifyScopeInput(e.target.value)}
              placeholder="e.g. audit:read"
            />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn" disabled={verifyBusy}>
              {verifyBusy ? 'Verifying…' : 'Verify HMAC Credential'}
            </button>
          </div>
        </form>

        {verifyError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {verifyError}
          </div>
        )}
        {verifyResult && (
          <div className="mc-callout" data-tone={verifyResult.valid ? 'good' : 'bad'} aria-live="polite">
            <strong>
              {verifyResult.valid ? (
                <>
                  <CheckCircle2 size={13} aria-hidden="true" /> TOKEN VALID
                </>
              ) : (
                <>
                  <XCircle size={13} aria-hidden="true" /> TOKEN REJECTED
                </>
              )}
            </strong>
            {verifyResult.valid && verifyResult.payload ? (
              <span>
                Subject <code className="mc-mono">{verifyResult.payload.subject}</code> · Scopes:{' '}
                <code className="mc-mono">{verifyResult.payload.scopes.join(', ')}</code>
              </span>
            ) : (
              <span>{verifyResult.reason ?? 'Signature or scope verification failed.'}</span>
            )}
          </div>
        )}

        <hr className="mc-divider" />

        {/* DR Backup Round-Trip Verifier */}
        <form className="mc-form" onSubmit={(e) => void handleVerifyDrRoundTrip(e)}>
          <label className="mc-field">
            <span className="mc-label">
              <FileCheck2 size={13} aria-hidden="true" /> DR Backup Snapshot Payload (JSON)
            </span>
            <textarea
              className="mc-textarea"
              value={drPayloadText}
              onChange={(e) => setDrPayloadText(e.target.value)}
              rows={5}
            />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={drBusy}>
              {drBusy ? 'Verifying…' : 'Verify DR Backup Round-Trip'}
            </button>
          </div>
        </form>

        {drError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {drError}
          </div>
        )}
        {drResult && (
          <div className="mc-callout" data-tone={drResult.verified ? 'good' : 'bad'} aria-live="polite">
            <strong>
              {drResult.verified ? 'ROUND-TRIP VERIFIED' : 'CHECKSUM MISMATCH'} · {drResult.byteLength} bytes
            </strong>
            <span className="mc-mono">Original SHA-256: {drResult.originalSha256}</span>
            <span className="mc-mono">Restored SHA-256: {drResult.restoredSha256}</span>
          </div>
        )}
      </article>

      {/* ================================================================= */}
      {/* CARD D: Crash Diagnostics, SQLite Inspector & Token Risk Sim      */}
      {/* ================================================================= */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div>
            <h3 className="mc-card-title">
              <Terminal size={16} aria-hidden="true" />
              Crash Diagnostics, SQLite Inspector &amp; Token Risk Simulator
            </h3>
            <p className="mc-card-desc">
              Classify runtime crash traces, inspect local SQLite schemas strictly read-only, and run simulation-only token risk checks.
            </p>
          </div>
        </header>

        {/* Crash Diagnostics Parser */}
        <form className="mc-form" onSubmit={(e) => void handleParseCrash(e)}>
          <label className="mc-field">
            <span className="mc-label">Crash Log / Stack Trace Excerpt</span>
            <textarea
              className="mc-textarea"
              value={crashLogText}
              onChange={(e) => setCrashLogText(e.target.value)}
              rows={4}
              required
            />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={crashBusy}>
              {crashBusy ? 'Parsing…' : 'Parse Crash Diagnostics'}
            </button>
          </div>
        </form>

        {crashError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {crashError}
          </div>
        )}
        {crashResult && (
          <div
            className="mc-callout"
            data-tone={crashResult.category === 'unknown' ? 'warn' : 'bad'}
            aria-live="polite"
          >
            <div className="mc-item-head">
              <strong>{crashResult.summary}</strong>
              <span className="mc-badge mc-mono">{crashResult.category}</span>
            </div>
            {crashResult.recommendedActions.length > 0 && (
              <ul className="mc-sublist">
                {crashResult.recommendedActions.map((action, idx) => (
                  <li key={`${idx}-${action}`}>{action}</li>
                ))}
              </ul>
            )}
            {crashResult.stackFrames.length > 0 && (
              <pre className="mc-code">{crashResult.stackFrames.join('\n')}</pre>
            )}
          </div>
        )}

        <hr className="mc-divider" />

        {/* Read-Only SQLite Inspector */}
        <form className="mc-form" onSubmit={(e) => void handleInspectSqlite(e)}>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">
                <Database size={12} aria-hidden="true" /> SQLite Database Path (Read-Only)
              </span>
              <input
                className="mc-input mc-mono"
                value={sqlitePath}
                onChange={(e) => setSqlitePath(e.target.value)}
                placeholder="/path/to/database.sqlite"
                required
              />
            </label>
            <button type="submit" className="mc-btn" disabled={sqliteBusy}>
              {sqliteBusy ? 'Inspecting…' : 'Inspect Schema'}
            </button>
          </div>
        </form>

        {sqliteError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {sqliteError}
          </div>
        )}
        {sqliteResult && (
          <div className="mc-form" aria-live="polite">
            <div className="mc-item-head">
              <span className="mc-badge" data-tone="good">
                READ-ONLY
              </span>
              <span className="mc-hint mc-mono">
                {sqliteResult.dbPath} · {sqliteResult.tables.length} table{sqliteResult.tables.length === 1 ? '' : 's'}
              </span>
            </div>
            {sqliteResult.tables.length === 0 ? (
              <div className="mc-callout">No user tables found in this SQLite database.</div>
            ) : (
              <div className="mc-table-wrap">
                <table className="mc-table">
                  <thead>
                    <tr>
                      <th>Table</th>
                      <th>Rows</th>
                      <th>Columns</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sqliteResult.tables.map((t) => (
                      <tr key={t.name}>
                        <td className="mc-mono">{t.name}</td>
                        <td className="mc-mono">{t.rowCount}</td>
                        <td className="mc-mono">
                          {t.columns
                            .map((c) => `${c.name}:${c.type}${c.pk ? ' PK' : ''}${c.notNull ? ' NN' : ''}`)
                            .join(', ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <hr className="mc-divider" />

        {/* Public Token Risk Simulator (Simulation-Only) */}
        <form className="mc-form" onSubmit={(e) => void handleSimulateTokenRisk(e)}>
          <div className="mc-item-head">
            <span className="mc-label">Public Token Risk Simulator</span>
            <span className="mc-badge" data-tone="warn">
              <AlertTriangle size={12} aria-hidden="true" />
              SIMULATION ONLY
            </span>
          </div>
          <p className="mc-hint">
            Simulation-only public-data risk screening. Informational analysis only — never financial advice and never executes live trades.
          </p>

          <div className="mc-row">
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Symbol</span>
              <input
                className="mc-input mc-mono"
                value={tokenSymbol}
                onChange={(e) => setTokenSymbol(e.target.value)}
                maxLength={30}
                required
              />
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Liquidity (USD)</span>
              <input
                className="mc-input mc-mono"
                type="number"
                min="0"
                step="any"
                value={tokenLiquidity}
                onChange={(e) => setTokenLiquidity(e.target.value)}
                required
              />
            </label>
          </div>

          <div className="mc-row">
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Top-10 Holders (%)</span>
              <input
                className="mc-input mc-mono"
                type="number"
                min="0"
                max="100"
                step="any"
                value={tokenTop10Pct}
                onChange={(e) => setTokenTop10Pct(e.target.value)}
                required
              />
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Sell Tax (%)</span>
              <input
                className="mc-input mc-mono"
                type="number"
                min="0"
                max="100"
                step="any"
                value={tokenSellTaxPct}
                onChange={(e) => setTokenSellTaxPct(e.target.value)}
                required
              />
            </label>
          </div>

          <div className="mc-checkbox-row">
            <label className="mc-check">
              <input
                type="checkbox"
                checked={tokenContractVerified}
                onChange={(e) => setTokenContractVerified(e.target.checked)}
              />
              <span>Contract verified</span>
            </label>
            <label className="mc-check">
              <input
                type="checkbox"
                checked={tokenMintRenounced}
                onChange={(e) => setTokenMintRenounced(e.target.checked)}
              />
              <span>Mint authority renounced</span>
            </label>
          </div>

          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={tokenRiskBusy}>
              {tokenRiskBusy ? 'Simulating…' : 'Run Risk Simulation'}
            </button>
          </div>
        </form>

        {tokenRiskError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {tokenRiskError}
          </div>
        )}
        {tokenRiskResult && (
          <div className="mc-callout" data-tone={riskTierTone(tokenRiskResult.riskTier)} aria-live="polite">
            <div className="mc-item-head">
              <strong>
                {tokenRiskResult.symbol} — RISK TIER: {tokenRiskResult.riskTier.toUpperCase()}
              </strong>
              <span className="mc-badge" data-tone="warn">
                SIMULATION ONLY
              </span>
            </div>
            {tokenRiskResult.redFlags.length === 0 ? (
              <span>No public-data risk red flags triggered in this simulation.</span>
            ) : (
              <ul className="mc-sublist">
                {tokenRiskResult.redFlags.map((flag, idx) => (
                  <li key={`${idx}-${flag}`}>{flag}</li>
                ))}
              </ul>
            )}
            <span className="mc-hint">{tokenRiskResult.disclaimer}</span>
          </div>
        )}
      </article>
    </div>
  );
}
