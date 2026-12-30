import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Cloud,
  Cpu,
  Download,
  ExternalLink,
  Flame,
  GitCompare,
  Heart,
  LoaderCircle,
  Scale,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { DownloadJob } from '../../shared/types';
import { fitsMemory } from '../../shared/models';
import { BrandIcon } from './BrandIcon';
import { BrandLogo } from './BrandLogo';

export type DiscoverSource = 'all' | 'ollama' | 'huggingface' | 'x' | 'open';
export type DiscoverRole = 'all' | 'chatbot' | 'coding' | 'reasoning' | 'vision';
export type TrendingWindow = '1d' | '7d' | '30d';
export type DiscoverSort = 'trending' | 'score' | 'downloads' | 'likes';

const ROLES: Array<{ id: DiscoverRole; label: string }> = [
  { id: 'all', label: 'All types' },
  { id: 'chatbot', label: 'Chatbot' },
  { id: 'coding', label: 'Coding' },
  { id: 'reasoning', label: 'Reasoning' },
  { id: 'vision', label: 'Vision' },
];

export interface UnifiedPullModelsProps {
  memoryBytes: number;
  downloads: DownloadJob[];
  installed: string[];
  onPull: (model: string) => Promise<void>;
  onCompareIds: (ids: string[]) => void;
}

interface NormalizedModel {
  id: string;
  name: string;
  provider: string;
  source: Exclude<DiscoverSource, 'all'>;
  description: string;
  paramsLabel: string;
  paramsB: number;
  contextTokens: number;
  contextLabel: string;
  ramGb: number;
  sizeBytes: number;
  license: string;
  pullRef: string;
  pullable: boolean;
  url: string;
  downloads: number;
  likes: number;
  trending: { '1d': number; '7d': number; '30d': number };
  scores: {
    overall: number;
    coding: number;
    reasoning: number;
    speed: number;
    vision: number;
  };
  tags: string[];
  similarIds: string[];
}

const SOURCES: Array<{ id: DiscoverSource; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'ollama', label: 'Ollama' },
  { id: 'huggingface', label: 'Hugging Face' },
  { id: 'x', label: 'X / xAI' },
  { id: 'open', label: 'Open' },
];

const WINDOWS: Array<{ id: TrendingWindow; label: string }> = [
  { id: '1d', label: '1 Day' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
];

const SORTS: Array<{ id: DiscoverSort; label: string }> = [
  { id: 'trending', label: 'Trending' },
  { id: 'score', label: 'Top Score' },
  { id: 'downloads', label: 'Downloads' },
  { id: 'likes', label: 'Likes' },
];

const SOURCE_META: Record<Exclude<DiscoverSource, 'all'>, { label: string; color: string; bg: string }> = {
  ollama: {
    label: 'Ollama',
    color: 'var(--accent-a)',
    bg: 'var(--accent-soft)',
  },
  huggingface: {
    label: 'Hugging Face',
    color: 'var(--warn)',
    bg: 'color-mix(in srgb, var(--warn) 14%, transparent)',
  },
  x: {
    label: 'X / xAI',
    color: 'var(--text)',
    bg: 'var(--raised)',
  },
  open: {
    label: 'Open',
    color: 'var(--good)',
    bg: 'var(--good-bg)',
  },
};

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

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

function normalizeSource(raw: string): Exclude<DiscoverSource, 'all'> {
  const lower = raw.toLowerCase().trim();
  if (lower.includes('ollama')) return 'ollama';
  if (lower.includes('hugging') || lower === 'hf') return 'huggingface';
  if (lower === 'x' || lower.includes('xai') || lower.includes('grok')) return 'x';
  return 'open';
}

function formatParams(paramsB: number, rawLabel?: string): string {
  if (rawLabel && rawLabel.trim()) return rawLabel.trim();
  if (!paramsB || paramsB <= 0) return '—';
  if (paramsB < 1) return `${Math.round(paramsB * 1000)}M`;
  return Number.isInteger(paramsB) ? `${paramsB}B` : `${paramsB.toFixed(1)}B`;
}

function formatContext(tokens: number, contextK = 0, rawLabel?: string): string {
  if (rawLabel && typeof rawLabel === 'string' && /[kKmM]$/.test(rawLabel.trim())) return rawLabel.trim().toUpperCase();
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
  if (tokens >= 1000) {
    return `${Math.round(tokens / 1024)}K`;
  }
  return `${tokens}`;
}

function clampScore(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value <= 1) return Math.round(value * 100);
  return Math.max(0, Math.min(100, Math.round(value)));
}

