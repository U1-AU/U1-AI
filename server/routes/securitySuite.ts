import express from 'express';
import { z } from 'zod';
import {
  analyzeUrlSafety,
  checkCyberSafety,
  containIncident,
  defaultQuarantineStore,
  generateSbom,
  runAdversarialChecks,
  type QuarantineStore,
} from '../securitySuite.js';
import { store } from '../store.js';
import { emergencyStop, type EmergencyStopController } from '../trustCenter.js';

const urlCheckSchema = z.object({
  url: z.string().min(1).max(4096),
});

const quarantineCreateSchema = z.object({
  label: z.string().trim().min(1).max(200),
  source: z.string().trim().min(1).max(500),
  reason: z.string().trim().min(1).max(500),
  content: z.string().max(1_000_000),
});

const quarantineReleaseSchema = z.object({
  reviewer: z.string().trim().min(1).max(120),
  releaseNote: z.string().trim().min(4).max(1000),
});

const containSchema = z.object({
  reason: z.string().trim().min(2).max(1000),
  actor: z.string().trim().min(1).max(120).optional(),
  severity: z.enum(['medium', 'high', 'critical']).optional(),
  rawIndicators: z.array(z.string().max(2000)).max(50).optional(),
  affectedSystems: z.array(z.string().max(120)).max(25).optional(),
});

const cyberCheckSchema = z.object({
  request: z.string().trim().min(1).max(8000),
});

export function createSecuritySuiteRoutes(options: {
  quarantine?: QuarantineStore;
  controller?: EmergencyStopController;
  projectRoot?: () => string;
} = {}): express.Router {
  const router = express.Router();
  const quarantine = options.quarantine ?? defaultQuarantineStore;
  const controller = options.controller ?? emergencyStop;
  const getRoot = options.projectRoot ?? (() => store.getProjectRoot());

  router.post('/api/security-suite/url-check', (req, res) => {
    const parsed = urlCheckSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid URL request.' });
      return;
    }
    res.json(analyzeUrlSafety(parsed.data.url));
  });

  router.get('/api/security-suite/quarantine', (req, res) => {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
    if (rawStatus && !['quarantined', 'released', 'destroyed'].includes(rawStatus)) {
      res.status(400).json({ error: 'Invalid status filter.' });
      return;
    }
    res.json({
      items: quarantine.list(rawStatus as 'quarantined' | 'released' | 'destroyed' | undefined),
    });
  });

  router.post('/api/security-suite/quarantine', (req, res) => {
    const parsed = quarantineCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid quarantine payload.' });
      return;
    }
    res.status(201).json({ item: quarantine.quarantine(parsed.data) });
  });

  router.post('/api/security-suite/quarantine/:id/release', (req, res) => {
    const parsed = quarantineReleaseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Reviewer and releaseNote required.' });
      return;
    }
    try {
      const item = quarantine.release(req.params.id, parsed.data.reviewer, parsed.data.releaseNote);
      res.json({ item });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(msg.includes('not found') ? 404 : 409).json({ error: msg });
    }
  });

  router.delete('/api/security-suite/quarantine/:id', (req, res) => {
    try {
      const item = quarantine.destroy(req.params.id);
      res.json({ item });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/security-suite/adversarial-run', (_req, res) => {
    res.json(runAdversarialChecks());
  });

  router.post('/api/security-suite/contain', (req, res) => {
    const parsed = containSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid containment payload.' });
      return;
    }
    res.json(containIncident(parsed.data, controller));
  });

  router.post('/api/security-suite/cyber-check', (req, res) => {
    const parsed = cyberCheckSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid cyber safety request.' });
      return;
    }
    res.json(checkCyberSafety(parsed.data.request));
  });

  router.get('/api/security-suite/sbom', (req, res) => {
    try {
      const includeDev = req.query.includeDev === 'true';
      res.json(generateSbom(getRoot(), includeDev));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

export const securitySuiteRoutes = createSecuritySuiteRoutes();
