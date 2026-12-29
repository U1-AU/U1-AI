import express from 'express';
import { z } from 'zod';
import {
  CortexStore,
  cortexStore as defaultCortexStore,
  isValidCortexScope,
  type CortexScope,
  type CortexValue,
} from '../cortex.js';
import {
  EmergencyStopController,
  EmergencyStopError,
  detectCrisisSupport,
  emergencyStop as defaultEmergencyStop,
  evaluateTradeProposal,
  getTrustCenterStatus,
  inspectOutboundFlow,
} from '../trustCenter.js';

export interface TrustRoutesDependencies {
  emergencyStop?: EmergencyStopController;
  cortex?: CortexStore;
}

const PreflightRequestSchema = z.object({
  destination: z.string().trim().min(1).max(500),
  isLocal: z.boolean(),
  model: z.string().trim().min(1).max(200).optional(),
  dataCategories: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  payloadText: z.string().max(500_000),
  projectLocalOnly: z.boolean().optional(),
  explicitOverride: z.boolean().optional(),
});

const EmergencyStopEngageSchema = z.object({
  reason: z.string().trim().min(1).max(500),
  actor: z.string().trim().min(1).max(120),
});

const EmergencyStopReleaseSchema = z.object({
  actor: z.string().trim().min(1).max(120),
  confirmationCode: z.string().trim().min(1).max(120),
});

const RiskCheckRequestSchema = z.object({
  proposal: z.object({
    symbol: z.string().trim().min(1).max(40),
    side: z.enum(['buy', 'sell']),
    notionalUsd: z.number().finite().positive(),
    mode: z.enum(['simulation', 'live']).optional(),
    liveExplicitlyApproved: z.boolean().optional(),
    providerRulesVerified: z.boolean().optional(),
    strategyId: z.string().trim().min(1).max(120).optional(),
    rationale: z.string().max(2000).optional(),
  }),
  limits: z.object({
    maxPositionPct: z.number().finite().positive().max(100),
    maxDailyLossPct: z.number().finite().positive().max(100),
    maxDrawdownPct: z.number().finite().positive().max(100),
    maxOrderUsd: z.number().finite().positive(),
  }),
  state: z.object({
    equityUsd: z.number().finite().positive(),
    currentPositionUsd: z.number().finite().optional(),
    dailyLossPct: z.number().finite().min(0),
    drawdownPct: z.number().finite().min(0),
    emergencyStopEngaged: z.boolean().optional(),
  }),
});

const CrisisCheckRequestSchema = z.object({
  text: z.string().max(100_000),
  region: z.string().trim().min(1).max(40).optional(),
});

const CortexValueSchema: z.ZodType<CortexValue> = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.record(z.string(), z.unknown()),
  z.array(z.unknown()),
]);

const CortexScopeSchema = z.string().refine(isValidCortexScope, {
  message: 'Scope must be "global" or "project:<id>".',
});

const CortexQuerySchema = z.object({
  scope: CortexScopeSchema.optional(),
  includeGlobal: z.enum(['true', 'false']).optional(),
  key: z.string().trim().min(1).max(200).optional(),
  source: z.enum(['explicit_user', 'accepted_review', 'project_config']).optional(),
  temporarySession: z.enum(['true', 'false']).optional(),
  includeExpired: z.enum(['true', 'false']).optional(),
});

const CortexCreateSchema = z.object({
  scope: CortexScopeSchema,
  key: z.string().trim().min(1).max(200),
  value: CortexValueSchema,
  source: z.enum(['explicit_user', 'accepted_review', 'project_config']),
  confidence: z.number().finite().min(0).max(1).optional(),
  expiresAt: z.number().finite().nullable().optional(),
  ttlMs: z.number().finite().positive().optional(),
  note: z.string().max(1000).optional(),
  temporarySession: z.boolean().optional(),
});

const CortexIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(120),
});

const CortexDeleteQuerySchema = z.object({
  temporarySession: z.enum(['true', 'false']).optional(),
});

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
    .join('; ');
}

