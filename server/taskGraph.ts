import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

/**
 * U1 Collective Durable Task DAG & Event-Sourced Execution Engine.
 *
 * Covers:
 * - U1-0027 / U1-0227 / U1-0228: Task durability, deduplication, and transaction integrity
 * - U1-0607..U1-0616: Durable execution, event-sourced history, transactional execution,
 *   compensating actions, A2A typed contracts, distributed leases, capability negotiation,
 *   dynamic replanning, and autonomy reliability limits
 * - U1-0618..U1-0620: Agent-specific identities, short-lived capability tokens, tool contract verification
 * - U1-0624..U1-0625: SHA-256 tamper-evident receipt chain and independent human-only policy enforcement
 */

export const TASK_ROLES = [
  'planner',
  'architect',
  'frontend',
  'backend',
  'security',
  'tester',
  'reviewer',
  'researcher',
  'release',
] as const;

export type TaskRole = (typeof TASK_ROLES)[number];

export const GRAPH_STATUSES = ['active', 'paused', 'killed', 'completed', 'failed'] as const;
export type GraphStatus = (typeof GRAPH_STATUSES)[number];

export const NODE_STATUSES = [
  'pending',
  'awaiting_approval',
  'running',
  'completed',
  'failed',
  'interrupted',
  'cancelled',
  'compensated',
] as const;
export type NodeStatus = (typeof NODE_STATUSES)[number];

export const TaskRoleSchema = z.enum(TASK_ROLES);

export const TaskNodeSpecSchema = z.object({
  id: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(400),
  role: TaskRoleSchema,
  dependsOn: z.array(z.string().trim().min(1).max(200)).default([]),
  idempotencyKey: z.string().trim().min(1).max(300),
  requiresApproval: z.boolean().optional(),
  maxRetries: z.number().int().min(0).max(50).optional(),
  budgetUsd: z.number().min(0).max(100_000).optional(),
  compensatingAction: z.string().trim().min(1).max(1000).optional(),
  requiredCapabilities: z.array(z.string().trim().min(1).max(120)).max(64).optional(),
  contractVersion: z.string().trim().min(1).max(64).optional(),
});

export type TaskNodeSpec = z.input<typeof TaskNodeSpecSchema>;

export const CreateGraphInputSchema = z.object({
  id: z.string().trim().min(1).max(200).optional(),
  title: z.string().trim().min(1).max(400),
  maxConcurrency: z.number().int().min(1).max(64).default(4),
  budgetCapUsd: z.number().min(0).max(1_000_000).optional(),
  nodes: z.array(TaskNodeSpecSchema).min(1).max(500),
});

export type CreateGraphInput = z.input<typeof CreateGraphInputSchema>;

export const ApproverSchema = z.object({
  kind: z.enum(['human', 'agent']),
  id: z.string().trim().min(1).max(200),
  reason: z.string().trim().max(1000).optional(),
});

export type Approver = z.infer<typeof ApproverSchema>;

export const AgentIdentitySchema = z.object({
  id: z.string().trim().min(1).max(200),
  role: TaskRoleSchema.optional(),
  capabilities: z.array(z.string().trim().min(1).max(120)).max(64).optional(),
  tokenId: z.string().trim().min(1).max(200).optional(),
});

export type AgentIdentity = z.infer<typeof AgentIdentitySchema>;
export type AgentIdentityInput = string | AgentIdentity;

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
  agentIdentity: AgentIdentity;
  acquiredAt: number;
  heartbeatAt: number;
  expiresAt: number;
}

export interface TaskGraphEvent {
  seq: number;
  graphId: string;
  graphSeq: number;
  nodeId: string | null;
  eventType: string;
  actor: string;
  payload: Record<string, unknown>;
  createdAt: number;
  prevHash: string;
  entryHash: string;
}

export interface ReceiptChainVerification {
  valid: boolean;
  count: number;
  brokenAt?: number;
}

export interface SideEffectReceipt<T = unknown> {
  idempotencyKey: string;
  alreadyExecuted: boolean;
  executed: boolean;
  status: 'completed' | 'failed';
  outcome: T;
  recordedAt: number;
  receiptHash: string;
  graphId: string | null;
  nodeId: string | null;
}

export interface ReclaimedLease {
  graphId: string;
  nodeId: string;
  previousAgent: string;
  expiredAt: number;
  nextStatus: 'pending' | 'interrupted';
  retryCount: number;
}

export interface InterruptedNodeRecord {
  graphId: string;
  nodeId: string;
  previousAgent: string | null;
}

export interface CompensatingStep {
  nodeId: string;
  title: string;
  role: TaskRole;
  topoOrder: number;
  idempotencyKey: string;
  compensatingAction: string;
}

export interface CapabilityTokenClaims {
  tokenId: string;
  agentId: string;
  graphId: string;
  nodeId: string;
  scopes: string[];
  issuedAt: number;
  expiresAt: number;
}

export interface TransitionNodeOptions {
  actor?: string;
  leaseToken?: string;
  output?: unknown;
  error?: string;
  spentUsd?: number;
  nowMs?: number;
}

export interface RecordSideEffectMeta {
  graphId?: string;
  nodeId?: string;
  status?: 'completed' | 'failed';
  actor?: string;
  nowMs?: number;
}

export interface ReplanGraphInput {
  addNodes?: TaskNodeSpec[];
  cancelNodeIds?: string[];
  actor?: string;
  nowMs?: number;
}

export class CyclicDependencyError extends Error {
  readonly code = 'CYCLIC_DEPENDENCY';
  readonly cycle?: string[];
  readonly missingDependencies?: Array<{ nodeId: string; missingId: string }>;

  constructor(
    message: string,
    details?: { cycle?: string[]; missingDependencies?: Array<{ nodeId: string; missingId: string }> },
  ) {
    super(message);
    this.name = 'CyclicDependencyError';
    this.cycle = details?.cycle;
    this.missingDependencies = details?.missingDependencies;
  }
}

export class PolicyViolationError extends Error {
  readonly code = 'POLICY_VIOLATION';

  constructor(message: string) {
    super(message);
    this.name = 'PolicyViolationError';
  }
}

export class LeaseConflictError extends Error {
  readonly code = 'LEASE_CONFLICT';

  constructor(message: string) {
    super(message);
    this.name = 'LeaseConflictError';
  }
}

export class NotFoundError extends Error {
  readonly code = 'NOT_FOUND';

  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class InvalidStateError extends Error {
  readonly code = 'INVALID_STATE';

  constructor(message: string) {
    super(message);
    this.name = 'InvalidStateError';
  }
}

export const GENESIS_HASH = '0'.repeat(64);

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS graphs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    status TEXT NOT NULL,
    max_concurrency INTEGER NOT NULL,
    budget_cap_usd REAL,
    spent_usd REAL NOT NULL DEFAULT 0,
    kill_reason TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS nodes (
    graph_id TEXT NOT NULL,
    id TEXT NOT NULL,
    title TEXT NOT NULL,
    role TEXT NOT NULL,
    depends_on_json TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    requires_approval INTEGER NOT NULL DEFAULT 0,
    approved_by TEXT,
    approved_at INTEGER,
    approval_reason TEXT,
    max_retries INTEGER NOT NULL DEFAULT 0,
    retry_count INTEGER NOT NULL DEFAULT 0,
    budget_usd REAL,
    spent_usd REAL NOT NULL DEFAULT 0,
    compensating_action TEXT,
    required_capabilities_json TEXT NOT NULL DEFAULT '[]',
    contract_version TEXT,
    status TEXT NOT NULL,
    assigned_agent TEXT,
    output_json TEXT,
    error_message TEXT,
    topo_order INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (graph_id, id),
    FOREIGN KEY (graph_id) REFERENCES graphs(id) ON DELETE CASCADE
  ) STRICT;

