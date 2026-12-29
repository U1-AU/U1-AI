import path from 'node:path';
import express, { type Response } from 'express';
import { z } from 'zod';
import { DATA_DIR } from '../store.js';
import {
  ApproverSchema,
  CreateGraphInputSchema,
  CyclicDependencyError,
  InvalidStateError,
  LeaseConflictError,
  NotFoundError,
  PolicyViolationError,
  TaskGraphStore,
} from '../taskGraph.js';

const GraphIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(200),
});

const NodeParamsSchema = z.object({
  id: z.string().trim().min(1).max(200),
  nodeId: z.string().trim().min(1).max(200),
});

const PauseBodySchema = z.object({
  actor: z.string().trim().min(1).max(200).optional(),
  reason: z.string().trim().max(1000).optional(),
});

const ResumeBodySchema = z.object({
  actor: z.string().trim().min(1).max(200).optional(),
});

const KillBodySchema = z.object({
  reason: z.string().trim().min(1).max(1000).default('Killed by operator'),
  actor: z.string().trim().min(1).max(200).optional(),
});

const CompensateBodySchema = z.object({
  actor: z.string().trim().min(1).max(200).optional(),
});

const ApproveBodySchema = z.union([
  ApproverSchema,
  z.object({ approver: ApproverSchema }),
]);

let sharedDefaultStore: TaskGraphStore | null = null;

function getDefaultStore(): TaskGraphStore {
  if (!sharedDefaultStore) {
    sharedDefaultStore = new TaskGraphStore(path.join(DATA_DIR, 'collective.sqlite'));
    sharedDefaultStore.reconcileAfterRestart();
  }
  return sharedDefaultStore;
}

function handleRouteError(res: Response, error: unknown): void {
  if (error instanceof z.ZodError) {
    res.status(400).json({
      error: 'Invalid request payload.',
      code: 'VALIDATION_ERROR',
      issues: error.issues,
    });
    return;
  }
  if (error instanceof CyclicDependencyError) {
    res.status(400).json({
      error: error.message,
      code: error.code,
      cycle: error.cycle,
      missingDependencies: error.missingDependencies,
    });
    return;
  }
  if (error instanceof PolicyViolationError) {
    res.status(403).json({
      error: error.message,
      code: error.code,
    });
    return;
  }
  if (error instanceof NotFoundError) {
    res.status(404).json({
      error: error.message,
      code: error.code,
    });
    return;
  }
  if (error instanceof LeaseConflictError || error instanceof InvalidStateError) {
    res.status(409).json({
      error: error.message,
      code: error.code,
    });
    return;
  }
  res.status(500).json({
    error: error instanceof Error ? error.message : String(error),
    code: 'INTERNAL_ERROR',
  });
}

/**
 * Express router factory for the U1 Collective Durable Task DAG engine.
 * When `store` is omitted, lazily opens `path.join(DATA_DIR, 'collective.sqlite')`
 * and runs restart reconciliation.
 */
export function createCollectiveRoutes(store?: TaskGraphStore): express.Router {
  const router = express.Router();
  const resolveStore = (): TaskGraphStore => store ?? getDefaultStore();

  router.get('/api/collective/graphs', (_req, res) => {
    try {
      const graphs = resolveStore().listGraphs();
      res.json({ graphs });
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/api/collective/graphs', (req, res) => {
    const parsed = CreateGraphInputSchema.safeParse(req.body);
    if (!parsed.success) {
      handleRouteError(res, parsed.error);
      return;
    }
    try {
      const s = resolveStore();
      const graph = s.createGraph(parsed.data);
      const readyNodes = s.readyNodes(graph.id);
      const receiptChain = s.verifyReceiptChain(graph.id);
      res.status(201).json({ graph, nodes: graph.nodes, readyNodes, receiptChain });
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/api/collective/graphs/:id', (req, res) => {
    const params = GraphIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      handleRouteError(res, params.error);
      return;
    }
    try {
      const s = resolveStore();
      const graph = s.getGraph(params.data.id);
      if (!graph) {
        throw new NotFoundError(`Task graph "${params.data.id}" not found.`);
      }
      const readyNodes = s.readyNodes(graph.id);
      const receiptChain = s.verifyReceiptChain(graph.id);
      const activeLeases = s.getActiveLeases(graph.id);
      res.json({
        graph,
        nodes: graph.nodes,
        readyNodes,
        receiptChain,
        activeLeases,
      });
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/api/collective/graphs/:id/pause', (req, res) => {
    const params = GraphIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      handleRouteError(res, params.error);
      return;
    }
    const body = PauseBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      handleRouteError(res, body.error);
      return;
    }
    try {
      const graph = resolveStore().pauseGraph(params.data.id, body.data.actor ?? 'human', body.data.reason);
      res.json({ graph });
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/api/collective/graphs/:id/resume', (req, res) => {
    const params = GraphIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      handleRouteError(res, params.error);
      return;
    }
    const body = ResumeBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      handleRouteError(res, body.error);
      return;
    }
    try {
      const graph = resolveStore().resumeGraph(params.data.id, body.data.actor ?? 'human');
      res.json({ graph });
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/api/collective/graphs/:id/kill', (req, res) => {
    const params = GraphIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      handleRouteError(res, params.error);
      return;
    }
    const body = KillBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      handleRouteError(res, body.error);
      return;
    }
    try {
      const graph = resolveStore().killGraph(params.data.id, body.data.reason, body.data.actor ?? 'human');
      res.json({ graph });
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/api/collective/graphs/:id/compensate', (req, res) => {
    const params = GraphIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      handleRouteError(res, params.error);
      return;
    }
    const body = CompensateBodySchema.safeParse(req.body ?? {});
    if (!body.success) {
      handleRouteError(res, body.error);
      return;
    }
    try {
      const s = resolveStore();
      const steps = s.compensateGraph(params.data.id, body.data.actor ?? 'human');
      const receiptChain = s.verifyReceiptChain(params.data.id);
      res.json({ graphId: params.data.id, steps, receiptChain });
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.post('/api/collective/graphs/:id/nodes/:nodeId/approve', (req, res) => {
    const params = NodeParamsSchema.safeParse(req.params);
    if (!params.success) {
      handleRouteError(res, params.error);
      return;
    }
    const body = ApproveBodySchema.safeParse(req.body);
    if (!body.success) {
      handleRouteError(res, body.error);
      return;
    }
    const approver = 'approver' in body.data ? body.data.approver : body.data;
    try {
      const s = resolveStore();
      const node = s.approveNode(params.data.id, params.data.nodeId, approver);
      const receiptChain = s.verifyReceiptChain(params.data.id);
      res.json({ node, receiptChain });
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  router.get('/api/collective/graphs/:id/receipts', (req, res) => {
    const params = GraphIdParamsSchema.safeParse(req.params);
    if (!params.success) {
      handleRouteError(res, params.error);
      return;
    }
    try {
      const s = resolveStore();
      const events = s.getEvents(params.data.id);
      const verification = s.verifyReceiptChain(params.data.id);
      res.json({
        graphId: params.data.id,
        events,
        verification,
      });
    } catch (error) {
      handleRouteError(res, error);
    }
  });

  return router;
}

export const collectiveRoutes = createCollectiveRoutes();
