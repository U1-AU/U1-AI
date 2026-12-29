import express from 'express';
import { z } from 'zod';
import {
  defaultBrowserWorkspace,
  estimateComputeEnergy,
  inspectSqliteSchema,
  parseCrashDiagnostics,
  planFileOrganization,
  scanWorkspaceStorage,
  type BrowserWorkspaceStore,
} from '../deviceWorkspace.js';
import { store } from '../store.js';

const scanSchema = z.object({
  rootDir: z.string().min(1).max(500).optional(),
  maxFiles: z.number().int().min(1).max(5000).optional(),
});

const organizeSchema = z.object({
  filenames: z.array(z.string().min(1).max(300)).min(1).max(2000),
});

const crashSchema = z.object({
  logText: z.string().min(1).max(200_000),
});

const sqliteSchema = z.object({
  dbPath: z.string().min(1).max(500),
});

const bookmarkSchema = z.object({
  profile: z.string().trim().min(1).max(80),
  group: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(200),
  url: z.string().url(),
  notes: z.string().max(1000).optional(),
});

const energySchema = z.object({
  averageWatts: z.number().min(0).max(5000),
  durationSeconds: z.number().min(0).max(86_400 * 365),
  region: z.string().max(16).optional(),
});

export function createDeviceWorkspaceRoutes(deps: {
  browser?: BrowserWorkspaceStore;
  defaultRoot?: () => string;
} = {}): express.Router {
  const router = express.Router();
  const browser = deps.browser ?? defaultBrowserWorkspace;
  const getRoot = deps.defaultRoot ?? (() => store.getProjectRoot());

  router.post('/api/device/storage/scan', (req, res) => {
    const parsed = scanSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid storage scan input.' });
      return;
    }
    try {
      res.json(scanWorkspaceStorage(parsed.data.rootDir || getRoot(), parsed.data.maxFiles ?? 1500));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/device/files/organize-plan', (req, res) => {
    const parsed = organizeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid filenames array.' });
      return;
    }
    res.json(planFileOrganization(parsed.data.filenames));
  });

  router.post('/api/device/diagnostics/crash', (req, res) => {
    const parsed = crashSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid logText.' });
      return;
    }
    res.json(parseCrashDiagnostics(parsed.data.logText));
  });

  router.post('/api/device/sqlite/inspect', (req, res) => {
    const parsed = sqliteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid dbPath.' });
      return;
    }
    try {
      res.json(inspectSqliteSchema(parsed.data.dbPath));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/device/browser/bookmarks', (req, res) => {
    const parsed = bookmarkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid bookmark.' });
      return;
    }
    try {
      res.status(201).json({ bookmark: browser.saveBookmark(parsed.data) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/device/browser/bookmarks', (req, res) => {
    const profile = typeof req.query.profile === 'string' && req.query.profile.trim() ? req.query.profile.trim() : 'default';
    res.json({ bookmarks: browser.listByProfile(profile) });
  });

  router.post('/api/device/sustainability/estimate', (req, res) => {
    const parsed = energySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid energy estimate request.' });
      return;
    }
    res.json(estimateComputeEnergy(parsed.data));
  });

  return router;
}

export const deviceWorkspaceRoutes = createDeviceWorkspaceRoutes();