function normalizeModel(raw: unknown): NormalizedModel {
  const item = asRecord(raw);
  const scoresObj = asRecord(item.scores ?? item.benchmarks ?? item.performance);
  const trendingObj = asRecord(item.trending ?? item.trendingScores ?? item.trendingWindows);

  const id = asString(item.id, asString(item.slug, asString(item.name)));
  const name = asString(item.name, id);
  const source = normalizeSource(asString(item.source, asString(item.origin, 'open')));
  const provider = asString(item.provider, asString(item.author, asString(item.org, SOURCE_META[source].label)));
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

  const baseTrend = asNumber(
    typeof item.trending === 'number' ? item.trending : item.trendingScore ?? item.trendScore,
    0,
  );
  const trending = {
    '1d': Math.round(asNumber(trendingObj.d1 ?? trendingObj['1d'] ?? item.trending1d ?? item.trend1d, baseTrend)),
    '7d': Math.round(asNumber(trendingObj.d7 ?? trendingObj['7d'] ?? item.trending7d ?? item.trend7d, baseTrend)),
    '30d': Math.round(asNumber(trendingObj.d30 ?? trendingObj['30d'] ?? item.trending30d ?? item.trend30d, baseTrend)),
  };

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

  const rawTags = Array.isArray(item.tags) ? item.tags : Array.isArray(item.capabilities) ? item.capabilities : [];
  const tags = rawTags.filter((tag): tag is string => typeof tag === 'string').slice(0, 4);

  const rawSimilar = Array.isArray(item.similarIds) ? item.similarIds : Array.isArray(item.similar) ? item.similar : [];
  const similarIds = rawSimilar
    .map((entry) => (typeof entry === 'string' ? entry : asString(asRecord(entry).id)))
    .filter(Boolean);

  return {
    id,
    name,
    provider,
    source,
    description: asString(item.description ?? item.summary),
    paramsLabel,
    paramsB,
    contextTokens,
    contextLabel,
    ramGb,
    sizeBytes,
    license: asString(item.license ?? item.licence),
    pullRef,
    pullable,
    url: asString(item.url ?? item.homepage),
    downloads: asNumber(item.downloads, 0),
    likes: asNumber(item.likes, 0),
    trending,
    scores: { overall, coding, reasoning, speed, vision },
    tags,
    similarIds,
  };
}

type RamFitKind = 'fits' | 'tight' | 'too_large' | 'cloud';

