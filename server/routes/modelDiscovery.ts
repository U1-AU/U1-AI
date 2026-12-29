import express, { type Router } from 'express';
import { z } from 'zod';
import {
  compareModels,
  discoverModels,
  findSimilarModels,
  type DiscoverySort,
  type ModelRole,
  type ModelSource,
  type TrendingWindow,
} from '../modelDiscovery.js';
import { store } from '../store.js';

const sourceSchema = z.enum(['all', 'ollama', 'huggingface', 'x', 'open']);
const roleSchema = z.enum(['all', 'chatbot', 'coding', 'reasoning', 'vision']);
const windowSchema = z.enum(['1d', '7d', '30d']);
const sortSchema = z.enum(['trending', 'downloads', 'likes', 'score', 'newest']);

const discoverQuerySchema = z.object({
  query: z.string().max(200).optional(),
  q: z.string().max(200).optional(),
  source: sourceSchema.optional(),
  role: roleSchema.optional(),
  window: windowSchema.optional(),
  sort: sortSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  liveSearch: z.enum(['0', '1', 'true', 'false']).optional(),
  live: z.enum(['0', '1', 'true', 'false']).optional(),
});

const compareSpecsBodySchema = z.object({
  modelIds: z.array(z.string().trim().min(1).max(240)).min(1).max(10),
  ramGb: z.number().finite().positive().max(2048).optional(),
});

const similarQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).optional(),
});

function parseBoolFlag(value?: string): boolean {
  return value === '1' || value === 'true';
}

export function modelDiscoveryRoutes(): Router {
  const router = express.Router();

  router.get('/api/models/discover', async (req, res) => {
    const parsed = discoverQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid discovery query parameters.' });
      return;
    }

    const { query, q, source, role, window, sort, limit, liveSearch, live } = parsed.data;
    const blockOutside = Boolean(store.getSettings().blockOutside);
    const wantsLive = parseBoolFlag(liveSearch) || parseBoolFlag(live);

    try {
      const result = await discoverModels({
        query: query ?? q ?? '',
        source: (source ?? 'all') as 'all' | ModelSource,
        role: (role ?? 'all') as 'all' | ModelRole,
        window: (window ?? '7d') as TrendingWindow,
        sort: (sort ?? 'trending') as DiscoverySort,
        limit: limit ?? 30,
        liveSearch: wantsLive,
        blockOutside,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/models/compare-specs', (req, res) => {
    const parsed = compareSpecsBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid comparison request.' });
      return;
    }

    try {
      const result = compareModels({
        modelIds: parsed.data.modelIds,
        ramGb: parsed.data.ramGb,
      });
      res.json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/models/similar/:id', (req, res) => {
    const parsedQuery = similarQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      res.status(400).json({ error: parsedQuery.error.issues[0]?.message ?? 'Invalid limit parameter.' });
      return;
    }

    const rawId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!rawId) {
      res.status(400).json({ error: 'Model ID is required.' });
      return;
    }

    const result = findSimilarModels(rawId, parsedQuery.data.limit ?? 5);
    if (!result) {
      res.status(404).json({ error: `Model "${rawId}" was not found in the discovery catalog.` });
      return;
    }

    res.json(result);
  });

  return router;
}
