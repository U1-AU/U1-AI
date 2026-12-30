import { useCallback, useEffect, useState } from 'react';
import { Download, ExternalLink, Heart, LoaderCircle, RefreshCw, Search } from 'lucide-react';
import type { AppSettings } from '../../shared/types';
import {
  sourcesApi,
  type DetectedLocalServer,
  type HfMediaModelEntry,
  type OllamaLibraryEntry,
} from '../lib/sources';
import { BrandLogo } from './BrandLogo';

type SourceTab = 'ollama' | 'media' | 'servers' | 'import';
type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

const OLLAMA_CATS = [
  ['all', 'All'],
  ['coding', 'Coding'],
  ['vision', 'Vision'],
  ['thinking', 'Reasoning'],
  ['tools', 'Tools'],
  ['embedding', 'Search'],
] as const;

const MEDIA_TASKS = [
  ['text-to-image', 'Pictures'],
  ['image-to-image', 'Image edit'],
  ['text-to-video', 'Video'],
  ['text-to-speech', 'Speech'],
  ['automatic-speech-recognition', 'Transcribe'],
  ['text-to-audio', 'Music & audio'],
  ['object-detection', 'Detection'],
  ['image-to-3d', '3D'],
  ['feature-extraction', 'Search vectors'],
] as const;

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