function getRamFit(model: NormalizedModel, memoryBytes: number): { kind: RamFitKind; label: string; color: string; bg: string } {
  if (!model.pullable && model.source === 'x') {
    return {
      kind: 'cloud',
      label: 'Cloud API',
      color: 'var(--text-2)',
      bg: 'var(--raised)',
    };
  }
  if (!model.pullable && model.ramGb <= 0 && model.sizeBytes <= 0) {
    return {
      kind: 'cloud',
      label: 'Cloud',
      color: 'var(--text-2)',
      bg: 'var(--raised)',
    };
  }
  const totalRamGb = Math.max(1, memoryBytes / 1024 ** 3);
  if (model.sizeBytes > 0) {
    if (fitsMemory(model.sizeBytes, memoryBytes)) {
      return { kind: 'fits', label: `Fits (${Math.max(1, Math.round(model.ramGb || model.sizeBytes / 1024 ** 3))} GB)`, color: 'var(--good)', bg: 'var(--good-bg)' };
    }
    if (model.sizeBytes < memoryBytes * 0.92) {
      return { kind: 'tight', label: `Tight (${Math.round(model.ramGb || model.sizeBytes / 1024 ** 3)} GB)`, color: 'var(--warn)', bg: 'color-mix(in srgb, var(--warn) 15%, transparent)' };
    }
    return { kind: 'too_large', label: `Too large (${Math.round(model.ramGb || model.sizeBytes / 1024 ** 3)} GB)`, color: 'var(--bad)', bg: 'var(--bad-bg)' };
  }
  if (model.ramGb <= 0) {
    return { kind: 'fits', label: 'Fits', color: 'var(--good)', bg: 'var(--good-bg)' };
  }
  if (model.ramGb <= totalRamGb * 0.72) {
    return { kind: 'fits', label: `Fits · ${model.ramGb} GB`, color: 'var(--good)', bg: 'var(--good-bg)' };
  }
  if (model.ramGb <= totalRamGb * 0.95) {
    return { kind: 'tight', label: `Tight · ${model.ramGb} GB`, color: 'var(--warn)', bg: 'color-mix(in srgb, var(--warn) 15%, transparent)' };
  }
  return { kind: 'too_large', label: `Too large · ${model.ramGb} GB`, color: 'var(--bad)', bg: 'var(--bad-bg)' };
}

