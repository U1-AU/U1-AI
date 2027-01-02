import { OFFER_FILTERS,modelOffer,matchesOfferFilter,type OfferFilter } from '../../shared/modelOffers';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Flame, MemoryStick } from 'lucide-react';
import type { DownloadJob } from '../../shared/types';
import { asRecord, asString, errorText, fitOf, isInstalled, listOf, parseDirectPullRef } from './catalog/discover';
import { Grid, Note, Pills, Placeholders, SearchField } from './catalog/parts';
import { PullCard } from './catalog/pull/PullCard';
import { CompareTray } from './catalog/pull/CompareTray';
import { readCatalogModel, ROLES, SORTS, SOURCES, WINDOWS, type CatalogModel, type DiscoverRole, type DiscoverSort, type DiscoverSource, type TrendingWindow } from './catalog/pull/model';

export type { DiscoverRole, DiscoverSort, DiscoverSource, TrendingWindow } from './catalog/pull/model';

export interface UnifiedPullModelsProps {
  memoryBytes: number;
  downloads: DownloadJob[];
  installed: string[];
  onPull: (model: string) => Promise<void>;
  onCompareIds: (ids: string[]) => void;
}

/** Models from Ollama, Hugging Face, xAI and open catalogues in one calm grid, to find, compare and get. */
export function UnifiedPullModels({ memoryBytes, downloads, installed, onPull, onCompareIds }: UnifiedPullModelsProps) {
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<DiscoverSource>('all');
  const [offerFilter,setOfferFilter]=useState<OfferFilter>('all');
  const [role, setRole] = useState<DiscoverRole>('all');
  const [windowRange, setWindowRange] = useState<TrendingWindow>('7d');
  const [sort, setSort] = useState<DiscoverSort>('trending');
  const [models, setModels] = useState<CatalogModel[] | undefined>(undefined);
  const [error, setError] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pullingDirect, setPullingDirect] = useState(false);
  const [findingSimilarId, setFindingSimilarId] = useState<string | null>(null);
  const latestReq = useRef(0);

  const directRef = useMemo(() => parseDirectPullRef(query), [query]);
  const ramGb = memoryBytes > 0 ? Math.max(1, Math.round(memoryBytes / 1024 ** 3)) : 0;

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
        throw new Error(text || `The catalogue did not answer (${res.status})`);
      }
      const data = asRecord(await res.json());
      if (reqId !== latestReq.current) return;
      setModels(listOf(data, 'models', 'items', 'results').map(readCatalogModel));
      if (typeof data.error === 'string' && data.error) setError(data.error);
    } catch (caught) {
      if (reqId !== latestReq.current) return;
      setModels([]);
      const message = errorText(caught);
      setError(/fetch failed|network|timeout/i.test(message) ? 'The model catalogue could not be reached. Check your connection and try again.' : message);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(query.trim(), source, role, windowRange, sort), query.trim() ? 300 : 0);
    return () => clearTimeout(timer);
  }, [query, source, role, windowRange, sort, load]);

  const toggleCompare = useCallback((id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 4) return [...prev.slice(1), id];
      return [...prev, id];
    });
  }, []);

  const pullDirect = async () => {
    if (!directRef || pullingDirect) return;
    setPullingDirect(true);
    try {
      await onPull(directRef);
      setQuery('');
    } finally {
      setPullingDirect(false);
    }
  };

  const findSimilar = useCallback(
    async (model: CatalogModel) => {
      if (model.similarIds.length > 0) {
        onCompareIds([model.id, ...model.similarIds.filter((id) => id !== model.id).slice(0, 3)]);
        return;
      }
      setFindingSimilarId(model.id);
      try {
        const res = await fetch('/api/models/compare-specs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ modelIds: [model.id], ...(ramGb>0?{ramGb}:{}) }),
        });
        if (res.ok) {
          const data = asRecord(await res.json());
          const topIds = listOf(data, 'similarRecommendations', 'similar', 'similarModels')
            .map((entry) => {
              const rec = asRecord(entry);
              return asString(asRecord(rec.model).id, asString(rec.id, asString(rec.modelId)));
            })
            .filter((id) => id && id !== model.id)
            .slice(0, 3);
          if (topIds.length > 0) {
            onCompareIds([model.id, ...topIds]);
            return;
          }
        }
      } catch {
        // Compare it on its own below.
      } finally {
        setFindingSimilarId(null);
      }
      onCompareIds([model.id]);
    },
    [onCompareIds, ramGb],
  );

  const picked = useMemo(() => {
    const byId = new Map((models ?? []).map((model) => [model.id, model]));
    return selectedIds.map((id) => ({ id, name: byId.get(id)?.name ?? id, provider: byId.get(id)?.provider }));
  }, [models, selectedIds]);

  const shown=models?.filter(model=>matchesOfferFilter(modelOffer({name:model.pullRef||model.id,catalogEntry:true,downloadable:model.pullable,onlineListing:model.onlineListing,usageCost:model.usageCost,licence:model.license,licenceOrigin:'catalog'}),offerFilter));
  const jobFor = (model: CatalogModel) =>
    model.pullRef ? downloads.find((job) => job.state === 'downloading' && (job.model.toLowerCase() === model.pullRef.toLowerCase() || job.model.toLowerCase() === model.id.toLowerCase())) : undefined;

  return (
    <div className="cat-pull-models">
      <div className="cat-filters">
        <SearchField label="Search all models" placeholder="Search every model, or paste a name like qwen3:8b or an hf.co link" value={query} onChange={setQuery} busy={!models} onSubmit={() => void pullDirect()}>
          {directRef && (
            <button type="submit" className="btn primary" disabled={pullingDirect} title={`Get ${directRef} as it is`}>
              <Download />
              {pullingDirect ? 'Getting it…' : `Get ${directRef.length > 22 ? `${directRef.slice(0, 22)}…` : directRef}`}
            </button>
          )}
        </SearchField>
        <div className="cat-filter-row">
          <Pills label="Model source" items={SOURCES} value={source} onChange={setSource} />
          <Pills label="Model type" items={ROLES} value={role} onChange={setRole} />
          <Pills label="Cost and licence filter" items={OFFER_FILTERS} value={offerFilter} onChange={setOfferFilter} />
        </div>
        <div className="cat-filter-row" data-quiet>
          <span className="cat-filter-label">
            <Flame aria-hidden="true" /> Trending
          </span>
          <Pills label="Trending window" items={WINDOWS} value={windowRange} onChange={setWindowRange} size="s" />
          <span className="cat-filter-end">
            <span className="cat-ram" title="Memory on this computer">
              <MemoryStick aria-hidden="true" /> <span className="num">{ramGb>0?ramGb+' GB':'Unknown'}</span> memory
            </span>
            <select className="cat-select" aria-label="Sort models" value={sort} onChange={(event) => setSort(event.target.value as DiscoverSort)}>
              {SORTS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </span>
        </div>
      </div>

      {error && (
        <Note alert>
          {error}{' '}
          <button type="button" className="link" onClick={() => void load(query.trim(), source, role, windowRange, sort)}>
            Try again
          </button>
        </Note>
      )}

      <Grid busy={!models} label="Models to get">
        {shown
          ? shown.map((model, index) => (
              <PullCard
                key={model.id}
                model={model}
                index={index}
                fit={fitOf(model, memoryBytes)}
                trend={model.trending[windowRange]}
                selected={selectedIds.includes(model.id)}
                installed={isInstalled(installed, model.pullRef, model.id, model.name)}
                job={jobFor(model)}
                finding={findingSimilarId === model.id}
                onPull={() => void onPull(model.pullRef)}
                onCompare={() => toggleCompare(model.id)}
                onSimilar={() => void findSimilar(model)}
              />
            ))
          : <Placeholders count={6} tall />}
      </Grid>

      {shown?.length === 0 && !error && (
        <Note>
          No models match. Try All models, All sources, a longer trending window, or paste a name such as <code>hf.co/org/repo</code> or <code>model:tag</code> to get it as it is.
        </Note>
      )}

      <CompareTray picked={picked} onRemove={toggleCompare} onClear={() => setSelectedIds([])} onCompare={() => onCompareIds(selectedIds)} />
    </div>
  );
}
