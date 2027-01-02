/**
 * Reading the model catalogue: the server and outside lists name the same things in many ways,
 * so every answer is read through these helpers into one plain shape.
 */
import { fitsMemory } from '../../../shared/models';

export type SourceKind = 'ollama' | 'huggingface' | 'x' | 'open';
export type FitKind = 'fits' | 'tight' | 'too_large' | 'cloud' | 'unknown';

export const SOURCE_LABEL: Record<SourceKind, string> = {
  ollama: 'Ollama',
  huggingface: 'Hugging Face',
  x: 'xAI',
  open: 'Other catalog',
};

export const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

/** The first list found under any of these names. */
export function listOf(data: Record<string, unknown>, ...names: string[]): unknown[] {
  for (const name of names) if (Array.isArray(data[name])) return data[name] as unknown[];
  return [];
}

export function normalizeSource(raw: string): SourceKind {
  const lower = raw.toLowerCase().trim();
  if (lower.includes('ollama')) return 'ollama';
  if (lower.includes('hugging') || lower === 'hf') return 'huggingface';
  if (lower === 'x' || lower.includes('xai') || lower.includes('grok')) return 'x';
  return 'open';
}

export function clampScore(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value <= 1) return Math.round(value * 100);
  return Math.max(0, Math.min(100, Math.round(value)));
}

const tidy = (n: number) => (Number.isInteger(n) ? `${n}` : n.toFixed(1));

/** "14.8B", "500M", or "" when unknown */
export function formatParams(paramsB: number, rawLabel?: string): string {
  if (rawLabel && rawLabel.trim()) return rawLabel.trim();
  if (!paramsB || paramsB <= 0) return '';
  if (paramsB < 1) return `${Math.round(paramsB * 1000)}M`;
  return `${tidy(paramsB)}B`;
}

/** "128K", "1M", or "" when unknown */
export function formatContext(tokens: number, contextK = 0, rawLabel?: string): string {
  if (rawLabel && /[kKmM]$/.test(rawLabel.trim())) return rawLabel.trim().toUpperCase();
  if (contextK > 0) return contextK >= 1000 ? `${tidy(contextK / 1000)}M` : `${Math.round(contextK)}K`;
  if (!tokens || tokens <= 0) return '';
  if (tokens >= 1_000_000) return `${tidy(tokens / 1_000_000)}M`;
  if (tokens >= 1000) return `${Math.round(tokens / 1024)}K`;
  return `${tokens}`;
}

export interface Scores {
  overall: number;
  coding: number;
  reasoning: number;
  speed: number;
  vision: number;
}

/** The facts every catalogue entry shares, read from any of the names they come under. */
export function readBasics(item: Record<string, unknown>) {
  const id = asString(item.id, asString(item.slug, asString(item.name)));
  const source = normalizeSource(asString(item.source, asString(item.origin, 'open')));
  const paramsB = asNumber(item.paramsB ?? item.sizeB ?? item.parametersB, 0);
  const contextK = asNumber(item.contextK, 0);
  const rawCtx = item.contextLength ?? item.contextWindow ?? item.maxContext ?? item.context;
  const contextTokens = contextK > 0 ? contextK * 1024 : typeof rawCtx === 'number' ? rawCtx : asNumber(rawCtx, 0);
  const sizeBytes = asNumber(item.sizeBytes, 0);
  const pullRef = asString(item.pullRef ?? item.ollamaRef ?? item.pullId ?? item.pullModel);
  // Built-in catalog contains provider API IDs as pullRefs; these are not Ollama downloads.
  const explicitProviderRef=/^(?:openai|anthropic|google|xai|moonshotai)\/[^:]+$/i.test(pullRef);
  const onlineListing=Boolean(item.isCloud ?? item.cloud)||explicitProviderRef||Boolean(pullRef&&/^(?:openai|anthropic|google|openrouter):/i.test(pullRef))||(source==='x'&&!pullRef.startsWith('hf.co/'));
  const isCloud = onlineListing || !pullRef;
  const declaredCost=asString(item.usageCost);
  const usageCost: 'free'|'paid'|'zero-listed'|'unknown'|undefined=declaredCost==='free'||declaredCost==='paid'||declaredCost==='zero-listed'||declaredCost==='unknown'?declaredCost:undefined;
  const scoresObj = asRecord(item.scores ?? item.benchmarks ?? item.performance);
  const coding = clampScore(asNumber(scoresObj.coding ?? item.codingScore ?? item.coding, 0));
  const reasoning = clampScore(asNumber(scoresObj.reasoning ?? item.reasoningScore ?? item.reasoning, 0));
  const speed = clampScore(asNumber(scoresObj.speed ?? item.speedScore ?? item.speed, 0));
  const vision = clampScore(asNumber(scoresObj.vision ?? item.visionScore ?? item.vision, 0));
  const overall = clampScore(
    asNumber(scoresObj.overall ?? item.overallScore ?? item.overall ?? item.score, coding || reasoning || speed ? Math.round((coding + reasoning + speed) / 3) : 0),
  );
  return {
    id,
    name: asString(item.name, id),
    source,
    provider: asString(item.provider, asString(item.author, asString(item.org, SOURCE_LABEL[source]))),
    paramsB,
    paramsLabel: formatParams(paramsB, asString(item.params ?? item.parameterSize)),
    contextTokens,
    contextLabel: formatContext(contextTokens, contextK, typeof rawCtx === 'string' ? rawCtx : undefined),
    sizeBytes,
    ramGb: asNumber(
      item.ramGbEstimate ?? item.minRamGb ?? item.ramGb ?? item.memoryGb ?? item.recommendedRamGb,
      sizeBytes > 0 ? Math.round((sizeBytes / 1024 ** 3) * 1.25 * 10) / 10 : paramsB > 0 ? Math.round(paramsB * 0.7 * 10) / 10 : 0,
    ),
    license: asString(item.license ?? item.licence),
    onlineListing,
    usageCost,
    pullRef,
    pullable: !isCloud && (typeof item.pullable === 'boolean' ? item.pullable : Boolean(pullRef)),
    scores: { overall, coding, reasoning, speed, vision } satisfies Scores,
  };
}

