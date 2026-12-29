import path from 'node:path';
import express from 'express';
import { z } from 'zod';
import { CodeIndexer } from '../codeIndex.js';
import {
  createEvidencePassport,
  EvidenceStore,
  verifyPassport,
  type EvidencePassport,
} from '../evidencePassport.js';
import { DATA_DIR } from '../store.js';
import { validateWorkspaceRoot } from '../workspace.js';

const EvidenceOutcomeSchema = z.enum([
  'not_evaluated',
  'incomplete',
  'failed',
  'timed_out',
  'regression',
  'fail_to_pass',
  'pass_to_pass',
  'baseline_unknown',
  'review_required',
]);

const IndexRequestSchema = z.object({
  root: z.string().trim().min(1, 'Workspace root path is required.'),
  topSymbolsLimit: z.number().int().min(1).max(200).optional(),
  maxFileBytes: z.number().int().min(1024).max(2 * 1024 * 1024).optional(),
});

const SearchQuerySchema = z.object({
  root: z.string().trim().min(1).optional(),
  q: z.string().trim().min(1, 'Search query "q" is required.'),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  maxChars: z.coerce.number().int().min(100).max(100_000).optional(),
  includeContext: z.enum(['true', 'false', '1', '0']).optional(),
});

const ListPassportsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  outcome: EvidenceOutcomeSchema.optional(),
  baseCommit: z.string().trim().min(1).optional(),
});

const CheckRunSchema = z.object({
  command: z.string().max(4000).optional(),
  exitCode: z.number().int().nullable(),
  timedOut: z.boolean().optional(),
  durationMs: z.number().nonnegative().optional(),
  output: z.string().max(200_000).optional(),
  status: z.enum(['passed', 'failed', 'timed_out', 'incomplete', 'not_run']).optional(),
});

const ChangedFileSchema = z.object({
  path: z.string().trim().min(1).max(1024),
  status: z.enum(['added', 'modified', 'deleted', 'renamed']).optional(),
  sha256: z.string().trim().min(1).nullable().optional(),
  content: z.string().optional(),
  bytes: z.number().int().nonnegative().optional(),
  added: z.number().int().nonnegative().optional(),
  removed: z.number().int().nonnegative().optional(),
});

const CreatePassportRequestSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).optional(),
  baseCommit: z.string().trim().min(1, 'baseCommit is required.').max(256),
  workspaceName: z.string().trim().min(1).max(256).optional(),
  model: z.object({
    provider: z.string().trim().min(1).max(128),
    model: z.string().trim().min(1).max(256),
    version: z.string().trim().min(1).max(128).optional(),
  }),
  changedFiles: z.array(ChangedFileSchema).max(2000),
  baselineCheck: CheckRunSchema.nullable().optional(),
  candidateCheck: CheckRunSchema.nullable().optional(),
  metrics: z
    .object({
      promptTokens: z.number().int().nonnegative().optional(),
      completionTokens: z.number().int().nonnegative().optional(),
      totalTokens: z.number().int().nonnegative().optional(),
      costUsd: z.number().nonnegative().optional(),
      durationMs: z.number().nonnegative().optional(),
    })
    .optional(),
  completed: z.boolean().optional(),
  omittedFiles: z.union([z.boolean(), z.number().int().nonnegative()]).optional(),
  reviewRequired: z.boolean().optional(),
  signingKey: z.string().min(1).max(1024).optional(),
  signingKeyId: z.string().trim().min(1).max(128).optional(),
  persist: z.boolean().optional(),
});

const VerifyPassportRequestSchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).optional(),
    passport: z.record(z.string(), z.unknown()).optional(),
    secretKey: z.string().min(1).max(1024).optional(),
  })
  .refine((data) => Boolean(data.id) || Boolean(data.passport), {
    message: 'Either "id" or "passport" is required for verification.',
  });

export interface EvidenceRouterOptions {
  passportDir?: string;
}

