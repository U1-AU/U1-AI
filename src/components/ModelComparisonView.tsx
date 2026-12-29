import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Check,
  Cloud,
  Cpu,
  Download,
  GitCompare,
  LoaderCircle,
  Plus,
  RefreshCw,
  Scale,
  Sparkles,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';

export interface ModelComparisonViewProps {
  initialIds?: string[];
  memoryBytes: number;
  installed: string[];
  onPull: (model: string) => Promise<void>;
}

type SourceKind = 'ollama' | 'huggingface' | 'x' | 'open';
type RamFitKind = 'fits' | 'tight' | 'too_large' | 'cloud';

interface ComparedModel {
  id: string;
  name: string;
  provider: string;
  source: SourceKind;
  paramsLabel: string;
  paramsB: number;
  contextTokens: number;
  contextLabel: string;
  ramGb: number;
  ramFit: RamFitKind;
  license: string;
  pullRef: string;
  pullable: boolean;
  scores: {
    overall: number;
    coding: number;
    reasoning: number;
    speed: number;
    vision: number;
  };
}

interface CatalogOption {
  id: string;
  name: string;
  source: SourceKind;
  paramsLabel: string;
}

interface WinnerBadge {
  key: 'overall' | 'coding' | 'reasoning' | 'speed' | 'context' | 'ram';
  label: string;
  modelId: string;
  modelName: string;
  detail: string;
}

interface PairwiseEntry {
  aId: string;
  aName: string;
  bId: string;
  bName: string;
  percent: number;
  sharedStrengths: string[];
}

interface SimilarModelEntry {
  id: string;
  name: string;
  provider: string;
  source: SourceKind;
  paramsLabel: string;
  contextLabel: string;
  ramGb: number;
  ramFit: RamFitKind;
  pullRef: string;
  pullable: boolean;
  similarityPct: number;
  matchedStrengths: string[];
  tradeoffs: string[];
}

const SOURCE_META: Record<SourceKind, { label: string; color: string; bg: string }> = {
  ollama: { label: 'Ollama', color: 'var(--accent-a)', bg: 'var(--accent-soft)' },
  huggingface: { label: 'Hugging Face', color: 'var(--warn)', bg: 'color-mix(in srgb, var(--warn) 14%, transparent)' },
  x: { label: 'X / xAI', color: 'var(--text)', bg: 'var(--raised)' },
  open: { label: 'Open', color: 'var(--good)', bg: 'var(--good-bg)' },
};

const SCORE_METRICS: Array<{ key: keyof ComparedModel['scores']; label: string; color: string }> = [
  { key: 'overall', label: 'Overall', color: 'var(--accent-a)' },
  { key: 'coding', label: 'Coding', color: 'var(--live-2)' },
  { key: 'reasoning', label: 'Reasoning', color: 'var(--live-1)' },
  { key: 'speed', label: 'Speed', color: 'var(--good)' },
  { key: 'vision', label: 'Vision', color: 'var(--warn)' },
];

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function normalizeSource(raw: string): SourceKind {
  const lower = raw.toLowerCase().trim();
  if (lower.includes('ollama')) return 'ollama';
  if (lower.includes('hugging') || lower === 'hf') return 'huggingface';
  if (lower === 'x' || lower.includes('xai') || lower.includes('grok')) return 'x';
  return 'open';
}

function clampScore(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value <= 1) return Math.round(value * 100);
  return Math.max(0, Math.min(100, Math.round(value)));
}

function formatParams(paramsB: number, rawLabel?: string): string {
  if (rawLabel && rawLabel.trim()) return rawLabel.trim();
  if (!paramsB || paramsB <= 0) return '—';
  if (paramsB < 1) return `${Math.round(paramsB * 1000)}M`;
  return Number.isInteger(paramsB) ? `${paramsB}B` : `${paramsB.toFixed(1)}B`;
}

function formatContext(tokens: number, contextK = 0, rawLabel?: string): string {
  if (rawLabel && /[kKmM]$/.test(rawLabel.trim())) return rawLabel.trim().toUpperCase();
  if (contextK > 0) {
    if (contextK >= 1000) {
      const m = contextK / 1000;
      return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
    }
    return `${Math.round(contextK)}K`;
  }
  if (!tokens || tokens <= 0) return '—';
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (tokens >= 1000) return `${Math.round(tokens / 1024)}K`;
  return `${tokens}`;
}

function computeRamFit(ramGb: number, totalRamGb: number, pullable: boolean, rawFit?: string): RamFitKind {
  if (rawFit) {
    const lower = rawFit.toLowerCase();
    if (lower.includes('cloud') || lower.includes('api')) return 'cloud';
    if (lower.includes('tight') || lower.includes('warn')) return 'tight';
    if (lower.includes('large') || lower.includes('exceed') || lower.includes('needs') || lower.includes('no')) return 'too_large';
    if (lower.includes('fit')) return 'fits';
  }
  if (!pullable && ramGb <= 0) return 'cloud';
  if (ramGb <= 0) return 'fits';
  if (ramGb <= totalRamGb * 0.72) return 'fits';
  if (ramGb <= totalRamGb * 0.95) return 'tight';
  return 'too_large';
}

