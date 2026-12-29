import crypto from 'node:crypto';
import { detectCrisisSupport, type CrisisSupportResult } from './trustCenter.js';

export const NON_MEDICAL_DISCLAIMER =
  'Personal record keeping only — not medical advice, clinical diagnosis, or prescribing. Always consult a qualified healthcare professional.';

// ---------------------------------------------------------------------------
// 1. Education: SM-2 Spaced Repetition Engine (U1-0087, U1-0167)
// ---------------------------------------------------------------------------

export interface Flashcard {
  id: string;
  deck: string;
  front: string;
  back: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  nextReviewAt: number;
}

export function reviewSm2Card(card: Flashcard, quality: number, nowMs = Date.now()): Flashcard {
  const q = Math.max(0, Math.min(5, Math.round(quality)));
  let { repetitions, intervalDays, easeFactor } = card;
  if (q < 3) {
    repetitions = 0;
    intervalDays = 1;
  } else {
    if (repetitions === 0) intervalDays = 1;
    else if (repetitions === 1) intervalDays = 6;
    else intervalDays = Math.round(intervalDays * easeFactor);
    repetitions += 1;
  }
  easeFactor = Math.max(1.3, Number((easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(4)));
  return {
    ...card,
    repetitions,
    intervalDays,
    easeFactor,
    nextReviewAt: nowMs + intervalDays * 24 * 60 * 60 * 1000,
  };
}

// ---------------------------------------------------------------------------
// 2. Cooking Recipe Scaler & Allergen Checker + Nutrition Macros (U1-0338, U1-0388)
// ---------------------------------------------------------------------------

export interface RecipeIngredient {
  name: string;
  amount: number;
  unit: string;
  allergens?: string[];
  calories?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
}

export interface ScaledRecipe {
  title: string;
  baseServings: number;
  targetServings: number;
  ingredients: Array<{ name: string; amount: number; unit: string }>;
  matchedAllergens: string[];
  perServingMacros: { calories: number; proteinG: number; carbsG: number; fatG: number };
}

export function scaleRecipeAndCheckAllergens(input: {
  title: string;
  baseServings: number;
  targetServings: number;
  ingredients: RecipeIngredient[];
  avoidAllergens?: string[];
}): ScaledRecipe {
  if (input.baseServings <= 0 || input.targetServings <= 0) {
    throw new Error('Servings must be positive numbers.');
  }
  const factor = input.targetServings / input.baseServings;
  const avoidSet = new Set((input.avoidAllergens ?? []).map((a) => a.trim().toLowerCase()).filter(Boolean));
  const matchedAllergens = new Set<string>();
  let totalCal = 0;
  let totalP = 0;
  let totalC = 0;
  let totalF = 0;

  const ingredients = input.ingredients.map((ing) => {
    for (const allergen of ing.allergens ?? []) {
      const norm = allergen.trim().toLowerCase();
      if (avoidSet.has(norm)) matchedAllergens.add(norm);
    }
    const lowerName = ing.name.toLowerCase();
    for (const avoid of avoidSet) {
      if (lowerName.includes(avoid)) matchedAllergens.add(avoid);
    }
    totalCal += (ing.calories ?? 0) * factor;
    totalP += (ing.proteinG ?? 0) * factor;
    totalC += (ing.carbsG ?? 0) * factor;
    totalF += (ing.fatG ?? 0) * factor;
    return {
      name: ing.name,
      amount: Number((ing.amount * factor).toFixed(2)),
      unit: ing.unit,
    };
  });

  return {
    title: input.title,
    baseServings: input.baseServings,
    targetServings: input.targetServings,
    ingredients,
    matchedAllergens: Array.from(matchedAllergens).sort(),
    perServingMacros: {
      calories: Number((totalCal / input.targetServings).toFixed(1)),
      proteinG: Number((totalP / input.targetServings).toFixed(1)),
      carbsG: Number((totalC / input.targetServings).toFixed(1)),
      fatG: Number((totalF / input.targetServings).toFixed(1)),
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Strictly Local Health, Medication, Baby, Pregnancy, Fitness & Wellbeing Store
//    (U1-0091, U1-0382..0390)
// ---------------------------------------------------------------------------

export type LifeLogCategory =
  | 'health_record'
  | 'medication'
  | 'appointment'
  | 'baby_log'
  | 'pregnancy'
  | 'fitness'
  | 'wellbeing'
  | 'family';

export interface LifeLogEntry {
  id: string;
  profileId: string;
  category: LifeLogCategory;
  title: string;
  notes: string;
  metrics?: Record<string, number | string>;
  recordedAt: string;
  localOnly: true;
  disclaimer: string;
  crisisSupport?: CrisisSupportResult;
}

export class LocalLifeStore {
  private readonly entries: LifeLogEntry[] = [];
  private readonly cards = new Map<string, Flashcard>();

  addEntry(input: {
    profileId: string;
    category: LifeLogCategory;
    title: string;
    notes?: string;
    metrics?: Record<string, number | string>;
    region?: string;
  }): LifeLogEntry {
    const profileId = input.profileId.trim();
    const title = input.title.trim();
    if (!profileId || !title) throw new Error('profileId and title are required.');
    const notes = String(input.notes ?? '').trim();

    let crisisSupport: CrisisSupportResult | undefined;
    if (input.category === 'wellbeing' || input.category === 'health_record') {
      const check = detectCrisisSupport(`${title}\n${notes}`, input.region ?? 'AU');
      if (check.detected) crisisSupport = check;
    }

    const entry: LifeLogEntry = {
      id: crypto.randomUUID(),
      profileId,
      category: input.category,
      title,
      notes,
      metrics: input.metrics ? { ...input.metrics } : undefined,
      recordedAt: new Date().toISOString(),
      localOnly: true,
      disclaimer: NON_MEDICAL_DISCLAIMER,
      ...(crisisSupport ? { crisisSupport } : {}),
    };
    this.entries.push(entry);
    return { ...entry };
  }

  listEntries(profileId: string, category?: LifeLogCategory): LifeLogEntry[] {
    return this.entries
      .filter((e) => e.profileId === profileId && (!category || e.category === category))
      .map((e) => ({ ...e }));
  }

  addFlashcard(deck: string, front: string, back: string, nowMs = Date.now()): Flashcard {
    const card: Flashcard = {
      id: crypto.randomUUID(),
      deck: deck.trim() || 'General',
      front: front.trim(),
      back: back.trim(),
      repetitions: 0,
      intervalDays: 0,
      easeFactor: 2.5,
      nextReviewAt: nowMs,
    };
    if (!card.front || !card.back) throw new Error('Flashcard front and back are required.');
    this.cards.set(card.id, card);
    return { ...card };
  }

  reviewCard(id: string, quality: number, nowMs = Date.now()): Flashcard {
    const existing = this.cards.get(id);
    if (!existing) throw new Error(`Flashcard not found: ${id}`);
    const updated = reviewSm2Card(existing, quality, nowMs);
    this.cards.set(id, updated);
    return { ...updated };
  }

  listDueCards(nowMs = Date.now()): Flashcard[] {
    return Array.from(this.cards.values())
      .filter((c) => c.nextReviewAt <= nowMs)
      .map((c) => ({ ...c }));
  }
}

// ---------------------------------------------------------------------------
// 4. Cycle-Checked Genealogy Tree Store (U1-0516)
// ---------------------------------------------------------------------------

export interface PersonNode {
  id: string;
  name: string;
  birthYear?: number;
  parentIds: string[];
}

export class GenealogyStore {
  private readonly people = new Map<string, PersonNode>();

  addPerson(input: { id?: string; name: string; birthYear?: number; parentIds?: string[] }): PersonNode {
    const name = input.name.trim();
    if (!name) throw new Error('Person name is required.');
    const id = input.id?.trim() || crypto.randomUUID();
    const parentIds = Array.from(new Set((input.parentIds ?? []).map((p) => p.trim()).filter(Boolean)));
    if (parentIds.length > 2) throw new Error('A person node may reference at most 2 biological/legal parent IDs.');
    if (parentIds.includes(id)) throw new Error('A person cannot be their own parent.');
    for (const pid of parentIds) {
      if (!this.people.has(pid)) throw new Error(`Unknown parentId: ${pid}`);
    }
    const node: PersonNode = { id, name, birthYear: input.birthYear, parentIds };
    this.people.set(id, node);
    return { ...node, parentIds: [...node.parentIds] };
  }

  getAncestors(personId: string): PersonNode[] {
    const start = this.people.get(personId);
    if (!start) throw new Error(`Unknown personId: ${personId}`);
    const visited = new Set<string>();
    const result: PersonNode[] = [];
    const queue = [...start.parentIds];
    while (queue.length > 0) {
      const nextId = queue.shift()!;
      if (visited.has(nextId)) continue;
      visited.add(nextId);
      const node = this.people.get(nextId);
      if (node) {
        result.push({ ...node, parentIds: [...node.parentIds] });
        queue.push(...node.parentIds);
      }
    }
    return result;
  }
}

export const defaultLifeStore = new LocalLifeStore();
export const defaultGenealogyStore = new GenealogyStore();
