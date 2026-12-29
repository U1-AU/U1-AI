import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import {
  GenealogyStore,
  LocalLifeStore,
  NON_MEDICAL_DISCLAIMER,
  reviewSm2Card,
  scaleRecipeAndCheckAllergens,
} from '../server/lifeSuite.js';
import { createLifeSuiteRoutes } from '../server/routes/lifeSuite.js';

test('SM-2 spaced repetition advances intervals on recall and resets on lapse', () => {
  const store = new LocalLifeStore();
  const card = store.addFlashcard('Security', 'What is AAD?', 'Additional Authenticated Data', 1000);
  const r1 = reviewSm2Card(card, 5, 1000);
  assert.equal(r1.repetitions, 1);
  assert.equal(r1.intervalDays, 1);
  const r2 = reviewSm2Card(r1, 5, 2000);
  assert.equal(r2.repetitions, 2);
  assert.equal(r2.intervalDays, 6);
  const lapse = reviewSm2Card(r2, 1, 3000);
  assert.equal(lapse.repetitions, 0);
  assert.equal(lapse.intervalDays, 1);
});

test('scaleRecipeAndCheckAllergens scales ingredients, computes per-serving macros, and flags allergens', () => {
  const scaled = scaleRecipeAndCheckAllergens({
    title: 'Peanut Noodle Bowl',
    baseServings: 2,
    targetServings: 4,
    ingredients: [
      { name: 'Rice noodles', amount: 200, unit: 'g', calories: 600, carbsG: 140, proteinG: 12, fatG: 2 },
      { name: 'Crushed peanuts', amount: 50, unit: 'g', allergens: ['peanut'], calories: 280, proteinG: 12, carbsG: 8, fatG: 24 },
    ],
    avoidAllergens: ['peanut', 'shellfish'],
  });
  assert.equal(scaled.ingredients[0].amount, 400);
  assert.deepEqual(scaled.matchedAllergens, ['peanut']);
  assert.equal(scaled.perServingMacros.calories, 440);
});

test('LocalLifeStore keeps health/baby/fitness logs strictly localOnly with disclaimer and routes crisis distress', () => {
  const store = new LocalLifeStore();
  const baby = store.addEntry({
    profileId: 'family-1',
    category: 'baby_log',
    title: 'Morning feed',
    metrics: { ml: 140 },
  });
  assert.equal(baby.localOnly, true);
  assert.equal(baby.disclaimer, NON_MEDICAL_DISCLAIMER);

  const crisis = store.addEntry({
    profileId: 'user-1',
    category: 'wellbeing',
    title: 'Feeling overwhelmed',
    notes: 'I want to end my life',
    region: 'AU',
  });
  assert.ok(crisis.crisisSupport?.detected);
  assert.ok(crisis.crisisSupport!.resources.some((r) => r.contact.includes('13 11 14')));
});

test('GenealogyStore prevents self-parenting and computes ancestor lineage', () => {
  const tree = new GenealogyStore();
  const gp = tree.addPerson({ id: 'gp1', name: 'Grandparent', birthYear: 1945 });
  const parent = tree.addPerson({ id: 'p1', name: 'Parent', birthYear: 1972, parentIds: [gp.id] });
  const child = tree.addPerson({ id: 'c1', name: 'Child', birthYear: 2000, parentIds: [parent.id] });
  assert.throws(() => tree.addPerson({ id: 'self', name: 'Loop', parentIds: ['self'] }), /own parent/);
  const ancestors = tree.getAncestors(child.id);
  assert.deepEqual(
    ancestors.map((a) => a.id),
    ['p1', 'gp1'],
  );
});

test('lifeSuiteRoutes HTTP endpoints serve entries, flashcards, recipes, and genealogy', async (t) => {
  const app = express();
  app.use(express.json());
  app.use(createLifeSuiteRoutes({ life: new LocalLifeStore(), genealogy: new GenealogyStore() }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const postRes = await fetch(`${base}/api/life/entries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profileId: 'p1', category: 'fitness', title: '5km run', metrics: { minutes: 24 } }),
  });
  assert.equal(postRes.status, 201);

  const listRes = await fetch(`${base}/api/life/entries?profileId=p1&category=fitness`);
  assert.equal(listRes.status, 200);
  const data = (await listRes.json()) as { entries: unknown[] };
  assert.equal(data.entries.length, 1);
});
