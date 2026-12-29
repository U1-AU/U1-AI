import express, { type Response } from 'express';
import { z } from 'zod';
import {
  isValidGraphScope,
  KnowledgeGraphError,
  KnowledgeGraphStore,
  knowledgeGraphStore as defaultKnowledgeGraphStore,
} from '../knowledgeGraph.js';
import {
  isValidOpsScope,
  PersonalOpsStore,
  personalOpsStore as defaultPersonalOpsStore,
} from '../personalOps.js';
import {
  checkMarketConductCompliance,
  estimateTaxLotsFifo,
  evaluateFundedAccountRules,
  runSimulationBacktest,
} from '../tradingLab.js';
import {
  GoalEngine,
  goalEngine as defaultGoalEngine,
  validateWorkflow,
  WorkflowNotFoundError,
  WorkflowRunner,
  workflowRunner as defaultWorkflowRunner,
  WorkflowValidationError,
} from '../workflowEngine.js';

export interface WorkspaceOpsDeps {
  knowledgeGraph?: KnowledgeGraphStore;
  workflowRunner?: WorkflowRunner;
  goalEngine?: GoalEngine;
  personalOps?: PersonalOpsStore;
}

const TimeValueSchema = z.union([z.string().trim().min(1).max(128), z.number().finite()]);

const GraphScopeSchema = z.string().refine(isValidGraphScope, {
  message: 'Scope must be "global" or "project:<id>".',
});

const OpsScopeSchema = z.string().refine(isValidOpsScope, {
  message: 'Scope must be "global" or "project:<id>".',
});

// --- Trading Lab schemas ---

const OHLCBarSchema = z.object({
  time: TimeValueSchema,
  open: z.number().finite().positive(),
  high: z.number().finite().positive(),
  low: z.number().finite().positive(),
  close: z.number().finite().positive(),
  volume: z.number().finite().nonnegative().optional(),
});

const TradeSignalSchema = z.object({
  time: TimeValueSchema,
  action: z.enum(['buy', 'sell', 'flat']),
  sizePct: z.number().finite().min(0).max(100).optional(),
});

const BacktestRequestSchema = z.object({
  bars: z.array(OHLCBarSchema).min(1).max(50_000),
  signals: z.array(TradeSignalSchema).max(50_000).default([]),
  options: z
    .object({
      initialCapital: z.number().finite().positive().optional(),
      feeBps: z.number().finite().nonnegative().optional(),
      slippageBps: z.number().finite().nonnegative().optional(),
      periodsPerYear: z.number().finite().positive().optional(),
      executionPrice: z.enum(['close', 'open']).optional(),
      allowShort: z.boolean().optional(),
    })
    .optional(),
});

const NewsWindowSchema = z.object({
  label: z.string().trim().min(1).max(200).optional(),
  start: TimeValueSchema,
  end: TimeValueSchema,
});

const FundedCheckRequestSchema = z.object({
  state: z.object({
    initialBalance: z.number().finite().positive(),
    currentEquity: z.number().finite(),
    highWaterMark: z.number().finite(),
    dailyStartEquity: z.number().finite().positive().optional(),
    dailyLossUsd: z.number().finite().nonnegative().optional(),
    dailyLossPct: z.number().finite().nonnegative().optional(),
    dailyPnl: z.array(z.number().finite()).max(10_000).optional(),
    largestWinningDayUsd: z.number().finite().nonnegative().optional(),
    totalProfitUsd: z.number().finite().optional(),
    tradedInNewsWindow: z.boolean().optional(),
    tradeTimestamps: z.array(TimeValueSchema).max(10_000).optional(),
  }),
  rules: z.object({
    initialBalance: z.number().finite().positive().optional(),
    maxDailyLossUsd: z.number().finite().nonnegative().optional(),
    maxDailyLossPct: z.number().finite().nonnegative().optional(),
    maxDrawdownUsd: z.number().finite().nonnegative().optional(),
    maxDrawdownPct: z.number().finite().nonnegative().optional(),
    drawdownMode: z.enum(['trailing', 'static']).optional(),
    maxConsistencyPct: z.number().finite().positive().max(100).optional(),
    restrictedNewsWindows: z.array(NewsWindowSchema).max(500).optional(),
    blockNewsTrading: z.boolean().optional(),
  }),
});

const ConductCheckRequestSchema = z.object({
  description: z.string().max(20_000),
});

const TaxLotSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  asset: z.string().trim().min(1).max(60),
  acquiredAt: TimeValueSchema,
  quantity: z.number().finite().positive(),
  costBasisPerUnit: z.number().finite().nonnegative().optional(),
  totalCostBasis: z.number().finite().nonnegative().optional(),
  fees: z.number().finite().nonnegative().optional(),
});

const TaxDisposalSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  asset: z.string().trim().min(1).max(60),
  disposedAt: TimeValueSchema,
  quantity: z.number().finite().positive(),
  proceedsPerUnit: z.number().finite().nonnegative().optional(),
  totalProceeds: z.number().finite().nonnegative().optional(),
  fees: z.number().finite().nonnegative().optional(),
});

const TaxEstimateRequestSchema = z.object({
  lots: z.array(TaxLotSchema).max(10_000),
  disposals: z.array(TaxDisposalSchema).max(10_000),
  options: z.object({
    jurisdiction: z.enum(['AU', 'US']),
  }),
});

// --- Knowledge Graph schemas ---

const ProvenanceSchema = z
  .object({
    sourceUrl: z.string().trim().min(1).max(2048).optional(),
    docId: z.string().trim().min(1).max(256).optional(),
    retrievedAt: z.number().finite(),
    confidence: z.number().finite().min(0).max(1),
  })
  .refine((data) => Boolean(data.sourceUrl) || Boolean(data.docId), {
    message: 'Provenance must include at least one of sourceUrl or docId.',
  });

const GraphEntitiesQuerySchema = z.object({
  scope: GraphScopeSchema.default('global'),
  type: z.string().trim().min(1).max(120).optional(),
  q: z.string().trim().min(1).max(200).optional(),
  staleMaxAgeMs: z.coerce.number().finite().nonnegative().optional(),
  nowMs: z.coerce.number().finite().optional(),
  includeContradictions: z.enum(['true', 'false']).optional(),
});

const CreateGraphEntitySchema = z.object({
  id: z.string().trim().min(1).max(160).optional(),
  scope: GraphScopeSchema,
  type: z.string().trim().min(1).max(120),
  label: z.string().trim().min(1).max(300),
  properties: z.record(z.string(), z.unknown()).optional(),
  provenance: ProvenanceSchema,
});

const CreateGraphEdgeSchema = z.object({
  id: z.string().trim().min(1).max(160).optional(),
  scope: GraphScopeSchema,
  subjectId: z.string().trim().min(1).max(160),
  predicate: z.string().trim().min(1).max(160),
  objectId: z.string().trim().min(1).max(160),
  objectValue: z.string().max(1000).optional(),
  allowMultiple: z.boolean().optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
  provenance: ProvenanceSchema,
});

const NeighborhoodQuerySchema = z.object({
  scope: GraphScopeSchema,
  entityId: z.string().trim().min(1).max(160),
  maxDepth: z.coerce.number().int().min(0).max(10).optional(),
});

// --- Workflow Engine schemas ---

const WorkflowNodeSchema = z.object({
  id: z.string().trim().min(1).max(160),
  type: z.enum(['trigger', 'transform', 'condition', 'approval_gate', 'side_effect', 'output']),
  label: z.string().trim().min(1).max(300).optional(),
  hasSideEffect: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
});

const WorkflowEdgeSchema = z.object({
  id: z.string().trim().min(1).max(160).optional(),
  from: z.string().trim().min(1).max(160),
  to: z.string().trim().min(1).max(160),
  condition: z.string().max(1000).optional(),
});

const WorkflowDefinitionSchema = z.object({
  id: z.string().trim().min(1).max(160),
  name: z.string().trim().min(1).max(300).optional(),
  nodes: z.array(WorkflowNodeSchema).max(1000),
  edges: z.array(WorkflowEdgeSchema).max(5000),
});

const RunWorkflowRequestSchema = z.object({
  workflow: WorkflowDefinitionSchema,
  runId: z.string().trim().min(1).max(160).optional(),
  mode: z.enum(['dry_run', 'step']).optional(),
  initialState: z.record(z.string(), z.unknown()).optional(),
  approveGates: z.union([z.boolean(), z.array(z.string().trim().min(1).max(160))]).optional(),
});

const WorkflowIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(160),
});

// --- Personal Ops schemas ---

const PersonalItemsQuerySchema = z.object({
  scope: OpsScopeSchema.default('global'),
  kind: z.enum(['cashflow', 'expiry', 'decision', 'action']).optional(),
  status: z.string().trim().min(1).max(60).optional(),
});

const CreateCashflowSchema = z.object({
  id: z.string().trim().min(1).max(160).optional(),
  scope: OpsScopeSchema.default('global'),
  kind: z.literal('cashflow'),
  direction: z.enum(['income', 'expense']),
  amount: z.number().finite().positive(),
  currency: z.string().trim().min(1).max(12).optional(),
  category: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(1000),
  occurredAt: z.number().finite(),
  recurring: z.boolean().optional(),
});

