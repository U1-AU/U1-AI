import type {
  ModelBenchmarkSummary,
  ModelRecommendation,
  RecommendModelRequest,
  RoutingPolicyDefinition,
  RoutingPolicyName,
} from '../../shared/intelligenceRouter';

export type {
  ModelBenchmarkSummary,
  ModelRecommendation,
  RecommendModelRequest,
  RoutingPolicyDefinition,
  RoutingPolicyName,
};

// ---------------------------------------------------------------------------
// Error handling
// ---------------------------------------------------------------------------

export class MissionApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly issues?: unknown;

  constructor(message: string, status: number, code?: string, issues?: unknown) {
    super(message);
    this.name = 'MissionApiError';
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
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

  if (!res.ok) {
    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const errorMessage =
      obj && typeof obj.error === 'string' && obj.error.trim()
        ? obj.error.trim()
        : text.trim() || `Request failed with HTTP ${res.status}`;
    const code = obj && typeof obj.code === 'string' ? obj.code : undefined;
    const issues = obj ? obj.issues : undefined;
    throw new MissionApiError(errorMessage, res.status, code, issues);
  }

  if (parsed === null) {
    throw new MissionApiError(`Unexpected empty or non-JSON response (HTTP ${res.status})`, res.status);
  }

  return parsed as T;
}

// ---------------------------------------------------------------------------
// Trust Center types & helpers
// ---------------------------------------------------------------------------

export type DlpFindingKind =
  | 'api_key'
  | 'github_token'
  | 'aws_access_key'
  | 'private_key'
  | 'jwt'
  | 'credit_card'
  | 'tfn'
  | 'bearer_token'
  | 'webhook_url'
  | 'connection_string';

export type DlpConfidence = 'high' | 'medium';

export interface DlpFinding {
  kind: DlpFindingKind;
  confidence: DlpConfidence;
  label: string;
  start: number;
  end: number;
  maskedPreview: string;
}

export interface PreflightInput {
  destination: string;
  isLocal: boolean;
  model?: string;
  dataCategories?: string[];
  payloadText: string;
  projectLocalOnly?: boolean;
  explicitOverride?: boolean;
}

export type OutboundFlowDecision = 'allow' | 'allow_local' | 'allow_with_override' | 'deny';

export interface OutboundFlowResult {
  allowed: boolean;
  decision: OutboundFlowDecision;
  destination: string;
  isLocal: boolean;
  model?: string;
  dataCategories: string[];
  projectLocalOnly: boolean;
  findings: DlpFinding[];
  highConfidenceCount: number;
  redactedPreview: string;
  blockedReasons: string[];
  warnings: string[];
  requiresReview: boolean;
  inspectedAt: string;
}

export interface EmergencyStopEvent {
  type: 'engaged' | 'released';
  reason: string;
  actor: string;
  timestamp: string;
}

export interface EmergencyStopStatus {
  engaged: boolean;
  reason: string | null;
  actor: string | null;
  engagedAt: string | null;
  releasedAt: string | null;
  releasedBy: string | null;
  subscriberCount: number;
  history: EmergencyStopEvent[];
}

export interface EmergencyStopEngageResult {
  engaged: true;
  confirmationCode: string;
  notifiedSubscribers: number;
  status: EmergencyStopStatus;
}

export interface EmergencyStopReleaseResult {
  released: true;
  status: EmergencyStopStatus;
}

export type TradeMode = 'simulation' | 'live';
export type TradeSide = 'buy' | 'sell';

export interface TradeProposalInput {
  symbol: string;
  side: TradeSide;
  notionalUsd: number;
  mode?: TradeMode;
  liveExplicitlyApproved?: boolean;
  providerRulesVerified?: boolean;
  strategyId?: string;
  rationale?: string;
}

export interface TradeRiskLimitsInput {
  maxPositionPct: number;
  maxDailyLossPct: number;
  maxDrawdownPct: number;
  maxOrderUsd: number;
}

export interface PortfolioRiskStateInput {
  equityUsd: number;
  currentPositionUsd?: number;
  dailyLossPct: number;
  drawdownPct: number;
  emergencyStopEngaged?: boolean;
}

export interface RiskCheckInput {
  proposal: TradeProposalInput;
  limits: TradeRiskLimitsInput;
  state: PortfolioRiskStateInput;
}

