import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Award,
  Bug,
  Calculator,
  CheckCircle2,
  FlaskConical,
  KeyRound,
  Lock,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';

type EcosystemTab = 'trading' | 'attestation' | 'distribution';
type AttestationKind = 'fido2-key' | 'sgx' | 'sev-snp' | 'tdx';
type WalletChain = 'eth' | 'btc' | 'sol';
type LicenseTier = 'education' | 'institutional' | 'creator' | 'enterprise';
type BugBountySeverity = 'low' | 'medium' | 'high' | 'critical';
type CertTrack = 'local-ai-builder' | 'security-auditor' | 'enterprise-integrator';
type FutureTechTrack =
  | 'cryptography'
  | 'local-inference'
  | 'confidential-compute'
  | 'robotics'
  | 'biocompute'
  | 'interfaces';
type FutureTechStage = 'proposal' | 'sandbox' | 'prototype' | 'evaluation' | 'graduated';

interface PaperPosition {
  symbol: string;
  quantity: number;
  avgPriceUsd: number;
}

interface PaperAccountSnapshot {
  cashUsd: number;
  maxDailyLossUsd: number;
  dailyLossUsd: number;
  realizedPnlUsd: number;
  killSwitchTripped: boolean;
  positions: PaperPosition[];
  overnightRiskWindow: {
    startHourUtc: number;
    endHourUtc: number;
    maxPositionNotionalUsd: number;
    allowNewEntries: boolean;
  };
}

interface OvernightRiskStatus {
  inOvernightWindow: boolean;
  allowNewEntries: boolean;
  maxPositionNotionalUsd: number;
  utcHour: number;
}

interface PaperOrderResult {
  orderId: string;
  status: 'FILLED' | 'REJECTED' | 'DRY_RUN_PREVIEW';
  symbol: string;
  side: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT';
  quantity: number;
  priceUsd: number;
  notionalUsd: number;
  executionMode: 'paper' | 'live-dry-run-preview';
  liveExecutionBlocked: true;
  externalBrokerContacted: false;
  killSwitchTripped: boolean;
  overnightBlocked: boolean;
  balanceUsd: number;
  dailyLossUsd: number;
  realizedPnlUsd: number;
  position: PaperPosition | null;
  reason?: string;
}

interface WatchWalletResult {
  valid: boolean;
  chain: WalletChain;
  address: string;
  addressType: string;
  watchOnly: true;
  signingCapable: false;
  securityStatus: 'public-address-only';
  fingerprintSha256: string;
  warnings: string[];
}

interface AttestationChallenge {
  challengeId: string;
  kind: AttestationKind;
  subject: string;
  nonce: string;
  issuedAtMs: number;
  expiresAtMs: number;
  consumed: boolean;
  consumedAtMs: number | null;
  createdAt: string;
}

interface AttestationReceipt {
  receiptId: string;
  receiptSha256: string;
  challengeId: string;
  kind: AttestationKind;
  subject: string;
  verified: boolean;
  hardwareRootVerified: boolean;
  verificationMode: 'hardware-cert-chain' | 'software-policy-only';
  replayRejected: boolean;
  expired: boolean;
  checks: {
    challengeFound: boolean;
    singleUseFresh: boolean;
    measurementAllowed: boolean;
    firmwareMeetsFloor: boolean;
    nonceFresh: boolean;
    digestValid: boolean;
  };
  reasons: string[];
  verifiedAt: string;
}

interface RevenueSplitReceipt {
  receiptId: string;
  receiptSha256: string;
  program: string;
  currency: 'USD';
  gross: number;
  platformFeePct: number;
  platformFee: number;
  creatorNet: number;
  payerLabel: string;
  payeeLabel: string;
  referenceId: string;
  ledgerMode: 'local-accounting-ledger';
  externalPaymentProcessed: false;
  honestNotice: string;
}

interface LicenseGrant {
  grantId: string;
  organization: string;
  tier: LicenseTier;
  seatCount: number;
  contactDomain?: string;
  notes?: string;
  status: 'recorded-local-ledger';
  issuedAt: string;
  receipt: RevenueSplitReceipt;
}

interface BugBountyReport {
  reportId: string;
  title: string;
  severity: BugBountySeverity;
  status: string;
  component: string;
  reporter: string;
  reproductionSteps: string;
  cvssScore: number | null;
  slaHours: number;
  suggestedBountyRangeUsd: [number, number];
  fingerprintSha256: string;
  submittedAt: string;
}

interface DeveloperCertification {
  credentialId: string;
  credentialSha256: string;
  developerName: string;
  track: CertTrack;
  certified: boolean;
  tier: 'not-certified' | 'associate' | 'professional' | 'principal';
  scorePct: number;
  checks: Array<{ id: string; label: string; weight: number; required: boolean; passed: boolean }>;
  missingRequirements: string[];
  evaluatedAt: string;
}

interface FutureTechExperiment {
  experimentId: string;
  programCode: 'U1-0596';
  source: 'incubator-seed' | 'registered';
  title: string;
  track: FutureTechTrack;
  stage: FutureTechStage;
  owner: string;
  hypothesis: string;
  successMetric: string;
  safetyGate: string;
  fingerprintSha256: string;
  createdAt: string;
}

interface ReleaseSigningReadiness {
  checkedAt: string;
  repoRoot: string;
  packageName: string | null;
  packageVersion: string | null;
  files: Array<{ path: string; label: string; exists: boolean; sizeBytes: number }>;
  envVars: Array<{ name: string; platform: string; requiredFor: string; configured: boolean }>;
  summary: {
    repoFilesPresent: number;
    repoFilesTotal: number;
    repoFilesReady: boolean;
    signingEnvConfigured: number;
    signingEnvTotal: number;
    appleNotarizationEnvReady: boolean;
    codeSigningBundleEnvReady: boolean;
    playStoreEnvReady: boolean;
    workflowUsesAdHocSigning: boolean;
    workflowHasNotaryTool: boolean;
    readinessScorePct: number;
    overallStatus: string;
  };
  remediation: string[];
}

interface EcosystemOverview {
  generatedAt: string;
  paperTrading: {
    account: PaperAccountSnapshot;
    overnightRisk: OvernightRiskStatus;
    liveExecutionBlocked: true;
    externalBrokerContacted: false;
  };
  attestation: {
    activeChallenges: number;
    totalChallenges: number;
    receipts: AttestationReceipt[];
  };
  licensing: {
    ledgerMode: 'local-accounting-ledger';
    externalPaymentProcessed: false;
    grants: LicenseGrant[];
  };
  bugBounty: {
    reports: BugBountyReport[];
  };
  certifications: {
    records: DeveloperCertification[];
  };
  experiments: {
    programCode: 'U1-0596';
    items: FutureTechExperiment[];
  };
  signingReadiness: ReleaseSigningReadiness;
}