export function ModelSourcesView({
  settings,
  onPull,
  onUseServer,
  onRefreshModels,
  onToast,
}: {
  settings: AppSettings;
  onPull: (model: string) => Promise<void>;
  onUseServer: (patch: Partial<AppSettings>) => Promise<void>;
  onRefreshModels: () => Promise<void>;
  onToast: Toast;
}) {
  const [source, setSource] = useState<SourceTab>('ollama');

  // Ollama library
  const [libQuery, setLibQuery] = useState('');
  const [libCat, setLibCat] = useState<string>('all');
  const [libItems, setLibItems] = useState<OllamaLibraryEntry[]>();
  const [libLive, setLibLive] = useState(true);
  const [libError, setLibError] = useState('');

  // Media models
  const [mediaTask, setMediaTask] = useState<string>('text-to-image');
  const [mediaQuery, setMediaQuery] = useState('');
  const [mediaItems, setMediaItems] = useState<HfMediaModelEntry[]>();
  const [mediaError, setMediaError] = useState('');

  // Local servers
  const [servers, setServers] = useState<DetectedLocalServer[]>();
  const [scanning, setScanning] = useState(false);

  // Import local .gguf
  const [filePath, setFilePath] = useState('');
  const [modelName, setModelName] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [importing, setImporting] = useState(false);

  const loadLibrary = useCallback(async (q: string, cat: string) => {
    setLibItems(undefined);
    setLibError('');
    try {
      const res = await sourcesApi.ollamaLibrary(q, cat);
      setLibItems(res.models);
      setLibLive(res.live);
      setLibError(res.error ?? '');
    } catch (err) {
      setLibItems([]);
      setLibLive(false);
      setLibError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadMedia = useCallback(async (q: string, task: string) => {
    setMediaItems(undefined);
    setMediaError('');
    try {
      const res = await sourcesApi.hfMedia(q, task);
      setMediaItems(res.models);
      setMediaError(res.error ?? '');
    } catch (err) {
      setMediaItems([]);
      setMediaError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const scanServers = useCallback(async () => {
    setScanning(true);
    try {
      setServers(await sourcesApi.detectServers());
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setScanning(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (source !== 'ollama') return;
    const timer = setTimeout(() => void loadLibrary(libQuery.trim(), libCat), libQuery ? 300 : 0);
    return () => clearTimeout(timer);
  }, [source, libQuery, libCat, loadLibrary]);

  useEffect(() => {
    if (source !== 'media') return;
    const timer = setTimeout(() => void loadMedia(mediaQuery.trim(), mediaTask), mediaQuery ? 300 : 0);
    return () => clearTimeout(timer);
  }, [source, mediaQuery, mediaTask, loadMedia]);

  useEffect(() => {
    if (source === 'servers' && !servers) void scanServers();
  }, [source, servers, scanServers]);

  const handleImport = async (event: React.FormEvent) => {
    event.preventDefault();
    setImporting(true);
    try {
      const result = await sourcesApi.importGguf({
        filePath: filePath.trim(),
        name: modelName.trim(),
        system: systemPrompt.trim() || undefined,
      });
      onToast(`Imported ${result.model} into Ollama`, 'success');
      setFilePath('');
      setModelName('');
      setSystemPrompt('');
      await onRefreshModels();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="ext">
      <div className="chips" role="group" aria-label="More model sources">
        <button type="button" aria-pressed={source === 'ollama'} onClick={() => setSource('ollama')}>
          Ollama library
        </button>
        <button type="button" aria-pressed={source === 'media'} onClick={() => setSource('media')}>
          Media models
        </button>
        <button type="button" aria-pressed={source === 'servers'} onClick={() => setSource('servers')}>
          Local servers
        </button>
        <button type="button" aria-pressed={source === 'import'} onClick={() => setSource('import')}>
          Import .gguf file
        </button>
      </div>

      {source === 'ollama' && (
        <>
          <p className="muted">
            {libLive ? 'Browse the official Ollama catalog and pull straight to this computer.' : 'Showing built-in favorites because ollama.com could not be reached.'}
          </p>
          <label className="hub-search">
            <Search />
            <input
              aria-label="Search Ollama library"
              spellCheck={false}
              placeholder="Search Ollama library, such as qwen or gemma"
              value={libQuery}
              onChange={(e) => setLibQuery(e.target.value)}
            />
            {!libItems && <LoaderCircle className="animate-spin" />}
          </label>
          <div className="chips" role="group" aria-label="Category">
            {OLLAMA_CATS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={libCat === id} onClick={() => setLibCat(id)}>
                {label}
              </button>
            ))}
          </div>
          {libError && !libLive && <small className="muted">{libError}</small>}
          <div className="hub-grid" aria-busy={!libItems}>
            {libItems
              ? libItems.map((item, index) => (
                  <article key={item.name} className="hub-card found" style={{ '--i': Math.min(index, 12) } as React.CSSProperties}>
                    <b style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <BrandLogo id={item.name} name={item.name} size={18} />
                      <span>{item.name}</span>
                    </b>
                    <small>{[item.pulls && `${item.pulls} pulls`, item.tagsCount].filter(Boolean).join(' · ') || 'Ollama library'}</small>
                    {item.description && <p>{item.description}</p>}
                    {(item.capabilities.length > 0 || item.sizes.length > 0) && (
                      <div className="tags" style={{ flexBasis: '100%' }}>
                        {item.capabilities.map((cap) => (
                          <span key={cap} className="tag" data-kind="can">
                            {cap}
                          </span>
                        ))}
                        {item.sizes.slice(0, 3).map((sz) => (
                          <span key={sz} className="tag">
                            {sz}
                          </span>
                        ))}
                      </div>
                    )}
                    <p style={{ flexBasis: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto' }}>
                      <button type="button" className="btn primary" onClick={() => void onPull(item.pullRef)}>
                        Pull {item.pullRef.includes(':') ? item.pullRef.split(':')[1] : 'latest'}
                      </button>
                      <a href={item.url} target="_blank" rel="noreferrer" aria-label={`Open ${item.name} on ollama.com`}>
                        <ExternalLink />
                      </a>
                    </p>
                  </article>
                ))
              : Array.from({ length: 6 }, (_, index) => <div key={index} className="hub-card skeleton" />)}
          </div>
        </>
      )}

      {source === 'media' && (
        <>
          <p className="muted">Image, video, speech, music, detection and 3D models from the catalog. Ollama cannot run these directly, so open them to inspect or copy their name.</p>
          <label className="hub-search">
            <Search />
            <input
              aria-label="Search media models"
              spellCheck={false}
              placeholder="Search media models"
              value={mediaQuery}
              onChange={(e) => setMediaQuery(e.target.value)}
            />
            {!mediaItems && <LoaderCircle className="animate-spin" />}
          </label>
          <div className="chips" role="group" aria-label="Task">
            {MEDIA_TASKS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={mediaTask === id} onClick={() => setMediaTask(id)}>
                {label}
              </button>
            ))}
          </div>
          {mediaError && <p role="alert" className="muted">{mediaError}</p>}
          <div className="hub-grid" aria-busy={!mediaItems}>
            {mediaItems
              ? mediaItems.map((item, index) => (
                  <article key={item.id} className="hub-card found" style={{ '--i': Math.min(index, 12) } as React.CSSProperties}>
                    <b style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <BrandLogo id={item.author || item.id} name={item.id.split('/').slice(1).join('/') || item.id} size={18} />
                      <span>{item.id.split('/').slice(1).join('/') || item.id}</span>
                    </b>
                    <small>{item.author} · {item.library}</small>
                    <p>
                      <span><Download /> {compact.format(item.downloads)}</span>
                      <span><Heart /> {compact.format(item.likes)}</span>
                      <button
                        type="button"
                        className="link"
                        onClick={() => {
                          void navigator.clipboard?.writeText(item.id);
                          onToast(`Copied ${item.id}`, 'success');
                        }}
                      >
                        Copy name
                      </button>
                      <a href={item.url} target="_blank" rel="noreferrer" aria-label={`Open ${item.id} at its source`}>
                        <ExternalLink />
                      </a>
                    </p>
                  </article>
                ))
              : Array.from({ length: 6 }, (_, index) => <div key={index} className="hub-card skeleton" />)}
          </div>
          {mediaItems?.length === 0 && !mediaError && <p className="muted">Nothing found. Try a shorter word.</p>}
        </>
      )}

      {source === 'servers' && (
        <>
          <div className="ext-bar">
            <p className="muted" style={{ margin: 0, flex: 1 }}>
              Checks common local model servers &amp; OmniRoute gateway running on this computer (loopback).
            </p>
            <button type="button" className="btn" disabled={scanning} onClick={() => void scanServers()}>
              {scanning ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}
              Scan again
            </button>
          </div>
          <div
            style={{
              border: '1px solid var(--line-strong)',
              borderRadius: 12,
              padding: '12px 14px',
              marginBottom: 12,
              background: 'var(--panel-raised)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <b style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <BrandLogo id="omniroute" name="OmniRoute" size={20} />
                <span>OmniRoute Multi-Provider Gateway (auto routing)</span>
              </b>
              <span className="tag" data-kind={servers?.find((s) => s.id === 'omniroute')?.online ? 'can' : undefined}>
                {servers?.find((s) => s.id === 'omniroute')?.online
                  ? `Online · ${servers.find((s) => s.id === 'omniroute')?.modelCount ?? 0} models`
                  : 'Install / Start locally'}
              </span>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
              Connect free &amp; paid providers once in OmniRoute’s local dashboard (<code>http://localhost:20128</code>), then click below to auto-configure U1 AI to <code>http://127.0.0.1:20128/v1</code> with <code>auto</code> model switching &amp; fallback.
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className="btn primary"
                onClick={() =>
                  void onUseServer({
                    provider: 'local_api',
                    localApiUrl: 'http://127.0.0.1:20128/v1',
                    defaultModel: 'auto',
                    autoSwitchModels: true,
                  }).then(() => onToast('Auto-configured U1 AI for OmniRoute (http://127.0.0.1:20128/v1 · model: auto)', 'success'))
                }
              >
                Auto-Configure OmniRoute (auto)
              </button>
              <a
                className="btn"
                href="http://localhost:20128"
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink /> Open OmniRoute Dashboard
              </a>
              <button
                type="button"
                className="btn quiet"
                onClick={() => {
                  void navigator.clipboard?.writeText('npm install -g omniroute && omniroute');
                  onToast('Copied: npm install -g omniroute && omniroute', 'info');
                }}
              >
                Copy Install Command
              </button>
            </div>
          </div>
          <ul className="connections">
            {(servers ?? []).map((srv) => {
              const current =
                srv.provider === 'ollama'
                  ? settings.provider === 'ollama' && settings.ollamaUrl.replace(/\/+$/, '') === srv.url
                  : settings.provider === 'local_api' && settings.localApiUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '') === srv.url;
              return (
                <li key={srv.id} style={{ justifyContent: 'space-between', textAlign: 'left' }}>
                  <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <BrandLogo id={srv.id} name={srv.name} size={18} />
                      <b>{srv.name}</b>
                      <span className="tag" data-kind={srv.online ? 'can' : undefined}>
                        {srv.online ? `Online · ${srv.modelCount} model${srv.modelCount === 1 ? '' : 's'}` : 'Not running'}
                      </span>
                    </span>
                    <small>{srv.url} · {srv.note}</small>
                    {srv.sampleModels.length > 0 && <small>{srv.sampleModels.join(', ')}</small>}
                  </span>
                  {current ? (
                    <small>In use</small>
                  ) : srv.online ? (
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        void onUseServer(
                          srv.provider === 'ollama'
                            ? { provider: 'ollama', ollamaUrl: srv.url }
                            : srv.id === 'omniroute'
                              ? { provider: 'local_api', localApiUrl: `${srv.url}/v1`, defaultModel: 'auto', autoSwitchModels: true }
                              : { provider: 'local_api', localApiUrl: `${srv.url}/v1` },
                        ).then(() => onToast(`Switched to ${srv.name}`, 'success'))
                      }
                    >
                      Use
                    </button>
                  ) : null}
                </li>
              );
            })}
            {!servers && <li><small>Scanning local ports…</small></li>}
          </ul>
        </>
      )}

      {source === 'import' && (
        <form className="stack-form" onSubmit={(e) => void handleImport(e)}>
          <p className="muted">
            Import a downloaded <code>.gguf</code> file from anywhere inside your home folder into Ollama with zero internet needed.
          </p>
          <label>
            File path
            <input
              required
              spellCheck={false}
              placeholder="~/Downloads/model-Q4_K_M.gguf"
              value={filePath}
              onChange={(e) => setFilePath(e.target.value)}
            />
          </label>
          <label>
            Model name
            <input
              required
              spellCheck={false}
              placeholder="my-local-model:latest"
              value={modelName}
              onChange={(e) => setModelName(e.target.value)}
            />
          </label>
          <label>
            Instructions it always follows (optional)
            <textarea
              rows={3}
              placeholder="Optional system prompt saved with the model"
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
            />
          </label>
          <button className="btn primary" disabled={importing || !filePath.trim() || !modelName.trim()}>
            {importing ? 'Importing…' : 'Import into Ollama'}
          </button>
        </form>
      )}
    </div>
  );
}
