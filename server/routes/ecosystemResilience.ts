import express from 'express';
import { z } from 'zod';
import {
  analyzePublicTokenRisks,
  defaultCommDrafts,
  defaultCredentialIssuer,
  defaultSpanProfiler,
  defaultWorkerPool,
  evaluateMediaPrivacyPolicy,
  synthesizeConsensus,
  validateMarketplaceManifest,
  verifyBackupRoundTrip,
  type ExternalCommDraftStore,
  type ShortLivedCredentialIssuer,
  type SpanProfiler,
  type WorkerPoolCoordinator,
} from '../ecosystemResilience.js';

const consensusSchema = z.object({
  candidates: z
    .array(
      z.object({
        model: z.string().min(1),
        answer: z.string().min(1),
        latencyMs: z.number().nonnegative().optional(),
        isLocal: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(20),
});

const issueTokenSchema = z.object({
  subject: z.string().trim().min(1).max(120),
  scopes: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
  ttlSeconds: z.number().int().min(5).max(3600).optional(),
});

const verifyTokenSchema = z.object({
  token: z.string().min(1),
  requiredScope: z.string().optional(),
});

const workerSchema = z.object({
  id: z.string().trim().min(1).max(100),
  region: z.string().trim().min(1).max(32),
  capabilities: z.array(z.string().min(1)).max(30),
  healthy: z.boolean(),
  activeJobs: z.number().int().nonnegative(),
  maxConcurrency: z.number().int().positive(),
});

const mediaPrivacySchema = z.object({
  containsBiometrics: z.boolean(),
  explicitBiometricConsent: z.boolean(),
  stripExifMetadata: z.boolean(),
  destinationIsCloud: z.boolean(),
  localOnlyProject: z.boolean(),
});

const manifestSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  publisher: z.string(),
  sha256: z.string(),
  permissions: z.array(z.string()),
});

const tokenRiskSchema = z.object({
  symbol: z.string().min(1).max(30),
  liquidityUsd: z.number().nonnegative(),
  top10HolderPct: z.number().min(0).max(100),
  contractVerified: z.boolean(),
  mintAuthorityRenounced: z.boolean(),
  sellTaxPct: z.number().min(0).max(100),
});

const commDraftSchema = z.object({
  channel: z.enum(['email', 'slack', 'discord', 'webhook']),
  recipient: z.string().trim().min(1).max(200),
  subject: z.string().max(300),
  body: z.string().min(1).max(20_000),
});

export function createEcosystemResilienceRoutes(deps: {
  profiler?: SpanProfiler;
  issuer?: ShortLivedCredentialIssuer;
  workers?: WorkerPoolCoordinator;
  drafts?: ExternalCommDraftStore;
} = {}): express.Router {
  const router = express.Router();
  const profiler = deps.profiler ?? defaultSpanProfiler;
  const issuer = deps.issuer ?? defaultCredentialIssuer;
  const workers = deps.workers ?? defaultWorkerPool;
  const drafts = deps.drafts ?? defaultCommDrafts;

  router.post('/api/ecosystem/consensus', (req, res) => {
    const parsed = consensusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid consensus candidates.' });
      return;
    }
    res.json(synthesizeConsensus(parsed.data.candidates));
  });

  router.get('/api/ecosystem/profiler/summary', (req, res) => {
    const name = typeof req.query.name === 'string' ? req.query.name : undefined;
    res.json(profiler.summary(name));
  });

  router.post('/api/ecosystem/credentials/issue', (req, res) => {
    const parsed = issueTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid credential request.' });
      return;
    }
    res.status(201).json(issuer.issue(parsed.data));
  });

  router.post('/api/ecosystem/credentials/verify', (req, res) => {
    const parsed = verifyTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid verification request.' });
      return;
    }
    const result = issuer.verify(parsed.data.token, parsed.data.requiredScope);
    res.status(result.valid ? 200 : 401).json(result);
  });

  router.post('/api/ecosystem/workers', (req, res) => {
    const parsed = workerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid worker registration.' });
      return;
    }
    workers.register(parsed.data);
    res.status(201).json({ workers: workers.list() });
  });

  router.post('/api/ecosystem/media-privacy/check', (req, res) => {
    const parsed = mediaPrivacySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid media privacy request.' });
      return;
    }
    const result = evaluateMediaPrivacyPolicy(parsed.data);
    res.status(result.allowed ? 200 : 403).json(result);
  });

  router.post('/api/ecosystem/marketplace/validate', (req, res) => {
    const parsed = manifestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid manifest payload.' });
      return;
    }
    const result = validateMarketplaceManifest(parsed.data);
    res.status(result.valid ? 200 : 422).json(result);
  });

  router.post('/api/ecosystem/public-token/risk', (req, res) => {
    const parsed = tokenRiskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid token risk payload.' });
      return;
    }
    res.json(analyzePublicTokenRisks(parsed.data));
  });

  router.post('/api/ecosystem/comms/draft', (req, res) => {
    const parsed = commDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid communication draft.' });
      return;
    }
    res.status(201).json({ draft: drafts.createDraft(parsed.data) });
  });

  router.post('/api/ecosystem/dr/verify-roundtrip', (req, res) => {
    res.json(verifyBackupRoundTrip(req.body ?? {}));
  });

  return router;
}

export const ecosystemResilienceRoutes = createEcosystemResilienceRoutes();
