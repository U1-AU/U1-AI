import express from 'express';
import { z } from 'zod';
import {
  defaultGenealogyStore,
  defaultLifeStore,
  scaleRecipeAndCheckAllergens,
  type GenealogyStore,
  type LocalLifeStore,
} from '../lifeSuite.js';

const entrySchema = z.object({
  profileId: z.string().trim().min(1).max(120),
  category: z.enum([
    'health_record',
    'medication',
    'appointment',
    'baby_log',
    'pregnancy',
    'fitness',
    'wellbeing',
    'family',
  ]),
  title: z.string().trim().min(1).max(200),
  notes: z.string().max(10_000).optional(),
  metrics: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
  region: z.string().max(16).optional(),
});

const cardSchema = z.object({
  deck: z.string().trim().min(1).max(120),
  front: z.string().trim().min(1).max(2000),
  back: z.string().trim().min(1).max(4000),
});

const reviewSchema = z.object({
  quality: z.number().int().min(0).max(5),
});

const recipeSchema = z.object({
  title: z.string().min(1).max(200),
  baseServings: z.number().positive(),
  targetServings: z.number().positive(),
  ingredients: z
    .array(
      z.object({
        name: z.string().min(1),
        amount: z.number().nonnegative(),
        unit: z.string().min(1),
        allergens: z.array(z.string()).optional(),
        calories: z.number().nonnegative().optional(),
        proteinG: z.number().nonnegative().optional(),
        carbsG: z.number().nonnegative().optional(),
        fatG: z.number().nonnegative().optional(),
      }),
    )
    .min(1)
    .max(100),
  avoidAllergens: z.array(z.string()).optional(),
});

const personSchema = z.object({
  id: z.string().max(80).optional(),
  name: z.string().trim().min(1).max(160),
  birthYear: z.number().int().min(1000).max(2100).optional(),
  parentIds: z.array(z.string()).max(2).optional(),
});

export function createLifeSuiteRoutes(deps: {
  life?: LocalLifeStore;
  genealogy?: GenealogyStore;
} = {}): express.Router {
  const router = express.Router();
  const life = deps.life ?? defaultLifeStore;
  const genealogy = deps.genealogy ?? defaultGenealogyStore;

  router.post('/api/life/entries', (req, res) => {
    const parsed = entrySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid life log entry.' });
      return;
    }
    res.status(201).json({ entry: life.addEntry(parsed.data) });
  });

  router.get('/api/life/entries', (req, res) => {
    const profileId = typeof req.query.profileId === 'string' ? req.query.profileId.trim() : '';
    if (!profileId) {
      res.status(400).json({ error: 'profileId query param is required.' });
      return;
    }
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    res.json({ entries: life.listEntries(profileId, category as never) });
  });

  router.post('/api/life/education/cards', (req, res) => {
    const parsed = cardSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid flashcard.' });
      return;
    }
    res.status(201).json({ card: life.addFlashcard(parsed.data.deck, parsed.data.front, parsed.data.back) });
  });

  router.post('/api/life/education/cards/:id/review', (req, res) => {
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Quality 0..5 required.' });
      return;
    }
    try {
      res.json({ card: life.reviewCard(req.params.id, parsed.data.quality) });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/life/recipes/scale', (req, res) => {
    const parsed = recipeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid recipe payload.' });
      return;
    }
    res.json(scaleRecipeAndCheckAllergens(parsed.data));
  });

  router.post('/api/life/genealogy/people', (req, res) => {
    const parsed = personSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid person node.' });
      return;
    }
    try {
      res.status(201).json({ person: genealogy.addPerson(parsed.data) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/life/genealogy/people/:id/ancestors', (req, res) => {
    try {
      res.json({ ancestors: genealogy.getAncestors(req.params.id) });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}

export const lifeSuiteRoutes = createLifeSuiteRoutes();
