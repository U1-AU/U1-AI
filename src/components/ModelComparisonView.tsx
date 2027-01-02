import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { asRecord, errorText, listOf } from './catalog/discover';
import { Note } from './catalog/parts';
import { ComparePicker, CompareTable, Pairs, Similar, Winners } from './catalog/compare/CompareParts';
import {
  deriveWinners,
  pickDiverseDefaults,
  readCompared,
  readOption,
  readPairwise,
  readSimilar,
  type CatalogOption,
  type ComparedModel,
  type PairwiseEntry,
  type SimilarModelEntry,
  type WinnerBadge,
} from './catalog/compare/normalize';

export interface ModelComparisonViewProps {
  initialIds?: string[];
  memoryBytes: number;
  installed: string[];
  onPull: (model: string) => Promise<void>;
}

/** Up to four models side by side: who leads where, how alike they are, and others that perform alike. */
export function ModelComparisonView({ initialIds, memoryBytes, installed, onPull }: ModelComparisonViewProps) {
  const ramGb = memoryBytes > 0 ? Math.max(1, Math.round(memoryBytes / 1024 ** 3)) : 0;
  const [catalog, setCatalog] = useState<CatalogOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => (initialIds ?? []).filter(Boolean).slice(0, 4));
  const [compared, setCompared] = useState<ComparedModel[]>([]);
  const [winners, setWinners] = useState<WinnerBadge[]>([]);
  const [pairwise, setPairwise] = useState<PairwiseEntry[]>([]);
  const [similar, setSimilar] = useState<SimilarModelEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pullingRef, setPullingRef] = useState<string | null>(null);
  const latestReq = useRef(0);
  const expandedSingleRef = useRef<string | null>(null);

  // New ids from the catalogue's Compare or Find similar replace the current ones.
  const initialKey = (initialIds ?? []).join('|');
  useEffect(() => {
    if (initialIds && initialIds.length > 0) {
      expandedSingleRef.current = null;
      setSelectedIds(initialIds.filter(Boolean).slice(0, 4));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKey]);

  // The catalogue fills the Add menu, and gives three to start with when none were picked.
  useEffect(() => {
    let alive = true;
    fetch('/api/models/discover?window=7d&sort=score')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((payload) => {
        if (!alive) return;
        const options = listOf(asRecord(payload), 'models', 'items').map(readOption).filter((option) => Boolean(option.id));
        setCatalog(options);
        setSelectedIds((prev) => (prev.length > 0 ? prev : pickDiverseDefaults(options)));
      })
      .catch(() => {
        // The menu is optional when ids were given.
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
          body: JSON.stringify({ modelIds: ids, ...(ramGb>0?{ramGb}:{}) }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(text || `The comparison did not answer (${res.status})`);
        }
        const data = asRecord(await res.json());
        if (reqId !== latestReq.current) return;
        const models = listOf(data, 'models', 'compared', 'items').map((item) => readCompared(item, ramGb));
        const alike = readSimilar(data.similarRecommendations ?? data.similar ?? data.similarModels ?? data.recommendations, ramGb);

        // Arriving from Find similar with one model, the two closest join it.
        if (ids.length === 1 && alike.length > 0 && expandedSingleRef.current !== ids[0]) {
          expandedSingleRef.current = ids[0];
          const extra = alike.map((entry) => entry.id).filter((id) => id !== ids[0]).slice(0, 2);
          if (extra.length > 0) {
            setSelectedIds([ids[0], ...extra]);
            return;
          }
        }

        setCompared(models);
        setWinners(deriveWinners(models, data.winners));
        setPairwise(readPairwise(models, data.pairwise ?? data.pairwiseSimilarity));
        setSimilar(alike);
      } catch (caught) {
        if (reqId !== latestReq.current) return;
        const message = errorText(caught);
        setError(/fetch failed|network|timeout/i.test(message) ? 'The comparison could not be loaded.' : message);
      } finally {
        if (reqId === latestReq.current) setLoading(false);
      }
    },
    [ramGb],
  );

  useEffect(() => {
    void runComparison(selectedIds);
  }, [selectedIds, runComparison]);

  const options = useMemo(() => catalog.filter((option) => !selectedIds.includes(option.id)), [catalog, selectedIds]);
  const addModel = (id: string) => {
    if (!id || selectedIds.includes(id)) return;
    setSelectedIds((prev) => (prev.length >= 4 ? [...prev.slice(0, 3), id] : [...prev, id]));
  };
  const removeModel = (id: string) => setSelectedIds((prev) => prev.filter((item) => item !== id));
  const pull = async (ref: string) => {
    if (!ref || pullingRef) return;
    setPullingRef(ref);
    try {
      await onPull(ref);
    } finally {
      setPullingRef(null);
    }
  };

  const [nameById, providerById] = useMemo(() => {
    const names = new Map<string, string>();
    const makers = new Map<string, string>();
    for (const item of [...catalog, ...compared]) {
      names.set(item.id, item.name);
      if (item.provider) makers.set(item.id, item.provider);
    }
    return [names, makers];
  }, [catalog, compared]);

  return (
    <div className="cat-compare">
      <ComparePicker
        selectedIds={selectedIds}
        nameById={nameById}
        providerById={providerById}
        options={options}
        ramGb={ramGb}
        loading={loading}
        onAdd={addModel}
        onRemove={removeModel}
        onRefresh={() => void runComparison(selectedIds)}
      />
      {error && (
        <Note alert>
          {error}{' '}
          <button type="button" className="link" onClick={() => void runComparison(selectedIds)}>
            Try again
          </button>
        </Note>
      )}
      {loading && compared.length === 0 && (
        <p className="cat-loading" role="status">
          <LoaderCircle className="cat-spin" aria-hidden="true" /> Comparing their scores and sizes…
        </p>
      )}
      {winners.length > 0 && <Winners winners={winners} />}
      {compared.length > 0 && <CompareTable compared={compared} installed={installed} pullingRef={pullingRef} onPull={(ref) => void pull(ref)} />}
      {pairwise.length > 0 && <Pairs pairs={pairwise} />}
      {similar.length > 0 && <Similar similar={similar} selectedIds={selectedIds} installed={installed} pullingRef={pullingRef} onAdd={addModel} onPull={(ref) => void pull(ref)} />}
    </div>
  );
}
