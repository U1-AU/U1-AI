import crypto from 'node:crypto';

// ---------------------------------------------------------------------------
// Workflow Validator, Time Machine Runner & Goal Engine
// (U1-0372..U1-0381)
// ---------------------------------------------------------------------------

export type WorkflowNodeType =
  | 'trigger'
  | 'transform'
  | 'condition'
  | 'approval_gate'
  | 'side_effect'
  | 'output';

export interface WorkflowNode {
  id: string;
  type: WorkflowNodeType;
  label?: string;
  hasSideEffect?: boolean;
  config?: Record<string, unknown>;
}

export interface WorkflowEdge {
  id?: string;
  from: string;
  to: string;
  condition?: string;
}

export interface WorkflowDefinition {
  id: string;
  name?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface WorkflowIssue {
  code:
    | 'INVALID_NODE_ID'
    | 'DUPLICATE_NODE_ID'
    | 'INVALID_EDGE_ENDPOINT'
    | 'DUPLICATE_EDGE_ID'
    | 'CYCLE_DETECTED'
    | 'MISSING_APPROVAL_GATE'
    | 'EMPTY_WORKFLOW';
  message: string;
  nodeId?: string;
  edgeIndex?: number;
  cycle?: string[];
}

export interface WorkflowValidationResult {
  valid: boolean;
  errors: WorkflowIssue[];
  warnings: WorkflowIssue[];
  executionOrder: string[];
}

export class WorkflowValidationError extends Error {
  readonly code = 'WORKFLOW_VALIDATION_ERROR';
  readonly errors: WorkflowIssue[];

  constructor(errors: WorkflowIssue[]) {
    super(`Workflow validation failed: ${errors.map((e) => e.message).join('; ')}`);
    this.name = 'WorkflowValidationError';
    this.errors = errors;
  }
}

export class WorkflowNotFoundError extends Error {
  readonly code = 'NOT_FOUND';

