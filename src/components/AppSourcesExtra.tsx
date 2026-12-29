import { useCallback, useEffect, useState } from 'react';
import { Download, ExternalLink, FolderOpen, GitBranch, Heart, LoaderCircle, RefreshCw, Search } from 'lucide-react';
import { sourcesApi, type CompanionAppInfo, type HfDatasetEntry } from '../lib/sources';
import { BrandLogo } from './BrandLogo';

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

export function GitCloneBar({
  onOpenFolder,
  onToast,
}: {
  onOpenFolder?: (dirPath: string) => Promise<void>;
  onToast?: Toast;
}) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [cloned, setCloned] = useState<{ path: string; repo: string; alreadyExists: boolean } | null>(null);

  const handleClone = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    try {
      const result = await sourcesApi.cloneGithubRepo(url.trim());
      setCloned(result);
      onToast?.(
        result.alreadyExists ? `${result.repo} is already in U1 Projects` : `Downloaded ${result.repo} to U1 Projects`,
        'success',
      );
      setUrl('');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ marginBottom: 14 }}>
      <form className="ext-bar" onSubmit={(e) => void handleClone(e)}>
        <input
          spellCheck={false}
          aria-label="GitHub repository to download"
          placeholder="Download public repo: owner/repo or https://github.com/owner/repo"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button className="btn primary" disabled={busy || !url.trim()}>
          {busy ? <LoaderCircle className="animate-spin" /> : <GitBranch />}
          Download
        </button>
      </form>
      {cloned && (
        <p className="muted" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span>
            {cloned.alreadyExists ? 'Already saved at' : 'Saved to'} <code>{cloned.path.replace(/^\/Users\/[^/]+/, '~')}</code>
          </span>
          {onOpenFolder && (
            <button type="button" className="btn" onClick={() => void onOpenFolder(cloned.path)}>
              <FolderOpen /> Open in Code
            </button>
          )}
        </p>
      )}
    </div>
  );
}

const DATASET_SORTS = [
  ['downloads', 'Most downloaded'],
  ['trendingScore', 'Trending'],
  ['likes', 'Most liked'],
] as const;

export function HfDatasetsView({ onAsk }: { onAsk: (text: string) => void }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<(typeof DATASET_SORTS)[number][0]>('downloads');
  const [items, setItems] = useState<HfDatasetEntry[]>();
  const [error, setError] = useState('');

  const load = useCallback(async (q: string, s: typeof sort) => {
    setItems(undefined);
    setError('');
    try {
      const res = await sourcesApi.hfDatasets(q, s);
      setItems(res.datasets);
      setError(res.error ?? '');
    } catch (err) {
      setItems([]);
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(query.trim(), sort), query ? 350 : 0);
    return () => clearTimeout(timer);
  }, [query, sort, load]);

  return (
    <>
      <p className="muted">Public training, evaluation and reference datasets on Hugging Face.</p>
      <label className="hub-search">
        <Search />
        <input
          aria-label="Search datasets"
          spellCheck={false}
          placeholder="Search Hugging Face datasets"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {!items && <LoaderCircle className="animate-spin" />}
      </label>
      <div className="chips" role="group" aria-label="Sort">
        {DATASET_SORTS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={sort === id} onClick={() => setSort(id)}>
            {label}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="muted">{error}</p>}
      <div className="hub-grid" aria-busy={!items}>
        {items
          ? items.map((item, index) => (
              <article key={item.id} className="hub-card found" style={{ '--i': Math.min(index, 12) } as React.CSSProperties}>
                <b>{item.id.split('/').slice(1).join('/') || item.id}</b>
                <small>{item.author}</small>
                {item.description && <p>{item.description}</p>}
                <p>
                  <span><Download /> {compact.format(item.downloads)}</span>
                  <span><Heart /> {compact.format(item.likes)}</span>
                  <button
                    type="button"
                    className="link"
                    onClick={() => onAsk(`Summarize the Hugging Face dataset ${item.id} and how to use it safely: ${item.url}`)}
                  >
                    Ask about it
                  </button>
                  <a href={item.url} target="_blank" rel="noreferrer" aria-label={`Open ${item.id} on Hugging Face`}>
                    <ExternalLink />
                  </a>
                </p>
              </article>
            ))
          : Array.from({ length: 6 }, (_, index) => <div key={index} className="hub-card skeleton" />)}
      </div>
      {items?.length === 0 && !error && <p className="muted">Nothing found. Try a shorter word.</p>}
    </>
  );
}

export function MacCompanionAppsView({ onToast }: { onToast?: Toast }) {
  const [apps, setApps] = useState<CompanionAppInfo[]>();
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setApps(await sourcesApi.companionApps());
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const openApp = async (app: CompanionAppInfo) => {
    try {
      await sourcesApi.openCompanionApp(app.id);
      onToast?.(`Opened ${app.name}`, 'success');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  return (
    <>
      <div className="ext-bar">
        <p className="muted" style={{ margin: 0, flex: 1 }}>
          Scans <code>/Applications</code> and <code>~/Applications</code> for local AI and creative tools.
        </p>
        <button type="button" className="btn" disabled={loading} onClick={() => void load()}>
          {loading ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}
          Refresh
        </button>
      </div>
      <div className="hub-grid" aria-busy={!apps}>
        {apps
          ? apps.map((app, index) => (
              <article key={app.id} className="hub-card found" style={{ '--i': Math.min(index, 12) } as React.CSSProperties}>
                <b style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <BrandLogo id={app.id} name={app.name} size={20} />
                  <span>{app.name}</span>
                  <span className="tag" data-kind={app.installed ? 'can' : undefined}>
                    {app.installed ? 'Installed' : 'Not installed'}
                  </span>
                </b>
                <small>{app.category} · {app.intelNote}</small>
                <p>{app.description}</p>
                <p>
                  {app.installed ? (
                    <button type="button" className="btn primary" onClick={() => void openApp(app)}>
                      Open
                    </button>
                  ) : (
                    <>
                      <a className="btn" href={app.downloadUrl} target="_blank" rel="noreferrer">
                        Get it <ExternalLink />
                      </a>
                      {app.brewCmd && (
                        <button
                          type="button"
                          className="link"
                          onClick={() => {
                            void navigator.clipboard?.writeText(app.brewCmd!);
                            onToast?.(`Copied: ${app.brewCmd}`, 'success');
                          }}
                        >
                          Copy brew command
                        </button>
                      )}
                    </>
                  )}
                </p>
              </article>
            ))
          : Array.from({ length: 6 }, (_, index) => <div key={index} className="hub-card skeleton" />)}
      </div>
    </>
  );
}