function ramFitStyle(fit: RamFitKind): { label: string; color: string; bg: string } {
  switch (fit) {
    case 'fits':
      return { label: 'Fits', color: 'var(--good)', bg: 'var(--good-bg)' };
    case 'tight':
      return { label: 'Tight', color: 'var(--warn)', bg: 'color-mix(in srgb, var(--warn) 15%, transparent)' };
    case 'too_large':
      return { label: 'Too large', color: 'var(--bad)', bg: 'var(--bad-bg)' };
    case 'cloud':
      return { label: 'Cloud / API', color: 'var(--text-2)', bg: 'var(--raised)' };
  }
}

function normalizeComparedModel(raw: unknown, totalRamGb: number): ComparedModel {
  const outer = asRecord(raw);
  const nested = asRecord(outer.model);
  const item = Object.keys(nested).length > 0 ? nested : outer;
  const scoresObj = asRecord(item.scores ?? item.benchmarks ?? item.performance);

  const id = asString(item.id, asString(item.slug, asString(item.name)));
  const name = asString(item.name, id);
  const source = normalizeSource(asString(item.source, asString(item.origin, 'open')));
  const provider = asString(item.provider, asString(item.author, SOURCE_META[source].label));

  const paramsB = asNumber(item.paramsB ?? item.sizeB ?? item.parametersB, 0);
  const paramsLabel = formatParams(paramsB, asString(item.params ?? item.parameterSize));

  const contextK = asNumber(item.contextK, 0);
  const rawCtx = item.contextLength ?? item.contextWindow ?? item.maxContext ?? item.context;
  const contextTokens = contextK > 0 ? contextK * 1024 : typeof rawCtx === 'number' ? rawCtx : asNumber(rawCtx, 0);
  const contextLabel = formatContext(contextTokens, contextK, typeof rawCtx === 'string' ? rawCtx : undefined);

  const sizeBytes = asNumber(item.sizeBytes, 0);
  const ramGb = asNumber(
    item.ramGbEstimate ?? item.minRamGb ?? item.ramGb ?? item.memoryGb ?? item.recommendedRamGb,
    sizeBytes > 0 ? Math.round((sizeBytes / 1024 ** 3) * 1.25 * 10) / 10 : paramsB > 0 ? Math.round(paramsB * 0.7 * 10) / 10 : 0,
  );

  const pullRef = asString(item.pullRef ?? item.ollamaRef ?? item.pullId ?? item.pullModel);
  const isCloud = Boolean(item.isCloud ?? item.cloud) || !pullRef;
  const pullable = typeof item.pullable === 'boolean' ? item.pullable : Boolean(pullRef) && !isCloud;
  const rawFitNote = asString(outer.ramNote ?? item.ramFit ?? item.fit);
  const ramFit = computeRamFit(ramGb, totalRamGb, pullable, rawFitNote);

  const coding = clampScore(asNumber(scoresObj.coding ?? item.codingScore ?? item.coding, 0));
  const reasoning = clampScore(asNumber(scoresObj.reasoning ?? item.reasoningScore ?? item.reasoning, 0));
  const speed = clampScore(asNumber(scoresObj.speed ?? item.speedScore ?? item.speed, 0));
  const vision = clampScore(asNumber(scoresObj.vision ?? item.visionScore ?? item.vision, 0));
  const overall = clampScore(
    asNumber(
      scoresObj.overall ?? item.overallScore ?? item.overall ?? item.score,
      coding || reasoning || speed ? Math.round((coding + reasoning + speed) / 3) : 0,
    ),
  );

  return {
    id,
    name,
    provider,
    source,
    paramsLabel,
    paramsB,
    contextTokens,
    contextLabel,
    ramGb,
    ramFit,
    license: asString(item.license ?? item.licence, 'Open'),
    pullRef,
    pullable,
    scores: { overall, coding, reasoning, speed, vision },
  };
}

function computeSimilarityPct(a: ComparedModel, b: ComparedModel): number {
  const diffs = [
    Math.abs(a.scores.overall - b.scores.overall) * 1.2,
    Math.abs(a.scores.coding - b.scores.coding) * 1.2,
    Math.abs(a.scores.reasoning - b.scores.reasoning) * 1.2,
    Math.abs(a.scores.speed - b.scores.speed) * 0.9,
    Math.abs(a.scores.vision - b.scores.vision) * 0.5,
  ];
  const weightedDist = diffs.reduce((sum, d) => sum + d, 0) / 5;
  return Math.max(25, Math.min(99, Math.round(100 - weightedDist)));
}

