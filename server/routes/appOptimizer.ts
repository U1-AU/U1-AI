import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Router } from 'express';
import {
  analyzeAppOptimization,
  applySafeOptimization,
  type AppOptimizationReport,
  type InstalledModelSummary,
} from '../appOptimizer.js';
import { listInstalledModels } from '../providers.js';
import { store } from '../store.js';
import type { AppSettings, ModelPerformanceStat } from '../../shared/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveDefaultDistDir(): string {
  let cursor = __dirname;
  for (let i = 0; i < 4; i += 1) {
    if (fs.existsSync(path.join(cursor, 'package.json'))) {
      return path.join(cursor, 'dist');
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return path.resolve(__dirname, '../../dist');
}

export interface AppOptimizerRouteDeps {
  getSettings?: () => AppSettings;
  updateSettings?: (patch: Partial<AppSettings>) => AppSettings;
  getModelStats?: () => ModelPerformanceStat[];
  totalRamBytes?: () => number;
  cpuCores?: () => number;
  distDir?: () => string;
  listInstalledModels?: (settings: AppSettings) => Promise<InstalledModelSummary[]>;
  modelListTimeoutMs?: number;
}

async function listModelsWithTimeout(
  fetcher: (settings: AppSettings) => Promise<InstalledModelSummary[]>,
  settings: AppSettings,
  timeoutMs: number,
): Promise<InstalledModelSummary[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race<InstalledModelSummary[]>([
      fetcher(settings).catch(() => []),
      new Promise<InstalledModelSummary[]>((resolve) => {
        timer = setTimeout(() => resolve([]), timeoutMs);
      }),
    ]);
    return Array.isArray(result) ? result : [];
  } catch {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function appOptimizerRoutes(deps: AppOptimizerRouteDeps = {}): Router {
  const router = express.Router();

  const getSettings = deps.getSettings ?? (() => store.getSettings());
  const updateSettings = deps.updateSettings ?? ((patch) => store.updateSettings(patch));
  const getModelStats = deps.getModelStats ?? (() => store.getModelStats());
  const totalRamBytes = deps.totalRamBytes ?? (() => os.totalmem());
  const cpuCores = deps.cpuCores ?? (() => Math.max(1, os.cpus().length));
  const distDir = deps.distDir ?? resolveDefaultDistDir;
  const fetchModels = deps.listInstalledModels ?? listInstalledModels;
  const timeoutMs = deps.modelListTimeoutMs ?? 1500;

  let lastSnapshot: Partial<AppSettings> | null = null;

  async function buildReport(): Promise<AppOptimizationReport> {
    const settings = getSettings();
    const installedModels = await listModelsWithTimeout(fetchModels, settings, timeoutMs);
    return analyzeAppOptimization({
      settings,
      modelStats: getModelStats(),
      totalRamBytes: totalRamBytes(),
      cpuCores: cpuCores(),
      distDir: distDir(),
      installedModels,
    });
  }

  router.get('/api/optimizer/report', async (_req, res) => {
    try {
      const report = await buildReport();
      res.json({
        ...report,
        canRevert: lastSnapshot !== null,
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  router.post('/api/optimizer/apply', async (_req, res) => {
    try {
      const beforeReport = await buildReport();
      const current = getSettings();
      const { previousSnapshot, nextPatch, appliedKeys } = applySafeOptimization(
        current,
        beforeReport.safePatch,
      );

      if (appliedKeys.length > 0) {
        updateSettings(nextPatch);
        lastSnapshot = previousSnapshot;
      }

      const report = await buildReport();
      res.json({
        applied: appliedKeys,
        nextPatch,
        report,
        canRevert: lastSnapshot !== null,
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  router.post('/api/optimizer/revert', async (_req, res) => {
    try {
      let reverted = false;
      if (lastSnapshot && Object.keys(lastSnapshot).length > 0) {
        updateSettings(lastSnapshot);
        lastSnapshot = null;
        reverted = true;
      }

      const report = await buildReport();
      res.json({
        reverted,
        report,
        canRevert: lastSnapshot !== null,
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });

  return router;
}
