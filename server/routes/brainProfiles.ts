import { Router } from 'express';
import { z } from 'zod';
import { summarizeBrainLearning } from '../autoSwitch.js';
import {
  BUILTIN_BRAIN_PRESETS,
  BrainProfileStore,
  brainProfileStore as defaultBrainStore,
} from '../brainProfiles.js';
import { store } from '../store.js';

const IdParamSchema = z.object({
  id: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9._-]+$/),
});

const CreateBrainSchema = z.object({
  id: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9._-]+$/).optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(600).optional().default(''),
  version: z.string().trim().min(1).max(40).optional().default('1.0.0'),
  systemInstructions: z.string().trim().min(1).max(12_000),
  chatbotModel: z.string().trim().min(1).max(120).optional().default('gemma3:12b'),
  codingModel: z.string().trim().min(1).max(120).optional().default('qwen2.5-coder:14b'),
  autoSwitchModels: z.boolean().optional().default(true),
  selfImprove: z.boolean().optional().default(true),
  temperature: z.number().min(0).max(2).optional().default(0.4),
  memoryRules: z.array(z.string().max(400)).max(50).optional().default([]),
  tags: z.array(z.string().max(60)).max(30).optional().default([]),
  activate: z.boolean().optional().default(false),
});

const ImportBrainSchema = z.union([
  z.object({
    presetId: z.string().trim().min(1).max(80),
    activate: z.boolean().optional().default(false),
  }),
  z.object({
    rawJson: z.string().min(2).max(200_000),
    activate: z.boolean().optional().default(false),
  }),
  z.object({
    bundle: z.unknown(),
    activate: z.boolean().optional().default(false),
  }),
]);

const SyncBrainSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  remoteBundle: z.unknown().optional(),
});

function buildOverview(profileStore: BrainProfileStore) {
  const settings = store.getSettings();
  const learning = summarizeBrainLearning(store.getModelStats(), Boolean(settings.dailyChecks));
  return {
    activeId: profileStore.getActiveId(),
    profiles: profileStore.list(),
    presets: BUILTIN_BRAIN_PRESETS,
    learning,
  };
}

export function brainProfilesRoutes(profileStore: BrainProfileStore = defaultBrainStore): Router {
  const router = Router();

  router.get('/api/brain/profiles', (_req, res) => {
    res.json(buildOverview(profileStore));
  });

  router.post('/api/brain/profiles', (req, res) => {
    const parsed = CreateBrainSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid brain profile payload.',
        details: parsed.error.issues.map((i) => i.message),
      });
      return;
    }

    const { activate, ...input } = parsed.data;
    const saved = profileStore.createOrUpdate(input);
    const profile = activate ? profileStore.activate(saved.id) : saved;
    res.status(201).json({
      profile,
      ...buildOverview(profileStore),
    });
  });

  router.post('/api/brain/profiles/:id/activate', (req, res) => {
    const param = IdParamSchema.safeParse(req.params);
    if (!param.success) {
      res.status(400).json({ error: 'Invalid brain profile id.' });
      return;
    }
    try {
      const profile = profileStore.activate(param.data.id);
      res.json({
        profile,
        settings: store.getSettings(),
        ...buildOverview(profileStore),
      });
    } catch (error) {
      res.status(404).json({ error: error instanceof Error ? error.message : 'Brain profile not found.' });
    }
  });

  router.delete('/api/brain/profiles/:id', (req, res) => {
    const param = IdParamSchema.safeParse(req.params);
    if (!param.success) {
      res.status(400).json({ error: 'Invalid brain profile id.' });
      return;
    }
    const deleted = profileStore.delete(param.data.id);
    if (!deleted) {
      res.status(404).json({ error: 'Custom brain profile not found or is a built-in preset.' });
      return;
    }
    res.json({
      deleted: true,
      ...buildOverview(profileStore),
    });
  });

  router.get('/api/brain/profiles/:id/export', (req, res) => {
    const param = IdParamSchema.safeParse(req.params);
    if (!param.success) {
      res.status(400).json({ error: 'Invalid brain profile id.' });
      return;
    }
    try {
      const bundle = profileStore.exportBundle(param.data.id, store.getModelStats());
      const safeName = param.data.id.replace(/[^a-zA-Z0-9._-]/g, '-');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.u1brain.json"`);
      res.send(JSON.stringify(bundle, null, 2));
    } catch (error) {
      res.status(404).json({ error: error instanceof Error ? error.message : 'Brain profile not found.' });
    }
  });

  router.post('/api/brain/import', (req, res) => {
    const body = req.body;
    const parsed = ImportBrainSchema.safeParse(body);

    try {
      let imported;
      let shouldActivate = false;

      if (parsed.success) {
        shouldActivate = Boolean(parsed.data.activate);
        if ('presetId' in parsed.data) {
          const { presetId } = parsed.data;
          const preset = BUILTIN_BRAIN_PRESETS.find((p) => p.id === presetId);
          if (!preset) {
            res.status(404).json({ error: `Preset brain not found: ${presetId}` });
            return;
          }
          imported = profileStore.createOrUpdate({
            id: preset.id,
            name: preset.name,
            description: preset.description,
            version: preset.version,
            systemInstructions: preset.systemInstructions,
            chatbotModel: preset.chatbotModel,
            codingModel: preset.codingModel,
            autoSwitchModels: preset.autoSwitchModels,
            selfImprove: preset.selfImprove,
            temperature: preset.temperature,
            memoryRules: preset.memoryRules,
            tags: preset.tags,
          });
        } else if ('rawJson' in parsed.data) {
          imported = profileStore.importBundle(parsed.data.rawJson);
        } else {
          imported = profileStore.importBundle(parsed.data.bundle);
        }
      } else if (body && typeof body === 'object' && ('schemaVersion' in body || 'systemInstructions' in body)) {
        // Also allow posting a raw .u1brain.json bundle or profile directly
        imported = profileStore.importBundle(body);
      } else {
        res.status(400).json({ error: 'Provide a valid .u1brain.json bundle, rawJson string, or presetId.' });
        return;
      }

      const profile = shouldActivate ? profileStore.activate(imported.id) : imported;
      res.status(201).json({
        profile,
        ...buildOverview(profileStore),
      });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to import brain bundle.' });
    }
  });

  router.post('/api/brain/sync', (req, res) => {
    const parsed = SyncBrainSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid sync request.' });
      return;
    }
    const targetId = parsed.data.id ?? profileStore.getActiveId();
    try {
      const result = profileStore.syncBrain(targetId, parsed.data.remoteBundle);
      res.json({
        ...result,
        ...buildOverview(profileStore),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to sync brain.';
      const status = message.includes('not found') ? 404 : 400;
      res.status(status).json({ error: message });
    }
  });

  return router;
}