const CreateExpirySchema = z.object({
  id: z.string().trim().min(1).max(160).optional(),
  scope: OpsScopeSchema.default('global'),
  kind: z.literal('expiry'),
  category: z.enum(['document', 'subscription', 'warranty', 'medication', 'other']),
  title: z.string().trim().min(1).max(300),
  expiresAt: z.number().finite(),
  alertDaysBefore: z.number().finite().nonnegative().max(3650).optional(),
  notes: z.string().max(2000).optional(),
  resolved: z.boolean().optional(),
});

const CreateDecisionSchema = z.object({
  id: z.string().trim().min(1).max(160).optional(),
  scope: OpsScopeSchema.default('global'),
  kind: z.literal('decision'),
  title: z.string().trim().min(1).max(300),
  rationale: z.string().trim().min(1).max(4000),
  alternatives: z.array(z.string().trim().min(1).max(500)).max(50).optional(),
  status: z.enum(['pending_review', 'active', 'superseded', 'reversed']).optional(),
  decidedAt: z.number().finite().optional(),
  reviewDate: z.number().finite().nullable().optional(),
});

const CreateActionSchema = z.object({
  id: z.string().trim().min(1).max(160).optional(),
  scope: OpsScopeSchema.default('global'),
  kind: z.literal('action'),
  title: z.string().trim().min(1).max(300),
  owner: z.string().trim().min(1).max(160),
  dueAt: z.number().finite().nullable().optional(),
  status: z.enum(['open', 'done', 'cancelled']).optional(),
  source: z.string().trim().max(300).optional(),
  notes: z.string().max(2000).optional(),
});

const CreatePersonalItemSchema = z.discriminatedUnion('kind', [
  CreateCashflowSchema,
  CreateExpirySchema,
  CreateDecisionSchema,
  CreateActionSchema,
]);

const BriefingQuerySchema = z.object({
  scope: OpsScopeSchema.default('global'),
  nowMs: z.coerce.number().finite().optional(),
  upcomingWindowDays: z.coerce.number().int().min(1).max(365).optional(),
});

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
    .join('; ');
}

function sendValidationError(res: Response, error: z.ZodError): void {
  res.status(400).json({
    error: formatZodError(error),
    code: 'VALIDATION_ERROR',
    issues: error.issues,
  });
}

function handleDomainError(res: Response, error: unknown): void {
  if (error instanceof KnowledgeGraphError) {
    const status =
      error.code === 'CROSS_SCOPE_VIOLATION'
        ? 403
        : error.code === 'NOT_FOUND'
          ? 404
          : 400;
    res.status(status).json({ error: error.message, code: error.code });
    return;
  }
  if (error instanceof WorkflowValidationError) {
    res.status(400).json({
      error: error.message,
      code: error.code,
      errors: error.errors,
    });
    return;
  }
  if (error instanceof WorkflowNotFoundError) {
    res.status(404).json({ error: error.message, code: error.code });
    return;
  }
  res.status(400).json({
    error: error instanceof Error ? error.message : String(error),
    code: 'BAD_REQUEST',
  });
}