export function createEvidenceRouter(options: EvidenceRouterOptions = {}): express.Router {
  const router = express.Router();
  const indexers = new Map<string, CodeIndexer>();
  let lastIndexedRoot: string | null = null;
  const passportStore = new EvidenceStore(
    options.passportDir ?? path.join(DATA_DIR, 'evidence-passports'),
  );

  const getOrCreateIndexer = (rawRoot: string, maxFileBytes?: number): CodeIndexer => {
    const validRoot = validateWorkspaceRoot(rawRoot);
    let indexer = indexers.get(validRoot);
    if (!indexer) {
      indexer = new CodeIndexer(validRoot, maxFileBytes ? { maxFileBytes } : undefined);
      indexers.set(validRoot, indexer);
    }
    return indexer;
  };

  router.post('/api/evidence/index', (req, res) => {
    const parsed = IndexRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid index request.',
        issues: parsed.error.issues,
      });
      return;
    }
    try {
      const indexer = getOrCreateIndexer(parsed.data.root, parsed.data.maxFileBytes);
      const sync = indexer.sync();
      lastIndexedRoot = indexer.root;
      const stats = indexer.getStats();
      const topSymbols = indexer.getTopSymbols(parsed.data.topSymbolsLimit ?? 25);
      res.json({
        root: indexer.root,
        sync,
        stats,
        topSymbols,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/evidence/search', (req, res) => {
    const parsed = SearchQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid search query.',
        issues: parsed.error.issues,
      });
      return;
    }
    try {
      const targetRoot = parsed.data.root ?? lastIndexedRoot;
      if (!targetRoot) {
        res.status(400).json({ error: 'No workspace indexed yet. Provide "root" or call POST /api/evidence/index first.' });
        return;
      }
      const indexer = getOrCreateIndexer(targetRoot);
      if (indexer.getStats().lastSyncedAt === null) {
        indexer.sync();
        lastIndexedRoot = indexer.root;
      }
      const symbols = indexer.searchSymbols(parsed.data.q, parsed.data.limit ?? 20);
      const includeContext = parsed.data.includeContext !== 'false' && parsed.data.includeContext !== '0';
      const contextPack = includeContext
        ? indexer.buildContextPack(parsed.data.q, parsed.data.maxChars ?? 8000)
        : undefined;
      res.json({
        root: indexer.root,
        query: parsed.data.q,
        symbols,
        ...(contextPack ? { contextPack } : {}),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/evidence/passports', (req, res) => {
    const parsed = ListPassportsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid passport filter query.',
        issues: parsed.error.issues,
      });
      return;
    }
    const passports = passportStore.list(parsed.data);
    res.json({ passports });
  });

  router.get('/api/evidence/passports/:id', (req, res) => {
    const idCheck = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid passport id.' });
      return;
    }
    const passport = passportStore.get(idCheck.data);
    if (!passport) {
      res.status(404).json({ error: 'Evidence passport not found.' });
      return;
    }
    res.json({ passport });
  });

  router.post('/api/evidence/passports', (req, res) => {
    const parsed = CreatePassportRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid evidence passport payload.',
        issues: parsed.error.issues,
      });
      return;
    }
    try {
      const { persist = true, ...input } = parsed.data;
      const passport = createEvidencePassport(input);
      if (persist) {
        passportStore.save(passport);
      }
      res.status(201).json({ passport });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/evidence/passports/verify', (req, res) => {
    const parsed = VerifyPassportRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid verification request.',
        issues: parsed.error.issues,
      });
      return;
    }
    try {
      let target: EvidencePassport | undefined;
      if (parsed.data.id) {
        target = passportStore.get(parsed.data.id);
        if (!target) {
          res.status(404).json({ error: 'Evidence passport not found.' });
          return;
        }
      } else {
        target = parsed.data.passport as unknown as EvidencePassport;
      }
      const verification = verifyPassport(target, parsed.data.secretKey);
      res.json(verification);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

export const evidenceRoutes = createEvidenceRouter();