function deriveWinners(models: ComparedModel[], rawWinners: unknown): WinnerBadge[] {
  if (models.length === 0) return [];
  const byId = new Map(models.map((m) => [m.id, m]));
  const winnersObj = asRecord(rawWinners);

  const pickWinner = (keys: string[], fallbackModel: ComparedModel | undefined): ComparedModel | undefined => {
    for (const key of keys) {
      const val = winnersObj[key];
      if (typeof val === 'string' && byId.has(val)) return byId.get(val);
      const rec = asRecord(val);
      const id = asString(rec.id ?? rec.modelId);
      if (id && byId.has(id)) return byId.get(id);
    }
    return fallbackModel;
  };

  const bestOverall = pickWinner(
    ['bestOverall', 'overall'],
    [...models].sort((a, b) => b.scores.overall - a.scores.overall)[0],
  );
  const bestCoding = pickWinner(
    ['bestCoding', 'coding'],
    [...models].sort((a, b) => b.scores.coding - a.scores.coding)[0],
  );
  const bestReasoning = pickWinner(
    ['bestReasoning', 'reasoning'],
    [...models].sort((a, b) => b.scores.reasoning - a.scores.reasoning)[0],
  );
  const fastest = pickWinner(
    ['fastest', 'speed', 'bestSpeed'],
    [...models].sort((a, b) => b.scores.speed - a.scores.speed)[0],
  );
  const longestContext = pickWinner(
    ['longestContext', 'context'],
    [...models].sort((a, b) => b.contextTokens - a.contextTokens)[0],
  );
  const localModels = models.filter((m) => m.ramGb > 0);
  const lightestRam = pickWinner(
    ['lightestRam', 'ram', 'lightest'],
    [...localModels].sort((a, b) => a.ramGb - b.ramGb)[0],
  );

  const badges: WinnerBadge[] = [];
  if (bestOverall) {
    badges.push({
      key: 'overall',
      label: 'Best Overall',
      modelId: bestOverall.id,
      modelName: bestOverall.name,
      detail: `${bestOverall.scores.overall}/100`,
    });
  }
  if (bestCoding) {
    badges.push({
      key: 'coding',
      label: 'Best Coding',
      modelId: bestCoding.id,
      modelName: bestCoding.name,
      detail: `${bestCoding.scores.coding}/100`,
    });
  }
  if (bestReasoning) {
    badges.push({
      key: 'reasoning',
      label: 'Best Reasoning',
      modelId: bestReasoning.id,
      modelName: bestReasoning.name,
      detail: `${bestReasoning.scores.reasoning}/100`,
    });
  }
  if (fastest) {
    badges.push({
      key: 'speed',
      label: 'Fastest',
      modelId: fastest.id,
      modelName: fastest.name,
      detail: `${fastest.scores.speed}/100`,
    });
  }
  if (longestContext && longestContext.contextLabel !== '—') {
    badges.push({
      key: 'context',
      label: 'Longest Context',
      modelId: longestContext.id,
      modelName: longestContext.name,
      detail: longestContext.contextLabel,
    });
  }
  if (lightestRam) {
    badges.push({
      key: 'ram',
      label: 'Lightest RAM',
      modelId: lightestRam.id,
      modelName: lightestRam.name,
      detail: `${lightestRam.ramGb} GB`,
    });
  }
  return badges;
}

function normalizePairwise(models: ComparedModel[], rawPairwise: unknown): PairwiseEntry[] {
  const byId = new Map(models.map((m) => [m.id, m]));
  const parsed: PairwiseEntry[] = [];

  if (Array.isArray(rawPairwise)) {
    for (const entry of rawPairwise) {
      const rec = asRecord(entry);
      const aId = asString(rec.a ?? rec.modelA ?? rec.from ?? rec.sourceId);
      const bId = asString(rec.b ?? rec.modelB ?? rec.to ?? rec.targetId);
      if (!aId || !bId || aId === bId) continue;
      const pct = clampScore(asNumber(rec.similarity ?? rec.percent ?? rec.similarityPct ?? rec.score, 0));
      parsed.push({
        aId,
        aName: byId.get(aId)?.name ?? aId,
        bId,
        bName: byId.get(bId)?.name ?? bId,
        percent: pct,
        sharedStrengths: asStringList(rec.sharedStrengths ?? rec.matchedStrengths),
      });
    }
  }

  if (parsed.length > 0) return parsed;

  // Fallback: compute pairwise similarity client-side from scores
  for (let i = 0; i < models.length; i += 1) {
    for (let j = i + 1; j < models.length; j += 1) {
      const a = models[i];
      const b = models[j];
      const shared: string[] = [];
      if (a.scores.coding >= 75 && b.scores.coding >= 75) shared.push('Coding');
      if (a.scores.reasoning >= 75 && b.scores.reasoning >= 75) shared.push('Reasoning');
      if (a.scores.speed >= 75 && b.scores.speed >= 75) shared.push('Speed');
      parsed.push({
        aId: a.id,
        aName: a.name,
        bId: b.id,
        bName: b.name,
        percent: computeSimilarityPct(a, b),
        sharedStrengths: shared,
      });
    }
  }
  return parsed;
}