async function computeBrowserSha256Hex(payload: string): Promise<string> {
  const bytes = new TextEncoder().encode(payload);
  const digest = await window.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function formatUsd(value: number): string {
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function severityTone(severity: BugBountySeverity): 'good' | 'warn' | 'bad' | 'accent' {
  if (severity === 'critical' || severity === 'high') return 'bad';
  if (severity === 'medium') return 'warn';
  return 'accent';
}

export function EcosystemPlatformPanel() {
  const [activeTab, setActiveTab] = useState<EcosystemTab>('trading');
  const [overview, setOverview] = useState<EcosystemOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [globalError, setGlobalError] = useState('');

  // Tab 1: Paper Trading & Watch-Only Wallet
  const [orderSymbol, setOrderSymbol] = useState('AAPL');
  const [orderSide, setOrderSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT'>('LIMIT');
  const [orderQty, setOrderQty] = useState('10');
  const [orderPrice, setOrderPrice] = useState('195');
  const [orderMode, setOrderMode] = useState<'paper' | 'live'>('paper');
  const [orderBusy, setOrderBusy] = useState(false);
  const [orderResult, setOrderResult] = useState<PaperOrderResult | null>(null);
  const [orderError, setOrderError] = useState('');

  const [walletChain, setWalletChain] = useState<WalletChain>('eth');
  const [walletAddress, setWalletAddress] = useState('0x742d35Cc6634C0532925a3b844Bc454e4438f44e');
  const [walletBusy, setWalletBusy] = useState(false);
  const [walletResult, setWalletResult] = useState<WatchWalletResult | null>(null);
  const [walletError, setWalletError] = useState('');
  const [walletSecurityBlocked, setWalletSecurityBlocked] = useState(false);

  // Tab 2: Security Keys & Confidential Attestation
  const [attKind, setAttKind] = useState<AttestationKind>('sev-snp');
  const [attSubject, setAttSubject] = useState('primary-enclave-node');
  const [activeChallenge, setActiveChallenge] = useState<AttestationChallenge | null>(null);
  const [attMeasurement, setAttMeasurement] = useState(
    'aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899',
  );
  const [attFirmware, setAttFirmware] = useState('2.5.0');
  const [attMinFirmware, setAttMinFirmware] = useState('2.3.0');
  const [attSignedDigest, setAttSignedDigest] = useState('');
  const [attBusy, setAttBusy] = useState(false);
  const [attReceipt, setAttReceipt] = useState<AttestationReceipt | null>(null);
  const [attError, setAttError] = useState('');

  // Tab 3: Store, Payments, Licensing, Bug Bounty, Certification & R&D
  const [calcGross, setCalcGross] = useState('1200');
  const [calcFeePct, setCalcFeePct] = useState('10');
  const [calcReceipt, setCalcReceipt] = useState<RevenueSplitReceipt | null>(null);
  const [licOrg, setLicOrg] = useState('Pacific Polytechnic University');
  const [licTier, setLicTier] = useState<LicenseTier>('education');
  const [licSeats, setLicSeats] = useState('50');
  const [licGross, setLicGross] = useState('1500');
  const [licDomain, setLicDomain] = useState('pacificpoly.edu');
  const [licBusy, setLicBusy] = useState(false);
  const [licError, setLicError] = useState('');

  const [bountyTitle, setBountyTitle] = useState('');
  const [bountySeverity, setBountySeverity] = useState<BugBountySeverity>('medium');
  const [bountyComponent, setBountyComponent] = useState('server/routes/ecosystemAdapters.ts');
  const [bountyReporter, setBountyReporter] = useState('security-researcher');
  const [bountySteps, setBountySteps] = useState('');
  const [bountyBusy, setBountyBusy] = useState(false);
  const [bountyError, setBountyError] = useState('');

  const [certDevName, setCertDevName] = useState('Alex Rivera');
  const [certTrack, setCertTrack] = useState<CertTrack>('security-auditor');
  const [certTests, setCertTests] = useState(true);
  const [certSecurity, setCertSecurity] = useState(true);
  const [certSigned, setCertSigned] = useState(true);
  const [certDocs, setCertDocs] = useState(true);
  const [certAttested, setCertAttested] = useState(false);
  const [certResult, setCertResult] = useState<DeveloperCertification | null>(null);
  const [certBusy, setCertBusy] = useState(false);
  const [certError, setCertError] = useState('');

  const [expTitle, setExpTitle] = useState('');
  const [expTrack, setExpTrack] = useState<FutureTechTrack>('cryptography');
  const [expStage, setExpStage] = useState<FutureTechStage>('sandbox');
  const [expOwner, setExpOwner] = useState('Platform R&D Team');
  const [expHypothesis, setExpHypothesis] = useState('');
  const [expMetric, setExpMetric] = useState('');
  const [expSafety, setExpSafety] = useState('');
  const [expBusy, setExpBusy] = useState(false);
  const [expError, setExpError] = useState('');

  const loadOverview = useCallback(async () => {
    setGlobalError('');
    try {
      const res = await fetch('/api/ecosystem/overview');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setOverview(data as EcosystemOverview);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Tab 1 handlers
  const handleSubmitOrder = async (e: FormEvent) => {
    e.preventDefault();
    setOrderBusy(true);
    setOrderError('');
    try {
      const res = await fetch('/api/ecosystem/paper-trading/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: orderSymbol.trim().toUpperCase(),
          side: orderSide,
          orderType,
          quantity: Number(orderQty),
          priceUsd: Number(orderPrice),
          mode: orderMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setOrderResult(data as PaperOrderResult);
      await loadOverview();
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : String(err));
    } finally {
      setOrderBusy(false);
    }
  };

  const inspectWallet = async (addressValue: string, chainValue: WalletChain) => {
    setWalletBusy(true);
    setWalletError('');
    setWalletSecurityBlocked(false);
    setWalletResult(null);
    try {
      const res = await fetch('/api/ecosystem/wallet/watch-inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address: addressValue,
          chain: chainValue,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.securityRejected) setWalletSecurityBlocked(true);
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setWalletResult(data as WatchWalletResult);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : String(err));
    } finally {
      setWalletBusy(false);
    }
  };

  const handleWalletSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await inspectWallet(walletAddress, walletChain);
  };

  // Tab 2 handlers
  const handleIssueChallenge = async () => {
    setAttBusy(true);
    setAttError('');
    setAttReceipt(null);
    try {
      const res = await fetch('/api/ecosystem/attestation/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: attKind,
          subject: attSubject.trim() || 'primary-enclave-node',
          ttlMs: 300_000,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const challenge = data as AttestationChallenge;
      setActiveChallenge(challenge);
      setAttSignedDigest('');
      await loadOverview();
    } catch (err) {
      setAttError(err instanceof Error ? err.message : String(err));
    } finally {
      setAttBusy(false);
    }
  };

  const handleComputeDemoDigest = async () => {
    if (!activeChallenge) return;
    setAttError('');
    try {
      const normalizedMeasurement = attMeasurement.trim().toLowerCase().replace(/^0x/, '');
      const payload = `${activeChallenge.kind}:${normalizedMeasurement}:${activeChallenge.nonce.trim()}:${attFirmware.trim()}`;
      const digest = await computeBrowserSha256Hex(payload);
      setAttSignedDigest(digest);
    } catch (err) {
      setAttError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleVerifyAssertion = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!activeChallenge) {
      setAttError('Issue an attestation challenge first.');
      return;
    }
    setAttBusy(true);
    setAttError('');
    try {
      const res = await fetch('/api/ecosystem/attestation/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: activeChallenge.challengeId,
          kind: activeChallenge.kind,
          measurementHex: attMeasurement.trim(),
          allowedMeasurements: [attMeasurement.trim()],
          signedDigestHex: attSignedDigest.trim(),
          firmwareVersion: attFirmware.trim(),
          minFirmwareVersion: attMinFirmware.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAttReceipt(data as AttestationReceipt);
      setActiveChallenge((prev) => (prev ? { ...prev, consumed: true } : prev));
      await loadOverview();
    } catch (err) {
      setAttError(err instanceof Error ? err.message : String(err));
    } finally {
      setAttBusy(false);
    }
  };

  // Tab 3 handlers
  const handleCalculateSplit = async () => {
    setLicError('');
    try {
      const res = await fetch('/api/ecosystem/revenue-split', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grossAmountUsd: Number(calcGross),
          revenueSharePct: Number(calcFeePct),
          program: 'education-license',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setCalcReceipt(data as RevenueSplitReceipt);
    } catch (err) {
      setLicError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRecordLicense = async (e: FormEvent) => {
    e.preventDefault();
    setLicBusy(true);
    setLicError('');
    try {
      const res = await fetch('/api/ecosystem/licenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organization: licOrg.trim(),
          tier: licTier,
          seatCount: Math.max(1, Math.round(Number(licSeats) || 1)),
          grossAmountUsd: Math.max(0, Number(licGross) || 0),
          contactDomain: licDomain.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      await loadOverview();
    } catch (err) {
      setLicError(err instanceof Error ? err.message : String(err));
    } finally {
      setLicBusy(false);
    }
  };

  const handleSubmitBounty = async (e: FormEvent) => {
    e.preventDefault();
    setBountyBusy(true);
    setBountyError('');
    try {
      const res = await fetch('/api/ecosystem/bug-bounty', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: bountyTitle.trim(),
          severity: bountySeverity,
          component: bountyComponent.trim(),
          reporter: bountyReporter.trim(),
          reproductionSteps: bountySteps.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setBountyTitle('');
      setBountySteps('');
      await loadOverview();
    } catch (err) {
      setBountyError(err instanceof Error ? err.message : String(err));
    } finally {
      setBountyBusy(false);
    }
  };

  const handleEvaluateCertification = async (e: FormEvent) => {
    e.preventDefault();
    setCertBusy(true);
    setCertError('');
    try {
      const res = await fetch('/api/ecosystem/certification/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          developerName: certDevName.trim(),
          track: certTrack,
          passedUnitTests: certTests,
          passedSecurityReview: certSecurity,
          signedArtifactVerified: certSigned,
          documentationComplete: certDocs,
          attestationVerified: certAttested,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setCertResult(data as DeveloperCertification);
      await loadOverview();
    } catch (err) {
      setCertError(err instanceof Error ? err.message : String(err));
    } finally {
      setCertBusy(false);
    }
  };

  const handleRegisterExperiment = async (e: FormEvent) => {
    e.preventDefault();
    setExpBusy(true);
    setExpError('');
    try {
      const res = await fetch('/api/ecosystem/experiments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: expTitle.trim(),
          track: expTrack,
          stage: expStage,
          owner: expOwner.trim(),
          hypothesis: expHypothesis.trim(),
          successMetric: expMetric.trim(),
          safetyGate: expSafety.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setExpTitle('');
      setExpHypothesis('');
      setExpMetric('');
      setExpSafety('');
      await loadOverview();
    } catch (err) {
      setExpError(err instanceof Error ? err.message : String(err));
    } finally {
      setExpBusy(false);
    }
  };

  const account = overview?.paperTrading.account;
  const overnight = overview?.paperTrading.overnightRisk;
  const signing = overview?.signingReadiness;

  return (
    <div className="mc-panel-body">
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>Ecosystem Platform Control Center</span>
            <span className="mc-badge" data-tone="good">
              Paper-Only &amp; Local Ledger
            </span>
          </div>
          <div className="mc-actions">
            <button
              type="button"
              className="mc-btn mc-btn-sm"
              onClick={() => void loadOverview()}
              disabled={loading}
            >
              <RefreshCw size={12} aria-hidden="true" />
              Refresh State
            </button>
          </div>
        </header>
        <p className="mc-card-desc">
          Safety-enforced paper trading &amp; watch-only wallet verification, single-use FIDO2/TEE attestation
          challenge-response, release notarization preflight, local licensing ledger, bug bounty triage, and R&amp;D
          incubator registry.
        </p>

        <div role="tablist" aria-label="Ecosystem Platform controls" className="mc-tablist">
          <button
            type="button"
            role="tab"
            className="mc-tab"
            aria-selected={activeTab === 'trading'}
            onClick={() => setActiveTab('trading')}
          >
            <TrendingUp size={14} aria-hidden="true" />
            Trading Safety &amp; Watch-Only Wallet
          </button>
          <button
            type="button"
            role="tab"
            className="mc-tab"
            aria-selected={activeTab === 'attestation'}
            onClick={() => setActiveTab('attestation')}
          >
            <KeyRound size={14} aria-hidden="true" />
            Security Keys &amp; Confidential Attestation
          </button>
          <button
            type="button"
            role="tab"
            className="mc-tab"
            aria-selected={activeTab === 'distribution'}
            onClick={() => setActiveTab('distribution')}
          >
            <PackageCheck size={14} aria-hidden="true" />
            Store, Payments, Licensing, Bug Bounty &amp; R&amp;D
          </button>
        </div>

        {globalError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {globalError}
          </div>
        )}
      </article>

      {activeTab === 'trading' && (
        <div className="mc-grid-2">
          <article className="mc-card">
            <header className="mc-card-head">
              <div className="mc-card-title">
                <TrendingUp size={16} aria-hidden="true" />
                <span>Safe Paper-Only Trading Router</span>
              </div>
              <span className="mc-badge" data-tone={account?.killSwitchTripped ? 'bad' : 'good'}>
                {account?.killSwitchTripped ? 'Kill-Switch Active' : 'Live Execution Blocked'}
              </span>
            </header>
            <p className="mc-hint">
              Simulated paper portfolio with automatic daily-loss kill-switch and overnight notional guardrails. Real
              broker execution is permanently disabled.
            </p>

            {account && overnight && (
              <div className="mc-grid-stats">
                <div className="mc-stat">
                  <span className="mc-stat-label">Paper Cash</span>
                  <span className="mc-stat-value">{formatUsd(account.cashUsd)}</span>
                </div>
                <div className="mc-stat">
                  <span className="mc-stat-label">Daily Loss / Cap</span>
                  <span className="mc-stat-value">
                    {formatUsd(account.dailyLossUsd)} / {formatUsd(account.maxDailyLossUsd)}
                  </span>
                </div>
                <div className="mc-stat">
                  <span className="mc-stat-label">Realized PnL</span>
                  <span className="mc-stat-value">{formatUsd(account.realizedPnlUsd)}</span>
                </div>
                <div className="mc-stat">
                  <span className="mc-stat-label">Overnight Window ({overnight.utcHour}:00 UTC)</span>
                  <span className="mc-stat-value">
                    {overnight.inOvernightWindow
                      ? `Active (Cap ${formatUsd(overnight.maxPositionNotionalUsd)})`
                      : `Regular Hours (${account.overnightRiskWindow.startHourUtc}:00-${account.overnightRiskWindow.endHourUtc}:00 UTC)`}
                  </span>
                </div>
              </div>
            )}

            <form className="mc-form" onSubmit={(e) => void handleSubmitOrder(e)}>
              <div className="mc-row">
                <label className="mc-field mc-field-sm">
                  <span className="mc-label">Symbol</span>
                  <input
                    className="mc-input"
                    value={orderSymbol}
                    onChange={(e) => setOrderSymbol(e.target.value)}
                    required
                  />
                </label>
                <label className="mc-field mc-field-sm">
                  <span className="mc-label">Side</span>
                  <select
                    className="mc-select"
                    value={orderSide}
                    onChange={(e) => setOrderSide(e.target.value as 'BUY' | 'SELL')}
                  >
                    <option value="BUY">BUY</option>
                    <option value="SELL">SELL</option>
                  </select>
                </label>
                <label className="mc-field mc-field-sm">
                  <span className="mc-label">Order Type</span>
                  <select
                    className="mc-select"
                    value={orderType}
                    onChange={(e) => setOrderType(e.target.value as 'MARKET' | 'LIMIT')}
                  >
                    <option value="LIMIT">LIMIT</option>
                    <option value="MARKET">MARKET</option>
                  </select>
                </label>
              </div>
              <div className="mc-row">
                <label className="mc-field mc-field-sm">
                  <span className="mc-label">Quantity</span>
                  <input
                    className="mc-input"
                    type="number"
                    min="0.01"
                    step="any"
                    value={orderQty}
                    onChange={(e) => setOrderQty(e.target.value)}
                    required
                  />
                </label>
                <label className="mc-field mc-field-sm">
                  <span className="mc-label">Price (USD)</span>
                  <input
                    className="mc-input"
                    type="number"
                    min="0.01"
                    step="any"
                    value={orderPrice}
                    onChange={(e) => setOrderPrice(e.target.value)}
                    required
                  />
                </label>
                <label className="mc-field mc-field-sm">
                  <span className="mc-label">Requested Mode</span>
                  <select
                    className="mc-select"
                    value={orderMode}
                    onChange={(e) => setOrderMode(e.target.value as 'paper' | 'live')}
                  >
                    <option value="paper">Paper Simulation</option>
                    <option value="live">Live (Safety-Blocked Test)</option>
                  </select>
                </label>
              </div>
              <div className="mc-actions">
                <button type="submit" className="mc-btn mc-btn-primary" disabled={orderBusy}>
                  {orderBusy ? 'Submitting…' : 'Submit Order'}
                </button>
              </div>
            </form>

            {orderError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                {orderError}
              </div>
            )}

            {orderResult && (
              <div
                className="mc-callout"
                data-tone={orderResult.status === 'FILLED' ? 'good' : 'warn'}
              >
                <strong>
                  {orderResult.orderId} · {orderResult.status} ({orderResult.side} {orderResult.quantity}{' '}
                  {orderResult.symbol} @ {formatUsd(orderResult.priceUsd)})
                </strong>
                <span>
                  External broker contacted: {String(orderResult.externalBrokerContacted)} · Live blocked:{' '}
                  {String(orderResult.liveExecutionBlocked)} · Kill-switch:{' '}
                  {String(orderResult.killSwitchTripped)}
                </span>
                {orderResult.reason && <span>{orderResult.reason}</span>}
              </div>
            )}

            {account && account.positions.length > 0 && (
              <div className="mc-table-wrap">
                <table className="mc-table">
                  <caption>Open Paper Positions</caption>
                  <thead>
                    <tr>
                      <th>Symbol</th>
                      <th>Quantity</th>
                      <th>Avg Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {account.positions.map((pos) => (
                      <tr key={pos.symbol}>
                        <td className="mc-mono">{pos.symbol}</td>
                        <td>{pos.quantity}</td>
                        <td>{formatUsd(pos.avgPriceUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>

          <article className="mc-card">
            <header className="mc-card-head">
              <div className="mc-card-title">
                <Wallet size={16} aria-hidden="true" />
                <span>Watch-Only Wallet Inspector</span>
              </div>
              <span className="mc-badge" data-tone="accent">
                <Lock size={12} aria-hidden="true" />
                Zero Signing Capability
              </span>
            </header>
            <p className="mc-hint">
              Validates public EVM, Bitcoin, and Solana addresses in read-only mode. Mnemonic seed phrases, WIF keys,
              extended private keys, and 64-hex secrets are actively rejected.
            </p>

            <form className="mc-form" onSubmit={(e) => void handleWalletSubmit(e)}>
              <div className="mc-row">
                <label className="mc-field mc-field-sm">
                  <span className="mc-label">Network</span>
                  <select
                    className="mc-select"
                    value={walletChain}
                    onChange={(e) => setWalletChain(e.target.value as WalletChain)}
                  >
                    <option value="eth">Ethereum / EVM</option>
                    <option value="btc">Bitcoin</option>
                    <option value="sol">Solana</option>
                  </select>
                </label>
                <label className="mc-field" style={{ flex: '3 1 260px' }}>
                  <span className="mc-label">Public Address</span>
                  <input
                    className="mc-input mc-mono"
                    value={walletAddress}
                    onChange={(e) => setWalletAddress(e.target.value)}
                    placeholder="0x... / bc1... / base58 public address"
                    required
                  />
                </label>
              </div>
              <div className="mc-actions">
                <button type="submit" className="mc-btn mc-btn-primary" disabled={walletBusy}>
                  {walletBusy ? 'Inspecting…' : 'Inspect Public Address'}
                </button>
                <button
                  type="button"
                  className="mc-btn mc-btn-sm"
                  disabled={walletBusy}
                  onClick={() => {
                    const btcSample = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
                    setWalletChain('btc');
                    setWalletAddress(btcSample);
                    void inspectWallet(btcSample, 'btc');
                  }}
                >
                  Sample BTC SegWit
                </button>
                <button
                  type="button"
                  className="mc-btn mc-btn-danger mc-btn-sm"
                  disabled={walletBusy}
                  onClick={() => {
                    const testMnemonic =
                      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
                    setWalletChain('eth');
                    setWalletAddress(testMnemonic);
                    void inspectWallet(testMnemonic, 'eth');
                  }}
                >
                  <ShieldAlert size={12} aria-hidden="true" />
                  Test Mnemonic Rejection
                </button>
              </div>
            </form>

            {walletError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                <strong>{walletSecurityBlocked ? 'SECRET_MATERIAL_REJECTED' : 'Validation Error'}</strong>
                <span>{walletError}</span>
              </div>
            )}

            {walletResult && (
              <div className="mc-callout" data-tone={walletResult.valid ? 'good' : 'warn'}>
                <strong>
                  {walletResult.valid ? 'Valid Watch-Only Public Address' : 'Unrecognized Address Format'} ·{' '}
                  {walletResult.addressType}
                </strong>
                <span>
                  Watch-only: {String(walletResult.watchOnly)} · Signing capable: {String(walletResult.signingCapable)}
                </span>
                <span className="mc-mono">SHA-256: {walletResult.fingerprintSha256}</span>
                {walletResult.warnings.length > 0 && <span>Warnings: {walletResult.warnings.join(' ')}</span>}
              </div>
            )}
          </article>
        </div>
      )}

      {activeTab === 'attestation' && (
        <div className="mc-grid-2">
          <article className="mc-card">
            <header className="mc-card-head">
              <div className="mc-card-title">
                <KeyRound size={16} aria-hidden="true" />
                <span>FIDO2 &amp; TEE Attestation Challenge-Response</span>
              </div>
              <span className="mc-badge" data-tone="accent">
                32-Byte Single-Use Nonce
              </span>
            </header>
            <p className="mc-hint">
              Generates cryptographically random 32-byte challenges with strict expiry and single-use anti-replay
              enforcement across FIDO2/WebAuthn, Intel SGX, AMD SEV-SNP, and Intel TDX policies.
            </p>

            <div className="mc-form">
              <div className="mc-row">
                <label className="mc-field mc-field-sm">
                  <span className="mc-label">Attestation Target</span>
                  <select
                    className="mc-select"
                    value={attKind}
                    onChange={(e) => setAttKind(e.target.value as AttestationKind)}
                  >
                    <option value="fido2-key">FIDO2 / WebAuthn Hardware Key</option>
                    <option value="sgx">Intel SGX Enclave</option>
                    <option value="sev-snp">AMD SEV-SNP Confidential VM</option>
                    <option value="tdx">Intel TDX Trust Domain</option>
                  </select>
                </label>
                <label className="mc-field">
                  <span className="mc-label">Subject / Enclave Label</span>
                  <input
                    className="mc-input"
                    value={attSubject}
                    onChange={(e) => setAttSubject(e.target.value)}
                  />
                </label>
              </div>
              <div className="mc-actions">
                <button
                  type="button"
                  className="mc-btn mc-btn-primary"
                  disabled={attBusy}
                  onClick={() => void handleIssueChallenge()}
                >
                  {attBusy ? 'Working…' : '1. Issue Cryptographic Challenge'}
                </button>
              </div>
            </div>

            {activeChallenge && (
              <div className="mc-callout" data-tone={activeChallenge.consumed ? 'warn' : 'good'}>
                <strong>
                  Challenge {activeChallenge.challengeId} ({activeChallenge.kind}) ·{' '}
                  {activeChallenge.consumed ? 'Consumed (Replay Protected)' : 'Active Single-Use'}
                </strong>
                <span className="mc-mono">Nonce (32B hex): {activeChallenge.nonce}</span>
                <span>Expires: {new Date(activeChallenge.expiresAtMs).toLocaleTimeString()}</span>
              </div>
            )}

            <hr className="mc-divider" />

            <form className="mc-form" onSubmit={(e) => void handleVerifyAssertion(e)}>
              <label className="mc-field">
                <span className="mc-label">Measurement Hex (allowlisted)</span>
                <input
                  className="mc-input mc-mono"
                  value={attMeasurement}
                  onChange={(e) => setAttMeasurement(e.target.value)}
                  required
                />
              </label>
              <div className="mc-row">
                <label className="mc-field mc-field-sm">
                  <span className="mc-label">Reported Firmware</span>
                  <input
                    className="mc-input mc-mono"
                    value={attFirmware}
                    onChange={(e) => setAttFirmware(e.target.value)}
                    required
                  />
                </label>
                <label className="mc-field mc-field-sm">
                  <span className="mc-label">Min Firmware Floor</span>
                  <input
                    className="mc-input mc-mono"
                    value={attMinFirmware}
                    onChange={(e) => setAttMinFirmware(e.target.value)}
                    required
                  />
                </label>
              </div>
              <label className="mc-field">
                <span className="mc-label">Signed Attestation Digest Hex</span>
                <input
                  className="mc-input mc-mono"
                  value={attSignedDigest}
                  onChange={(e) => setAttSignedDigest(e.target.value)}
                  placeholder="Compute or paste assertion digest bound to active nonce"
                  required
                />
              </label>
              <div className="mc-actions">
                <button
                  type="button"
                  className="mc-btn"
                  disabled={!activeChallenge || attBusy}
                  onClick={() => void handleComputeDemoDigest()}
                >
                  Compute Software Policy Digest
                </button>
                <button
                  type="submit"
                  className="mc-btn mc-btn-primary"
                  disabled={!activeChallenge || !attSignedDigest.trim() || attBusy}
                >
                  2. Verify Assertion
                </button>
                {activeChallenge?.consumed && (
                  <button
                    type="button"
                    className="mc-btn mc-btn-danger mc-btn-sm"
                    disabled={attBusy}
                    onClick={() => void handleVerifyAssertion()}
                  >
                    Test Replay Attack
                  </button>
                )}
              </div>
            </form>

            {attError && (
              <div className="mc-callout" data-tone="bad" role="alert">
                {attError}
              </div>
            )}

            {attReceipt && (
              <div
                className="mc-callout"
                data-tone={attReceipt.verified ? 'good' : 'bad'}
              >
                <strong>
                  Receipt {attReceipt.receiptId} ·{' '}
                  {attReceipt.verified
                    ? 'VERIFIED'
                    : attReceipt.replayRejected
                      ? 'REPLAY REJECTED'
                      : 'VERIFICATION FAILED'}
                </strong>
                <span>
                  Mode: {attReceipt.verificationMode} · Hardware root verified:{' '}
                  {String(attReceipt.hardwareRootVerified)}
                </span>
                <span className="mc-mono">SHA-256: {attReceipt.receiptSha256}</span>
                {attReceipt.reasons.length > 0 && <span>Reasons: {attReceipt.reasons.join(' ')}</span>}
              </div>
            )}
          </article>

          <article className="mc-card">
            <header className="mc-card-head">
              <div className="mc-card-title">
                <ShieldCheck size={16} aria-hidden="true" />
                <span>Audited Attestation Receipts</span>
              </div>
              <span className="mc-badge">
                {overview?.attestation.receipts.length ?? 0} Recorded
              </span>
            </header>
            <p className="mc-hint">
              Persistent local audit log of every attestation verification outcome, including rejected replays and
              policy failures.
            </p>
            {overview && overview.attestation.receipts.length > 0 ? (
              <ul className="mc-list">
                {[...overview.attestation.receipts].reverse().slice(0, 12).map((receipt) => (
                  <li key={`${receipt.receiptId}-${receipt.verifiedAt}`} className="mc-item">
                    <div className="mc-item-head">
                      <span className="mc-item-title">
                        <span className="mc-mono">{receipt.receiptId}</span>
                        <span className="mc-badge">{receipt.kind}</span>
                      </span>
                      <span
                        className="mc-badge"
                        data-tone={receipt.verified ? 'good' : receipt.replayRejected ? 'bad' : 'warn'}
                      >
                        {receipt.verified
                          ? 'Verified'
                          : receipt.replayRejected
                            ? 'Replay Blocked'
                            : 'Rejected'}
                      </span>
                    </div>
                    <span className="mc-hint">
                      Subject: {receipt.subject} · Mode: {receipt.verificationMode} ·{' '}
                      {new Date(receipt.verifiedAt).toLocaleString()}
                    </span>
                    {receipt.reasons.length > 0 && (
                      <span className="mc-hint">{receipt.reasons.join(' ')}</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mc-empty">
                No attestation receipts yet. Issue a challenge and verify an assertion to record an audited receipt.
              </div>
            )}
          </article>
        </div>
      )}

      {activeTab === 'distribution' && (
        <div className="mc-panel-body">
          {/* Row 1: Release Signing & Apple Notarization Preflight */}
          <article className="mc-card">
            <header className="mc-card-head">
              <div className="mc-card-title">
                <PackageCheck size={16} aria-hidden="true" />
                <span>Store Distribution &amp; Apple Notarization Preflight</span>
              </div>
              {signing && (
                <span
                  className="mc-badge"
                  data-tone={
                    signing.summary.overallStatus === 'ready-for-notarized-release'
                      ? 'good'
                      : signing.summary.repoFilesReady
                        ? 'warn'
                        : 'bad'
                  }
                >
                  Score {signing.summary.readinessScorePct}% · {signing.summary.overallStatus}
                </span>
              )}
            </header>
            <p className="mc-hint">
              Inspects live repository release artifacts and presence of signing/notarization environment variable
              names (secret values are never read or displayed).
            </p>

            {signing && (
              <>
                <div className="mc-grid-stats">
                  <div className="mc-stat">
                    <span className="mc-stat-label">Package</span>
                    <span className="mc-stat-value mc-mono">
                      {signing.packageName ?? 'unknown'}@{signing.packageVersion ?? '0.0.0'}
                    </span>
                  </div>
                  <div className="mc-stat">
                    <span className="mc-stat-label">Repo Artifacts</span>
                    <span className="mc-stat-value">
                      {signing.summary.repoFilesPresent} / {signing.summary.repoFilesTotal}
                    </span>
                  </div>
                  <div className="mc-stat">
                    <span className="mc-stat-label">Signing Env Vars</span>
                    <span className="mc-stat-value">
                      {signing.summary.signingEnvConfigured} / {signing.summary.signingEnvTotal}
                    </span>
                  </div>
                  <div className="mc-stat">
                    <span className="mc-stat-label">macOS Workflow</span>
                    <span className="mc-stat-value">
                      {signing.summary.workflowHasNotaryTool
                        ? 'Notarytool Wired'
                        : signing.summary.workflowUsesAdHocSigning
                          ? 'Ad-hoc (--sign -)'
                          : 'Manual'}
                    </span>
                  </div>
                </div>

                <div className="mc-grid-2">
                  <div className="mc-table-wrap">
                    <table className="mc-table">
                      <caption>Repository Release Artifacts</caption>
                      <thead>
                        <tr>
                          <th>File</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {signing.files.map((file) => (
                          <tr key={file.path}>
                            <td>
                              <div className="mc-mono">{file.path}</div>
                              <div className="mc-hint">{file.label}</div>
                            </td>
                            <td>
                              <span className="mc-badge" data-tone={file.exists ? 'good' : 'bad'}>
                                {file.exists ? `Present (${file.sizeBytes} B)` : 'Missing'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="mc-table-wrap">
                    <table className="mc-table">
                      <caption>Signing &amp; Store Env Presence (Names Only)</caption>
                      <thead>
                        <tr>
                          <th>Variable</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {signing.envVars.map((envItem) => (
                          <tr key={envItem.name}>
                            <td>
                              <div className="mc-mono">{envItem.name}</div>
                              <div className="mc-hint">{envItem.requiredFor}</div>
                            </td>
                            <td>
                              <span className="mc-badge" data-tone={envItem.configured ? 'good' : 'warn'}>
                                {envItem.configured ? 'Configured' : 'Unset'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {signing.remediation.length > 0 && (
                  <div className="mc-callout" data-tone="warn">
                    <strong>Preflight Remediation</strong>
                    {signing.remediation.map((note) => (
                      <span key={note}>• {note}</span>
                    ))}
                  </div>
                )}
              </>
            )}
          </article>

          {/* Row 2: Revenue-Share Calculator & Education Licensing Ledger */}
          <div className="mc-grid-2">
            <article className="mc-card">
              <header className="mc-card-head">
                <div className="mc-card-title">
                  <Calculator size={16} aria-hidden="true" />
                  <span>Revenue-Share Calculator &amp; Education Licensing Ledger</span>
                </div>
                <span className="mc-badge" data-tone="accent">
                  Local Accounting Ledger
                </span>
              </header>
              <p className="mc-hint">
                Generates deterministic SHA-256 accounting receipts for institutional seats and creator revenue splits.
                Strictly local ledger — no external Stripe or card charges are performed.
              </p>

              <div className="mc-row">
                <label className="mc-field mc-field-sm">
                  <span className="mc-label">Quote Gross (USD)</span>
                  <input
                    className="mc-input"
                    type="number"
                    min="0"
                    step="0.01"
                    value={calcGross}
                    onChange={(e) => setCalcGross(e.target.value)}
                  />
                </label>
                <label className="mc-field mc-field-sm">
                  <span className="mc-label">Platform Fee (%)</span>
                  <input
                    className="mc-input"
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={calcFeePct}
                    onChange={(e) => setCalcFeePct(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="mc-btn"
                  onClick={() => void handleCalculateSplit()}
                >
                  Compute Split Receipt
                </button>
              </div>

              {calcReceipt && (
                <div className="mc-callout" data-tone="good">
                  <strong>
                    {calcReceipt.receiptId} · Creator Net {formatUsd(calcReceipt.creatorNet)} (Platform Fee{' '}
                    {formatUsd(calcReceipt.platformFee)})
                  </strong>
                  <span className="mc-mono">SHA-256: {calcReceipt.receiptSha256}</span>
                  <span>{calcReceipt.honestNotice}</span>
                </div>
              )}

              <hr className="mc-divider" />

              <form className="mc-form" onSubmit={(e) => void handleRecordLicense(e)}>
                <div className="mc-row">
                  <label className="mc-field">
                    <span className="mc-label">Institution / Organization</span>
                    <input
                      className="mc-input"
                      value={licOrg}
                      onChange={(e) => setLicOrg(e.target.value)}
                      required
                    />
                  </label>
                  <label className="mc-field mc-field-sm">
                    <span className="mc-label">Tier</span>
                    <select
                      className="mc-select"
                      value={licTier}
                      onChange={(e) => setLicTier(e.target.value as LicenseTier)}
                    >
                      <option value="education">Education</option>
                      <option value="institutional">Institutional</option>
                      <option value="creator">Creator</option>
                      <option value="enterprise">Enterprise</option>
                    </select>
                  </label>
                </div>
                <div className="mc-row">
                  <label className="mc-field mc-field-sm">
                    <span className="mc-label">Seats</span>
                    <input
                      className="mc-input"
                      type="number"
                      min="1"
                      value={licSeats}
                      onChange={(e) => setLicSeats(e.target.value)}
                      required
                    />
                  </label>
                  <label className="mc-field mc-field-sm">
                    <span className="mc-label">Gross Amount (USD)</span>
                    <input
                      className="mc-input"
                      type="number"
                      min="0"
                      step="0.01"
                      value={licGross}
                      onChange={(e) => setLicGross(e.target.value)}
                      required
                    />
                  </label>
                  <label className="mc-field">
                    <span className="mc-label">Domain (optional)</span>
                    <input
                      className="mc-input"
                      value={licDomain}
                      onChange={(e) => setLicDomain(e.target.value)}
                      placeholder="university.edu"
                    />
                  </label>
                </div>
                <div className="mc-actions">
                  <button type="submit" className="mc-btn mc-btn-primary" disabled={licBusy}>
                    {licBusy ? 'Recording…' : 'Record License Grant'}
                  </button>
                </div>
              </form>

              {licError && (
                <div className="mc-callout" data-tone="bad" role="alert">
                  {licError}
                </div>
              )}

              {overview && overview.licensing.grants.length > 0 && (
                <ul className="mc-list">
                  {[...overview.licensing.grants].reverse().slice(0, 6).map((grant) => (
                    <li key={grant.grantId} className="mc-item">
                      <div className="mc-item-head">
                        <span className="mc-item-title">
                          {grant.organization}
                          <span className="mc-badge">{grant.tier}</span>
                        </span>
                        <span className="mc-badge" data-tone="good">
                          {grant.seatCount} seats · {formatUsd(grant.receipt.gross)}
                        </span>
                      </div>
                      <span className="mc-mono mc-hint">
                        {grant.receipt.receiptId} · Net {formatUsd(grant.receipt.creatorNet)} · Fee{' '}
                        {formatUsd(grant.receipt.platformFee)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </article>

            {/* Bug Bounty & Developer Certification */}
            <article className="mc-card">
              <header className="mc-card-head">
                <div className="mc-card-title">
                  <Bug size={16} aria-hidden="true" />
                  <span>Bug Bounty Disclosure &amp; Developer Certification</span>
                </div>
                <span className="mc-badge">
                  {overview?.bugBounty.reports.length ?? 0} Reports
                </span>
              </header>

              <form className="mc-form" onSubmit={(e) => void handleSubmitBounty(e)}>
                <div className="mc-row">
                  <label className="mc-field">
                    <span className="mc-label">Disclosure Title</span>
                    <input
                      className="mc-input"
                      value={bountyTitle}
                      onChange={(e) => setBountyTitle(e.target.value)}
                      placeholder="Concise vulnerability summary"
                      required
                    />
                  </label>
                  <label className="mc-field mc-field-sm">
                    <span className="mc-label">Severity</span>
                    <select
                      className="mc-select"
                      value={bountySeverity}
                      onChange={(e) => setBountySeverity(e.target.value as BugBountySeverity)}
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="critical">Critical</option>
                    </select>
                  </label>
                </div>
                <div className="mc-row">
                  <label className="mc-field">
                    <span className="mc-label">Component</span>
                    <input
                      className="mc-input mc-mono"
                      value={bountyComponent}
                      onChange={(e) => setBountyComponent(e.target.value)}
                      required
                    />
                  </label>
                  <label className="mc-field mc-field-sm">
                    <span className="mc-label">Reporter</span>
                    <input
                      className="mc-input"
                      value={bountyReporter}
                      onChange={(e) => setBountyReporter(e.target.value)}
                      required
                    />
                  </label>
                </div>
                <label className="mc-field">
                  <span className="mc-label">Reproduction Steps</span>
                  <textarea
                    className="mc-textarea"
                    value={bountySteps}
                    onChange={(e) => setBountySteps(e.target.value)}
                    placeholder="Minimal reproduction steps and impact notes"
                    required
                  />
                </label>
                <div className="mc-actions">
                  <button type="submit" className="mc-btn mc-btn-primary" disabled={bountyBusy}>
                    {bountyBusy ? 'Submitting…' : 'Submit Bug Bounty Disclosure'}
                  </button>
                </div>
              </form>

              {bountyError && (
                <div className="mc-callout" data-tone="bad" role="alert">
                  {bountyError}
                </div>
              )}

              {overview && overview.bugBounty.reports.length > 0 && (
                <ul className="mc-list">
                  {[...overview.bugBounty.reports].reverse().slice(0, 4).map((rep) => (
                    <li key={rep.reportId} className="mc-item">
                      <div className="mc-item-head">
                        <span className="mc-item-title">{rep.title}</span>
                        <span className="mc-badge" data-tone={severityTone(rep.severity)}>
                          {rep.severity} · SLA {rep.slaHours}h
                        </span>
                      </div>
                      <span className="mc-hint">
                        {rep.reportId} · {rep.component} · Suggested band{' '}
                        {formatUsd(rep.suggestedBountyRangeUsd[0])}–{formatUsd(rep.suggestedBountyRangeUsd[1])}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <hr className="mc-divider" />

              <div className="mc-card-title">
                <Award size={15} aria-hidden="true" />
                <span>Developer Certification Evaluator</span>
              </div>

              <form className="mc-form" onSubmit={(e) => void handleEvaluateCertification(e)}>
                <div className="mc-row">
                  <label className="mc-field">
                    <span className="mc-label">Developer Name</span>
                    <input
                      className="mc-input"
                      value={certDevName}
                      onChange={(e) => setCertDevName(e.target.value)}
                      required
                    />
                  </label>
                  <label className="mc-field">
                    <span className="mc-label">Certification Track</span>
                    <select
                      className="mc-select"
                      value={certTrack}
                      onChange={(e) => setCertTrack(e.target.value as CertTrack)}
                    >
                      <option value="local-ai-builder">Local AI Builder</option>
                      <option value="security-auditor">Security Auditor</option>
                      <option value="enterprise-integrator">Enterprise Integrator</option>
                    </select>
                  </label>
                </div>
                <div className="mc-checkbox-row">
                  <label className="mc-check">
                    <input type="checkbox" checked={certTests} onChange={(e) => setCertTests(e.target.checked)} />
                    Tests Passing
                  </label>
                  <label className="mc-check">
                    <input
                      type="checkbox"
                      checked={certSecurity}
                      onChange={(e) => setCertSecurity(e.target.checked)}
                    />
                    Security Review
                  </label>
                  <label className="mc-check">
                    <input type="checkbox" checked={certSigned} onChange={(e) => setCertSigned(e.target.checked)} />
                    Signed Build
                  </label>
                  <label className="mc-check">
                    <input type="checkbox" checked={certDocs} onChange={(e) => setCertDocs(e.target.checked)} />
                    Docs Complete
                  </label>
                  <label className="mc-check">
                    <input
                      type="checkbox"
                      checked={certAttested}
                      onChange={(e) => setCertAttested(e.target.checked)}
                    />
                    TEE/FIDO2 Attested
                  </label>
                </div>
                <div className="mc-actions">
                  <button type="submit" className="mc-btn" disabled={certBusy}>
                    <CheckCircle2 size={14} aria-hidden="true" />
                    {certBusy ? 'Evaluating…' : 'Evaluate Certification'}
                  </button>
                </div>
              </form>

              {certError && (
                <div className="mc-callout" data-tone="bad" role="alert">
                  {certError}
                </div>
              )}

              {certResult && (
                <div className="mc-callout" data-tone={certResult.certified ? 'good' : 'warn'}>
                  <strong>
                    {certResult.developerName} · {certResult.certified ? `Certified (${certResult.tier})` : 'Not Certified'}{' '}
                    ({certResult.scorePct}%)
                  </strong>
                  <span className="mc-mono">Credential ID: {certResult.credentialId}</span>
                  {certResult.missingRequirements.length > 0 && (
                    <span>Missing required gates: {certResult.missingRequirements.join(', ')}</span>
                  )}
                </div>
              )}
            </article>
          </div>

          {/* Row 3: Future Technology R&D Incubator (U1-0596) */}
          <article className="mc-card">
            <header className="mc-card-head">
              <div className="mc-card-title">
                <FlaskConical size={16} aria-hidden="true" />
                <span>Future Technology R&amp;D Incubator Registry (U1-0596)</span>
              </div>
              <span className="mc-badge" data-tone="accent">
                {overview?.experiments.items.length ?? 0} Experiments
              </span>
            </header>
            <p className="mc-hint">
              Tracks sandboxed frontier experiments with explicit hypotheses, measurable success criteria, and safety
              gates prior to production promotion.
            </p>

            <div className="mc-grid-2">
              <ul className="mc-list">
                {(overview?.experiments.items ?? []).map((exp) => (
                  <li key={exp.experimentId} className="mc-item">
                    <div className="mc-item-head">
                      <span className="mc-item-title">{exp.title}</span>
                      <div className="mc-actions">
                        <span className="mc-badge" data-tone="accent">
                          {exp.track}
                        </span>
                        <span className="mc-badge">{exp.stage}</span>
                      </div>
                    </div>
                    <span className="mc-hint">Owner: {exp.owner}</span>
                    <span>{exp.hypothesis}</span>
                    <span className="mc-hint">Metric: {exp.successMetric}</span>
                    <span className="mc-hint">Safety Gate: {exp.safetyGate}</span>
                  </li>
                ))}
              </ul>

              <form className="mc-form" onSubmit={(e) => void handleRegisterExperiment(e)}>
                <div className="mc-card-title">Register New R&amp;D Experiment</div>
                <label className="mc-field">
                  <span className="mc-label">Experiment Title</span>
                  <input
                    className="mc-input"
                    value={expTitle}
                    onChange={(e) => setExpTitle(e.target.value)}
                    placeholder="e.g. Zero-Knowledge Local Model Audit Proofs"
                    required
                  />
                </label>
                <div className="mc-row">
                  <label className="mc-field mc-field-sm">
                    <span className="mc-label">Track</span>
                    <select
                      className="mc-select"
                      value={expTrack}
                      onChange={(e) => setExpTrack(e.target.value as FutureTechTrack)}
                    >
                      <option value="cryptography">Cryptography</option>
                      <option value="local-inference">Local Inference</option>
                      <option value="confidential-compute">Confidential Compute</option>
                      <option value="robotics">Robotics</option>
                      <option value="biocompute">Biocompute</option>
                      <option value="interfaces">Interfaces</option>
                    </select>
                  </label>
                  <label className="mc-field mc-field-sm">
                    <span className="mc-label">Stage</span>
                    <select
                      className="mc-select"
                      value={expStage}
                      onChange={(e) => setExpStage(e.target.value as FutureTechStage)}
                    >
                      <option value="proposal">Proposal</option>
                      <option value="sandbox">Sandbox</option>
                      <option value="prototype">Prototype</option>
                      <option value="evaluation">Evaluation</option>
                      <option value="graduated">Graduated</option>
                    </select>
                  </label>
                  <label className="mc-field">
                    <span className="mc-label">Owner</span>
                    <input
                      className="mc-input"
                      value={expOwner}
                      onChange={(e) => setExpOwner(e.target.value)}
                      required
                    />
                  </label>
                </div>
                <label className="mc-field">
                  <span className="mc-label">Hypothesis</span>
                  <textarea
                    className="mc-textarea"
                    value={expHypothesis}
                    onChange={(e) => setExpHypothesis(e.target.value)}
                    placeholder="Testable technical hypothesis"
                    required
                  />
                </label>
                <div className="mc-row">
                  <label className="mc-field">
                    <span className="mc-label">Success Metric</span>
                    <input
                      className="mc-input"
                      value={expMetric}
                      onChange={(e) => setExpMetric(e.target.value)}
                      placeholder="Quantitative benchmark target"
                      required
                    />
                  </label>
                  <label className="mc-field">
                    <span className="mc-label">Safety Gate</span>
                    <input
                      className="mc-input"
                      value={expSafety}
                      onChange={(e) => setExpSafety(e.target.value)}
                      placeholder="Required guardrail before promotion"
                      required
                    />
                  </label>
                </div>
                <div className="mc-actions">
                  <button type="submit" className="mc-btn mc-btn-primary" disabled={expBusy}>
                    {expBusy ? 'Registering…' : 'Register Experiment'}
                  </button>
                </div>
                {expError && (
                  <div className="mc-callout" data-tone="bad" role="alert">
                    {expError}
                  </div>
                )}
              </form>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}