function parseDirectPullRef(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const hfMatch = trimmed.match(/^(?:https?:\/\/)?(?:hf\.co|huggingface\.co)\/([^/\s]+\/[^/\s?#]+(?::[^/\s?#]+)?)/i);
  if (hfMatch) return `hf.co/${hfMatch[1]}`;
  if (/^[a-z0-9][a-z0-9._/-]*:[a-z0-9][a-z0-9._-]*$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function isModelInstalled(model: NormalizedModel, installed: string[]): boolean {
  const candidates = [model.pullRef, model.id, model.name].filter(Boolean).map((s) => s.toLowerCase());
  return installed.some((entry) => {
    const lower = entry.toLowerCase();
    return candidates.some((candidate) => lower === candidate || lower.startsWith(`${candidate}:`) || candidate.startsWith(`${lower}:`));
  });
}

function Ring({ percent }: { percent: number }) {
  return (
    <span
      className="ring"
      role="progressbar"
      aria-valuenow={Math.round(percent)}
      aria-valuemin={0}
      aria-valuemax={100}
      style={{ '--p': percent } as React.CSSProperties}
    >
      {Math.round(percent)}%
    </span>
  );
}

function MiniBar({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '64px 1fr 26px', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
      <span style={{ color: 'var(--text-3)' }}>{label}</span>
      <div
        style={{
          height: 5,
          borderRadius: 999,
          background: 'var(--hover)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${Math.max(0, Math.min(100, value))}%`,
            height: '100%',
            borderRadius: 999,
            background: color,
            transition: 'width 0.3s var(--ease)',
          }}
        />
      </div>
      <span style={{ color: 'var(--text-2)', textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 550 }}>
        {value > 0 ? value : '—'}
      </span>
    </div>
  );
}

/** Unified model discovery and pulling across Ollama, Hugging Face, X/xAI, and Open models. */
export function UnifiedPullModels({
  memoryBytes,
  downloads,
  installed,
  onPull,
  onCompareIds,
}: UnifiedPullModelsProps) {
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<DiscoverSource>('all');
  const [role, setRole] = useState<DiscoverRole>('all');
  const [windowRange, setWindowRange] = useState<TrendingWindow>('7d');
  const [sort, setSort] = useState<DiscoverSort>('trending');
  const [models, setModels] = useState<NormalizedModel[] | undefined>(undefined);
  const [error, setError] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pullingDirect, setPullingDirect] = useState(false);
  const [findingSimilarId, setFindingSimilarId] = useState<string | null>(null);
  const latestReq = useRef(0);

  const directRef = useMemo(() => parseDirectPullRef(query), [query]);
  const ramGb = Math.max(1, Math.round(memoryBytes / 1024 ** 3));

  const load = useCallback(async (q: string, src: DiscoverSource, rl: DiscoverRole, win: TrendingWindow, by: DiscoverSort) => {
    const reqId = ++latestReq.current;
    setModels(undefined);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (q) qs.set('q', q);
      if (src !== 'all') qs.set('source', src);
      if (rl !== 'all') qs.set('role', rl);
      qs.set('window', win);
      qs.set('sort', by);

      const res = await fetch(`/api/models/discover?${qs.toString()}`);
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(text || `Discovery request failed (${res.status})`);
      }
      const data = asRecord(await res.json());
      if (reqId !== latestReq.current) return;

      const rawList = Array.isArray(data.models)
        ? data.models
        : Array.isArray(data.items)
          ? data.items
          : Array.isArray(data.results)
            ? data.results
            : [];
      setModels(rawList.map(normalizeModel));
      if (typeof data.error === 'string' && data.error) {
        setError(data.error);
      }
    } catch (caught) {
      if (reqId !== latestReq.current) return;
      setModels([]);
      const message = caught instanceof Error ? caught.message : String(caught);
      setError(/fetch failed|network|timeout/i.test(message) ? 'Could not reach model catalog. Check your connection and try again.' : message);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load(query.trim(), source, role, windowRange, sort);
    }, query.trim() ? 300 : 0);
    return () => clearTimeout(timer);
  }, [query, source, role, windowRange, sort, load]);

  const toggleCompare = useCallback((id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 4) return [...prev.slice(1), id];
      return [...prev, id];
    });
  }, []);

  const handleDirectPull = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!directRef || pullingDirect) return;
    setPullingDirect(true);
    try {
      await onPull(directRef);
      setQuery('');
    } finally {
      setPullingDirect(false);
    }
  };

  const handleFindSimilar = useCallback(
    async (model: NormalizedModel) => {
      if (model.similarIds.length > 0) {
        onCompareIds([model.id, ...model.similarIds.filter((id) => id !== model.id).slice(0, 3)]);
        return;
      }
      setFindingSimilarId(model.id);
      try {
        const res = await fetch('/api/models/compare-specs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ modelIds: [model.id], ramGb }),
        });
        if (res.ok) {
          const data = asRecord(await res.json());
          const rawSimilar = Array.isArray(data.similarRecommendations)
            ? data.similarRecommendations
            : Array.isArray(data.similar)
              ? data.similar
              : Array.isArray(data.similarModels)
                ? data.similarModels
                : [];
          const topIds = rawSimilar
            .map((entry) => {
              const rec = asRecord(entry);
              const nested = asRecord(rec.model);
              return asString(nested.id, asString(rec.id, asString(rec.modelId)));
            })
            .filter((id) => id && id !== model.id)
            .slice(0, 3);
          if (topIds.length > 0) {
            onCompareIds([model.id, ...topIds]);
            return;
          }
        }
      } catch {
        // Fallback below
      } finally {
        setFindingSimilarId(null);
      }
      onCompareIds([model.id]);
    },
    [onCompareIds, ramGb],
  );

  const selectedNames = useMemo(() => {
    const byId = new Map((models ?? []).map((m) => [m.id, m.name]));
    return selectedIds.map((id) => ({ id, name: byId.get(id) ?? id }));
  }, [models, selectedIds]);

  return (
    <div className="hub" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Unified Search + Direct Paste/Pull */}
      <form onSubmit={(e) => void handleDirectPull(e)} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <label className="hub-search" style={{ flex: 1 }}>
          <Search />
          <input
            aria-label="Search all models"
            spellCheck={false}
            placeholder="Search all models (Ollama, Hugging Face, X / xAI, open…)"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button
              type="button"
              className="btn quiet"
              aria-label="Clear search"
              onClick={() => setQuery('')}
              style={{ minHeight: 24, padding: '0 4px' }}
            >
              <X />
            </button>
          )}
          {!models && <LoaderCircle className="animate-spin" />}
        </label>
        {directRef && (
          <button type="submit" className="btn primary" disabled={pullingDirect} title={`Pull ${directRef} directly`}>
            <Download />
            {pullingDirect ? 'Pulling…' : `Pull ${directRef.length > 22 ? `${directRef.slice(0, 22)}…` : directRef}`}
          </button>
        )}
      </form>

      {/* Source Filter Pills */}
      <div className="chips" role="group" aria-label="Model source" style={{ margin: 0 }}>
        {SOURCES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={source === item.id}
            onClick={() => setSource(item.id)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            {(item.id === 'ollama' || item.id === 'huggingface' || item.id === 'x') && (
              <BrandLogo id={item.id} name={item.label} size={15} />
            )}
            {item.label}
          </button>
        ))}
      </div>

      {/* Role Filter Pills (Chatbot, Coding, Reasoning, Vision) */}
      <div className="chips" role="group" aria-label="Model type" style={{ margin: 0 }}>
        {ROLES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={role === item.id}
            onClick={() => setRole(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Trending Window Selector & Sort */}
      <div
        className="hub-filter"
        style={{
          marginBottom: 2,
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, color: 'var(--text-3)' }}>
            <Flame style={{ width: 14, height: 14, color: 'var(--warn)' }} />
            Trending
          </span>
          <div className="chips" role="group" aria-label="Trending window" style={{ margin: 0, gap: 5 }}>
            {WINDOWS.map((win) => (
              <button
                key={win.id}
                type="button"
                aria-pressed={windowRange === win.id}
                onClick={() => setWindowRange(win.id)}
                style={{ height: 27, padding: '0 10px', fontSize: 12 }}
              >
                {win.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto' }}>
          <span className="muted" style={{ fontSize: 12 }}>
            <Cpu style={{ width: 13, height: 13, display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
            {ramGb} GB RAM
          </span>
          <select
            aria-label="Sort models"
            value={sort}
            onChange={(event) => setSort(event.target.value as DiscoverSort)}
          >
            {SORTS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Compare Selection Tray */}
      {selectedIds.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            padding: '10px 12px',
            borderRadius: 12,
            border: '1px solid var(--accent-a)',
            background: 'var(--accent-soft)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--accent-a)' }}>
            <Scale style={{ width: 14, height: 14 }} />
            Compare ({selectedIds.length}/4):
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, flex: 1, minWidth: 0 }}>
            {selectedNames.map(({ id, name }) => (
              <span
                key={id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: 'var(--panel-raised)',
                  border: '1px solid var(--line-strong)',
                  fontSize: 12,
                  color: 'var(--text)',
                }}
              >
                {name}
                <button
                  type="button"
                  aria-label={`Remove ${name} from comparison`}
                  onClick={() => toggleCompare(id)}
                  style={{ display: 'inline-flex', color: 'var(--text-3)' }}
                >
                  <X style={{ width: 12, height: 12 }} />
                </button>
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="btn quiet" onClick={() => setSelectedIds([])}>
              Clear
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={selectedIds.length < 2}
              onClick={() => onCompareIds(selectedIds)}
            >
              Compare {selectedIds.length >= 2 ? selectedIds.length : '(pick 2+)'}
              <ArrowRight />
            </button>
          </div>
        </div>
      )}

      {/* Error State */}
      {error && (
        <p role="alert" className="muted" style={{ margin: '2px 0' }}>
          {error}{' '}
          <button type="button" className="link" onClick={() => void load(query.trim(), source, role, windowRange, sort)}>
            Try again
          </button>
        </p>
      )}

      {/* Model Cards Grid */}
      <div className="hub-grid" aria-busy={!models}>
        {models
          ? models.map((model, index) => {
              const sourceMeta = SOURCE_META[model.source];
              const fit = getRamFit(model, memoryBytes);
              const isSelected = selectedIds.includes(model.id);
              const isInstalled = isModelInstalled(model, installed);
              const activeDownload = model.pullRef
                ? downloads.find(
                    (job) =>
                      job.state === 'downloading' &&
                      (job.model.toLowerCase() === model.pullRef.toLowerCase() ||
                        job.model.toLowerCase() === model.id.toLowerCase()),
                  )
                : undefined;
              const trendValue = model.trending[windowRange];

              return (
                <article
                  key={model.id}
                  className="hub-card"
                  style={
                    {
                      '--i': Math.min(index, 12),
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                      borderColor: isSelected ? 'var(--accent-a)' : undefined,
                      boxShadow: isSelected ? '0 0 0 1px var(--accent-a)' : undefined,
                    } as React.CSSProperties
                  }
                >
                  {/* Header: Name, Provider, Source Badge, Trending */}
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0, flex: 1 }}>
                      <BrandLogo id={model.provider || model.source} name={model.name} size={26} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <b style={{ fontSize: 14, color: 'var(--text)', overflowWrap: 'anywhere' }}>{model.name}</b>
                          <span
                            className="pill"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              padding: '2px 8px',
                              borderRadius: 999,
                              fontSize: 11,
                              fontWeight: 600,
                              color: sourceMeta.color,
                              background: sourceMeta.bg,
                              border: '1px solid color-mix(in srgb, currentColor 22%, transparent)',
                            }}
                          >
                            {sourceMeta.label}
                          </span>
                          {(model.tags.some((t) => /^(chatbot|chat|qa|general|conversation)$/i.test(t)) ||
                            (model.scores.overall >= 82 && !model.tags.includes('coding-only'))) && (
                            <span
                              className="pill"
                              title="Conversational chatbot — answers everyday questions like ChatGPT"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                padding: '2px 8px',
                                borderRadius: 999,
                                fontSize: 11,
                                fontWeight: 600,
                                color: 'var(--accent-a)',
                                background: 'var(--accent-soft)',
                                border: '1px solid color-mix(in srgb, var(--accent-a) 28%, transparent)',
                              }}
                            >
                              Chatbot
                            </span>
                          )}
                        </div>
                        <small style={{ display: 'block', marginTop: 2 }}>{model.provider}</small>
                      </div>
                    </div>

                    {trendValue > 0 && (
                      <span
                        title={`Trending score (${windowRange})`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                          padding: '2px 7px',
                          borderRadius: 8,
                          background: 'var(--hover)',
                          fontSize: 11.5,
                          fontWeight: 600,
                          color: 'var(--warn)',
                          fontVariantNumeric: 'tabular-nums',
                          flex: 'none',
                        }}
                      >
                        <Flame style={{ width: 12, height: 12 }} />
                        {trendValue}
                      </span>
                    )}
                  </div>

                  {/* Description */}
                  {model.description && (
                    <p
                      style={{
                        margin: 0,
                        fontSize: 12.5,
                        lineHeight: 1.45,
                        color: 'var(--text-2)',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {model.description}
                    </p>
                  )}

                  {/* Spec Pills: Params, Context, RAM Fit */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 11.5 }}>
                    {model.paramsLabel !== '—' && (
                      <span
                        style={{
                          padding: '2px 7px',
                          borderRadius: 6,
                          background: 'var(--well)',
                          border: '1px solid var(--line)',
                          color: 'var(--text-2)',
                          fontWeight: 550,
                        }}
                      >
                        {model.paramsLabel}
                      </span>
                    )}
                    {model.contextLabel !== '—' && (
                      <span
                        style={{
                          padding: '2px 7px',
                          borderRadius: 6,
                          background: 'var(--well)',
                          border: '1px solid var(--line)',
                          color: 'var(--text-2)',
                        }}
                      >
                        {model.contextLabel} ctx
                      </span>
                    )}
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: 6,
                        color: fit.color,
                        background: fit.bg,
                        fontWeight: 550,
                      }}
                    >
                      {fit.label}
                    </span>
                    {model.downloads > 0 && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: 'var(--text-3)', marginLeft: 'auto' }} title="Downloads">
                        <Download style={{ width: 12, height: 12 }} />
                        {compact.format(model.downloads)}
                      </span>
                    )}
                    {model.likes > 0 && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: 'var(--text-3)' }} title="Likes">
                        <Heart style={{ width: 12, height: 12 }} />
                        {compact.format(model.likes)}
                      </span>
                    )}
                  </div>

                  {/* Performance Mini-Bars: Coding / Reasoning / Speed */}
                  <div
                    style={{
                      display: 'grid',
                      gap: 5,
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: 'var(--well)',
                      border: '1px solid var(--line)',
                    }}
                  >
                    <MiniBar label="Coding" value={model.scores.coding} color="var(--accent-a)" />
                    <MiniBar label="Reasoning" value={model.scores.reasoning} color="var(--live-1)" />
                    <MiniBar label="Speed" value={model.scores.speed} color="var(--good)" />
                  </div>

                  {/* Card Actions: Pull / Cloud, Compare toggle, Find Similar */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 'auto', paddingTop: 2 }}>
                    {activeDownload ? (
                      <Ring percent={activeDownload.percent} />
                    ) : isInstalled ? (
                      <span
                        className="btn"
                        style={{
                          background: 'var(--good-bg)',
                          color: 'var(--good)',
                          minHeight: 30,
                          padding: '0 10px',
                          fontSize: 12,
                          cursor: 'default',
                        }}
                      >
                        <Check /> Installed
                      </span>
                    ) : model.pullable && model.pullRef ? (
                      <button
                        type="button"
                        className="btn primary"
                        style={{ minHeight: 30, padding: '0 11px', fontSize: 12.5 }}
                        onClick={() => void onPull(model.pullRef)}
                      >
                        <Download /> Pull
                      </button>
                    ) : (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          minHeight: 30,
                          padding: '0 10px',
                          borderRadius: 8,
                          background: 'var(--raised)',
                          color: 'var(--text-2)',
                          fontSize: 12,
                          fontWeight: 550,
                        }}
                      >
                        <Cloud style={{ width: 13, height: 13 }} />
                        Cloud / API
                      </span>
                    )}

                    <button
                      type="button"
                      className="btn"
                      aria-pressed={isSelected}
                      onClick={() => toggleCompare(model.id)}
                      style={{
                        minHeight: 30,
                        padding: '0 10px',
                        fontSize: 12,
                        background: isSelected ? 'var(--accent-soft)' : undefined,
                        color: isSelected ? 'var(--accent-a)' : undefined,
                        border: isSelected ? '1px solid var(--accent-a)' : '1px solid transparent',
                      }}
                    >
                      {isSelected ? <Check /> : <GitCompare />}
                      {isSelected ? 'Selected' : 'Compare'}
                    </button>

                    <button
                      type="button"
                      className="btn quiet"
                      disabled={findingSimilarId === model.id}
                      onClick={() => void handleFindSimilar(model)}
                      style={{ minHeight: 30, padding: '0 9px', fontSize: 12 }}
                    >
                      {findingSimilarId === model.id ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
                      Find Similar
                    </button>

                    {model.url && (
                      <a
                        href={model.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${model.name} homepage`}
                        style={{ marginLeft: 'auto', color: 'var(--text-3)', display: 'inline-flex', padding: 4 }}
                      >
                        <ExternalLink style={{ width: 14, height: 14 }} />
                      </a>
                    )}
                  </div>
                </article>
              );
            })
          : Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="hub-card skeleton" style={{ minHeight: 210 }} />
            ))}
      </div>

      {/* Empty State */}
      {models?.length === 0 && !error && (
        <p className="muted" style={{ textAlign: 'center', padding: '18px 0' }}>
          No models matched your filters. Try switching source to <b>All</b>, widening the trending window, or pasting an{' '}
          <code>hf.co/org/repo</code> or <code>model:tag</code> reference to pull directly.
        </p>
      )}
    </div>
  );
}