export type TradeRiskViolationCode =
  | 'INVALID_INPUT'
  | 'EMERGENCY_STOP_ENGAGED'
  | 'LIVE_APPROVAL_REQUIRED'
  | 'PROVIDER_RULES_UNVERIFIED'
  | 'MAX_ORDER_USD_EXCEEDED'
  | 'MAX_POSITION_PCT_EXCEEDED'
  | 'MAX_DAILY_LOSS_PCT_EXCEEDED'
  | 'MAX_DRAWDOWN_PCT_EXCEEDED';

export interface TradeRiskViolation {
  code: TradeRiskViolationCode;
  message: string;
  limit?: number;
  observed?: number;
}

export interface TradeRiskDecision {
  allowed: boolean;
  mode: TradeMode;
  executionMode: TradeMode | 'blocked';
  violations: TradeRiskViolation[];
  metrics: {
    orderUsd: number;
    projectedPositionUsd: number;
    projectedPositionPct: number;
    dailyLossPct: number;
    drawdownPct: number;
  };
  disclaimer: string;
  evaluatedAt: string;
}

export type CrisisRegion = 'AU' | 'US' | 'UK' | 'NZ' | 'GLOBAL';

export type CrisisCategory =
  | 'self_harm_suicide'
  | 'acute_crisis_distress'
  | 'child_safety'
  | 'physical_danger_abuse'
  | 'medical_emergency';

export type CrisisSeverity = 'none' | 'moderate' | 'high' | 'critical';

export interface CrisisResource {
  name: string;
  contact: string;
  availability: string;
  description: string;
  url?: string;
  emergency?: boolean;
}

export interface CrisisSupportResult {
  detected: boolean;
  severity: CrisisSeverity;
  categories: CrisisCategory[];
  region: CrisisRegion;
  requestedRegion: string;
  resources: CrisisResource[];
  isInformationalReferralOnly: true;
  disclaimer: string;
  supportMessage: string | null;
}

export interface TrustStatusResponse {
  emergencyStop: EmergencyStopStatus;
  privacyLens: {
    dlpEnabled: boolean;
    blocksLocalToCloudViolations: boolean;
    redactsHighConfidenceSecrets: boolean;
  };
  financialRiskGate: {
    defaultMode: 'simulation';
    requiresExplicitLiveApproval: boolean;
    requiresVerifiedProviderRules: boolean;
  };
  humanSafety: {
    crisisDetectionEnabled: boolean;
    supportedRegions: CrisisRegion[];
    informationalReferralOnly: true;
  };
  cortex: {
    enabled: boolean;
    activeEntries: number;
    expiredEntries: number;
    conflictCount: number;
    byScope: Record<string, number>;
  };
}

export function getTrustStatus(): Promise<TrustStatusResponse> {
  return requestJson<TrustStatusResponse>('/api/trust/status');
}