function normalizeSimilar(rawSimilar: unknown, totalRamGb: number): SimilarModelEntry[] {
  if (!Array.isArray(rawSimilar)) return [];
  return rawSimilar
    .map((entry) => {
      const rec = asRecord(entry);
      const nested = asRecord(rec.model);
      const merged = Object.keys(nested).length > 0 ? { ...nested, ...rec } : rec;
      const normalized = normalizeComparedModel(merged, totalRamGb);
      const similarityPct = clampScore(
        asNumber(rec.similarity ?? rec.similarityPct ?? rec.matchPercent ?? rec.score, 85),
      );
      const matchedStrengths = asStringList(rec.matchedStrengths ?? rec.strengths ?? rec.sharedStrengths);
      const tradeoffs = asStringList(rec.tradeoffs ?? rec.differences ?? rec.notes);

      return {
        id: normalized.id,
        name: normalized.name,
        provider: normalized.provider,
        source: normalized.source,
        paramsLabel: normalized.paramsLabel,
        contextLabel: normalized.contextLabel,
        ramGb: normalized.ramGb,
        ramFit: normalized.ramFit,
        pullRef: normalized.pullRef,
        pullable: normalized.pullable,
        similarityPct,
        matchedStrengths,
        tradeoffs,
      };
    })
    .filter((entry) => Boolean(entry.id))
    .slice(0, 5);
}

function isInstalledRef(pullRef: string, id: string, name: string, installed: string[]): boolean {
  const candidates = [pullRef, id, name].filter(Boolean).map((s) => s.toLowerCase());
  return installed.some((entry) => {
    const lower = entry.toLowerCase();
    return candidates.some((c) => lower === c || lower.startsWith(`${c}:`) || c.startsWith(`${lower}:`));
  });
}

function pickDiverseDefaults(catalog: CatalogOption[]): string[] {
  const picked: string[] = [];
  const seenSources = new Set<SourceKind>();
  for (const item of catalog) {
    if (!seenSources.has(item.source)) {
      picked.push(item.id);
      seenSources.add(item.source);
    }
    if (picked.length === 3) break;
  }
  for (const item of catalog) {
    if (picked.length >= 3) break;
    if (!picked.includes(item.id)) picked.push(item.id);
  }
  return picked;
}

