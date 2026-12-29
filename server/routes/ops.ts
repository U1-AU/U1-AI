import express from 'express';
import { z } from 'zod';
import {
  FeatureFlagRegistry,
  SafeModeController,
  checkSkillCompatibility,
  featureFlags as defaultFeatureFlags,
  forecastCapacity,
  runHealthDiagnostics,
  safeModeController as defaultSafeModeController,
} from '../platformOps.js';
import { DATA_DIR } from '../store.js';

export interface OpsRoutesDependencies {
  dataDir?: string;
  safeMode?: SafeModeController;
  flags?: FeatureFlagRegistry;
}

const SafeModeUpdateSchema = z
  .object({
    active: z.boolean(),
    reason: z.string().trim().min(1).max(500).optional(),
    actor: z.string().trim().min(1).max(120),
  })
  .refine((data) => !data.active || Boolean(data.reason), {
    message: 'reason is required when entering safe mode.',
    path: ['reason'],
  });

const DefineFlagSchema = z.object({
  key: z.string().trim().min(1).max(200),
  enabled: z.boolean(),
  rolloutPct: z.number().finite().min(0).max(100),
  stage: z.enum(['off', 'internal', 'canary', 'ga']),
  killSwitch: z.boolean().optional(),
  description: z.string().max(1000).optional(),
  actor: z.string().trim().min(1).max(120).optional(),
});

const FlagKeyParamsSchema = z.object({
  key: z.string().trim().min(1).max(200),
});

const FlagEvaluateSchema = z.object({
  subjectId: z.string().min(1).max(500),
});

const CompatibilityRequestSchema = z.object({
  manifest: z.object({
    id: z.string().trim().min(1).max(200).optional(),
    name: z.string().trim().min(1).max(200).optional(),
    requiresRuntime: z.string().trim().max(200).optional(),
    requiredCapabilities: z.array(z.string().trim().min(1).max(120)).max(200).optional(),
  }),
  runtimeVersion: z.string().trim().min(1).max(120),
  availableCapabilities: z.array(z.string().trim().min(1).max(120)).max(500).default([]),
});

const CapacityForecastRequestSchema = z.object({
  samples: z
    .array(
      z.object({
        timestampMs: z.number().finite(),
        value: z.number().finite(),
      }),
    )
    .max(100_000),
  windowHours: z.number().finite().min(0).max(24 * 365 * 10),
});

function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
    .join('; ');
}

export function createOpsRoutes(deps: OpsRoutesDependencies = {}): express.Router {
  const router = express.Router();
  const dataDir = deps.dataDir ?? DATA_DIR;
  const safeMode = deps.safeMode ?? defaultSafeModeController;
  const flags = deps.flags ?? defaultFeatureFlags;

  router.get('/api/ops/health', (_req, res) => {
    const report = runHealthDiagnostics(dataDir);
    res.status(report.ok ? 200 : 503).json(report);
  });

  router.get('/api/ops/safe-mode', (_req, res) => {
    res.json(safeMode.status());
  });

  router.post('/api/ops/safe-mode', (req, res) => {
    const parsed = SafeModeUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    try {
      const status = parsed.data.active
        ? safeMode.enter(parsed.data.reason!, parsed.data.actor)
        : safeMode.exit(parsed.data.actor);
      res.json(status);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/ops/flags', (_req, res) => {
    res.json({
      flags: flags.listFlags(),
      auditLog: flags.auditLog(),
    });
  });

  router.post('/api/ops/flags', (req, res) => {
    const parsed = DefineFlagSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    try {
      const { actor = 'api', ...definition } = parsed.data;
      const flag = flags.defineFlag(definition, actor);
      res.status(201).json({ flag });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/ops/flags/:key/evaluate', (req, res) => {
    const params = FlagKeyParamsSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: formatZodError(params.error) });
      return;
    }
    const parsed = FlagEvaluateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const evaluation = flags.evaluate(params.data.key, parsed.data.subjectId);
    res.json(evaluation);
  });

  router.post('/api/ops/compatibility', (req, res) => {
    const parsed = CompatibilityRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const result = checkSkillCompatibility(
      parsed.data.manifest,
      parsed.data.runtimeVersion,
      parsed.data.availableCapabilities,
    );
    res.json(result);
  });

  router.post('/api/ops/capacity-forecast', (req, res) => {
    const parsed = CapacityForecastRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    try {
      const forecast = forecastCapacity(parsed.data.samples, parsed.data.windowHours);
      res.json(forecast);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

export const opsRoutes = createOpsRoutes();