export function runPreflight(input: PreflightInput): Promise<OutboundFlowResult> {
  return requestJson<OutboundFlowResult>('/api/trust/preflight', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function engageEmergencyStop(reason: string, actor: string): Promise<EmergencyStopEngageResult> {
  return requestJson<EmergencyStopEngageResult>('/api/trust/emergency-stop', {
    method: 'POST',
    body: JSON.stringify({ reason, actor }),
  });
}

export function releaseEmergencyStop(
  actor: string,
  confirmationCode: string,
): Promise<EmergencyStopReleaseResult> {
  return requestJson<EmergencyStopReleaseResult>('/api/trust/emergency-stop/release', {
    method: 'POST',
    body: JSON.stringify({ actor, confirmationCode }),
  });
}

export function runRiskCheck(input: RiskCheckInput): Promise<TradeRiskDecision> {
  return requestJson<TradeRiskDecision>('/api/trust/risk-check', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function runCrisisCheck(text: string, region: CrisisRegion | string = 'AU'): Promise<CrisisSupportResult> {
  return requestJson<CrisisSupportResult>('/api/trust/crisis-check', {
    method: 'POST',
    body: JSON.stringify({ text, region }),
  });
}

// ---------------------------------------------------------------------------
// Cortex Memory types & helpers
// ---------------------------------------------------------------------------

export type CortexSource = 'explicit_user' | 'accepted_review' | 'project_config';
export type CortexScope = 'global' | `project:${string}`;
export type CortexValue = string | number | boolean | Record<string, unknown> | unknown[];

export interface CortexEntry {
  id: string;
  scope: CortexScope;
  key: string;
  value: CortexValue;
  source: CortexSource;
  confidence: number;
  createdAt: number;
  updatedAt: number;
  expiresAt: number | null;
  note?: string;
}

export interface CortexConflict {
  scope: CortexScope;
  key: string;
  entries: CortexEntry[];
  preferred: CortexEntry;
  reason: string;
}

export interface ListCortexParams {
  scope?: CortexScope;
  includeGlobal?: boolean;
  key?: string;
  source?: CortexSource;
  temporarySession?: boolean;
  includeExpired?: boolean;
}

export interface ListCortexResponse {
  enabled: boolean;
  temporarySessionBypassed: boolean;
  entries: CortexEntry[];
  conflicts: CortexConflict[];
}

export interface AddCortexInput {
  scope: CortexScope;
  key: string;
  value: CortexValue;
  source: CortexSource;
  confidence?: number;
  expiresAt?: number | null;
  ttlMs?: number;
  note?: string;
  temporarySession?: boolean;
}

export interface AddCortexResponse {
  stored: boolean;
  entry: CortexEntry | null;
  reason?: string;
  conflicts?: CortexConflict[];
}

export interface DeleteCortexResponse {
  deleted: boolean;
  id: string;
  reason?: string;
}

export function listCortex(params: ListCortexParams = {}): Promise<ListCortexResponse> {
  const qs = new URLSearchParams();
  if (params.scope) qs.set('scope', params.scope);
  if (params.includeGlobal !== undefined) qs.set('includeGlobal', String(params.includeGlobal));
  if (params.key) qs.set('key', params.key);
  if (params.source) qs.set('source', params.source);
  if (params.temporarySession !== undefined) qs.set('temporarySession', String(params.temporarySession));
  if (params.includeExpired !== undefined) qs.set('includeExpired', String(params.includeExpired));
  const query = qs.toString();
  return requestJson<ListCortexResponse>(`/api/trust/cortex${query ? `?${query}` : ''}`);
}

export function addCortex(entry: AddCortexInput): Promise<AddCortexResponse> {
  return requestJson<AddCortexResponse>('/api/trust/cortex', {
    method: 'POST',
    body: JSON.stringify(entry),
  });
}

export function deleteCortex(id: string, temporarySession?: boolean): Promise<DeleteCortexResponse> {
  const qs = temporarySession !== undefined ? `?temporarySession=${String(temporarySession)}` : '';
  return requestJson<DeleteCortexResponse>(`/api/trust/cortex/${encodeURIComponent(id)}${qs}`, {
    method: 'DELETE',
  });
}

// ---------------------------------------------------------------------------
// Collective DAG types & helpers
// ---------------------------------------------------------------------------

export type TaskRole =
  | 'planner'
  | 'architect'
  | 'frontend'
  | 'backend'
  | 'security'
  | 'tester'
  | 'reviewer'
  | 'researcher'
  | 'release';

export type GraphStatus = 'active' | 'paused' | 'killed' | 'completed' | 'failed';

export type NodeStatus =
  | 'pending'
  | 'awaiting_approval'
  | 'running'
  | 'completed'
  | 'failed'
  | 'interrupted'
  | 'cancelled'
  | 'compensated';

export interface Approver {
  kind: 'human' | 'agent';
  id: string;
  reason?: string;
}

export interface TaskNode {
  graphId: string;
  id: string;
  title: string;
  role: TaskRole;
  dependsOn: string[];
  idempotencyKey: string;
  requiresApproval: boolean;
  approvedBy: string | null;
  approvedAt: number | null;
  approvalReason: string | null;
  maxRetries: number;
  retryCount: number;
  budgetUsd: number | null;
  spentUsd: number;
  compensatingAction: string | null;
  requiredCapabilities: string[];
  contractVersion: string | null;
  status: NodeStatus;
  assignedAgent: string | null;
  output: unknown;
  errorMessage: string | null;
  topoOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface TaskGraphSummary {
  id: string;
  title: string;
  status: GraphStatus;
  maxConcurrency: number;
  budgetCapUsd: number | null;
  spentUsd: number;
  killReason: string | null;
  createdAt: number;
  updatedAt: number;
  nodeCounts: Record<NodeStatus, number>;
  totalNodes: number;
}

export interface TaskGraph {
  id: string;
  title: string;
  status: GraphStatus;
  maxConcurrency: number;
  budgetCapUsd: number | null;
  spentUsd: number;
  killReason: string | null;
  createdAt: number;
  updatedAt: number;
  nodes: TaskNode[];
}

export interface TaskLease {
  graphId: string;
  nodeId: string;
  leaseToken: string;
  agentId: string;
  agentIdentity: {
    id: string;
    role?: TaskRole;
    capabilities?: string[];
    tokenId?: string;
  };
  acquiredAt: number;
  heartbeatAt: number;
  expiresAt: number;
}

export interface ReceiptChainVerification {
  valid: boolean;
  count: number;
  brokenAt?: number;
}

export interface ListCollectiveGraphsResponse {
  graphs: TaskGraphSummary[];
}

export interface CollectiveGraphDetailResponse {
  graph: TaskGraph;
  nodes: TaskNode[];
  readyNodes: TaskNode[];
  receiptChain: ReceiptChainVerification;
  activeLeases: TaskLease[];
}

export interface CollectiveGraphMutationResponse {
  graph: TaskGraph;
}

export interface ApproveCollectiveNodeResponse {
  node: TaskNode;
  receiptChain: ReceiptChainVerification;
}

export function listCollectiveGraphs(): Promise<ListCollectiveGraphsResponse> {
  return requestJson<ListCollectiveGraphsResponse>('/api/collective/graphs');
}

export function getCollectiveGraph(id: string): Promise<CollectiveGraphDetailResponse> {
  return requestJson<CollectiveGraphDetailResponse>(`/api/collective/graphs/${encodeURIComponent(id)}`);
}

export function pauseCollectiveGraph(
  id: string,
  options: { actor?: string; reason?: string } = {},
): Promise<CollectiveGraphMutationResponse> {
  return requestJson<CollectiveGraphMutationResponse>(`/api/collective/graphs/${encodeURIComponent(id)}/pause`, {
    method: 'POST',
    body: JSON.stringify(options),
  });
}

export function resumeCollectiveGraph(
  id: string,
  actor?: string,
): Promise<CollectiveGraphMutationResponse> {
  return requestJson<CollectiveGraphMutationResponse>(`/api/collective/graphs/${encodeURIComponent(id)}/resume`, {
    method: 'POST',
    body: JSON.stringify(actor ? { actor } : {}),
  });
}

export function killCollectiveGraph(
  id: string,
  reason: string,
  actor?: string,
): Promise<CollectiveGraphMutationResponse> {
  return requestJson<CollectiveGraphMutationResponse>(`/api/collective/graphs/${encodeURIComponent(id)}/kill`, {
    method: 'POST',
    body: JSON.stringify({ reason, ...(actor ? { actor } : {}) }),
  });
}

export function approveCollectiveNode(
  graphId: string,
  nodeId: string,
  approver: Approver,
): Promise<ApproveCollectiveNodeResponse> {
  return requestJson<ApproveCollectiveNodeResponse>(
    `/api/collective/graphs/${encodeURIComponent(graphId)}/nodes/${encodeURIComponent(nodeId)}/approve`,
    {
      method: 'POST',
      body: JSON.stringify({ approver }),
    },
  );
}

// ---------------------------------------------------------------------------
// Intelligence Router types & helpers
// ---------------------------------------------------------------------------

export interface RouterPoliciesResponse {
  activeDefault: RoutingPolicyName;
  policies: RoutingPolicyDefinition[];
}

export interface RouterBenchmarksResponse {
  benchmarks: ModelBenchmarkSummary[];
  modelsTracked: number;
  totalSamples: number;
}

export interface RecommendRouterInput extends RecommendModelRequest {
  useRecordedBenchmarks?: boolean;
}

export function getRouterPolicies(): Promise<RouterPoliciesResponse> {
  return requestJson<RouterPoliciesResponse>('/api/router/policies');
}

export function getRouterBenchmarks(modelId?: string): Promise<RouterBenchmarksResponse> {
  const qs = modelId?.trim() ? `?modelId=${encodeURIComponent(modelId.trim())}` : '';
  return requestJson<RouterBenchmarksResponse>(`/api/router/benchmarks${qs}`);
}

export function recommendRouterModel(input: RecommendRouterInput): Promise<ModelRecommendation> {
  return requestJson<ModelRecommendation>('/api/router/recommend', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// Evidence Lab types & helpers
// ---------------------------------------------------------------------------

export type SymbolKind = 'function' | 'class' | 'interface' | 'type' | 'enum' | 'const' | 'method';

export interface SymbolSearchResult {
  name: string;
  kind: SymbolKind;
  file: string;
  line: number;
  exported: boolean;
  signature: string;
  score: number;
  fileHash: string;
}

export interface ContextSnippet {
  file: string;
  hash: string;
  startLine: number;
  endLine: number;
  score: number;
  matchedSymbols: string[];
  snippet: string;
}

export interface ContextPack {
  query: string;
  root: string;
  maxChars: number;
  totalChars: number;
  truncated: boolean;
  snippets: ContextSnippet[];
  fileHashes: Record<string, string>;
}

export interface SyncResult {
  root: string;
  totalFiles: number;
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  skipped: number;
  totalSymbols: number;
  durationMs: number;
}

export interface IndexStats {
  root: string;
  fileCount: number;
  symbolCount: number;
  edgeCount: number;
  lastSyncedAt: number | null;
}

export interface IndexWorkspaceResponse {
  root: string;
  sync: SyncResult;
  stats: IndexStats;
  topSymbols: SymbolSearchResult[];
}

export interface SearchEvidenceResponse {
  root: string;
  query: string;
  symbols: SymbolSearchResult[];
  contextPack?: ContextPack;
}

export type EvidenceOutcome =
  | 'not_evaluated'
  | 'incomplete'
  | 'failed'
  | 'timed_out'
  | 'regression'
  | 'fail_to_pass'
  | 'pass_to_pass'
  | 'baseline_unknown'
  | 'review_required';

export interface IntegrityWarning {
  path: string;
  category:
    | 'test_surface'
    | 'ci_workflow'
    | 'package_manifest'
    | 'lockfile'
    | 'security_config'
    | 'build_or_lint_config';
  severity: 'warning' | 'high';
  message: string;
  advisory: string;
}

export interface EvidencePassport {
  schemaVersion: '1.0';
  id: string;
  createdAt: string;
  baseCommit: string;
  workspaceName?: string;
  environment: {
    platform: string;
    osRelease: string;
    arch: string;
    nodeVersion: string;
  };
  model: {
    provider: string;
    model: string;
    version?: string;
  };
  changedFiles: Array<{
    path: string;
    status: 'added' | 'modified' | 'deleted' | 'renamed';
    sha256: string | null;
    bytes?: number;
    added?: number;
    removed?: number;
  }>;
  baselineCheck: {
    command: string;
    exitCode: number | null;
    timedOut: boolean;
    durationMs: number;
    output: string;
  } | null;
  candidateCheck: {
    command: string;
    exitCode: number | null;
    timedOut: boolean;
    durationMs: number;
    output: string;
  } | null;
  metrics: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    costUsd?: number;
    durationMs?: number;
  };
  outcome: EvidenceOutcome;
  outcomeLabel: string;
  warningSignals: IntegrityWarning[];
  warningDisclaimer: string;
  manifestDigest: string;
  signature?: {
    algorithm: 'hmac-sha256';
    keyId?: string;
    value: string;
    signedAt: string;
  };
}

export interface ListPassportsResponse {
  passports: EvidencePassport[];
}

export interface PassportVerificationResult {
  valid: boolean;
  digestValid: boolean;
  signatureValid: boolean | null;
  expectedDigest: string;
  actualDigest: string;
  errors: string[];
}

export function indexWorkspace(
  root: string,
  options: { topSymbolsLimit?: number; maxFileBytes?: number } = {},
): Promise<IndexWorkspaceResponse> {
  return requestJson<IndexWorkspaceResponse>('/api/evidence/index', {
    method: 'POST',
    body: JSON.stringify({ root, ...options }),
  });
}

export function searchEvidenceIndex(
  query: string,
  root?: string,
  options: { limit?: number; maxChars?: number; includeContext?: boolean } = {},
): Promise<SearchEvidenceResponse> {
  const qs = new URLSearchParams();
  qs.set('q', query);
  if (root?.trim()) qs.set('root', root.trim());
  if (options.limit !== undefined) qs.set('limit', String(options.limit));
  if (options.maxChars !== undefined) qs.set('maxChars', String(options.maxChars));
  if (options.includeContext !== undefined) qs.set('includeContext', String(options.includeContext));
  return requestJson<SearchEvidenceResponse>(`/api/evidence/search?${qs.toString()}`);
}

export function listPassports(
  filters: { limit?: number; outcome?: EvidenceOutcome; baseCommit?: string } = {},
): Promise<ListPassportsResponse> {
  const qs = new URLSearchParams();
  if (filters.limit !== undefined) qs.set('limit', String(filters.limit));
  if (filters.outcome) qs.set('outcome', filters.outcome);
  if (filters.baseCommit?.trim()) qs.set('baseCommit', filters.baseCommit.trim());
  const query = qs.toString();
  return requestJson<ListPassportsResponse>(`/api/evidence/passports${query ? `?${query}` : ''}`);
}

export function verifyPassportById(
  id: string,
  secretKey?: string,
): Promise<PassportVerificationResult> {
  const body: { id: string; secretKey?: string } = { id };
  if (secretKey?.trim()) {
    body.secretKey = secretKey.trim();
  }
  return requestJson<PassportVerificationResult>('/api/evidence/passports/verify', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