/** Interactive side-by-side model performance comparison and similarity explorer. */
export function ModelComparisonView({
  initialIds,
  memoryBytes,
  installed,
  onPull,
}: ModelComparisonViewProps) {
  const ramGb = Math.max(1, Math.round(memoryBytes / 1024 ** 3));
  const [catalog, setCatalog] = useState<CatalogOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    (initialIds ?? []).filter(Boolean).slice(0, 4),
  );
  const [addCandidate, setAddCandidate] = useState('');
  const [compared, setCompared] = useState<ComparedModel[]>([]);
  const [winners, setWinners] = useState<WinnerBadge[]>([]);
  const [pairwise, setPairwise] = useState<PairwiseEntry[]>([]);
  const [similar, setSimilar] = useState<SimilarModelEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pullingRef, setPullingRef] = useState<string | null>(null);
  const latestReq = useRef(0);
  const expandedSingleRef = useRef<string | null>(null);

  // Sync if parent passes new initialIds (e.g. from UnifiedPullModels Compare / Find Similar)
  const initialKey = (initialIds ?? []).join('|');
  useEffect(() => {
    if (initialIds && initialIds.length > 0) {
      expandedSingleRef.current = null;
      setSelectedIds(initialIds.filter(Boolean).slice(0, 4));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKey]);

  // Fetch model catalog for selector dropdown & default diverse picks
  useEffect(() => {
    let alive = true;
    fetch('/api/models/discover?window=7d&sort=score')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((payload) => {
        if (!alive) return;
        const data = asRecord(payload);
        const rawList = Array.isArray(data.models)
          ? data.models
          : Array.isArray(data.items)
            ? data.items
            : [];
        const options: CatalogOption[] = rawList
          .map((raw) => {
            const rec = asRecord(raw);
            const id = asString(rec.id, asString(rec.slug, asString(rec.name)));
            const paramsB = asNumber(rec.paramsB ?? rec.sizeB, 0);
            return {
              id,
              name: asString(rec.name, id),
              source: normalizeSource(asString(rec.source, 'open')),
              paramsLabel: formatParams(paramsB, asString(rec.params ?? rec.parameterSize)),
            };
          })
          .filter((opt) => Boolean(opt.id));
        setCatalog(options);
        setSelectedIds((prev) => (prev.length > 0 ? prev : pickDiverseDefaults(options)));
      })
      .catch(() => {
        // Catalog is optional if initialIds are already provided
      });
    return () => {
      alive = false;
    };
  }, []);

  const runComparison = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) {
        setCompared([]);
        setWinners([]);
        setPairwise([]);
        setSimilar([]);
        return;
      }
      const reqId = ++latestReq.current;
      setLoading(true);
      setError('');
      try {
        const res = await fetch('/api/models/compare-specs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ modelIds: ids, ramGb }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(text || `Comparison request failed (${res.status})`);
        }
        const data = asRecord(await res.json());
        if (reqId !== latestReq.current) return;

        const rawModels = Array.isArray(data.models)
          ? data.models
          : Array.isArray(data.compared)
            ? data.compared
            : Array.isArray(data.items)
              ? data.items
              : [];
        const normalizedModels = rawModels.map((item) => normalizeComparedModel(item, ramGb));
        const normalizedSimilar = normalizeSimilar(
          data.similarRecommendations ?? data.similar ?? data.similarModels ?? data.recommendations,
          ramGb,
        );

        // If user arrived via Find Similar with only 1 ID, automatically add top 2 similar models
        if (ids.length === 1 && normalizedSimilar.length > 0 && expandedSingleRef.current !== ids[0]) {
          expandedSingleRef.current = ids[0];
          const extra = normalizedSimilar
            .map((s) => s.id)
            .filter((id) => id !== ids[0])
            .slice(0, 2);
          if (extra.length > 0) {
            setSelectedIds([ids[0], ...extra]);
            return;
          }
        }

        setCompared(normalizedModels);
        setWinners(deriveWinners(normalizedModels, data.winners));
        setPairwise(normalizePairwise(normalizedModels, data.pairwise ?? data.pairwiseSimilarity));
        setSimilar(normalizedSimilar);
      } catch (caught) {
        if (reqId !== latestReq.current) return;
        const message = caught instanceof Error ? caught.message : String(caught);
        setError(/fetch failed|network|timeout/i.test(message) ? 'Could not load model comparison specs.' : message);
      } finally {
        if (reqId === latestReq.current) setLoading(false);
      }
    },
    [ramGb],
  );

  useEffect(() => {
    void runComparison(selectedIds);
  }, [selectedIds, runComparison]);

  const availableToAdd = useMemo(
    () => catalog.filter((opt) => !selectedIds.includes(opt.id)),
    [catalog, selectedIds],
  );

  const addModel = (id: string) => {
    if (!id || selectedIds.includes(id)) return;
    setSelectedIds((prev) => (prev.length >= 4 ? [...prev.slice(0, 3), id] : [...prev, id]));
    setAddCandidate('');
  };

  const removeModel = (id: string) => {
    setSelectedIds((prev) => prev.filter((item) => item !== id));
  };

  const handlePull = async (ref: string) => {
    if (!ref || pullingRef) return;
    setPullingRef(ref);
    try {
      await onPull(ref);
    } finally {
      setPullingRef(null);
    }
  };

  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of catalog) map.set(item.id, item.name);
    for (const item of compared) map.set(item.id, item.name);
    return map;
  }, [catalog, compared]);

  return (
    <div className="hub" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header + Model Selector Bar */}
      <section
        style={{
          padding: 14,
          borderRadius: 14,
          border: '1px solid var(--line)',
          background: 'var(--panel-raised)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Scale style={{ width: 16, height: 16, color: 'var(--accent-a)' }} />
            <b style={{ fontSize: 14, color: 'var(--text)' }}>Compare Models ({selectedIds.length}/4)</b>
            <span className="muted" style={{ fontSize: 12 }}>
              <Cpu style={{ width: 12, height: 12, display: 'inline', verticalAlign: '-2px', marginRight: 3 }} />
              {ramGb} GB RAM
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <select
              className="field"
              aria-label="Add a model to compare"
              value={addCandidate}
              disabled={selectedIds.length >= 4 || availableToAdd.length === 0}
              onChange={(event) => {
                const value = event.target.value;
                setAddCandidate(value);
                if (value) addModel(value);
              }}
              style={{
                height: 32,
                padding: '0 10px',
                borderRadius: 8,
                background: 'var(--well)',
                border: '1px solid var(--line-strong)',
                color: 'var(--text)',
                fontSize: 12.5,
                maxWidth: 240,
              }}
            >
              <option value="">
                {selectedIds.length >= 4 ? 'Max 4 models selected' : '+ Add model to compare…'}
              </option>
              {availableToAdd.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name} ({SOURCE_META[opt.source].label}
                  {opt.paramsLabel !== '—' ? ` · ${opt.paramsLabel}` : ''})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn quiet"
              disabled={loading || selectedIds.length === 0}
              onClick={() => void runComparison(selectedIds)}
              title="Refresh comparison"
            >
              <RefreshCw className={loading ? 'animate-spin' : undefined} />
            </button>
          </div>
        </div>

        {/* Selected Model Chips */}
        <div className="chips" style={{ margin: 0 }}>
          {selectedIds.map((id) => (
            <span
              key={id}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 29,
                padding: '0 10px',
                borderRadius: 20,
                background: 'var(--accent-soft)',
                border: '1px solid var(--accent-a)',
                color: 'var(--accent-a)',
                fontSize: 12.5,
                fontWeight: 550,
              }}
            >
              {nameById.get(id) ?? id}
              <button
                type="button"
                aria-label={`Remove ${nameById.get(id) ?? id}`}
                onClick={() => removeModel(id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  color: 'inherit',
                  opacity: 0.85,
                }}
              >
                <X style={{ width: 13, height: 13 }} />
              </button>
            </span>
          ))}
          {selectedIds.length < 2 && (
            <span className="muted" style={{ alignSelf: 'center', fontSize: 12.5 }}>
              Select at least 2 models (up to 4) for side-by-side comparison.
            </span>
          )}
        </div>
      </section>

      {/* Error State */}
      {error && (
        <p role="alert" className="muted" style={{ margin: 0 }}>
          {error}{' '}
          <button type="button" className="link" onClick={() => void runComparison(selectedIds)}>
            Try again
          </button>
        </p>
      )}

      {/* Loading Indicator */}
      {loading && compared.length === 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '20px 0', color: 'var(--text-2)', fontSize: 13 }}>
          <LoaderCircle className="animate-spin" style={{ width: 16, height: 16 }} />
          Comparing model specs &amp; benchmarks…
        </div>
      )}

      {/* Category Winner Badges */}
      {winners.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--text-2)' }}>
            <Trophy style={{ width: 14, height: 14, color: 'var(--warn)' }} />
            Category Winners
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))',
              gap: 8,
            }}
          >
            {winners.map((badge) => (
              <div
                key={badge.key}
                style={{
                  padding: '9px 11px',
                  borderRadius: 12,
                  border: '1px solid var(--line)',
                  background: 'var(--panel-raised)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 600, color: 'var(--accent-a)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  <Award style={{ width: 12, height: 12 }} />
                  {badge.label}
                </span>
                <b style={{ fontSize: 13, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {badge.modelName}
                </b>
                <span style={{ fontSize: 11.5, color: 'var(--text-3)', fontVariantNumeric: 'tabular-nums' }}>{badge.detail}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Side-by-Side Comparison Table */}
      {compared.length > 0 && (
        <section
          style={{
            borderRadius: 14,
            border: '1px solid var(--line)',
            background: 'var(--panel-raised)',
            overflow: 'hidden',
          }}
        >
          <div style={{ overflowX: 'auto' }} className="custom-scroll">
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 520 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--line)', background: 'var(--well)' }}>
                  <th style={{ textAlign: 'left', padding: '11px 14px', color: 'var(--text-3)', fontWeight: 550, width: 124 }}>
                    Metric
                  </th>
                  {compared.map((model) => {
                    const src = SOURCE_META[model.source];
                    return (
                      <th key={model.id} style={{ textAlign: 'left', padding: '11px 14px', verticalAlign: 'top', minWidth: 150 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                          <BrandLogo id={model.provider || model.source} name={model.name} size={22} />
                          <span style={{ fontWeight: 620, color: 'var(--text)' }}>{model.name}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                          <span
                            className="pill"
                            style={{
                              padding: '1px 7px',
                              borderRadius: 999,
                              fontSize: 10.5,
                              fontWeight: 600,
                              color: src.color,
                              background: src.bg,
                            }}
                          >
                            {src.label}
                          </span>
                          <span style={{ fontSize: 11.5, color: 'var(--text-3)', fontWeight: 400 }}>{model.provider}</span>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {/* Score Rows with Horizontal Progress Bars */}
                {SCORE_METRICS.map((metric) => {
                  const maxVal = Math.max(...compared.map((m) => m.scores[metric.key]), 0);
                  return (
                    <tr key={metric.key} style={{ borderBottom: '1px solid var(--line)' }}>
                      <td style={{ padding: '10px 14px', color: 'var(--text-2)', fontWeight: 550 }}>{metric.label}</td>
                      {compared.map((model) => {
                        const val = model.scores[metric.key];
                        const isLeader = val > 0 && val === maxVal && compared.length > 1;
                        return (
                          <td key={model.id} style={{ padding: '10px 14px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <div
                                style={{
                                  flex: 1,
                                  height: 7,
                                  borderRadius: 999,
                                  background: 'var(--hover)',
                                  overflow: 'hidden',
                                }}
                              >
                                <div
                                  style={{
                                    width: `${Math.max(0, Math.min(100, val))}%`,
                                    height: '100%',
                                    borderRadius: 999,
                                    background: metric.color,
                                    opacity: isLeader ? 1 : 0.72,
                                    transition: 'width 0.35s var(--ease)',
                                  }}
                                />
                              </div>
                              <span
                                style={{
                                  minWidth: 28,
                                  textAlign: 'right',
                                  fontVariantNumeric: 'tabular-nums',
                                  fontWeight: isLeader ? 700 : 500,
                                  color: isLeader ? 'var(--text)' : 'var(--text-2)',
                                }}
                              >
                                {val > 0 ? val : '—'}
                              </span>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}

                {/* Params Row */}
                <tr style={{ borderBottom: '1px solid var(--line)' }}>
                  <td style={{ padding: '10px 14px', color: 'var(--text-2)', fontWeight: 550 }}>Params</td>
                  {compared.map((model) => (
                    <td key={model.id} style={{ padding: '10px 14px', color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>
                      {model.paramsLabel}
                    </td>
                  ))}
                </tr>

                {/* Context Row */}
                <tr style={{ borderBottom: '1px solid var(--line)' }}>
                  <td style={{ padding: '10px 14px', color: 'var(--text-2)', fontWeight: 550 }}>Context</td>
                  {compared.map((model) => (
                    <td key={model.id} style={{ padding: '10px 14px', color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>
                      {model.contextLabel}
                    </td>
                  ))}
                </tr>

                {/* RAM Fit Row */}
                <tr style={{ borderBottom: '1px solid var(--line)' }}>
                  <td style={{ padding: '10px 14px', color: 'var(--text-2)', fontWeight: 550 }}>RAM Fit</td>
                  {compared.map((model) => {
                    const fit = ramFitStyle(model.ramFit);
                    return (
                      <td key={model.id} style={{ padding: '10px 14px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '2px 8px',
                            borderRadius: 6,
                            fontSize: 12,
                            fontWeight: 600,
                            color: fit.color,
                            background: fit.bg,
                          }}
                        >
                          {fit.label}
                          {model.ramGb > 0 && model.ramFit !== 'cloud' ? ` · ${model.ramGb} GB` : ''}
                        </span>
                      </td>
                    );
                  })}
                </tr>

                {/* License Row */}
                <tr style={{ borderBottom: '1px solid var(--line)' }}>
                  <td style={{ padding: '10px 14px', color: 'var(--text-2)', fontWeight: 550 }}>License</td>
                  {compared.map((model) => (
                    <td key={model.id} style={{ padding: '10px 14px', color: 'var(--text-2)', fontSize: 12.5 }}>
                      {model.license || '—'}
                    </td>
                  ))}
                </tr>

                {/* Action Row: One-Click Pull */}
                <tr>
                  <td style={{ padding: '11px 14px', color: 'var(--text-2)', fontWeight: 550 }}>Install</td>
                  {compared.map((model) => {
                    const alreadyInstalled = isInstalledRef(model.pullRef, model.id, model.name, installed);
                    return (
                      <td key={model.id} style={{ padding: '11px 14px' }}>
                        {alreadyInstalled ? (
                          <span
                            className="btn"
                            style={{
                              minHeight: 30,
                              padding: '0 10px',
                              fontSize: 12,
                              background: 'var(--good-bg)',
                              color: 'var(--good)',
                              cursor: 'default',
                            }}
                          >
                            <Check /> Installed
                          </span>
                        ) : model.pullable && model.pullRef ? (
                          <button
                            type="button"
                            className="btn primary"
                            disabled={pullingRef === model.pullRef}
                            style={{ minHeight: 30, padding: '0 11px', fontSize: 12.5 }}
                            onClick={() => void handlePull(model.pullRef)}
                          >
                            {pullingRef === model.pullRef ? <LoaderCircle className="animate-spin" /> : <Download />}
                            Pull
                          </button>
                        ) : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '4px 9px',
                              borderRadius: 8,
                              background: 'var(--raised)',
                              color: 'var(--text-2)',
                              fontSize: 12,
                            }}
                          >
                            <Cloud style={{ width: 13, height: 13 }} />
                            Cloud / API
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Pairwise Similarity % Badges */}
      {pairwise.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--text-2)' }}>
            <GitCompare style={{ width: 14, height: 14, color: 'var(--accent-a)' }} />
            Pairwise Performance Similarity
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {pairwise.map((pair) => (
              <div
                key={`${pair.aId}-${pair.bId}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '7px 11px',
                  borderRadius: 11,
                  border: '1px solid var(--line)',
                  background: 'var(--panel-raised)',
                  fontSize: 12.5,
                }}
              >
                <span style={{ color: 'var(--text)', fontWeight: 550 }}>
                  {pair.aName} <span style={{ color: 'var(--text-3)' }}>↔</span> {pair.bName}
                </span>
                <span
                  style={{
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: pair.percent >= 85 ? 'var(--good-bg)' : 'var(--accent-soft)',
                    color: pair.percent >= 85 ? 'var(--good)' : 'var(--accent-a)',
                    fontWeight: 650,
                    fontSize: 12,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {pair.percent}% similar
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Models with Similar Performance */}
      {similar.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 620, color: 'var(--text)' }}>
              <Sparkles style={{ width: 15, height: 15, color: 'var(--accent-a)' }} />
              Models with Similar Performance
            </div>
            <span className="muted" style={{ fontSize: 12 }}>
              Top {similar.length} alternatives
            </span>
          </div>

          <div style={{ display: 'grid', gap: 9 }}>
            {similar.map((item, idx) => {
              const src = SOURCE_META[item.source];
              const fit = ramFitStyle(item.ramFit);
              const inComparison = selectedIds.includes(item.id);
              const alreadyInstalled = isInstalledRef(item.pullRef, item.id, item.name, installed);

              return (
                <article
                  key={item.id}
                  className="hub-card"
                  style={
                    {
                      '--i': Math.min(idx, 6),
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    } as React.CSSProperties
                  }
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <BrandLogo id={item.provider || item.source} name={item.name} size={22} />
                        <b style={{ fontSize: 13.5, color: 'var(--text)' }}>{item.name}</b>
                        <span
                          className="pill"
                          style={{
                            padding: '1px 7px',
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 600,
                            color: src.color,
                            background: src.bg,
                          }}
                        >
                          {src.label}
                        </span>
                        <span
                          style={{
                            padding: '1px 8px',
                            borderRadius: 999,
                            fontSize: 11.5,
                            fontWeight: 650,
                            background: 'var(--accent-soft)',
                            color: 'var(--accent-a)',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {item.similarityPct}% match
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4, fontSize: 12, color: 'var(--text-3)' }}>
                        <span>{item.provider}</span>
                        {item.paramsLabel !== '—' && <span>· {item.paramsLabel}</span>}
                        {item.contextLabel !== '—' && <span>· {item.contextLabel} ctx</span>}
                        <span style={{ color: fit.color, fontWeight: 550 }}>
                          · {fit.label}
                          {item.ramGb > 0 && item.ramFit !== 'cloud' ? ` (${item.ramGb} GB)` : ''}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 'none' }}>
                      <button
                        type="button"
                        className="btn"
                        disabled={inComparison}
                        onClick={() => addModel(item.id)}
                        style={{ minHeight: 29, padding: '0 10px', fontSize: 12 }}
                      >
                        {inComparison ? <Check /> : <Plus />}
                        {inComparison ? 'Comparing' : 'Compare'}
                      </button>

                      {alreadyInstalled ? (
                        <span
                          className="btn"
                          style={{
                            minHeight: 29,
                            padding: '0 9px',
                            fontSize: 12,
                            background: 'var(--good-bg)',
                            color: 'var(--good)',
                            cursor: 'default',
                          }}
                        >
                          <Check /> Installed
                        </span>
                      ) : item.pullable && item.pullRef ? (
                        <button
                          type="button"
                          className="btn primary"
                          disabled={pullingRef === item.pullRef}
                          onClick={() => void handlePull(item.pullRef)}
                          style={{ minHeight: 29, padding: '0 10px', fontSize: 12 }}
                        >
                          {pullingRef === item.pullRef ? <LoaderCircle className="animate-spin" /> : <Download />}
                          Pull
                        </button>
                      ) : (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '4px 8px',
                            borderRadius: 8,
                            background: 'var(--raised)',
                            color: 'var(--text-2)',
                            fontSize: 11.5,
                          }}
                        >
                          <Cloud style={{ width: 12, height: 12 }} />
                          API
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Matched Strengths & Tradeoffs */}
                  {(item.matchedStrengths.length > 0 || item.tradeoffs.length > 0) && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 11.5 }}>
                      {item.matchedStrengths.map((strength) => (
                        <span
                          key={strength}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '2px 8px',
                            borderRadius: 6,
                            background: 'var(--good-bg)',
                            color: 'var(--good)',
                            fontWeight: 550,
                          }}
                        >
                          <Zap style={{ width: 11, height: 11 }} />
                          {strength}
                        </span>
                      ))}
                      {item.tradeoffs.map((tradeoff) => (
                        <span
                          key={tradeoff}
                          style={{
                            padding: '2px 8px',
                            borderRadius: 6,
                            background: 'var(--well)',
                            border: '1px solid var(--line)',
                            color: 'var(--text-2)',
                          }}
                        >
                          {tradeoff}
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
