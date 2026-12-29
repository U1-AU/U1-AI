import express, { type Router } from 'express';
import { z } from 'zod';
import type { ModelPerformanceStat } from '../../shared/types.js';
import { generateCodingPlan, inspectCodingWorkspace } from '../codingAssistant.js';
import { listInstalledModels } from '../providers.js';
import { store } from '../store.js';

const workspaceQuerySchema = z.object({
  workspacePath: z.string().trim().min(1).max(2000).optional(),
});

const codingPlanBodySchema = z.object({
  task: z.string().trim().min(3, 'Describe the coding task (at least 3 characters).').max(8000),
  workspacePath: z.string().trim().min(1).max(2000).nullable().optional(),
  availableModels: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(240),
      }),
    )
    .max(100)
    .optional(),
});

export interface CodingAssistantRouteOptions {
  defaultRoot?: () => string;
  getModelStats?: () => ModelPerformanceStat[];
  getAvailableModels?: () => Promise<Array<{ name: string }>>;
}

export function codingAssistantRoutes(options: CodingAssistantRouteOptions = {}): Router {
  const router = express.Router();

  const resolveWorkspacePath = (requested?: string | null): string => {
    if (requested && requested.trim()) return requested.trim();
    if (options.defaultRoot) return options.defaultRoot();
    return store.getSettings().workspacePath || store.getProjectRoot();
  };

  const resolveAvailableModels = async (): Promise<Array<{ name: string }>> => {
    if (options.getAvailableModels) {
      return options.getAvailableModels();
    }
    const settings = store.getSettings();
    const models = await Promise.race([
      listInstalledModels(settings).catch(() => []),
      new Promise<Array<{ name: string }>>((resolve) => setTimeout(() => resolve([]), 1000)),
    ]);
    return models.map((m) => ({ name: m.name }));
  };

  const resolveModelStats = (): ModelPerformanceStat[] => {
    return options.getModelStats ? options.getModelStats() : store.getModelStats();
  };

  router.get('/api/coding-assistant/workspace', (req, res) => {
    const parsed = workspaceQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid workspace query.' });
      return;
    }

    try {
      const targetPath = resolveWorkspacePath(parsed.data.workspacePath);
      const inspection = inspectCodingWorkspace(targetPath);
      res.json(inspection);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/coding-assistant/plan', async (req, res) => {
    const parsed = codingPlanBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid coding plan request.' });
      return;
    }

    try {
      const targetPath = resolveWorkspacePath(parsed.data.workspacePath);
      const availableModels = parsed.data.availableModels ?? (await resolveAvailableModels());
      const plan = generateCodingPlan({
        task: parsed.data.task,
        workspacePath: targetPath,
        availableModels,
        modelStats: resolveModelStats(),
      });
      res.json(plan);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
