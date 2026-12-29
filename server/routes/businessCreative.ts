import express from 'express';
import { z } from 'zod';
import {
  analyzeContractClauses,
  checkBrandContrast,
  checkCreativeSafety,
  checkTranslationGlossary,
  computeDescriptiveStats,
  computeEcommerceMargin,
  computePearsonCorrelation,
  computeSaasUnitEconomics,
  defaultCustodyLedger,
  type ChainOfCustodyLedger,
} from '../businessCreative.js';

const saasSchema = z.object({
  monthlyArpu: z.number().positive(),
  grossMarginPct: z.number().min(0).max(100),
  monthlyChurnPct: z.number().positive().max(100),
  cac: z.number().positive(),
  activeCustomers: z.number().int().nonnegative(),
});

const ecomSchema = z.object({
  retailPrice: z.number().positive(),
  unitCost: z.number().nonnegative(),
  shippingCost: z.number().nonnegative(),
  platformFeePct: z.number().min(0).max(100),
  adSpendPerUnit: z.number().nonnegative().optional(),
});

const statsSchema = z.object({
  values: z.array(z.number().finite()).min(1).max(100_000),
});

const corrSchema = z.object({
  xs: z.array(z.number().finite()).min(2).max(100_000),
  ys: z.array(z.number().finite()).min(2).max(100_000),
});

const contrastSchema = z.object({
  foregroundHex: z.string().regex(/^#?[0-9a-fA-F]{6}$/),
  backgroundHex: z.string().regex(/^#?[0-9a-fA-F]{6}$/),
});

const creativeSafetySchema = z.object({
  prompt: z.string().min(1).max(8000),
});

const glossarySchema = z.object({
  translatedText: z.string().min(1).max(100_000),
  glossary: z.record(z.string(), z.string()),
});

const custodySchema = z.object({
  evidenceId: z.string().trim().min(1).max(120),
  actor: z.string().trim().min(1).max(120),
  action: z.enum(['collected', 'transferred', 'inspected', 'archived']),
  artifactSha256: z.string().regex(/^[a-f0-9]{64}$/i),
});

const contractSchema = z.object({
  text: z.string().min(1).max(200_000),
  jurisdiction: z.string().max(32).optional(),
});

export function createBusinessCreativeRoutes(deps: { custody?: ChainOfCustodyLedger } = {}): express.Router {
  const router = express.Router();
  const custody = deps.custody ?? defaultCustodyLedger;

  router.post('/api/business/saas-economics', (req, res) => {
    const parsed = saasSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid SaaS input.' });
      return;
    }
    res.json(computeSaasUnitEconomics(parsed.data));
  });

  router.post('/api/business/ecommerce-margin', (req, res) => {
    const parsed = ecomSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid ecommerce input.' });
      return;
    }
    res.json(computeEcommerceMargin(parsed.data));
  });

  router.post('/api/stats/describe', (req, res) => {
    const parsed = statsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid values array.' });
      return;
    }
    res.json(computeDescriptiveStats(parsed.data.values));
  });

  router.post('/api/stats/correlation', (req, res) => {
    const parsed = corrSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid correlation vectors.' });
      return;
    }
    try {
      res.json(computePearsonCorrelation(parsed.data.xs, parsed.data.ys));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/creative/contrast', (req, res) => {
    const parsed = contrastSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Valid 6-digit hex colors required.' });
      return;
    }
    res.json(checkBrandContrast(parsed.data.foregroundHex, parsed.data.backgroundHex));
  });

  router.post('/api/creative/safety-check', (req, res) => {
    const parsed = creativeSafetySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid prompt.' });
      return;
    }
    res.json(checkCreativeSafety(parsed.data.prompt));
  });

  router.post('/api/creative/glossary-check', (req, res) => {
    const parsed = glossarySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid glossary payload.' });
      return;
    }
    res.json(checkTranslationGlossary(parsed.data.translatedText, parsed.data.glossary));
  });

  router.post('/api/legal/custody', (req, res) => {
    const parsed = custodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid custody event.' });
      return;
    }
    res.status(201).json({ event: custody.record(parsed.data), chain: custody.verify() });
  });

  router.post('/api/legal/clauses/analyze', (req, res) => {
    const parsed = contractSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid contract text.' });
      return;
    }
    res.json(analyzeContractClauses(parsed.data.text, parsed.data.jurisdiction ?? 'AU'));
  });

  return router;
}

export const businessCreativeRoutes = createBusinessCreativeRoutes();
