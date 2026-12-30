import express, { type Request, type Response, type Router } from 'express';
import { z } from 'zod';
import {
  DEVICE_CATEGORIES,
  DEVICE_KINDS,
  DeviceBridgeRegistry,
  analyzeMocapKeyframes,
  collectHostHardwareTelemetry,
  estimateBimBom,
  generateParametricStl,
  optimizeFleetRoute,
  validateGcode,
} from '../hardwareBridges.js';
import { DATA_DIR } from '../store.js';

const stateValueSchema = z.union([z.string(), z.number().finite(), z.boolean()]);
const stateRecordSchema = z.record(z.string(), stateValueSchema);

const registerDeviceSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  name: z.string().trim().min(1).max(160),
  kind: z.enum(DEVICE_KINDS),
  room: z.string().trim().min(1).max(120).optional(),
  endpoint: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(500).optional(),
  capabilities: z.array(z.string().trim().min(1).max(80)).max(64).optional(),
  state: stateRecordSchema.optional(),
  online: z.boolean().optional(),
  adapterId: z.string().trim().min(1).max(120).optional(),
});

const updateDeviceSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  room: z.string().trim().max(120).optional(),
  endpoint: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(500).optional(),
  capabilities: z.array(z.string().trim().min(1).max(80)).max(64).optional(),
  state: stateRecordSchema.optional(),
  online: z.boolean().optional(),
  adapterId: z.string().trim().max(120).optional(),
});

const probeDeviceSchema = z.object({
  endpoint: z.string().trim().min(1).max(300).optional(),
  timeoutMs: z.number().int().min(100).max(4000).optional(),
});

const sceneConditionSchema = z.object({
  deviceId: z.string().trim().min(1),
  key: z.string().trim().min(1),
  equals: stateValueSchema,
});

const sceneActionSchema = z.object({
  deviceId: z.string().trim().min(1),
  patch: stateRecordSchema,
});

const sceneDefinitionSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(400).optional(),
  conditions: z.array(sceneConditionSchema).max(32).optional(),
  actions: z.array(sceneActionSchema).min(1).max(64),
});

const runSceneSchema = z.object({
  sceneId: z.string().trim().min(1).optional(),
  scene: sceneDefinitionSchema.optional(),
  save: z.boolean().optional(),
  dryRun: z.boolean().optional(),
});

const stlRequestSchema = z.object({
  shape: z.enum(['box', 'cylinder', 'bracket']),
  widthMm: z.number().finite().positive().max(10_000),
  depthMm: z.number().finite().positive().max(10_000),
  heightMm: z.number().finite().positive().max(10_000),
  segments: z.number().int().min(8).max(128).optional(),
});

const gcodeValidateSchema = z.object({
  gcode: z.string().min(1).max(2_000_000),
  limits: z
    .object({
      maxNozzleC: z.number().finite().positive().max(500).optional(),
      maxBedC: z.number().finite().positive().max(200).optional(),
      bedXMm: z.number().finite().positive().max(2000).optional(),
      bedYMm: z.number().finite().positive().max(2000).optional(),
      bedZMm: z.number().finite().positive().max(2000).optional(),
    })
    .optional(),
});

const bimBomSchema = z.object({
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        category: z.string().trim().min(1).max(120),
        quantity: z.number().finite().nonnegative(),
        unit: z.string().trim().min(1).max(40),
        unitCost: z.number().finite().nonnegative(),
        wastePct: z.number().finite().min(0).max(100).optional(),
      }),
    )
    .min(1)
    .max(500),
  contingencyPct: z.number().finite().min(0).max(100).optional(),
});

const geoPointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lon: z.number().finite().min(-180).max(180),
});

const fleetRouteSchema = z.object({
  depot: geoPointSchema,
  stops: z
    .array(
      geoPointSchema.extend({
        id: z.string().trim().min(1).max(120),
        demand: z.number().finite().nonnegative().optional(),
      }),
    )
    .min(1)
    .max(200),
  averageSpeedKmh: z.number().finite().positive().max(300).optional(),
  serviceTimeMinPerStop: z.number().finite().nonnegative().max(240).optional(),
  returnToDepot: z.boolean().optional(),
});

const vec3Schema = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);

const mocapSchema = z.object({
  frames: z
    .array(
      z.object({
        tMs: z.number().finite().nonnegative(),
        joints: z.record(z.string(), vec3Schema),
      }),
    )
    .min(1)
    .max(5000),
});

function paramId(req: Request): string {
  return Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
}