export function createWorkspaceOpsRoutes(deps: WorkspaceOpsDeps = {}): express.Router {
  const router = express.Router();
  const graph = deps.knowledgeGraph ?? defaultKnowledgeGraphStore;
  const runner = deps.workflowRunner ?? defaultWorkflowRunner;
  const _goals = deps.goalEngine ?? defaultGoalEngine;
  const ops = deps.personalOps ?? defaultPersonalOpsStore;
  void _goals;

  // --- Trading Lab routes (Simulation-Only) ---

  router.post('/api/ops-suite/trading/backtest', (req, res) => {
    const parsed = BacktestRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    try {
      const result = runSimulationBacktest(parsed.data.bars, parsed.data.signals, parsed.data.options);
      res.json(result);
    } catch (error) {
      handleDomainError(res, error);
    }
  });

  router.post('/api/ops-suite/trading/funded-check', (req, res) => {
    const parsed = FundedCheckRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    try {
      const result = evaluateFundedAccountRules(parsed.data.state, parsed.data.rules);
      res.json(result);
    } catch (error) {
      handleDomainError(res, error);
    }
  });

  router.post('/api/ops-suite/trading/conduct-check', (req, res) => {
    const parsed = ConductCheckRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const result = checkMarketConductCompliance(parsed.data.description);
    res.json(result);
  });

  router.post('/api/ops-suite/trading/tax-estimate', (req, res) => {
    const parsed = TaxEstimateRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    try {
      const result = estimateTaxLotsFifo(parsed.data.lots, parsed.data.disposals, parsed.data.options);
      res.json(result);
    } catch (error) {
      handleDomainError(res, error);
    }
  });

  // --- Knowledge Graph routes ---

  router.get('/api/ops-suite/graph/entities', (req, res) => {
    const parsed = GraphEntitiesQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    try {
      const { scope, type, q, staleMaxAgeMs, nowMs, includeContradictions } = parsed.data;
      const entities = graph.listEntities(scope, { type, q });
      const payload: Record<string, unknown> = { scope, entities };
      if (staleMaxAgeMs !== undefined) {
        payload.staleNodes = graph.findStaleNodes(staleMaxAgeMs, nowMs, scope);
      }
      if (includeContradictions === 'true') {
        payload.contradictions = graph.findContradictions(scope);
      }
      res.json(payload);
    } catch (error) {
      handleDomainError(res, error);
    }
  });

  router.post('/api/ops-suite/graph/entities', (req, res) => {
    const parsed = CreateGraphEntitySchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    try {
      const entity = graph.upsertEntity(parsed.data);
      res.status(201).json({ entity });
    } catch (error) {
      handleDomainError(res, error);
    }
  });

  router.post('/api/ops-suite/graph/edges', (req, res) => {
    const parsed = CreateGraphEdgeSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    try {
      const edge = graph.addEdge(parsed.data);
      res.status(201).json({ edge });
    } catch (error) {
      handleDomainError(res, error);
    }
  });

  router.get('/api/ops-suite/graph/neighborhood', (req, res) => {
    const parsed = NeighborhoodQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    try {
      const result = graph.queryNeighborhood(
        parsed.data.scope,
        parsed.data.entityId,
        parsed.data.maxDepth ?? 2,
      );
      if (!result.found) {
        res.status(404).json({
          error: `Entity "${parsed.data.entityId}" not found in scope "${parsed.data.scope}".`,
          code: 'NOT_FOUND',
          ...result,
        });
        return;
      }
      res.json(result);
    } catch (error) {
      handleDomainError(res, error);
    }
  });

  // --- Workflow Engine routes ---

  router.post('/api/ops-suite/workflows/validate', (req, res) => {
    const parsed = WorkflowDefinitionSchema.safeParse(req.body?.workflow ?? req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const result = validateWorkflow(parsed.data);
    res.json(result);
  });

  router.post('/api/ops-suite/workflows/run', (req, res) => {
    const parsed = RunWorkflowRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    try {
      const { workflow, runId, mode, initialState, approveGates } = parsed.data;
      const run =
        mode === 'step'
          ? runner.createRun(workflow, { runId, initialState, mode: 'step', approveGates })
          : runner.runDryRun(workflow, { runId, initialState, approveGates });
      res.status(201).json({ run });
    } catch (error) {
      handleDomainError(res, error);
    }
  });

  router.get('/api/ops-suite/workflows/:id/snapshots', (req, res) => {
    const params = WorkflowIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      sendValidationError(res, params.error);
      return;
    }
    const run = runner.getRun(params.data.id) ?? runner.findLatestRunByWorkflowId(params.data.id);
    if (!run) {
      res.status(404).json({
        error: `No workflow run found for "${params.data.id}".`,
        code: 'NOT_FOUND',
      });
      return;
    }
    res.json({
      runId: run.runId,
      workflowId: run.workflowId,
      status: run.status,
      currentStepIndex: run.currentStepIndex,
      state: run.state,
      snapshots: run.snapshots,
    });
  });

  // --- Personal Ops routes ---

  router.get('/api/ops-suite/personal/items', (req, res) => {
    const parsed = PersonalItemsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    try {
      const items = ops.listItems(parsed.data.scope, {
        kind: parsed.data.kind,
        status: parsed.data.status,
      });
      res.json({
        scope: parsed.data.scope,
        items,
        cashflow: ops.getCashflowSummary(parsed.data.scope),
      });
    } catch (error) {
      handleDomainError(res, error);
    }
  });

  router.post('/api/ops-suite/personal/items', (req, res) => {
    const parsed = CreatePersonalItemSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    try {
      const item = ops.addItem(parsed.data);
      res.status(201).json({ item });
    } catch (error) {
      handleDomainError(res, error);
    }
  });

  router.get('/api/ops-suite/personal/briefing', (req, res) => {
    const parsed = BriefingQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    try {
      const briefing = ops.buildMorningBriefing(parsed.data.nowMs, parsed.data.scope, {
        upcomingWindowDays: parsed.data.upcomingWindowDays,
      });
      res.json(briefing);
    } catch (error) {
      handleDomainError(res, error);
    }
  });

  return router;
}

export const workspaceOpsRoutes = createWorkspaceOpsRoutes();