  constructor(message: string) {
    super(message);
    this.name = 'WorkflowNotFoundError';
  }
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (!Object.isFrozen(value)) {
    Object.freeze(value);
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

function cloneFrozen<T>(value: T): T {
  return deepFreeze(structuredClone(value));
}

function isSideEffectNode(node: WorkflowNode): boolean {
  return node.type === 'side_effect' || node.hasSideEffect === true;
}

/**
 * Validates a visual node-edge workflow DAG:
 * - Unique, non-empty node IDs
 * - Valid edge endpoints
 * - Cycle detection
 * - Every side-effect node must be guarded by an `approval_gate` predecessor
 *   on ALL execution paths from entry nodes (no unguarded bypass paths).
 */
export function validateWorkflow(workflow: WorkflowDefinition): WorkflowValidationResult {
  const errors: WorkflowIssue[] = [];
  const warnings: WorkflowIssue[] = [];
  const nodeById = new Map<string, WorkflowNode>();

  if (!Array.isArray(workflow.nodes) || workflow.nodes.length === 0) {
    errors.push({
      code: 'EMPTY_WORKFLOW',
      message: 'Workflow must contain at least one node.',
    });
    return { valid: false, errors, warnings, executionOrder: [] };
  }

  for (const node of workflow.nodes) {
    const id = typeof node.id === 'string' ? node.id.trim() : '';
    if (!id) {
      errors.push({
        code: 'INVALID_NODE_ID',
        message: 'Every workflow node must have a non-empty string id.',
      });
      continue;
    }
    if (nodeById.has(id)) {
      errors.push({
        code: 'DUPLICATE_NODE_ID',
        message: `Duplicate node id "${id}".`,
        nodeId: id,
      });
      continue;
    }
    nodeById.set(id, { ...node, id });
  }

  const seenEdgeIds = new Set<string>();
  const adjacency = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const id of nodeById.keys()) {
    adjacency.set(id, []);
    inDegree.set(id, 0);
  }

  const validEdges: Array<{ from: string; to: string }> = [];
  for (let i = 0; i < workflow.edges.length; i++) {
    const edge = workflow.edges[i];
    if (edge.id) {
      if (seenEdgeIds.has(edge.id)) {
        warnings.push({
          code: 'DUPLICATE_EDGE_ID',
          message: `Duplicate edge id "${edge.id}".`,
          edgeIndex: i,
        });
      }
      seenEdgeIds.add(edge.id);
    }

    const fromValid = nodeById.has(edge.from);
    const toValid = nodeById.has(edge.to);
    if (!fromValid || !toValid) {
      errors.push({
        code: 'INVALID_EDGE_ENDPOINT',
        message: `Edge ${i} references unknown node endpoint (${edge.from} -> ${edge.to}).`,
        edgeIndex: i,
      });
      continue;
    }

    validEdges.push({ from: edge.from, to: edge.to });
    adjacency.get(edge.from)!.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  // Deterministic topological sort (Kahn's algorithm) + cycle detection
  const queue: string[] = [...inDegree.entries()]
    .filter(([, deg]) => deg === 0)
    .map(([id]) => id)
    .sort();
  const remainingDegree = new Map(inDegree);
  const executionOrder: string[] = [];

  while (queue.length > 0) {
    const id = queue.shift()!;
    executionOrder.push(id);
    for (const next of [...(adjacency.get(id) ?? [])].sort()) {
      const nextDeg = (remainingDegree.get(next) ?? 0) - 1;
      remainingDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        queue.push(next);
        queue.sort();
      }
    }
  }

  const hasCycle = executionOrder.length < nodeById.size;
  if (hasCycle) {
    const cycle = findCyclePath(nodeById.keys(), adjacency);
    errors.push({
      code: 'CYCLE_DETECTED',
      message: `Workflow contains a cycle: ${cycle.join(' -> ')}.`,
      cycle,
    });
  }

  // Approval gate check for side-effect nodes:
  // A side-effect node is valid only if it is NOT reachable from any entry node
  // (in-degree 0) without passing through an approval_gate predecessor.
  // Also, if a side-effect node itself has in-degree 0 (an entry node), it has no gate predecessor.
  if (!hasCycle) {
    const roots = [...inDegree.entries()].filter(([, deg]) => deg === 0).map(([id]) => id);
    const reachableWithoutGate = new Set<string>();
    const dfsStack = [...roots];

    while (dfsStack.length > 0) {
      const currentId = dfsStack.pop()!;
      if (reachableWithoutGate.has(currentId)) continue;
      const currentNode = nodeById.get(currentId);
      if (!currentNode) continue;
      reachableWithoutGate.add(currentId);
      if (currentNode.type === 'approval_gate') {
        // Gates block downstream unapproved reachability.
        continue;
      }
      for (const next of adjacency.get(currentId) ?? []) {
        if (!reachableWithoutGate.has(next)) {
          dfsStack.push(next);
        }
      }
    }

    for (const node of nodeById.values()) {
      if (!isSideEffectNode(node)) continue;
      if (reachableWithoutGate.has(node.id) || (inDegree.get(node.id) ?? 0) === 0) {
        errors.push({
          code: 'MISSING_APPROVAL_GATE',
          message: `Side-effect node "${node.id}" is missing a mandatory approval_gate predecessor on at least one path.`,
          nodeId: node.id,
        });
      }
    }
  } else {
    // Still flag side-effect nodes that clearly have zero approval_gate predecessors
    const predecessors = new Map<string, Set<string>>();
    for (const id of nodeById.keys()) predecessors.set(id, new Set());
    for (const edge of validEdges) predecessors.get(edge.to)?.add(edge.from);

    for (const node of nodeById.values()) {
      if (!isSideEffectNode(node)) continue;
      const seen = new Set<string>();
      const stack = [...(predecessors.get(node.id) ?? [])];
      let foundGate = false;
      while (stack.length > 0) {
        const predId = stack.pop()!;
        if (seen.has(predId)) continue;
        seen.add(predId);
        if (nodeById.get(predId)?.type === 'approval_gate') {
          foundGate = true;
          break;
        }
        for (const p of predecessors.get(predId) ?? []) stack.push(p);
      }
      if (!foundGate) {
        errors.push({
          code: 'MISSING_APPROVAL_GATE',
          message: `Side-effect node "${node.id}" is missing a mandatory approval_gate predecessor.`,
          nodeId: node.id,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    executionOrder: hasCycle ? [] : executionOrder,
  };
}

function findCyclePath(nodes: Iterable<string>, adjacency: Map<string, string[]>): string[] {
  const color = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
  const stack: string[] = [];

  const dfs = (nodeId: string): string[] | null => {
    color.set(nodeId, 1);
    stack.push(nodeId);
    for (const next of adjacency.get(nodeId) ?? []) {
      const state = color.get(next) ?? 0;
      if (state === 1) {
        const startIdx = stack.indexOf(next);
        return [...stack.slice(startIdx), next];
      }
      if (state === 0) {
        const found = dfs(next);
        if (found) return found;
      }
    }
    stack.pop();
    color.set(nodeId, 2);
    return null;
  };

  for (const id of [...nodes].sort()) {
    if ((color.get(id) ?? 0) === 0) {
      const found = dfs(id);
      if (found) return found;
    }
  }
  return [];
}

export interface TimeMachineSnapshot {
  readonly snapshotId: string;
  readonly runId: string;
  readonly stepIndex: number;
  readonly logicalOrderIndex: number;
  readonly nodeId: string | null;
  readonly nodeType: WorkflowNodeType | 'initial';
  readonly status: 'initialized' | 'executed' | 'awaiting_approval' | 'skipped' | 'restored';
  readonly state: Readonly<Record<string, unknown>>;
  readonly timestamp: number;
  readonly restoredFromSnapshotId?: string;
  readonly note?: string;
}

export interface WorkflowRunRecord {
  runId: string;
  workflowId: string;
  mode: 'dry_run' | 'step';
  status: 'ready' | 'running' | 'paused_approval' | 'completed';
  currentStepIndex: number;
  pendingNodeIndex: number;
  executionOrder: string[];
  state: Record<string, unknown>;
  snapshots: TimeMachineSnapshot[];
  startedAt: number;
  updatedAt: number;
}

interface InternalWorkflowRun {
  workflow: WorkflowDefinition;
  nodeById: Map<string, WorkflowNode>;
  record: WorkflowRunRecord;
  approvedGates: Set<string>;
  autoApproveGates: boolean;
}

export interface CreateRunOptions {
  runId?: string;
  initialState?: Record<string, unknown>;
  mode?: 'dry_run' | 'step';
  approveGates?: string[] | boolean;
  nowMs?: number;
}

/**
 * Dry-run and step-by-step workflow executor producing immutable Time Machine
 * snapshots at every step. Side-effect nodes are always simulated (never executed live).
 */
export class WorkflowRunner {
  private readonly runs = new Map<string, InternalWorkflowRun>();

  createRun(workflow: WorkflowDefinition, options: CreateRunOptions = {}): WorkflowRunRecord {
    const validation = validateWorkflow(workflow);
    if (!validation.valid) {
      throw new WorkflowValidationError(validation.errors);
    }

    const nowMs = options.nowMs ?? Date.now();
    const runId = options.runId?.trim() || `run_${crypto.randomUUID().slice(0, 12)}`;
    if (this.runs.has(runId)) {
      throw new Error(`Workflow run "${runId}" already exists.`);
    }

    const nodeById = new Map<string, WorkflowNode>();
    for (const node of workflow.nodes) {
      nodeById.set(node.id.trim(), { ...node, id: node.id.trim() });
    }

    const initialState = structuredClone(options.initialState ?? {});
    const initialSnapshot: TimeMachineSnapshot = deepFreeze({
      snapshotId: `snap_${runId}_0`,
      runId,
      stepIndex: 0,
      logicalOrderIndex: 0,
      nodeId: null,
      nodeType: 'initial' as const,
      status: 'initialized' as const,
      state: structuredClone(initialState),
      timestamp: nowMs,
      note: 'Initial state before first step.',
    });

    const approvedGates = new Set<string>(
      Array.isArray(options.approveGates) ? options.approveGates : [],
    );

    const record: WorkflowRunRecord = {
      runId,
      workflowId: workflow.id,
      mode: options.mode ?? 'step',
      status: 'ready',
      currentStepIndex: 0,
      pendingNodeIndex: 0,
      executionOrder: validation.executionOrder,
      state: initialState,
      snapshots: [initialSnapshot],
      startedAt: nowMs,
      updatedAt: nowMs,
    };

    this.runs.set(runId, {
      workflow: structuredClone(workflow),
      nodeById,
      record,
      approvedGates,
      autoApproveGates: options.approveGates === true,
    });

    return this.cloneRunRecord(record);
  }

  /**
   * Executes the next pending node in deterministic topological order and records
   * an immutable Time Machine snapshot.
   */
  step(
    runId: string,
    options: { approve?: boolean; nowMs?: number; transformPatch?: Record<string, unknown> } = {},
  ): { run: WorkflowRunRecord; snapshot: TimeMachineSnapshot } {
    const internal = this.runs.get(runId);
    if (!internal) {
      throw new WorkflowNotFoundError(`Workflow run "${runId}" not found.`);
    }

    const { record, nodeById } = internal;
    if (record.pendingNodeIndex >= record.executionOrder.length) {
      record.status = 'completed';
      const last = record.snapshots[record.snapshots.length - 1];
      return { run: this.cloneRunRecord(record), snapshot: last };
    }

    const nowMs = options.nowMs ?? Date.now();
    const nodeId = record.executionOrder[record.pendingNodeIndex];
    const node = nodeById.get(nodeId)!;
    const nextStepIndex = record.snapshots.length;
    const state = structuredClone(record.state);

    const trace = Array.isArray(state._trace) ? [...state._trace] : [];
    let snapshotStatus: TimeMachineSnapshot['status'] = 'executed';
    let note: string | undefined;

    if (node.type === 'approval_gate') {
      const approved =
        options.approve === true ||
        internal.autoApproveGates ||
        internal.approvedGates.has(node.id);
      if (!approved) {
        snapshotStatus = 'awaiting_approval';
        note = `Paused at approval gate "${node.id}". Explicit approval required to continue.`;
        record.status = 'paused_approval';
        const awaitingTrace = [...trace, { nodeId: node.id, type: node.type, status: 'awaiting_approval' }];
        state._trace = awaitingTrace;
        record.state = state;
        record.currentStepIndex = nextStepIndex;
        record.updatedAt = nowMs;

        const snapshot: TimeMachineSnapshot = deepFreeze({
          snapshotId: `snap_${runId}_${nextStepIndex}`,
          runId,
          stepIndex: nextStepIndex,
          logicalOrderIndex: record.pendingNodeIndex,
          nodeId: node.id,
          nodeType: node.type,
          status: snapshotStatus,
          state: structuredClone(state),
          timestamp: nowMs,
          note,
        });
        record.snapshots.push(snapshot);
        return { run: this.cloneRunRecord(record), snapshot };
      }

      internal.approvedGates.add(node.id);
      const approvals = Array.isArray(state.approvals) ? [...state.approvals] : [];
      approvals.push({ nodeId: node.id, approvedAt: nowMs, dryRun: true });
      state.approvals = approvals;
      note = `Approval gate "${node.id}" approved (dry-run).`;
    } else if (node.type === 'trigger') {
      state.triggered = true;
      state.triggeredBy = node.id;
      if (node.config && typeof node.config.payload === 'object' && node.config.payload !== null) {
        Object.assign(state, structuredClone(node.config.payload as Record<string, unknown>));
      }
      note = `Triggered via "${node.id}".`;
    } else if (node.type === 'transform') {
      if (node.config && typeof node.config.set === 'object' && node.config.set !== null) {
        Object.assign(state, structuredClone(node.config.set as Record<string, unknown>));
      }
      if (options.transformPatch) {
        Object.assign(state, structuredClone(options.transformPatch));
      }
      note = `Applied declarative transform "${node.id}".`;
    } else if (node.type === 'condition') {
      state.lastCondition = { nodeId: node.id, expression: node.config?.expression ?? null };
      note = `Evaluated condition node "${node.id}" (dry-run).`;
    } else if (isSideEffectNode(node)) {
      const planned = Array.isArray(state.plannedSideEffects) ? [...state.plannedSideEffects] : [];
      planned.push({
        nodeId: node.id,
        label: node.label ?? node.id,
        action: node.config?.action ?? 'side_effect',
        executed: false,
        dryRun: true,
      });
      state.plannedSideEffects = planned;
      note = `Simulated side-effect node "${node.id}" (never executed live in dry-run).`;
    } else if (node.type === 'output') {
      state.completedOutputNode = node.id;
      note = `Recorded output node "${node.id}".`;
    }

    trace.push({ nodeId: node.id, type: node.type, status: snapshotStatus });
    state._trace = trace;
    record.state = state;
    record.pendingNodeIndex += 1;
    record.currentStepIndex = nextStepIndex;
    record.updatedAt = nowMs;
    record.status = record.pendingNodeIndex >= record.executionOrder.length ? 'completed' : 'running';

    const snapshot: TimeMachineSnapshot = deepFreeze({
      snapshotId: `snap_${runId}_${nextStepIndex}`,
      runId,
      stepIndex: nextStepIndex,
      logicalOrderIndex: record.pendingNodeIndex,
      nodeId: node.id,
      nodeType: node.type,
      status: snapshotStatus,
      state: structuredClone(state),
      timestamp: nowMs,
      note,
    });
    record.snapshots.push(snapshot);
    return { run: this.cloneRunRecord(record), snapshot };
  }

  /**
   * Executes a validated workflow in dry-run mode until completion or until
   * an unapproved `approval_gate` pauses execution.
   */
  runDryRun(workflow: WorkflowDefinition, options: CreateRunOptions = {}): WorkflowRunRecord {
    const created = this.createRun(workflow, { ...options, mode: 'dry_run' });
    let current = created;
    while (current.status === 'ready' || current.status === 'running') {
      const { run } = this.step(created.runId, { nowMs: options.nowMs });
      current = run;
    }
    return current;
  }

  /**
   * Rewinds a workflow run back to a previous immutable Time Machine snapshot
   * without erasing prior history (appends a `restored` audit snapshot).
   */
  restoreSnapshot(runId: string, snapshotId: string, nowMs = Date.now()): WorkflowRunRecord {
    const internal = this.runs.get(runId);
    if (!internal) {
      throw new WorkflowNotFoundError(`Workflow run "${runId}" not found.`);
    }
    const target = internal.record.snapshots.find((s) => s.snapshotId === snapshotId);
    if (!target) {
      throw new WorkflowNotFoundError(`Snapshot "${snapshotId}" not found in run "${runId}".`);
    }

    const restoredState = structuredClone(target.state) as Record<string, unknown>;
    internal.record.state = restoredState;
    internal.record.pendingNodeIndex = target.logicalOrderIndex;
    internal.record.currentStepIndex = internal.record.snapshots.length;
    internal.record.status =
      target.logicalOrderIndex >= internal.record.executionOrder.length
        ? 'completed'
        : target.status === 'awaiting_approval'
          ? 'paused_approval'
          : 'running';
    internal.record.updatedAt = nowMs;

    const restoredSnapshot: TimeMachineSnapshot = deepFreeze({
      snapshotId: `snap_${runId}_${internal.record.snapshots.length}`,
      runId,
      stepIndex: internal.record.snapshots.length,
      logicalOrderIndex: target.logicalOrderIndex,
      nodeId: target.nodeId,
      nodeType: target.nodeType,
      status: 'restored' as const,
      state: structuredClone(restoredState),
      timestamp: nowMs,
      restoredFromSnapshotId: target.snapshotId,
      note: `Rewound run state to snapshot "${target.snapshotId}".`,
    });
    internal.record.snapshots.push(restoredSnapshot);

    return this.cloneRunRecord(internal.record);
  }

  getRun(runId: string): WorkflowRunRecord | null {
    const internal = this.runs.get(runId);
    return internal ? this.cloneRunRecord(internal.record) : null;
  }

  getSnapshots(runId: string): TimeMachineSnapshot[] {
    const internal = this.runs.get(runId);
    if (!internal) {
      throw new WorkflowNotFoundError(`Workflow run "${runId}" not found.`);
    }
    return internal.record.snapshots.map((snap) => cloneFrozen(snap));
  }

  findLatestRunByWorkflowId(workflowId: string): WorkflowRunRecord | null {
    let latest: InternalWorkflowRun | null = null;
    for (const internal of this.runs.values()) {
      if (internal.record.workflowId !== workflowId) continue;
      if (!latest || internal.record.updatedAt >= latest.record.updatedAt) {
        latest = internal;
      }
    }
    return latest ? this.cloneRunRecord(latest.record) : null;
  }

  private cloneRunRecord(record: WorkflowRunRecord): WorkflowRunRecord {
    return {
      ...record,
      executionOrder: [...record.executionOrder],
      state: structuredClone(record.state),
      snapshots: record.snapshots.map((snap) => cloneFrozen(snap)),
    };
  }
}

// ---------------------------------------------------------------------------
// Hierarchical GoalEngine (strictly verified milestone completion ratios)
// ---------------------------------------------------------------------------

export type MilestoneStatus = 'pending' | 'in_progress' | 'blocked' | 'verified' | 'failed';

export interface GoalMilestone {
  id: string;
  title: string;
  status: MilestoneStatus;
  dependsOn: string[];
  evidence?: string;
  verifiedAt: number | null;
}

export interface GoalMilestoneInput {
  id?: string;
  title: string;
  status?: MilestoneStatus;
  dependsOn?: string[];
  evidence?: string;
}

export interface GoalNode {
  id: string;
  title: string;
  parentId: string | null;
  milestones: GoalMilestone[];
  createdAt: number;
  updatedAt: number;
}

export interface GoalProgress {
  goalId: string;
  ownVerified: number;
  ownTotal: number;
  verifiedCount: number;
  totalCount: number;
  /** Strictly verifiedCount / totalCount (0 when totalCount === 0). Never inflated. */
  completionRatio: number;
  completionPct: number;
  childGoalIds: string[];
}

export class GoalEngine {
  private readonly goals = new Map<string, GoalNode>();

  createGoal(
    input: {
      id?: string;
      title: string;
      parentId?: string | null;
      milestones?: GoalMilestoneInput[];
    },
    nowMs = Date.now(),
  ): GoalNode {
    const title = input.title.trim();
    if (!title) {
      throw new Error('Goal title must be non-empty.');
    }
    const id = input.id?.trim() || `goal_${crypto.randomUUID().slice(0, 12)}`;
    if (this.goals.has(id)) {
      throw new Error(`Goal "${id}" already exists.`);
    }
    const parentId = input.parentId?.trim() || null;
    if (parentId && !this.goals.has(parentId)) {
      throw new Error(`Parent goal "${parentId}" does not exist.`);
    }

    const milestones: GoalMilestone[] = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < (input.milestones ?? []).length; i++) {
      const ms = input.milestones![i];
      const msId = ms.id?.trim() || `ms_${i + 1}`;
      if (seenIds.has(msId)) {
        throw new Error(`Duplicate milestone id "${msId}" in goal "${id}".`);
      }
      seenIds.add(msId);
      const status = ms.status ?? 'pending';
      milestones.push({
        id: msId,
        title: ms.title.trim(),
        status,
        dependsOn: [...(ms.dependsOn ?? [])],
        ...(ms.evidence !== undefined ? { evidence: ms.evidence } : {}),
        verifiedAt: status === 'verified' ? nowMs : null,
      });
    }

    this.validateMilestoneDependencies(id, milestones);

    const goal: GoalNode = {
      id,
      title,
      parentId,
      milestones,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    this.goals.set(id, goal);
    return structuredClone(goal);
  }

  private validateMilestoneDependencies(goalId: string, milestones: GoalMilestone[]): void {
    const byId = new Map<string, GoalMilestone>();
    for (const ms of milestones) byId.set(ms.id, ms);
    for (const ms of milestones) {
      for (const dep of ms.dependsOn) {
        if (!byId.has(dep)) {
          throw new Error(`Milestone "${ms.id}" in goal "${goalId}" depends on unknown milestone "${dep}".`);
        }
      }
    }

    const color = new Map<string, 0 | 1 | 2>();
    const visit = (id: string): void => {
      color.set(id, 1);
      for (const dep of byId.get(id)?.dependsOn ?? []) {
        const state = color.get(dep) ?? 0;
        if (state === 1) {
          throw new Error(`Circular milestone dependency detected in goal "${goalId}" involving "${dep}".`);
        }
        if (state === 0) visit(dep);
      }
      color.set(id, 2);
    };
    for (const ms of milestones) {
      if ((color.get(ms.id) ?? 0) === 0) visit(ms.id);
    }
  }

  addMilestone(goalId: string, input: GoalMilestoneInput, nowMs = Date.now()): GoalMilestone {
    const goal = this.goals.get(goalId);
    if (!goal) throw new WorkflowNotFoundError(`Goal "${goalId}" not found.`);
    const msId = input.id?.trim() || `ms_${goal.milestones.length + 1}`;
    if (goal.milestones.some((m) => m.id === msId)) {
      throw new Error(`Milestone "${msId}" already exists in goal "${goalId}".`);
    }
    const status = input.status ?? 'pending';
    const next: GoalMilestone = {
      id: msId,
      title: input.title.trim(),
      status,
      dependsOn: [...(input.dependsOn ?? [])],
      ...(input.evidence !== undefined ? { evidence: input.evidence } : {}),
      verifiedAt: status === 'verified' ? nowMs : null,
    };
    this.validateMilestoneDependencies(goalId, [...goal.milestones, next]);
    goal.milestones.push(next);
    goal.updatedAt = nowMs;
    return structuredClone(next);
  }

  updateMilestoneStatus(
    goalId: string,
    milestoneId: string,
    status: MilestoneStatus,
    evidence?: string,
    nowMs = Date.now(),
  ): GoalMilestone {
    const goal = this.goals.get(goalId);
    if (!goal) throw new WorkflowNotFoundError(`Goal "${goalId}" not found.`);
    const milestone = goal.milestones.find((m) => m.id === milestoneId);
    if (!milestone) {
      throw new WorkflowNotFoundError(`Milestone "${milestoneId}" not found in goal "${goalId}".`);
    }
    milestone.status = status;
    if (evidence !== undefined) milestone.evidence = evidence;
    milestone.verifiedAt = status === 'verified' ? nowMs : null;
    goal.updatedAt = nowMs;
    return structuredClone(milestone);
  }

  getGoal(goalId: string): GoalNode | null {
    const goal = this.goals.get(goalId);
    return goal ? structuredClone(goal) : null;
  }

  listGoals(): GoalNode[] {
    return [...this.goals.values()].map((g) => structuredClone(g));
  }

  /**
   * Computes honest completion ratio strictly from milestones with status === 'verified'
   * across this goal and all descendant goals.
   */
  getProgress(goalId: string): GoalProgress {
    const goal = this.goals.get(goalId);
    if (!goal) throw new WorkflowNotFoundError(`Goal "${goalId}" not found.`);

    const children = [...this.goals.values()].filter((g) => g.parentId === goalId);
    const ownTotal = goal.milestones.length;
    const ownVerified = goal.milestones.filter((m) => m.status === 'verified').length;

    let verifiedCount = ownVerified;
    let totalCount = ownTotal;
    for (const child of children) {
      const childProgress = this.getProgress(child.id);
      verifiedCount += childProgress.verifiedCount;
      totalCount += childProgress.totalCount;
    }

    const completionRatio = totalCount === 0 ? 0 : verifiedCount / totalCount;
    return {
      goalId,
      ownVerified,
      ownTotal,
      verifiedCount,
      totalCount,
      completionRatio,
      completionPct: Math.round(completionRatio * 10_000) / 100,
      childGoalIds: children.map((c) => c.id),
    };
  }

  /**
   * Finds the next unblocked milestone (pending or in_progress with every
   * dependency verified) inside this goal or optionally its descendants.
   */
  getNextUnblockedMilestone(
    goalId: string,
    options: { includeDescendants?: boolean } = {},
  ): { goalId: string; milestone: GoalMilestone } | null {
    const goal = this.goals.get(goalId);
    if (!goal) throw new WorkflowNotFoundError(`Goal "${goalId}" not found.`);
    const includeDescendants = options.includeDescendants ?? true;

    const byId = new Map(goal.milestones.map((m) => [m.id, m]));
    for (const ms of goal.milestones) {
      if (ms.status !== 'pending' && ms.status !== 'in_progress') continue;
      const depsMet = ms.dependsOn.every((depId) => byId.get(depId)?.status === 'verified');
      if (depsMet) {
        return { goalId: goal.id, milestone: structuredClone(ms) };
      }
    }

    if (includeDescendants) {
      const children = [...this.goals.values()]
        .filter((g) => g.parentId === goalId)
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
      for (const child of children) {
        const next = this.getNextUnblockedMilestone(child.id, { includeDescendants: true });
        if (next) return next;
      }
    }

    return null;
  }
}

export const workflowRunner = new WorkflowRunner();
export const goalEngine = new GoalEngine();