export function hardwareBridgesRoutes(
  registry: DeviceBridgeRegistry = new DeviceBridgeRegistry({ dataDir: DATA_DIR }),
): Router {
  const router = express.Router();

  const handleGetTelemetry = async (_req: Request, res: Response) => {
    try {
      const telemetry = await collectHostHardwareTelemetry();
      res.json(telemetry);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleListDevices = (req: Request, res: Response) => {
    const kindRaw = typeof req.query.kind === 'string' ? req.query.kind : undefined;
    const room = typeof req.query.room === 'string' ? req.query.room : undefined;
    const capability = typeof req.query.capability === 'string' ? req.query.capability : undefined;
    const onlineRaw = typeof req.query.online === 'string' ? req.query.online : undefined;

    let kind: (typeof DEVICE_KINDS)[number] | undefined;
    if (kindRaw !== undefined) {
      if (!(DEVICE_KINDS as readonly string[]).includes(kindRaw)) {
        res.status(400).json({ error: `Invalid device kind: ${kindRaw}` });
        return;
      }
      kind = kindRaw as (typeof DEVICE_KINDS)[number];
    }

    let online: boolean | undefined;
    if (onlineRaw === 'true') online = true;
    else if (onlineRaw === 'false') online = false;

    const devices = registry.queryDevices({ kind, room, online, capability });
    res.json({
      devices,
      categories: DEVICE_CATEGORIES,
      scenes: registry.listScenes(),
      auditCount: registry.getAuditTrail().length,
      recentAudits: registry.getAuditTrail(10),
    });
  };

  const handleRegisterDevice = (req: Request, res: Response) => {
    const parsed = registerDeviceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid device payload.' });
      return;
    }

    const data = parsed.data;
    const existing = data.id ? registry.getDevice(data.id) : undefined;
    const device = existing
      ? registry.updateDevice(existing.id, {
          name: data.name,
          room: data.room,
          endpoint: data.endpoint,
          notes: data.notes,
          capabilities: data.capabilities,
          state: data.state,
          online: data.online,
          adapterId: data.adapterId,
        })
      : registry.registerDevice(data);

    res.status(existing ? 200 : 201).json({ device });
  };

  const handlePatchDevice = (req: Request, res: Response) => {
    const id = paramId(req);
    const parsed = updateDeviceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid device update payload.' });
      return;
    }

    if (!registry.getDevice(id)) {
      res.status(404).json({ error: `Device not found: ${id}` });
      return;
    }

    try {
      const device = registry.updateDevice(id, parsed.data);
      res.json({ device });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteDevice = (req: Request, res: Response) => {
    const id = paramId(req);
    const deleted = registry.deleteDevice(id);
    if (!deleted) {
      res.status(404).json({ error: `Device not found: ${id}` });
      return;
    }
    res.json({ deleted: true, id });
  };

  const handleProbeDevice = async (req: Request, res: Response) => {
    const id = paramId(req);
    const parsed = probeDeviceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid probe payload.' });
      return;
    }

    if (!registry.getDevice(id)) {
      res.status(404).json({ error: `Device not found: ${id}` });
      return;
    }

    try {
      const probe = await registry.probeLocalDevice(id, parsed.data);
      if (probe.blocked) {
        res.status(403).json({ error: probe.reason, probe, device: probe.device });
        return;
      }
      res.json({ probe, device: probe.device });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleRunScene = (req: Request, res: Response) => {
    const parsed = runSceneSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid scene execution payload.' });
      return;
    }

    const { sceneId, scene, save, dryRun } = parsed.data;
    if (!sceneId && !scene) {
      res.status(400).json({ error: 'Either sceneId or scene definition is required.' });
      return;
    }

    try {
      let savedSceneId = sceneId;
      if (scene && save) {
        const saved = registry.defineScene(scene);
        savedSceneId = saved.id;
      }
      const audit = registry.runScene({
        ...(savedSceneId ? { sceneId: savedSceneId } : { scene }),
        dryRun,
      });
      res.json({ audit });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  };

  // Canonical /api/hardware-bridges/* endpoints
  router.get('/api/hardware-bridges/telemetry', handleGetTelemetry);
  router.get('/api/hardware-bridges/devices', handleListDevices);
  router.post('/api/hardware-bridges/devices', handleRegisterDevice);
  router.patch('/api/hardware-bridges/devices/:id', handlePatchDevice);
  router.delete('/api/hardware-bridges/devices/:id', handleDeleteDevice);
  router.post('/api/hardware-bridges/devices/:id/probe', handleProbeDevice);
  router.post('/api/hardware-bridges/scenes/run', handleRunScene);

  // Preserved /api/bridges/* endpoints for 100% backward compatibility
  router.get('/api/bridges/telemetry', handleGetTelemetry);
  router.get('/api/bridges/devices', handleListDevices);
  router.post('/api/bridges/devices', handleRegisterDevice);
  router.patch('/api/bridges/devices/:id', handlePatchDevice);
  router.delete('/api/bridges/devices/:id', handleDeleteDevice);
  router.post('/api/bridges/devices/:id/probe', handleProbeDevice);
  router.post('/api/bridges/scenes/run', handleRunScene);

  router.post('/api/bridges/cad/stl', (req, res) => {
    const parsed = stlRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid STL parameters.' });
      return;
    }

    try {
      const result = generateParametricStl(parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/bridges/cad/gcode-validate', (req, res) => {
    const parsed = gcodeValidateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid G-code validation payload.' });
      return;
    }

    const report = validateGcode(parsed.data.gcode, parsed.data.limits);
    res.json(report);
  });

  router.post('/api/bridges/industrial/bim-bom', (req, res) => {
    const parsed = bimBomSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid BIM BOM payload.' });
      return;
    }

    try {
      const estimate = estimateBimBom(parsed.data.items, { contingencyPct: parsed.data.contingencyPct });
      res.json(estimate);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/bridges/industrial/fleet-route', (req, res) => {
    const parsed = fleetRouteSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid fleet route payload.' });
      return;
    }

    try {
      const route = optimizeFleetRoute(parsed.data);
      res.json(route);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/bridges/industrial/mocap', (req, res) => {
    const parsed = mocapSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid mocap keyframes payload.' });
      return;
    }

    try {
      const report = analyzeMocapKeyframes(parsed.data.frames);
      res.json(report);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
