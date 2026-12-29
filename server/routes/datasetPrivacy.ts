import express, { type Router } from 'express';
import { z } from 'zod';
import {
  aggregateFederatedUpdates,
  DifferentialPrivacyAccountant,
  FederatedQuorumError,
  generateSyntheticDataset,
  PrivacyBudgetExhaustedError,
  splitAndScoreEvaluation,
  validateDataset,
} from '../datasetPrivacy.js';

const syntheticFieldSchema = z.object({
  name: z.string().trim().min(1).max(120),
  type: z.enum(['string', 'number', 'boolean', 'category', 'date', 'qa']),
  options: z.array(z.string().min(1).max(200)).max(200).optional(),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
});

const syntheticRequestSchema = z.object({
  seed: z.number().finite(),
  count: z.number().int().min(0).max(50_000),
  schema: z.array(syntheticFieldSchema).min(1).max(100),
});

const recordRowSchema = z.record(z.string(), z.unknown());

const validateRequestSchema = z.object({
  rows: z.array(recordRowSchema).max(50_000),
  requiredFields: z.array(z.string().min(1).max(120)).max(200).optional(),
  labelField: z.string().min(1).max(120).optional(),
  holdoutRows: z.array(recordRowSchema).max(50_000).optional(),
});

const evalItemSchema = z.object({
  id: z.string().min(1).max(200),
  input: z.string().max(100_000),
  expected: z.string().max(100_000),
  predicted: z.string().max(100_000).optional(),
  label: z.string().max(120).optional(),
  latencyMs: z.number().finite().nonnegative().optional(),
});

const evalScoreRequestSchema = z.object({
  items: z.array(evalItemSchema).max(50_000),
  seed: z.number().finite().optional(),
  ratios: z
    .object({
      train: z.number().finite().nonnegative(),
      val: z.number().finite().nonnegative(),
      test: z.number().finite().nonnegative(),
    })
    .optional(),
});

const dpQueryRequestSchema = z.object({
  kind: z.enum(['count', 'mean', 'histogram']),
  values: z.array(z.unknown()).max(100_000),
  epsilon: z.number().finite().positive(),
  delta: z.number().finite().min(0).lt(1).optional(),
  lower: z.number().finite().optional(),
  upper: z.number().finite().optional(),
  bins: z
    .union([
      z.number().int().min(1).max(1000),
      z.array(z.union([z.string(), z.number().finite()])).min(1).max(1000),
    ])
    .optional(),
  mechanism: z.enum(['laplace', 'gaussian']).optional(),
  seed: z.number().finite().optional(),
});

const dpResetRequestSchema = z.object({
  maxEpsilon: z.number().finite().positive().optional(),
  maxDelta: z.number().finite().min(0).lt(1).optional(),
  seed: z.number().finite().optional(),
});

const federatedUpdateSchema = z.object({
  clientId: z.string().trim().min(1).max(120),
  numSamples: z.number().finite().positive(),
  weights: z.array(z.number().finite()).min(1).max(100_000),
});

const federatedAggregateSchema = z.object({
  updates: z.array(federatedUpdateSchema).max(10_000),
  minClients: z.number().int().min(1).max(10_000).optional(),
  maxL2Norm: z.number().finite().positive().optional(),
  noiseSigma: z.number().finite().nonnegative().optional(),
  seed: z.number().finite().optional(),
});

export function datasetPrivacyRoutes(
  deps: { accountant?: DifferentialPrivacyAccountant } = {},
): Router {
  const router = express.Router();
  const accountant = deps.accountant ?? new DifferentialPrivacyAccountant();

  router.post('/api/data-privacy/synthetic', (req, res) => {
    const parsed = syntheticRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid synthetic dataset request.' });
      return;
    }
    try {
      res.json(generateSyntheticDataset(parsed.data));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/data-privacy/validate', (req, res) => {
    const parsed = validateRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid dataset validation payload.' });
      return;
    }
    try {
      res.json(
        validateDataset(parsed.data.rows, {
          requiredFields: parsed.data.requiredFields,
          labelField: parsed.data.labelField,
          holdoutRows: parsed.data.holdoutRows,
        }),
      );
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/data-privacy/eval/score', (req, res) => {
    const parsed = evalScoreRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid evaluation scoring payload.' });
      return;
    }
    try {
      res.json(splitAndScoreEvaluation(parsed.data));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/data-privacy/dp/status', (_req, res) => {
    res.json(accountant.budgetStatus());
  });

  router.post('/api/data-privacy/dp/query', (req, res) => {
    const parsed = dpQueryRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid differential privacy query.' });
      return;
    }

    const { kind, values, epsilon, delta, lower, upper, bins, mechanism, seed } = parsed.data;
    try {
      if (kind === 'count') {
        res.json(accountant.noisyCount(values, { epsilon, delta, mechanism, seed }));
        return;
      }

      if (kind === 'mean') {
        if (lower === undefined || upper === undefined) {
          res.status(400).json({ error: 'noisyMean requires both lower and upper clipping bounds.' });
          return;
        }
        const numericValues: number[] = [];
        for (const v of values) {
          if (typeof v !== 'number' || !Number.isFinite(v)) {
            res.status(400).json({ error: 'mean query values must all be finite numbers.' });
            return;
          }
          numericValues.push(v);
        }
        res.json(accountant.noisyMean(numericValues, { epsilon, delta, lower, upper, mechanism, seed }));
        return;
      }

      const histValues: Array<string | number> = [];
      for (const v of values) {
        if (typeof v !== 'string' && (typeof v !== 'number' || !Number.isFinite(v))) {
          res.status(400).json({ error: 'histogram query values must be strings or finite numbers.' });
          return;
        }
        histValues.push(v);
      }
      res.json(
        accountant.noisyHistogram(histValues, {
          epsilon,
          delta,
          bins,
          lower,
          upper,
          mechanism,
          seed,
        }),
      );
    } catch (err) {
      if (err instanceof PrivacyBudgetExhaustedError) {
        res.status(429).json({
          error: err.message,
          code: 'PRIVACY_BUDGET_EXHAUSTED',
          budget: accountant.budgetStatus(),
        });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/data-privacy/dp/reset', (req, res) => {
    const parsed = dpResetRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid DP reset payload.' });
      return;
    }
    try {
      res.json(accountant.reset(parsed.data.maxEpsilon, parsed.data.maxDelta, parsed.data.seed));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/data-privacy/federated/aggregate', (req, res) => {
    const parsed = federatedAggregateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid federated aggregation payload.' });
      return;
    }
    try {
      res.json(aggregateFederatedUpdates(parsed.data));
    } catch (err) {
      if (err instanceof FederatedQuorumError) {
        res.status(400).json({
          error: err.message,
          code: 'FEDERATED_QUORUM_NOT_MET',
          receivedClients: err.receivedClients,
          minClients: err.minClients,
        });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
