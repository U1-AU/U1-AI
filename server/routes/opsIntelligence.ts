import express from 'express';
import { z } from 'zod';
import {
  buildPresentationOutline,
  clusterDefects,
  compileRecordedWorkflow,
  defaultCollaborationRooms,
  defaultCommandRegistry,
  defaultDigitalTwin,
  defaultSmartClipboard,
  evaluateNegotiationMatrix,
  extractMeetingActions,
  rankOpportunities,
  runDeterministicScenario,
  type CollaborationRoomStore,
  type DigitalTwinStore,
  type SmartClipboardStore,
  type UniversalCommandRegistry,
} from '../opsIntelligence.js';

const clipboardAddSchema = z.object({
  content: z.string().min(1).max(200_000),
  contentType: z.enum(['text', 'code', 'url', 'json']).optional(),
  pinned: z.boolean().optional(),
  ttlMs: z.number().int().min(1000).optional(),
});

const twinUpsertSchema = z.object({
  domain: z.enum(['schedule', 'communication', 'coding', 'finance', 'general']),
  statement: z.string().trim().min(1).max(2000),
  approvedByUser: z.boolean(),
  confidence: z.number().min(0).max(1).optional(),
});

const scenarioSchema = z.object({
  name: z.string().min(1).max(160),
  initialValue: z.number().finite(),
  monthlyContribution: z.number().finite(),
  annualGrowthRate: z.number().min(-0.99).max(5),
  annualVolatility: z.number().min(0).max(5),
  months: z.number().int().min(1).max(600),
});

const opportunitySchema = z.object({
  candidates: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        impact: z.number(),
        effort: z.number(),
        confidence: z.number(),
        risk: z.number(),
      }),
    )
    .max(200),
});

const recordWorkflowSchema = z.object({
  name: z.string().min(1).max(160),
  steps: z
    .array(
      z.object({
        label: z.string().min(1).max(160),
        kind: z.enum(['transform', 'side_effect', 'notify']),
        requiresApproval: z.boolean().optional(),
        config: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .min(1)
    .max(50),
});

const roomCreateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  members: z.array(z.string().trim().min(1)).min(1).max(50),
});

const roomPostSchema = z.object({
  authorId: z.string().trim().min(1),
  authorRole: z.enum(['human', 'agent']),
  content: z.string().trim().min(1).max(20_000),
});

const meetingSchema = z.object({
  transcript: z.string().min(1).max(200_000),
});

const outlineSchema = z.object({
  title: z.string().min(1).max(200),
  sections: z
    .array(
      z.object({
        heading: z.string().min(1).max(200),
        points: z.array(z.string()).max(20),
      }),
    )
    .max(40),
});

const defectsSchema = z.object({
  events: z
    .array(
      z.object({
        component: z.string().min(1),
        errorCode: z.string().min(1),
        severity: z.enum(['low', 'medium', 'high', 'critical']),
        message: z.string(),
      }),
    )
    .max(500),
});

const negotiationSchema = z.object({
  targetPrice: z.number().finite(),
  reservationPrice: z.number().finite(),
  counterpartyOpening: z.number().finite(),
  role: z.enum(['buyer', 'seller']),
});

export function createOpsIntelligenceRoutes(deps: {
  clipboard?: SmartClipboardStore;
  twin?: DigitalTwinStore;
  commands?: UniversalCommandRegistry;
  rooms?: CollaborationRoomStore;
} = {}): express.Router {
  const router = express.Router();
  const clipboard = deps.clipboard ?? defaultSmartClipboard;
  const twin = deps.twin ?? defaultDigitalTwin;
  const commands = deps.commands ?? defaultCommandRegistry;
  const rooms = deps.rooms ?? defaultCollaborationRooms;

  router.get('/api/ops-intel/clipboard', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    res.json({ items: clipboard.list(q) });
  });

  router.post('/api/ops-intel/clipboard', (req, res) => {
    const parsed = clipboardAddSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid clipboard payload.' });
      return;
    }
    res.status(201).json({ item: clipboard.add(parsed.data.content, parsed.data) });
  });

  router.get('/api/ops-intel/digital-twin', (_req, res) => {
    res.json({ facts: twin.list() });
  });

  router.post('/api/ops-intel/digital-twin', (req, res) => {
    const parsed = twinUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid digital twin payload.' });
      return;
    }
    try {
      res.status(201).json({ fact: twin.upsert(parsed.data) });
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/ops-intel/commands', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const localOnly = req.query.localOnly === 'true';
    res.json({ commands: commands.search(q, { localOnly }) });
  });

  router.post('/api/ops-intel/scenario', (req, res) => {
    const parsed = scenarioSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid scenario input.' });
      return;
    }
    res.json(runDeterministicScenario(parsed.data));
  });

  router.post('/api/ops-intel/opportunities/rank', (req, res) => {
    const parsed = opportunitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid opportunities payload.' });
      return;
    }
    res.json({ ranked: rankOpportunities(parsed.data.candidates) });
  });

  router.post('/api/ops-intel/workflow-recorder/compile', (req, res) => {
    const parsed = recordWorkflowSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid recorded steps.' });
      return;
    }
    res.json({ workflow: compileRecordedWorkflow(parsed.data.name, parsed.data.steps) });
  });

  router.post('/api/ops-intel/rooms', (req, res) => {
    const parsed = roomCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid room creation payload.' });
      return;
    }
    res.status(201).json({ room: rooms.createRoom(parsed.data.name, parsed.data.members) });
  });

  router.post('/api/ops-intel/rooms/:id/messages', (req, res) => {
    const parsed = roomPostSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid room message.' });
      return;
    }
    try {
      const msg = rooms.post(req.params.id, parsed.data.authorId, parsed.data.authorRole, parsed.data.content);
      res.status(201).json({ message: msg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(msg.includes('not found') ? 404 : 403).json({ error: msg });
    }
  });

  router.post('/api/ops-intel/meetings/actions', (req, res) => {
    const parsed = meetingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid transcript.' });
      return;
    }
    res.json({ actions: extractMeetingActions(parsed.data.transcript) });
  });

  router.post('/api/ops-intel/presentations/outline', (req, res) => {
    const parsed = outlineSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid presentation outline.' });
      return;
    }
    res.json({ slides: buildPresentationOutline(parsed.data.title, parsed.data.sections) });
  });

  router.post('/api/ops-intel/defects/cluster', (req, res) => {
    const parsed = defectsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid defects payload.' });
      return;
    }
    res.json({ clusters: clusterDefects(parsed.data.events) });
  });

  router.post('/api/ops-intel/negotiation/evaluate', (req, res) => {
    const parsed = negotiationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid negotiation payload.' });
      return;
    }
    res.json(evaluateNegotiationMatrix(parsed.data));
  });

  return router;
}

export const opsIntelligenceRoutes = createOpsIntelligenceRoutes();