export type Basics = ReturnType<typeof readBasics>;

/** Whether one of the names on this computer is this model, at any version. */
export function isInstalled(installed: string[], ...names: string[]): boolean {
  const candidates = names.filter(Boolean).map((name) => name.toLowerCase());
  return installed.some((entry) => {
    const lower = entry.toLowerCase();
    return candidates.some((candidate) => lower === candidate || lower.startsWith(`${candidate}:`) || candidate.startsWith(`${lower}:`));
  });
}

/** How well a model fits the memory of this computer, in words. */
export function fitOf(model: Pick<Basics, 'pullable' | 'source' | 'ramGb' | 'sizeBytes'>, memoryBytes: number): { kind: FitKind; label: string } {
  if (!model.pullable && model.source === 'x') return { kind: 'cloud', label: 'Cloud' };
  if (!model.pullable && model.ramGb <= 0 && model.sizeBytes <= 0) return { kind: 'unknown', label: 'Requirements unknown' };
  if (!(memoryBytes>0)) return {kind:'unknown',label:'RAM not measured'};
  const totalGb = Math.max(1, memoryBytes / 1024 ** 3);
  if (model.sizeBytes > 0) {
    const gb = Math.max(1, Math.round(model.ramGb || model.sizeBytes / 1024 ** 3));
    if (fitsMemory(model.sizeBytes, memoryBytes)) return { kind: 'fits', label: `Fits, ${gb} GB` };
    if (model.sizeBytes < memoryBytes * 0.92) return { kind: 'tight', label: `Tight, ${gb} GB` };
    return { kind: 'too_large', label: `Too large, ${gb} GB` };
  }
  if (model.ramGb <= 0) return { kind: 'unknown', label: 'RAM fit unknown' };
  if (model.ramGb <= totalGb * 0.72) return { kind: 'fits', label: `Fits, ${model.ramGb} GB` };
  if (model.ramGb <= totalGb * 0.95) return { kind: 'tight', label: `Tight, ${model.ramGb} GB` };
  return { kind: 'too_large', label: `Too large, ${model.ramGb} GB` };
}

/** A name that can be pulled as it is: hf.co/org/repo or name:tag. */
export function parseDirectPullRef(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const hfMatch = trimmed.match(/^(?:https?:\/\/)?(?:hf\.co|huggingface\.co)\/([^/\s]+\/[^/\s?#]+(?::[^/\s?#]+)?)/i);
  if (hfMatch) return `hf.co/${hfMatch[1]}`;
  if (/^[a-z0-9][a-z0-9._/-]*:[a-z0-9][a-z0-9._-]*$/i.test(trimmed)) return trimmed;
  return null;
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