  CREATE TABLE IF NOT EXISTS events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    graph_id TEXT NOT NULL,
    graph_seq INTEGER NOT NULL,
    node_id TEXT,
    event_type TEXT NOT NULL,
    actor TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    prev_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL,
    UNIQUE (graph_id, graph_seq),
    FOREIGN KEY (graph_id) REFERENCES graphs(id) ON DELETE CASCADE
  ) STRICT;

  CREATE TABLE IF NOT EXISTS leases (
    graph_id TEXT NOT NULL,
    node_id TEXT NOT NULL,
    lease_token TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    agent_identity_json TEXT NOT NULL,
    acquired_at INTEGER NOT NULL,
    heartbeat_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    PRIMARY KEY (graph_id, node_id),
    FOREIGN KEY (graph_id, node_id) REFERENCES nodes(graph_id, id) ON DELETE CASCADE
  ) STRICT;

  CREATE TABLE IF NOT EXISTS idempotency_receipts (
    idempotency_key TEXT PRIMARY KEY,
    graph_id TEXT,
    node_id TEXT,
    status TEXT NOT NULL,
    outcome_json TEXT NOT NULL,
    recorded_at INTEGER NOT NULL,
    receipt_hash TEXT NOT NULL
  ) STRICT;

  CREATE INDEX IF NOT EXISTS idx_nodes_graph_status ON nodes (graph_id, status, topo_order);
  CREATE INDEX IF NOT EXISTS idx_events_graph_seq ON events (graph_id, graph_seq);
  CREATE INDEX IF NOT EXISTS idx_leases_expires ON leases (expires_at);
