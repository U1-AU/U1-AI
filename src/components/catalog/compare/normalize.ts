import { asNumber, asRecord, asString, asStringList, clampScore, formatParams, normalizeSource, readBasics, type Basics, type FitKind, type Scores, type SourceKind } from '../discover';

export interface ComparedModel extends Basics {
  ramFit: FitKind;
}

export interface CatalogOption {
  id: string;
  name: string;
  provider: string;
  source: SourceKind;
  paramsLabel: string;
}

export interface WinnerBadge {
  key: 'overall' | 'coding' | 'reasoning' | 'speed' | 'context' | 'ram';
  label: string;
  modelId: string;
  modelName: string;
  provider: string;
  detail: string;
}

export interface PairwiseEntry {
  aId: string;
  aName: string;
  bId: string;
  bName: string;
  percent: number;
  sharedStrengths: string[];
}

export interface SimilarModelEntry extends ComparedModel {
  similarityPct: number;
  matchedStrengths: string[];
  tradeoffs: string[];
}

export const SCORE_METRICS: Array<{ key: keyof Scores; label: string }> = [
  { key: 'overall', label: 'Overall' },
  { key: 'coding', label: 'Code' },
  { key: 'reasoning', label: 'Reasoning' },
  { key: 'speed', label: 'Speed' },
  { key: 'vision', label: 'Pictures' },
];

export const FIT_WORDS: Record<FitKind, string> = { fits: 'Fits', tight: 'Tight', too_large: 'Too large', cloud: 'Cloud', unknown:'Unknown' };

function ramFitOf(ramGb: number, totalRamGb: number, pullable: boolean, rawFit?: string): FitKind {
  if (pullable && (ramGb<=0||totalRamGb<=0)) return 'unknown';
  if (rawFit) {
    const lower = rawFit.toLowerCase();
    if (lower.includes('cloud') || lower.includes('api')) return 'cloud';
    if (lower.includes('tight') || lower.includes('warn')) return 'tight';
    if (lower.includes('large') || lower.includes('exceed') || lower.includes('needs') || lower.includes('no')) return 'too_large';
    if (lower.includes('fit')) return 'fits';
  }
  if (!pullable && ramGb <= 0) return 'cloud';
  if (ramGb <= 0) return 'unknown';
  if (ramGb <= totalRamGb * 0.72) return 'fits';
  if (ramGb <= totalRamGb * 0.95) return 'tight';
  return 'too_large';
}

export function readCompared(raw: unknown, totalRamGb: number): ComparedModel {
  const outer = asRecord(raw);
  const nested = asRecord(outer.model);
  const item = Object.keys(nested).length > 0 ? nested : outer;
  const basics = readBasics(item);
  return {
    ...basics,
    license: basics.license || 'Open',
    ramFit: ramFitOf(basics.ramGb, totalRamGb, basics.pullable, asString(outer.ramNote ?? item.ramFit ?? item.fit)),
  };
}

export function readOption(raw: unknown): CatalogOption {
  const rec = asRecord(raw);
  const id = asString(rec.id, asString(rec.slug, asString(rec.name)));
  const source = normalizeSource(asString(rec.source, 'open'));
  return {
    id,
    name: asString(rec.name, id),
    provider: asString(rec.provider, asString(rec.author)),
    source,
    paramsLabel: formatParams(asNumber(rec.paramsB ?? rec.sizeB, 0), asString(rec.params ?? rec.parameterSize)),
  };
}

function similarityOf(a: ComparedModel, b: ComparedModel): number {
  const diffs = [
    Math.abs(a.scores.overall - b.scores.overall) * 1.2,
    Math.abs(a.scores.coding - b.scores.coding) * 1.2,
    Math.abs(a.scores.reasoning - b.scores.reasoning) * 1.2,
    Math.abs(a.scores.speed - b.scores.speed) * 0.9,
    Math.abs(a.scores.vision - b.scores.vision) * 0.5,
  ];
  return Math.max(25, Math.min(99, Math.round(100 - diffs.reduce((sum, d) => sum + d, 0) / 5)));
}