export function createTrustRoutes(deps: TrustRoutesDependencies = {}): express.Router {
  const router = express.Router();
  const stopController = deps.emergencyStop ?? defaultEmergencyStop;
  const cortex = deps.cortex ?? defaultCortexStore;

  router.get('/api/trust/status', (_req, res) => {
    const trustStatus = getTrustCenterStatus(stopController);
    const cortexSnapshot = cortex.inspect();
    res.json({
      ...trustStatus,
      cortex: {
        enabled: cortexSnapshot.enabled,
        activeEntries: cortexSnapshot.activeEntries,
        expiredEntries: cortexSnapshot.expiredEntries,
        conflictCount: cortexSnapshot.conflicts.length,
        byScope: cortexSnapshot.byScope,
      },
    });
  });

  router.post('/api/trust/preflight', (req, res) => {
    const parsed = PreflightRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const result = inspectOutboundFlow({
      ...parsed.data,
      emergencyStopEngaged: stopController.isEngaged(),
    });
    res.json(result);
  });

  router.post('/api/trust/emergency-stop', (req, res) => {
    const parsed = EmergencyStopEngageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    try {
      const result = stopController.engage(parsed.data.reason, parsed.data.actor);
      res.json(result);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  router.post('/api/trust/emergency-stop/release', (req, res) => {
    const parsed = EmergencyStopReleaseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    try {
      const status = stopController.release(parsed.data.actor, parsed.data.confirmationCode);
      res.json({ released: true, status });
    } catch (error) {
      if (error instanceof EmergencyStopError) {
        const statusCode =
          error.code === 'INVALID_CONFIRMATION_CODE' ? 403 : error.code === 'NOT_ENGAGED' ? 409 : 400;
        res.status(statusCode).json({ error: error.message, code: error.code });
        return;
      }
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  router.post('/api/trust/risk-check', (req, res) => {
    const parsed = RiskCheckRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const { proposal, limits, state } = parsed.data;
    const decision = evaluateTradeProposal(proposal, limits, {
      ...state,
      emergencyStopEngaged: state.emergencyStopEngaged === true || stopController.isEngaged(),
    });
    res.json(decision);
  });

  router.post('/api/trust/crisis-check', (req, res) => {
    const parsed = CrisisCheckRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const result = detectCrisisSupport(parsed.data.text, parsed.data.region ?? 'AU');
    res.json(result);
  });

  router.get('/api/trust/cortex', (req, res) => {
    const parsed = CortexQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const temporarySession = parsed.data.temporarySession === 'true';
    const scope = parsed.data.scope as CortexScope | undefined;
    const includeGlobal = parsed.data.includeGlobal === 'true';
    const includeExpired = parsed.data.includeExpired === 'true';

    if (temporarySession) {
      res.json({
        enabled: cortex.isEnabled(),
        temporarySessionBypassed: true,
        entries: [],
        conflicts: [],
      });
      return;
    }

    const entries = cortex.query({
      scope,
      includeGlobal,
      key: parsed.data.key,
      source: parsed.data.source,
      includeExpired,
      temporarySession: false,
    });
    const conflicts = cortex.detectConflicts({ scope, temporarySession: false });
    res.json({
      enabled: cortex.isEnabled(),
      temporarySessionBypassed: false,
      entries,
      conflicts,
    });
  });

  router.post('/api/trust/cortex', (req, res) => {
    const parsed = CortexCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const { temporarySession = false, ...input } = parsed.data;
    if (temporarySession) {
      res.json({
        stored: false,
        entry: null,
        reason: 'temporary_session',
      });
      return;
    }
    if (!cortex.isEnabled()) {
      res.json({
        stored: false,
        entry: null,
        reason: 'opt_out',
      });
      return;
    }

    try {
      const entry = cortex.add(
        {
          ...input,
          scope: input.scope as CortexScope,
        },
        { temporarySession: false },
      );
      const conflicts = cortex.detectConflicts({ scope: input.scope as CortexScope });
      res.status(201).json({
        stored: entry !== null,
        entry,
        conflicts,
      });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  router.delete('/api/trust/cortex/:id', (req, res) => {
    const params = CortexIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: formatZodError(params.error) });
      return;
    }
    const query = CortexDeleteQuerySchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: formatZodError(query.error) });
      return;
    }
    if (query.data.temporarySession === 'true') {
      res.json({ deleted: false, id: params.data.id, reason: 'temporary_session' });
      return;
    }

    const deleted = cortex.delete(params.data.id);
    if (!deleted) {
      res.status(404).json({ error: 'Cortex memory entry not found.' });
      return;
    }
    res.json({ deleted: true, id: params.data.id });
  });

  return router;
}

export const trustRoutes = createTrustRoutes();