`;

const VALID_TRANSITIONS: Record<NodeStatus, ReadonlySet<NodeStatus>> = {
  pending: new Set(['running', 'awaiting_approval', 'cancelled', 'failed', 'completed']),
  awaiting_approval: new Set(['pending', 'cancelled', 'failed']),
  running: new Set(['completed', 'failed', 'interrupted', 'cancelled']),
  completed: new Set(['compensated']),
  failed: new Set(['pending', 'cancelled']),
  interrupted: new Set(['pending', 'cancelled', 'failed']),
  cancelled: new Set([]),
  compensated: new Set([]),
};

function computeEventHash(input: {
  graphId: string;
  graphSeq: number;
  nodeId: string | null;
  eventType: string;
  actor: string;
  payloadJson: string;
  createdAt: number;
  prevHash: string;
}): string {
  const canonical = JSON.stringify([
    input.graphId,
    input.graphSeq,
    input.nodeId,
    input.eventType,
    input.actor,
    input.payloadJson,
    input.createdAt,
    input.prevHash,
  ]);
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function computeReceiptHash(idempotencyKey: string, status: string, outcomeJson: string): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify([idempotencyKey, status, outcomeJson]))
    .digest('hex');
}

function normalizeAgentIdentity(input: AgentIdentityInput): AgentIdentity {
  if (typeof input === 'string') {
    const id = input.trim();
    if (!id) throw new PolicyViolationError('Agent identity must be a non-empty string.');
    return { id };
  }
  return AgentIdentitySchema.parse(input);
}

/**
 * Validates that a set of task nodes forms a valid DAG with no duplicate IDs,
 * no missing dependency references, and no cycles. Returns topological order map
 * (`nodeId -> topoIndex`).
 */
export function validateAndSortDag(nodes: Array<{ id: string; dependsOn: string[] }>): Map<string, number> {
  const byId = new Map<string, { id: string; dependsOn: string[] }>();
  for (const node of nodes) {
    if (byId.has(node.id)) {
      throw new InvalidStateError(`Duplicate node ID "${node.id}" in task graph.`);
    }
    byId.set(node.id, node);
  }

  const missing: Array<{ nodeId: string; missingId: string }> = [];
  for (const node of nodes) {
    for (const depId of node.dependsOn) {
      if (depId === node.id) {
        throw new CyclicDependencyError(`Cyclic dependency detected: node "${node.id}" depends on itself.`, {
          cycle: [node.id, node.id],
        });
      }
      if (!byId.has(depId)) {
        missing.push({ nodeId: node.id, missingId: depId });
      }
    }
  }
  if (missing.length > 0) {
    const detail = missing.map((m) => `${m.nodeId} -> ${m.missingId}`).join(', ');
    throw new CyclicDependencyError(`Missing dependency references in task graph: ${detail}`, {
      missingDependencies: missing,
    });
  }

  // Kahn's algorithm preserving declaration order among ready peers
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const node of nodes) {
    const uniqueDeps = Array.from(new Set(node.dependsOn));
    inDegree.set(node.id, uniqueDeps.length);
    for (const depId of uniqueDeps) {
      const list = dependents.get(depId) ?? [];
      list.push(node.id);
      dependents.set(depId, list);
    }
  }

  const queue: string[] = [];
  for (const node of nodes) {
    if ((inDegree.get(node.id) ?? 0) === 0) queue.push(node.id);
  }

  const order = new Map<string, number>();
  let idx = 0;
  while (queue.length > 0) {
    const current = queue.shift()!;
    order.set(current, idx++);
    for (const next of dependents.get(current) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  if (order.size !== nodes.length) {
    const cycle = findCyclePath(nodes, order);
    throw new CyclicDependencyError(`Cyclic dependency detected in task graph: ${cycle.join(' -> ')}`, {
      cycle,
    });
  }

  return order;
}

function findCyclePath(nodes: Array<{ id: string; dependsOn: string[] }>, resolved: Map<string, number>): string[] {
  const remaining = new Map<string, string[]>();
  for (const node of nodes) {
    if (!resolved.has(node.id)) {
      remaining.set(
        node.id,
        node.dependsOn.filter((dep) => !resolved.has(dep)),
      );
    }
  }

  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];

  const dfs = (id: string): string[] | null => {
    state.set(id, 1);
    stack.push(id);
    for (const dep of remaining.get(id) ?? []) {
      const s = state.get(dep) ?? 0;
      if (s === 1) {
        const start = stack.indexOf(dep);
        return [...stack.slice(start), dep];
      }
      if (s === 0) {
        const found = dfs(dep);
        if (found) return found;
      }
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };

  for (const id of remaining.keys()) {
    if ((state.get(id) ?? 0) === 0) {
      const found = dfs(id);
      if (found) return found;
    }
  }
  return Array.from(remaining.keys());
}

function emptyNodeCounts(): Record<NodeStatus, number> {
  return {
    pending: 0,
    awaiting_approval: 0,
    running: 0,
    completed: 0,
    failed: 0,
    interrupted: 0,
    cancelled: 0,
    compensated: 0,
  };
}

function mapNodeRow(row: Record<string, unknown>): TaskNode {
  return {
    graphId: String(row.graph_id),
    id: String(row.id),
    title: String(row.title),
    role: String(row.role) as TaskRole,
    dependsOn: JSON.parse(String(row.depends_on_json)) as string[],
    idempotencyKey: String(row.idempotency_key),
    requiresApproval: Number(row.requires_approval) === 1,
    approvedBy: row.approved_by === null || row.approved_by === undefined ? null : String(row.approved_by),
    approvedAt: row.approved_at === null || row.approved_at === undefined ? null : Number(row.approved_at),
    approvalReason:
      row.approval_reason === null || row.approval_reason === undefined ? null : String(row.approval_reason),
    maxRetries: Number(row.max_retries),
    retryCount: Number(row.retry_count),
    budgetUsd: row.budget_usd === null || row.budget_usd === undefined ? null : Number(row.budget_usd),
    spentUsd: Number(row.spent_usd),
    compensatingAction:
      row.compensating_action === null || row.compensating_action === undefined
        ? null
        : String(row.compensating_action),
    requiredCapabilities: JSON.parse(String(row.required_capabilities_json)) as string[],
    contractVersion:
      row.contract_version === null || row.contract_version === undefined ? null : String(row.contract_version),
    status: String(row.status) as NodeStatus,
    assignedAgent: row.assigned_agent === null || row.assigned_agent === undefined ? null : String(row.assigned_agent),
    output: row.output_json === null || row.output_json === undefined ? null : JSON.parse(String(row.output_json)),
    errorMessage: row.error_message === null || row.error_message === undefined ? null : String(row.error_message),
    topoOrder: Number(row.topo_order),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function mapLeaseRow(row: Record<string, unknown>): TaskLease {
  return {
    graphId: String(row.graph_id),
    nodeId: String(row.node_id),
    leaseToken: String(row.lease_token),
    agentId: String(row.agent_id),
    agentIdentity: JSON.parse(String(row.agent_identity_json)) as AgentIdentity,
    acquiredAt: Number(row.acquired_at),
    heartbeatAt: Number(row.heartbeat_at),
    expiresAt: Number(row.expires_at),
  };
}

function mapEventRow(row: Record<string, unknown>): TaskGraphEvent {
  return {
    seq: Number(row.seq),
    graphId: String(row.graph_id),
    graphSeq: Number(row.graph_seq),
    nodeId: row.node_id === null || row.node_id === undefined ? null : String(row.node_id),
    eventType: String(row.event_type),
    actor: String(row.actor),
    payload: JSON.parse(String(row.payload_json)) as Record<string, unknown>,
    createdAt: Number(row.created_at),
    prevHash: String(row.prev_hash),
    entryHash: String(row.entry_hash),
  };
}

export class TaskGraphStore {
  readonly dbPath: string;
  private db: DatabaseSync;
  private readonly tokenSecret: Buffer;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    try {
      this.db.exec(SCHEMA);
      if (dbPath !== ':memory:') {
        for (const suffix of ['', '-wal', '-shm']) {
          if (fs.existsSync(dbPath + suffix)) {
            fs.chmodSync(dbPath + suffix, 0o600);
          }
        }
      }
    } catch (error) {
      this.db.close();
      throw error;
    }
    this.tokenSecret = crypto.randomBytes(32);
  }

  close(): void {
    this.db.close();
  }

  private runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private appendEventInternal(params: {
    graphId: string;
    nodeId?: string | null;
    eventType: string;
    actor: string;
    payload?: Record<string, unknown>;
    createdAt?: number;
  }): TaskGraphEvent {
    const last = this.db
      .prepare('SELECT graph_seq, entry_hash FROM events WHERE graph_id = ? ORDER BY graph_seq DESC LIMIT 1')
      .get(params.graphId) as { graph_seq: number; entry_hash: string } | undefined;

    const graphSeq = last ? Number(last.graph_seq) + 1 : 1;
    const prevHash = last ? String(last.entry_hash) : GENESIS_HASH;
    const createdAt = params.createdAt ?? Date.now();
    const nodeId = params.nodeId ?? null;
    const payload = params.payload ?? {};
    const payloadJson = JSON.stringify(payload);
    const entryHash = computeEventHash({
      graphId: params.graphId,
      graphSeq,
      nodeId,
      eventType: params.eventType,
      actor: params.actor,
      payloadJson,
      createdAt,
      prevHash,
    });

    const result = this.db
      .prepare(
        `INSERT INTO events (graph_id, graph_seq, node_id, event_type, actor, payload_json, created_at, prev_hash, entry_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        params.graphId,
        graphSeq,
        nodeId,
        params.eventType,
        params.actor,
        payloadJson,
        createdAt,
        prevHash,
        entryHash,
      );

    return {
      seq: Number(result.lastInsertRowid),
      graphId: params.graphId,
      graphSeq,
      nodeId,
      eventType: params.eventType,
      actor: params.actor,
      payload,
      createdAt,
      prevHash,
      entryHash,
    };
  }

  private requireGraphRow(graphId: string): Record<string, unknown> {
    const row = this.db.prepare('SELECT * FROM graphs WHERE id = ?').get(graphId) as
      | Record<string, unknown>
      | undefined;
    if (!row) throw new NotFoundError(`Task graph "${graphId}" not found.`);
    return row;
  }

  private requireNodeRow(graphId: string, nodeId: string): Record<string, unknown> {
    this.requireGraphRow(graphId);
    const row = this.db
      .prepare('SELECT * FROM nodes WHERE graph_id = ? AND id = ?')
      .get(graphId, nodeId) as Record<string, unknown> | undefined;
    if (!row) throw new NotFoundError(`Task node "${nodeId}" not found in graph "${graphId}".`);
    return row;
  }

  /**
   * Validates DAG acyclicity and dependency integrity, persists the graph, its nodes,
   * and its genesis SHA-256 receipt event atomically.
   */
  createGraph(input: CreateGraphInput, actor = 'system', nowMs = Date.now()): TaskGraph {
    const parsed = CreateGraphInputSchema.parse(input);
    const graphId = parsed.id ?? crypto.randomUUID();
    const topoOrder = validateAndSortDag(parsed.nodes);

    return this.runInTransaction(() => {
      const existing = this.db.prepare('SELECT id FROM graphs WHERE id = ?').get(graphId);
      if (existing) {
        throw new InvalidStateError(`Task graph "${graphId}" already exists.`);
      }

      this.db
        .prepare(
          `INSERT INTO graphs (id, title, status, max_concurrency, budget_cap_usd, spent_usd, kill_reason, created_at, updated_at)
           VALUES (?, ?, 'active', ?, ?, 0, NULL, ?, ?)`,
        )
        .run(graphId, parsed.title, parsed.maxConcurrency, parsed.budgetCapUsd ?? null, nowMs, nowMs);

      const insertNode = this.db.prepare(
        `INSERT INTO nodes (
          graph_id, id, title, role, depends_on_json, idempotency_key,
          requires_approval, approved_by, approved_at, approval_reason,
          max_retries, retry_count, budget_usd, spent_usd, compensating_action,
          required_capabilities_json, contract_version, status, assigned_agent,
          output_json, error_message, topo_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, 0, ?, 0, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?)`,
      );

      for (const spec of parsed.nodes) {
        const uniqueDeps = Array.from(new Set(spec.dependsOn));
        const requiresApproval = spec.requiresApproval ? 1 : 0;
        const initialStatus: NodeStatus = requiresApproval ? 'awaiting_approval' : 'pending';
        insertNode.run(
          graphId,
          spec.id,
          spec.title,
          spec.role,
          JSON.stringify(uniqueDeps),
          spec.idempotencyKey,
          requiresApproval,
          spec.maxRetries ?? 0,
          spec.budgetUsd ?? null,
          spec.compensatingAction ?? null,
          JSON.stringify(spec.requiredCapabilities ?? []),
          spec.contractVersion ?? null,
          initialStatus,
          topoOrder.get(spec.id)!,
          nowMs,
          nowMs,
        );
      }

      this.appendEventInternal({
        graphId,
        eventType: 'graph.created',
        actor,
        payload: {
          title: parsed.title,
          maxConcurrency: parsed.maxConcurrency,
          budgetCapUsd: parsed.budgetCapUsd ?? null,
          nodeCount: parsed.nodes.length,
          nodeIds: parsed.nodes.map((n) => n.id),
        },
        createdAt: nowMs,
      });

      return this.getGraph(graphId)!;
    });
  }

  getGraph(graphId: string): TaskGraph | null {
    const graphRow = this.db.prepare('SELECT * FROM graphs WHERE id = ?').get(graphId) as
      | Record<string, unknown>
      | undefined;
    if (!graphRow) return null;

    const nodeRows = this.db
      .prepare('SELECT * FROM nodes WHERE graph_id = ? ORDER BY topo_order ASC, id ASC')
      .all(graphId) as Record<string, unknown>[];

    return {
      id: String(graphRow.id),
      title: String(graphRow.title),
      status: String(graphRow.status) as GraphStatus,
      maxConcurrency: Number(graphRow.max_concurrency),
      budgetCapUsd:
        graphRow.budget_cap_usd === null || graphRow.budget_cap_usd === undefined
          ? null
          : Number(graphRow.budget_cap_usd),
      spentUsd: Number(graphRow.spent_usd),
      killReason: graphRow.kill_reason === null || graphRow.kill_reason === undefined ? null : String(graphRow.kill_reason),
      createdAt: Number(graphRow.created_at),
      updatedAt: Number(graphRow.updated_at),
      nodes: nodeRows.map(mapNodeRow),
    };
  }

  listGraphs(): TaskGraphSummary[] {
    const graphRows = this.db
      .prepare('SELECT * FROM graphs ORDER BY created_at DESC, id ASC')
      .all() as Record<string, unknown>[];

    const countStmt = this.db.prepare('SELECT status, COUNT(*) AS cnt FROM nodes WHERE graph_id = ? GROUP BY status');

    return graphRows.map((row) => {
      const id = String(row.id);
      const counts = emptyNodeCounts();
      const statusRows = countStmt.all(id) as Array<{ status: string; cnt: number }>;
      let totalNodes = 0;
      for (const sr of statusRows) {
        const s = String(sr.status) as NodeStatus;
        const c = Number(sr.cnt);
        if (s in counts) counts[s] = c;
        totalNodes += c;
      }
      return {
        id,
        title: String(row.title),
        status: String(row.status) as GraphStatus,
        maxConcurrency: Number(row.max_concurrency),
        budgetCapUsd:
          row.budget_cap_usd === null || row.budget_cap_usd === undefined ? null : Number(row.budget_cap_usd),
        spentUsd: Number(row.spent_usd),
        killReason: row.kill_reason === null || row.kill_reason === undefined ? null : String(row.kill_reason),
        createdAt: Number(row.created_at),
        updatedAt: Number(row.updated_at),
        nodeCounts: counts,
        totalNodes,
      };
    });
  }

  getNode(graphId: string, nodeId: string): TaskNode | null {
    const row = this.db
      .prepare('SELECT * FROM nodes WHERE graph_id = ? AND id = ?')
      .get(graphId, nodeId) as Record<string, unknown> | undefined;
    return row ? mapNodeRow(row) : null;
  }

  getActiveLeases(graphId: string, nowMs = Date.now()): TaskLease[] {
    this.requireGraphRow(graphId);
    const rows = this.db
      .prepare('SELECT * FROM leases WHERE graph_id = ? AND expires_at > ? ORDER BY acquired_at ASC')
      .all(graphId, nowMs) as Record<string, unknown>[];
    return rows.map(mapLeaseRow);
  }

  /**
   * Returns runnable pending nodes whose dependencies are all `completed`, respecting
   * `maxConcurrency`, graph `paused`/`killed` states, human approval gates, and budget cap.
   */
  readyNodes(graphId: string, nowMs = Date.now()): TaskNode[] {
    const graph = this.getGraph(graphId);
    if (!graph) throw new NotFoundError(`Task graph "${graphId}" not found.`);
    if (graph.status !== 'active') return [];

    const runningCount = graph.nodes.filter((n) => n.status === 'running').length;
    const availableSlots = Math.max(0, graph.maxConcurrency - runningCount);
    if (availableSlots === 0) return [];

    if (graph.budgetCapUsd !== null && graph.spentUsd >= graph.budgetCapUsd) {
      return [];
    }

    const activeLeases = new Set(
      (
        this.db
          .prepare('SELECT node_id FROM leases WHERE graph_id = ? AND expires_at > ?')
          .all(graphId, nowMs) as Array<{ node_id: string }>
      ).map((r) => String(r.node_id)),
    );

    const statusById = new Map<string, NodeStatus>(graph.nodes.map((n) => [n.id, n.status]));
    const ready: TaskNode[] = [];
    let projectedSpend = graph.spentUsd;

    for (const node of graph.nodes) {
      if (ready.length >= availableSlots) break;
      if (node.status !== 'pending') continue;
      if (node.requiresApproval && !node.approvedBy) continue;
      if (activeLeases.has(node.id)) continue;

      const depsCompleted = node.dependsOn.every((depId) => statusById.get(depId) === 'completed');
      if (!depsCompleted) continue;

      if (graph.budgetCapUsd !== null && node.budgetUsd !== null) {
        if (projectedSpend + node.budgetUsd > graph.budgetCapUsd) continue;
        projectedSpend += node.budgetUsd;
      }

      ready.push(node);
    }

    return ready;
  }

  /**
   * Atomically acquires an exclusive time-bounded lease on a node for an agent identity.
   * Prevents conflicting concurrent writes and enforces DAG readiness, approval gates,
   * capability negotiation, concurrency limits, and budget caps.
   */
  acquireLease(
    graphId: string,
    nodeId: string,
    agentIdentity: AgentIdentityInput,
    ttlMs: number,
    nowMs = Date.now(),
  ): TaskLease {
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new InvalidStateError('Lease ttlMs must be a positive number.');
    }
    const identity = normalizeAgentIdentity(agentIdentity);

    return this.runInTransaction(() => {
      const graphRow = this.requireGraphRow(graphId);
      const graphStatus = String(graphRow.status) as GraphStatus;
      if (graphStatus !== 'active') {
        throw new InvalidStateError(`Cannot acquire lease while graph "${graphId}" is "${graphStatus}".`);
      }

      const node = mapNodeRow(this.requireNodeRow(graphId, nodeId));
      if (node.requiresApproval && !node.approvedBy) {
        throw new PolicyViolationError(
          `Node "${nodeId}" requires independent human approval before an agent can execute it.`,
        );
      }

      if (node.status === 'running') {
        const existingLease = this.db
          .prepare('SELECT * FROM leases WHERE graph_id = ? AND node_id = ?')
          .get(graphId, nodeId) as Record<string, unknown> | undefined;
        if (existingLease && Number(existingLease.expires_at) > nowMs) {
          throw new LeaseConflictError(
            `Node "${nodeId}" already has an active lease held by "${String(existingLease.agent_id)}".`,
          );
        }
        // Lease expired: clean it up before taking over only if retries allow; otherwise require reclaim/reconcile
        if (existingLease) {
          this.db.prepare('DELETE FROM leases WHERE graph_id = ? AND node_id = ?').run(graphId, nodeId);
        }
        throw new LeaseConflictError(
          `Node "${nodeId}" is in "running" state with an expired lease; reclaim or reconcile before acquiring a new lease.`,
        );
      }

      if (node.status !== 'pending') {
        throw new InvalidStateError(`Cannot acquire lease for node "${nodeId}" in status "${node.status}".`);
      }

      // Check existing lease table guard
      const existingLease = this.db
        .prepare('SELECT * FROM leases WHERE graph_id = ? AND node_id = ?')
        .get(graphId, nodeId) as Record<string, unknown> | undefined;
      if (existingLease) {
        if (Number(existingLease.expires_at) > nowMs) {
          throw new LeaseConflictError(
            `Node "${nodeId}" already has an active lease held by "${String(existingLease.agent_id)}".`,
          );
        }
        this.db.prepare('DELETE FROM leases WHERE graph_id = ? AND node_id = ?').run(graphId, nodeId);
      }

      // Verify all dependencies are completed
      if (node.dependsOn.length > 0) {
        const depRows = this.db
          .prepare('SELECT id, status FROM nodes WHERE graph_id = ?')
          .all(graphId) as Array<{ id: string; status: string }>;
        const depStatus = new Map(depRows.map((r) => [String(r.id), String(r.status)]));
        const unmet = node.dependsOn.filter((depId) => depStatus.get(depId) !== 'completed');
        if (unmet.length > 0) {
          throw new InvalidStateError(`Node "${nodeId}" has unmet dependencies: ${unmet.join(', ')}.`);
        }
      }

      // Capability negotiation (U1-0614)
      if (node.requiredCapabilities.length > 0 && identity.capabilities) {
        const provided = new Set(identity.capabilities);
        const missingCaps = node.requiredCapabilities.filter((cap) => !provided.has(cap));
        if (missingCaps.length > 0) {
          throw new PolicyViolationError(
            `Agent "${identity.id}" lacks required capabilities for node "${nodeId}": ${missingCaps.join(', ')}.`,
          );
        }
      }

      // Max concurrency enforcement
      const maxConcurrency = Number(graphRow.max_concurrency);
      const runningRow = this.db
        .prepare("SELECT COUNT(*) AS cnt FROM nodes WHERE graph_id = ? AND status = 'running'")
        .get(graphId) as { cnt: number };
      if (Number(runningRow.cnt) >= maxConcurrency) {
        throw new LeaseConflictError(
          `Graph "${graphId}" has reached maxConcurrency (${maxConcurrency}).`,
        );
      }

      // Budget cap enforcement
      const budgetCapUsd =
        graphRow.budget_cap_usd === null || graphRow.budget_cap_usd === undefined
          ? null
          : Number(graphRow.budget_cap_usd);
      const spentUsd = Number(graphRow.spent_usd);
      if (budgetCapUsd !== null && spentUsd + (node.budgetUsd ?? 0) > budgetCapUsd) {
        throw new PolicyViolationError(
          `Graph "${graphId}" budget cap ($${budgetCapUsd}) would be exceeded by node "${nodeId}".`,
        );
      }

      const leaseToken = crypto.randomUUID();
      const expiresAt = nowMs + Math.trunc(ttlMs);

      this.db
        .prepare(
          `INSERT INTO leases (graph_id, node_id, lease_token, agent_id, agent_identity_json, acquired_at, heartbeat_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(graphId, nodeId, leaseToken, identity.id, JSON.stringify(identity), nowMs, nowMs, expiresAt);

      this.db
        .prepare(
          `UPDATE nodes SET status = 'running', assigned_agent = ?, updated_at = ?
           WHERE graph_id = ? AND id = ?`,
        )
        .run(identity.id, nowMs, graphId, nodeId);

      this.db.prepare('UPDATE graphs SET updated_at = ? WHERE id = ?').run(nowMs, graphId);

      this.appendEventInternal({
        graphId,
        nodeId,
        eventType: 'lease.acquired',
        actor: identity.id,
        payload: {
          leaseToken,
          agentIdentity: identity,
          ttlMs: Math.trunc(ttlMs),
          expiresAt,
        },
        createdAt: nowMs,
      });

      return {
        graphId,
        nodeId,
        leaseToken,
        agentId: identity.id,
        agentIdentity: identity,
        acquiredAt: nowMs,
        heartbeatAt: nowMs,
        expiresAt,
      };
    });
  }

  /**
   * Renews an active lease held by `agentIdOrToken` before expiry.
   */
  heartbeatLease(
    graphId: string,
    nodeId: string,
    agentIdOrToken: string,
    ttlMs: number,
    nowMs = Date.now(),
  ): TaskLease {
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new InvalidStateError('Lease ttlMs must be a positive number.');
    }

    return this.runInTransaction(() => {
      this.requireNodeRow(graphId, nodeId);
      const row = this.db
        .prepare('SELECT * FROM leases WHERE graph_id = ? AND node_id = ?')
        .get(graphId, nodeId) as Record<string, unknown> | undefined;

      if (!row) {
        throw new LeaseConflictError(`No active lease found for node "${nodeId}" in graph "${graphId}".`);
      }

      const lease = mapLeaseRow(row);
      if (lease.agentId !== agentIdOrToken && lease.leaseToken !== agentIdOrToken) {
        throw new LeaseConflictError(
          `Lease for node "${nodeId}" is held by "${lease.agentId}", not "${agentIdOrToken}".`,
        );
      }

      if (lease.expiresAt <= nowMs) {
        throw new LeaseConflictError(`Lease for node "${nodeId}" has already expired at ${lease.expiresAt}.`);
      }

      const nextExpiresAt = nowMs + Math.trunc(ttlMs);
      this.db
        .prepare('UPDATE leases SET heartbeat_at = ?, expires_at = ? WHERE graph_id = ? AND node_id = ?')
        .run(nowMs, nextExpiresAt, graphId, nodeId);

      this.appendEventInternal({
        graphId,
        nodeId,
        eventType: 'lease.heartbeat',
        actor: lease.agentId,
        payload: {
          leaseToken: lease.leaseToken,
          expiresAt: nextExpiresAt,
        },
        createdAt: nowMs,
      });

      return {
        ...lease,
        heartbeatAt: nowMs,
        expiresAt: nextExpiresAt,
      };
    });
  }

  /**
   * Reclaims all expired leases at `nowMs`. Running nodes with remaining retries return
   * to `pending` (with incremented `retryCount`); exhausted nodes transition to `interrupted`.
   */
  reclaimExpiredLeases(nowMs = Date.now()): ReclaimedLease[] {
    return this.runInTransaction(() => {
      const expiredRows = this.db
        .prepare('SELECT * FROM leases WHERE expires_at <= ? ORDER BY expires_at ASC')
        .all(nowMs) as Record<string, unknown>[];

      const reclaimed: ReclaimedLease[] = [];

      for (const leaseRow of expiredRows) {
        const lease = mapLeaseRow(leaseRow);
        this.db.prepare('DELETE FROM leases WHERE graph_id = ? AND node_id = ?').run(lease.graphId, lease.nodeId);

        const nodeRow = this.db
          .prepare('SELECT * FROM nodes WHERE graph_id = ? AND id = ?')
          .get(lease.graphId, lease.nodeId) as Record<string, unknown> | undefined;
        if (!nodeRow) continue;

        const node = mapNodeRow(nodeRow);
        if (node.status !== 'running') continue;

        const canRetry = node.retryCount < node.maxRetries;
        const nextStatus: 'pending' | 'interrupted' = canRetry ? 'pending' : 'interrupted';
        const nextRetryCount = canRetry ? node.retryCount + 1 : node.retryCount;

        this.db
          .prepare(
            `UPDATE nodes
             SET status = ?, retry_count = ?, assigned_agent = ?, error_message = ?, updated_at = ?
             WHERE graph_id = ? AND id = ?`,
          )
          .run(
            nextStatus,
            nextRetryCount,
            canRetry ? null : node.assignedAgent,
            canRetry ? null : 'Lease expired before node completed.',
            nowMs,
            lease.graphId,
            lease.nodeId,
          );

        this.db.prepare('UPDATE graphs SET updated_at = ? WHERE id = ?').run(nowMs, lease.graphId);

        this.appendEventInternal({
          graphId: lease.graphId,
          nodeId: lease.nodeId,
          eventType: 'lease.reclaimed',
          actor: 'system',
          payload: {
            previousAgent: lease.agentId,
            expiredAt: lease.expiresAt,
            nextStatus,
            retryCount: nextRetryCount,
          },
          createdAt: nowMs,
        });

        reclaimed.push({
          graphId: lease.graphId,
          nodeId: lease.nodeId,
          previousAgent: lease.agentId,
          expiredAt: lease.expiresAt,
          nextStatus,
          retryCount: nextRetryCount,
        });
      }

      return reclaimed;
    });
  }

  /**
   * Crash/restart reconciliation: marks any in-flight `running` nodes whose leases expired
   * (or are missing) as `interrupted` honestly — never faking completion.
   */
  reconcileAfterRestart(nowMs = Date.now()): { interrupted: InterruptedNodeRecord[] } {
    return this.runInTransaction(() => {
      const staleNodes = this.db
        .prepare(
          `SELECT n.graph_id, n.id, n.assigned_agent, l.expires_at AS lease_expires_at
           FROM nodes n
           LEFT JOIN leases l ON l.graph_id = n.graph_id AND l.node_id = n.id
           WHERE n.status = 'running' AND (l.expires_at IS NULL OR l.expires_at <= ?)
           ORDER BY n.graph_id ASC, n.topo_order ASC`,
        )
        .all(nowMs) as Array<{
        graph_id: string;
        id: string;
        assigned_agent: string | null;
        lease_expires_at: number | null;
      }>;

      const interrupted: InterruptedNodeRecord[] = [];

      for (const row of staleNodes) {
        const graphId = String(row.graph_id);
        const nodeId = String(row.id);
        const previousAgent = row.assigned_agent === null ? null : String(row.assigned_agent);

        this.db.prepare('DELETE FROM leases WHERE graph_id = ? AND node_id = ?').run(graphId, nodeId);
        this.db
          .prepare(
            `UPDATE nodes
             SET status = 'interrupted', error_message = ?, updated_at = ?
             WHERE graph_id = ? AND id = ?`,
          )
          .run('Interrupted: lease expired during process crash or restart.', nowMs, graphId, nodeId);

        this.db.prepare('UPDATE graphs SET updated_at = ? WHERE id = ?').run(nowMs, graphId);

        this.appendEventInternal({
          graphId,
          nodeId,
          eventType: 'node.interrupted',
          actor: 'system',
          payload: {
            reason: row.lease_expires_at === null ? 'missing_lease_on_restart' : 'lease_expired_on_restart',
            previousAgent,
            leaseExpiresAt: row.lease_expires_at === null ? null : Number(row.lease_expires_at),
          },
          createdAt: nowMs,
        });

        interrupted.push({ graphId, nodeId, previousAgent });
      }

      // Clean up any dangling expired leases for non-running nodes
      this.db.prepare('DELETE FROM leases WHERE expires_at <= ?').run(nowMs);

      return { interrupted };
    });
  }

  /**
   * Records a durable idempotency receipt for a destructive or paid side-effect.
   * If the `idempotencyKey` was already recorded (even before a crash/restart),
   * returns the stored receipt with `alreadyExecuted: true` and never overwrites it.
   */
  recordSideEffect<T = unknown>(
    idempotencyKey: string,
    outcome: T,
    meta?: RecordSideEffectMeta,
  ): SideEffectReceipt<T> {
    const key = idempotencyKey.trim();
    if (!key) throw new InvalidStateError('idempotencyKey must be a non-empty string.');
    const nowMs = meta?.nowMs ?? Date.now();
    const status = meta?.status ?? 'completed';
    const actor = meta?.actor ?? 'system';

    return this.runInTransaction(() => {
      const existing = this.db
        .prepare('SELECT * FROM idempotency_receipts WHERE idempotency_key = ?')
        .get(key) as Record<string, unknown> | undefined;

      if (existing) {
        if (meta?.graphId) {
          const graphExists = this.db.prepare('SELECT id FROM graphs WHERE id = ?').get(meta.graphId);
          if (graphExists) {
            this.appendEventInternal({
              graphId: meta.graphId,
              nodeId: meta.nodeId ?? null,
              eventType: 'side_effect.replayed',
              actor,
              payload: {
                idempotencyKey: key,
                receiptHash: String(existing.receipt_hash),
              },
              createdAt: nowMs,
            });
          }
        }
        return {
          idempotencyKey: key,
          alreadyExecuted: true,
          executed: false,
          status: String(existing.status) as 'completed' | 'failed',
          outcome: JSON.parse(String(existing.outcome_json)) as T,
          recordedAt: Number(existing.recorded_at),
          receiptHash: String(existing.receipt_hash),
          graphId: existing.graph_id === null || existing.graph_id === undefined ? null : String(existing.graph_id),
          nodeId: existing.node_id === null || existing.node_id === undefined ? null : String(existing.node_id),
        };
      }

      const outcomeJson = JSON.stringify(outcome ?? null);
      const receiptHash = computeReceiptHash(key, status, outcomeJson);
      this.db
        .prepare(
          `INSERT INTO idempotency_receipts (idempotency_key, graph_id, node_id, status, outcome_json, recorded_at, receipt_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(key, meta?.graphId ?? null, meta?.nodeId ?? null, status, outcomeJson, nowMs, receiptHash);

      if (meta?.graphId) {
        const graphExists = this.db.prepare('SELECT id FROM graphs WHERE id = ?').get(meta.graphId);
        if (graphExists) {
          this.appendEventInternal({
            graphId: meta.graphId,
            nodeId: meta.nodeId ?? null,
            eventType: 'side_effect.recorded',
            actor,
            payload: {
              idempotencyKey: key,
              status,
              receiptHash,
            },
            createdAt: nowMs,
          });
        }
      }

      return {
        idempotencyKey: key,
        alreadyExecuted: false,
        executed: true,
        status,
        outcome,
        recordedAt: nowMs,
        receiptHash,
        graphId: meta?.graphId ?? null,
        nodeId: meta?.nodeId ?? null,
      };
    });
  }

  getSideEffect<T = unknown>(idempotencyKey: string): SideEffectReceipt<T> | null {
    const existing = this.db
      .prepare('SELECT * FROM idempotency_receipts WHERE idempotency_key = ?')
      .get(idempotencyKey) as Record<string, unknown> | undefined;
    if (!existing) return null;
    return {
      idempotencyKey: String(existing.idempotency_key),
      alreadyExecuted: true,
      executed: false,
      status: String(existing.status) as 'completed' | 'failed',
      outcome: JSON.parse(String(existing.outcome_json)) as T,
      recordedAt: Number(existing.recorded_at),
      receiptHash: String(existing.receipt_hash),
      graphId: existing.graph_id === null || existing.graph_id === undefined ? null : String(existing.graph_id),
      nodeId: existing.node_id === null || existing.node_id === undefined ? null : String(existing.node_id),
    };
  }

  /**
   * Executes `fn` at most once per `idempotencyKey`, returning the persisted outcome on replays.
   */
  async executeOnce<T>(
    idempotencyKey: string,
    fn: () => Promise<T> | T,
    meta?: RecordSideEffectMeta,
  ): Promise<SideEffectReceipt<T>> {
    const existing = this.getSideEffect<T>(idempotencyKey);
    if (existing) {
      return this.recordSideEffect<T>(idempotencyKey, existing.outcome, meta);
    }
    const result = await fn();
    return this.recordSideEffect<T>(idempotencyKey, result, meta);
  }

  /**
   * Independent Policy Enforcement (U1-0625):
   * Agents can NEVER approve their own privileged actions or any approval-gated node.
   * Rejects if `approver.kind === 'agent'`, `approver.kind !== 'human'`,
   * `approver.id === node.assignedAgent`, or `approver.id` holds the node's lease.
   */
  approveNode(graphId: string, nodeId: string, approver: Approver, nowMs = Date.now()): TaskNode {
    const node = mapNodeRow(this.requireNodeRow(graphId, nodeId));
    const leaseRow = this.db
      .prepare('SELECT agent_id FROM leases WHERE graph_id = ? AND node_id = ?')
      .get(graphId, nodeId) as { agent_id: string } | undefined;

    const approverId = typeof approver?.id === 'string' ? approver.id.trim() : '';
    const approverKind = approver?.kind;

    let denialReason: string | null = null;
    if (approverKind === 'agent' || approverKind !== 'human') {
      denialReason = 'Independent policy violation: agents cannot approve privileged actions; only human approvers may approve.';
    } else if (!approverId) {
      denialReason = 'Independent policy violation: human approver identity is required.';
    } else if (node.assignedAgent !== null && approverId === node.assignedAgent) {
      denialReason = `Independent policy violation: assigned agent "${approverId}" cannot self-approve node "${nodeId}".`;
    } else if (leaseRow && String(leaseRow.agent_id) === approverId) {
      denialReason = `Independent policy violation: active lease holder "${approverId}" cannot self-approve node "${nodeId}".`;
    }

    if (denialReason) {
      this.runInTransaction(() => {
        this.appendEventInternal({
          graphId,
          nodeId,
          eventType: 'policy.approval_denied',
          actor: approverId || 'unknown',
          payload: {
            approverKind: approverKind ?? 'unknown',
            assignedAgent: node.assignedAgent,
            reason: denialReason,
          },
          createdAt: nowMs,
        });
      });
      throw new PolicyViolationError(denialReason);
    }

    const parsed = ApproverSchema.parse(approver);
    return this.runInTransaction(() => {
      const freshNode = mapNodeRow(this.requireNodeRow(graphId, nodeId));
      const nextStatus: NodeStatus = freshNode.status === 'awaiting_approval' ? 'pending' : freshNode.status;

      this.db
        .prepare(
          `UPDATE nodes
           SET approved_by = ?, approved_at = ?, approval_reason = ?, status = ?, updated_at = ?
           WHERE graph_id = ? AND id = ?`,
        )
        .run(parsed.id, nowMs, parsed.reason ?? null, nextStatus, nowMs, graphId, nodeId);

      this.db.prepare('UPDATE graphs SET updated_at = ? WHERE id = ?').run(nowMs, graphId);

      this.appendEventInternal({
        graphId,
        nodeId,
        eventType: 'node.approved',
        actor: parsed.id,
        payload: {
          approverKind: 'human',
          reason: parsed.reason ?? null,
          previousStatus: freshNode.status,
          nextStatus,
        },
        createdAt: nowMs,
      });

      return this.getNode(graphId, nodeId)!;
    });
  }

  /**
   * Transitions a node between valid lifecycle states with durable event logging,
   * budget accounting, lease validation/cleanup, and graph completion tracking.
   */
  transitionNode(
    graphId: string,
    nodeId: string,
    nextStatus: NodeStatus,
    options: TransitionNodeOptions = {},
  ): TaskNode {
    const nowMs = options.nowMs ?? Date.now();
    const actor = options.actor ?? 'system';

    return this.runInTransaction(() => {
      const graphRow = this.requireGraphRow(graphId);
      const graphStatus = String(graphRow.status) as GraphStatus;
      const node = mapNodeRow(this.requireNodeRow(graphId, nodeId));

      if (graphStatus === 'killed' && nextStatus !== 'compensated' && nextStatus !== 'cancelled') {
        throw new InvalidStateError(`Cannot transition node "${nodeId}" to "${nextStatus}" on a killed graph.`);
      }

      if (!VALID_TRANSITIONS[node.status].has(nextStatus)) {
        throw new InvalidStateError(
          `Invalid node transition for "${nodeId}": "${node.status}" -> "${nextStatus}".`,
        );
      }

      if ((nextStatus === 'running' || nextStatus === 'completed') && node.requiresApproval && !node.approvedBy) {
        throw new PolicyViolationError(`Node "${nodeId}" requires human approval before transitioning to "${nextStatus}".`);
      }

      if (nextStatus === 'running' || nextStatus === 'completed') {
        const depRows = this.db
          .prepare('SELECT id, status FROM nodes WHERE graph_id = ?')
          .all(graphId) as Array<{ id: string; status: string }>;
        const depStatus = new Map(depRows.map((r) => [String(r.id), String(r.status)]));
        const unmet = node.dependsOn.filter((depId) => depStatus.get(depId) !== 'completed');
        if (unmet.length > 0) {
          throw new InvalidStateError(`Node "${nodeId}" cannot become "${nextStatus}"; unmet dependencies: ${unmet.join(', ')}.`);
        }
      }

      if (options.leaseToken) {
        const leaseRow = this.db
          .prepare('SELECT lease_token FROM leases WHERE graph_id = ? AND node_id = ?')
          .get(graphId, nodeId) as { lease_token: string } | undefined;
        if (!leaseRow || String(leaseRow.lease_token) !== options.leaseToken) {
          throw new LeaseConflictError(`Lease token mismatch for node "${nodeId}".`);
        }
      }

      const spentDelta = options.spentUsd ?? 0;
      if (spentDelta < 0 || !Number.isFinite(spentDelta)) {
        throw new InvalidStateError('spentUsd must be a non-negative finite number.');
      }

      const nextNodeSpent = node.spentUsd + spentDelta;
      const nextGraphSpent = Number(graphRow.spent_usd) + spentDelta;
      const nextOutputJson =
        options.output !== undefined
          ? JSON.stringify(options.output)
          : node.output !== null
            ? JSON.stringify(node.output)
            : null;
      const nextError =
        options.error !== undefined ? options.error : nextStatus === 'pending' ? null : node.errorMessage;
      const nextAssigned =
        nextStatus === 'pending'
          ? null
          : nextStatus === 'running' && actor !== 'system'
            ? actor
            : node.assignedAgent;

      this.db
        .prepare(
          `UPDATE nodes
           SET status = ?, spent_usd = ?, output_json = ?, error_message = ?, assigned_agent = ?, updated_at = ?
           WHERE graph_id = ? AND id = ?`,
        )
        .run(nextStatus, nextNodeSpent, nextOutputJson, nextError, nextAssigned, nowMs, graphId, nodeId);

      // Release lease when node leaves running state
      if (nextStatus !== 'running') {
        this.db.prepare('DELETE FROM leases WHERE graph_id = ? AND node_id = ?').run(graphId, nodeId);
      }

      this.db
        .prepare('UPDATE graphs SET spent_usd = ?, updated_at = ? WHERE id = ?')
        .run(nextGraphSpent, nowMs, graphId);

      this.appendEventInternal({
        graphId,
        nodeId,
        eventType: 'node.transitioned',
        actor,
        payload: {
          from: node.status,
          to: nextStatus,
          spentUsd: spentDelta,
          error: options.error ?? null,
          hasOutput: options.output !== undefined,
        },
        createdAt: nowMs,
      });

      // Automatically mark graph completed if all nodes are completed
      if (nextStatus === 'completed' && graphStatus === 'active') {
        const incomplete = this.db
          .prepare("SELECT COUNT(*) AS cnt FROM nodes WHERE graph_id = ? AND status != 'completed'")
          .get(graphId) as { cnt: number };
        if (Number(incomplete.cnt) === 0) {
          this.db.prepare("UPDATE graphs SET status = 'completed', updated_at = ? WHERE id = ?").run(nowMs, graphId);
          this.appendEventInternal({
            graphId,
            eventType: 'graph.completed',
            actor: 'system',
            payload: { spentUsd: nextGraphSpent },
            createdAt: nowMs,
          });
        }
      }

      return this.getNode(graphId, nodeId)!;
    });
  }

  pauseGraph(id: string, actor = 'human', reason?: string, nowMs = Date.now()): TaskGraph {
    return this.runInTransaction(() => {
      const row = this.requireGraphRow(id);
      const status = String(row.status) as GraphStatus;
      if (status === 'killed' || status === 'completed') {
        throw new InvalidStateError(`Cannot pause graph "${id}" in terminal status "${status}".`);
      }
      if (status !== 'paused') {
        this.db.prepare("UPDATE graphs SET status = 'paused', updated_at = ? WHERE id = ?").run(nowMs, id);
        this.appendEventInternal({
          graphId: id,
          eventType: 'graph.paused',
          actor,
          payload: { reason: reason ?? null },
          createdAt: nowMs,
        });
      }
      return this.getGraph(id)!;
    });
  }

  resumeGraph(id: string, actor = 'human', nowMs = Date.now()): TaskGraph {
    return this.runInTransaction(() => {
      const row = this.requireGraphRow(id);
      const status = String(row.status) as GraphStatus;
      if (status === 'killed') {
        throw new InvalidStateError(`Cannot resume killed graph "${id}".`);
      }
      if (status !== 'paused') {
        throw new InvalidStateError(`Cannot resume graph "${id}" from status "${status}".`);
      }
      this.db.prepare("UPDATE graphs SET status = 'active', updated_at = ? WHERE id = ?").run(nowMs, id);
      this.appendEventInternal({
        graphId: id,
        eventType: 'graph.resumed',
        actor,
        payload: {},
        createdAt: nowMs,
      });
      return this.getGraph(id)!;
    });
  }

  killGraph(id: string, reason: string, actor = 'human', nowMs = Date.now()): TaskGraph {
    const trimmedReason = reason.trim() || 'Killed by operator';
    return this.runInTransaction(() => {
      this.requireGraphRow(id);
      const cancellable = this.db
        .prepare(
          `SELECT id FROM nodes
           WHERE graph_id = ? AND status IN ('pending', 'awaiting_approval', 'running', 'interrupted')`,
        )
        .all(id) as Array<{ id: string }>;

      this.db
        .prepare(
          `UPDATE nodes
           SET status = 'cancelled', error_message = ?, updated_at = ?
           WHERE graph_id = ? AND status IN ('pending', 'awaiting_approval', 'running', 'interrupted')`,
        )
        .run(`Graph killed: ${trimmedReason}`, nowMs, id);

      this.db.prepare('DELETE FROM leases WHERE graph_id = ?').run(id);
      this.db
        .prepare("UPDATE graphs SET status = 'killed', kill_reason = ?, updated_at = ? WHERE id = ?")
        .run(trimmedReason, nowMs, id);

      this.appendEventInternal({
        graphId: id,
        eventType: 'graph.killed',
        actor,
        payload: {
          reason: trimmedReason,
          cancelledNodeIds: cancellable.map((r) => String(r.id)),
        },
        createdAt: nowMs,
      });

      return this.getGraph(id)!;
    });
  }

  /**
   * Computes and records compensating rollback steps in strict reverse topological order
   * for all `completed` nodes that declare a `compensatingAction` (U1-0610).
   */
  compensateGraph(id: string, actor = 'system', nowMs = Date.now()): CompensatingStep[] {
    return this.runInTransaction(() => {
      this.requireGraphRow(id);
      const completedRows = this.db
        .prepare(
          `SELECT * FROM nodes
           WHERE graph_id = ? AND status = 'completed' AND compensating_action IS NOT NULL
           ORDER BY topo_order DESC, id DESC`,
        )
        .all(id) as Record<string, unknown>[];

      const steps: CompensatingStep[] = [];
      for (const row of completedRows) {
        const node = mapNodeRow(row);
        if (!node.compensatingAction) continue;

        this.db
          .prepare("UPDATE nodes SET status = 'compensated', updated_at = ? WHERE graph_id = ? AND id = ?")
          .run(nowMs, id, node.id);

        this.appendEventInternal({
          graphId: id,
          nodeId: node.id,
          eventType: 'node.compensated',
          actor,
          payload: {
            topoOrder: node.topoOrder,
            compensatingAction: node.compensatingAction,
            idempotencyKey: node.idempotencyKey,
          },
          createdAt: nowMs,
        });

        steps.push({
          nodeId: node.id,
          title: node.title,
          role: node.role,
          topoOrder: node.topoOrder,
          idempotencyKey: node.idempotencyKey,
          compensatingAction: node.compensatingAction,
        });
      }

      this.db.prepare('UPDATE graphs SET updated_at = ? WHERE id = ?').run(nowMs, id);
      this.appendEventInternal({
        graphId: id,
        eventType: 'graph.compensated',
        actor,
        payload: {
          compensatedCount: steps.length,
          order: steps.map((s) => s.nodeId),
        },
        createdAt: nowMs,
      });

      return steps;
    });
  }

  /**
   * Dynamically replans an active or paused graph by appending new nodes and/or cancelling
   * pending nodes while preserving DAG acyclicity (U1-0615).
   */
  replanGraph(graphId: string, input: ReplanGraphInput): TaskGraph {
    const nowMs = input.nowMs ?? Date.now();
    const actor = input.actor ?? 'planner';
    const addSpecs = (input.addNodes ?? []).map((n) => TaskNodeSpecSchema.parse(n));
    const cancelIds = input.cancelNodeIds ?? [];

    return this.runInTransaction(() => {
      const graph = this.getGraph(graphId);
      if (!graph) throw new NotFoundError(`Task graph "${graphId}" not found.`);
      if (graph.status === 'killed') {
        throw new InvalidStateError(`Cannot replan killed graph "${graphId}".`);
      }

      const combined = [
        ...graph.nodes.map((n) => ({ id: n.id, dependsOn: n.dependsOn })),
        ...addSpecs.map((n) => ({ id: n.id, dependsOn: n.dependsOn })),
      ];
      const topoOrder = validateAndSortDag(combined);

      const insertNode = this.db.prepare(
        `INSERT INTO nodes (
          graph_id, id, title, role, depends_on_json, idempotency_key,
          requires_approval, approved_by, approved_at, approval_reason,
          max_retries, retry_count, budget_usd, spent_usd, compensating_action,
          required_capabilities_json, contract_version, status, assigned_agent,
          output_json, error_message, topo_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, 0, ?, 0, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?)`,
      );

      for (const spec of addSpecs) {
        const requiresApproval = spec.requiresApproval ? 1 : 0;
        const initialStatus: NodeStatus = requiresApproval ? 'awaiting_approval' : 'pending';
        insertNode.run(
          graphId,
          spec.id,
          spec.title,
          spec.role,
          JSON.stringify(Array.from(new Set(spec.dependsOn))),
          spec.idempotencyKey,
          requiresApproval,
          spec.maxRetries ?? 0,
          spec.budgetUsd ?? null,
          spec.compensatingAction ?? null,
          JSON.stringify(spec.requiredCapabilities ?? []),
          spec.contractVersion ?? null,
          initialStatus,
          topoOrder.get(spec.id)!,
          nowMs,
          nowMs,
        );
      }

      // Update topo_order on existing nodes to reflect the updated DAG
      const updateTopo = this.db.prepare('UPDATE nodes SET topo_order = ? WHERE graph_id = ? AND id = ?');
      for (const [id, order] of topoOrder.entries()) {
        updateTopo.run(order, graphId, id);
      }

      for (const cancelId of cancelIds) {
        const target = this.getNode(graphId, cancelId);
        if (!target) throw new NotFoundError(`Task node "${cancelId}" not found in graph "${graphId}".`);
        if (target.status === 'pending' || target.status === 'awaiting_approval' || target.status === 'interrupted') {
          this.db
            .prepare("UPDATE nodes SET status = 'cancelled', updated_at = ? WHERE graph_id = ? AND id = ?")
            .run(nowMs, graphId, cancelId);
        }
      }

      this.db.prepare('UPDATE graphs SET updated_at = ? WHERE id = ?').run(nowMs, graphId);
      this.appendEventInternal({
        graphId,
        eventType: 'graph.replanned',
        actor,
        payload: {
          addedNodeIds: addSpecs.map((n) => n.id),
          cancelledNodeIds: cancelIds,
        },
        createdAt: nowMs,
      });

      return this.getGraph(graphId)!;
    });
  }

  /**
   * Issues a short-lived HMAC-SHA256 signed capability token bound to a specific agent,
   * graph, node, and scope set (U1-0618, U1-0619).
   */
  issueCapabilityToken(
    agentId: string,
    graphId: string,
    nodeId: string,
    scopes: string[],
    ttlMs: number,
    nowMs = Date.now(),
  ): { token: string; claims: CapabilityTokenClaims } {
    this.requireNodeRow(graphId, nodeId);
    if (!agentId.trim()) throw new PolicyViolationError('Agent ID is required for capability token.');
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) throw new InvalidStateError('Token ttlMs must be positive.');

    const claims: CapabilityTokenClaims = {
      tokenId: crypto.randomUUID(),
      agentId: agentId.trim(),
      graphId,
      nodeId,
      scopes: Array.from(new Set(scopes)),
      issuedAt: nowMs,
      expiresAt: nowMs + Math.trunc(ttlMs),
    };
    const encoded = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', this.tokenSecret).update(encoded).digest('base64url');
    return { token: `${encoded}.${sig}`, claims };
  }

  verifyCapabilityToken(
    token: string,
    nowMs = Date.now(),
  ): { valid: boolean; claims?: CapabilityTokenClaims; reason?: string } {
    const parts = token.split('.');
    if (parts.length !== 2) return { valid: false, reason: 'Malformed token' };
    const [encoded, sig] = parts;
    const expectedSig = crypto.createHmac('sha256', this.tokenSecret).update(encoded).digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false, reason: 'Invalid token signature' };
    }
    try {
      const claims = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as CapabilityTokenClaims;
      if (claims.expiresAt <= nowMs) {
        return { valid: false, claims, reason: 'Token expired' };
      }
      return { valid: true, claims };
    } catch {
      return { valid: false, reason: 'Corrupted token payload' };
    }
  }

  getEvents(graphId: string): TaskGraphEvent[] {
    this.requireGraphRow(graphId);
    const rows = this.db
      .prepare('SELECT * FROM events WHERE graph_id = ? ORDER BY graph_seq ASC')
      .all(graphId) as Record<string, unknown>[];
    return rows.map(mapEventRow);
  }

  /**
   * Recomputes the SHA-256 hash chain over every event for `graphId` and detects
   * any modification, deletion, reordering, or broken linkage (U1-0624).
   * `brokenAt` reports the 1-based `graphSeq` of the first invalid entry.
   */
  verifyReceiptChain(graphId: string): ReceiptChainVerification {
    this.requireGraphRow(graphId);
    const rows = this.db
      .prepare('SELECT * FROM events WHERE graph_id = ? ORDER BY graph_seq ASC')
      .all(graphId) as Record<string, unknown>[];

    let expectedPrevHash = GENESIS_HASH;
    let expectedSeq = 1;

    for (const row of rows) {
      const graphSeq = Number(row.graph_seq);
      const prevHash = String(row.prev_hash);
      const entryHash = String(row.entry_hash);

      if (graphSeq !== expectedSeq) {
        return { valid: false, count: rows.length, brokenAt: expectedSeq };
      }
      if (prevHash !== expectedPrevHash) {
        return { valid: false, count: rows.length, brokenAt: graphSeq };
      }

      const recomputed = computeEventHash({
        graphId: String(row.graph_id),
        graphSeq,
        nodeId: row.node_id === null || row.node_id === undefined ? null : String(row.node_id),
        eventType: String(row.event_type),
        actor: String(row.actor),
        payloadJson: String(row.payload_json),
        createdAt: Number(row.created_at),
        prevHash,
      });

      if (recomputed !== entryHash) {
        return { valid: false, count: rows.length, brokenAt: graphSeq };
      }

      expectedPrevHash = entryHash;
      expectedSeq++;
    }

    if (rows.length === 0) {
      return { valid: false, count: 0, brokenAt: 1 };
    }

    return { valid: true, count: rows.length };
  }
}