/** Who leads in each category: what the server says, or else the highest number. */
export function deriveWinners(models: ComparedModel[], rawWinners: unknown): WinnerBadge[] {
  if (models.length === 0) return [];
  const byId = new Map(models.map((model) => [model.id, model]));
  const told = asRecord(rawWinners);
  const pick = (keys: string[], fallback: ComparedModel | undefined) => {
    for (const key of keys) {
      const value = told[key];
      if (typeof value === 'string' && byId.has(value)) return byId.get(value);
      const id = asString(asRecord(value).id ?? asRecord(value).modelId);
      if (id && byId.has(id)) return byId.get(id);
    }
    return fallback;
  };
  const top = (by: (model: ComparedModel) => number) => [...models].sort((a, b) => by(b) - by(a))[0];
  const local = models.filter((model) => model.ramGb > 0);
  const rows: Array<[WinnerBadge['key'], string, ComparedModel | undefined, (model: ComparedModel) => string]> = [
    ['overall', 'Best overall', pick(['bestOverall', 'overall'], top((m) => m.scores.overall)), (m) => `${m.scores.overall} of 100`],
    ['coding', 'Best at code', pick(['bestCoding', 'coding'], top((m) => m.scores.coding)), (m) => `${m.scores.coding} of 100`],
    ['reasoning', 'Best reasoning', pick(['bestReasoning', 'reasoning'], top((m) => m.scores.reasoning)), (m) => `${m.scores.reasoning} of 100`],
    ['speed', 'Fastest', pick(['fastest', 'speed', 'bestSpeed'], top((m) => m.scores.speed)), (m) => `${m.scores.speed} of 100`],
    ['context', 'Reads the most', pick(['longestContext', 'context'], top((m) => m.contextTokens)), (m) => m.contextLabel],
    ['ram', 'Lightest', pick(['lightestRam', 'ram', 'lightest'], [...local].sort((a, b) => a.ramGb - b.ramGb)[0]), (m) => `${m.ramGb} GB`],
  ];
  return rows.flatMap(([key, label, model, detail]) => {
    if (!model || (key === 'context' && !model.contextLabel)) return [];
    return [{ key, label, modelId: model.id, modelName: model.name, provider: model.provider, detail: detail(model) }];
  });
}

export function readPairwise(models: ComparedModel[], raw: unknown): PairwiseEntry[] {
  const byId = new Map(models.map((model) => [model.id, model]));
  const parsed: PairwiseEntry[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      const rec = asRecord(entry);
      const aId = asString(rec.a ?? rec.modelA ?? rec.from ?? rec.sourceId);
      const bId = asString(rec.b ?? rec.modelB ?? rec.to ?? rec.targetId);
      if (!aId || !bId || aId === bId) continue;
      parsed.push({
        aId,
        aName: byId.get(aId)?.name ?? aId,
        bId,
        bName: byId.get(bId)?.name ?? bId,
        percent: clampScore(asNumber(rec.similarity ?? rec.percent ?? rec.similarityPct ?? rec.score, 0)),
        sharedStrengths: asStringList(rec.sharedStrengths ?? rec.matchedStrengths),
      });
    }
  }
  if (parsed.length > 0) return parsed;
  // Worked out here from the scores when the server gives none.
  for (let i = 0; i < models.length; i += 1) {
    for (let j = i + 1; j < models.length; j += 1) {
      const [a, b] = [models[i], models[j]];
      const shared = (['coding', 'reasoning', 'speed'] as const).filter((key) => a.scores[key] >= 75 && b.scores[key] >= 75).map((key) => ({ coding: 'Code', reasoning: 'Reasoning', speed: 'Speed' })[key]);
      parsed.push({ aId: a.id, aName: a.name, bId: b.id, bName: b.name, percent: similarityOf(a, b), sharedStrengths: shared });
    }
  }
  return parsed;
}

export function readSimilar(raw: unknown, totalRamGb: number): SimilarModelEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => {
      const rec = asRecord(entry);
      const nested = asRecord(rec.model);
      const merged = Object.keys(nested).length > 0 ? { ...nested, ...rec } : rec;
      return {
        ...readCompared(merged, totalRamGb),
        similarityPct: clampScore(asNumber(rec.similarity ?? rec.similarityPct ?? rec.matchPercent ?? rec.score, 85)),
        matchedStrengths: asStringList(rec.matchedStrengths ?? rec.strengths ?? rec.sharedStrengths),
        tradeoffs: asStringList(rec.tradeoffs ?? rec.differences ?? rec.notes),
      };
    })
    .filter((entry) => Boolean(entry.id))
    .slice(0, 5);
}

/** Up to three to start with, from different sources where there are. */
export function pickDiverseDefaults(catalog: CatalogOption[]): string[] {
  const picked: string[] = [];
  const seen = new Set<SourceKind>();
  for (const item of catalog) {
    if (!seen.has(item.source)) {
      picked.push(item.id);
      seen.add(item.source);
    }
    if (picked.length === 3) break;
  }
  for (const item of catalog) {
    if (picked.length >= 3) break;
    if (!picked.includes(item.id)) picked.push(item.id);
  }
  return picked;
}
