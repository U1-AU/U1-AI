import { ModelOfferBadges } from './ModelOfferBadges';
import { DeviceFitBadge } from './DeviceFitBadge';
import { useCallback, useEffect, useState } from 'react';
import { Copy, Download, ExternalLink, FileBox, Heart, LoaderCircle, RefreshCw, Route } from 'lucide-react';
import type { AppSettings } from '../../shared/types';
import { sourcesApi, type DetectedLocalServer, type HfMediaModelEntry, type OllamaLibraryEntry } from '../lib/sources';
import { Badge, Panel } from '../ui';
import { compact, errorText } from './catalog/discover';
import { Card, Grid, Live, LogoTile, Note, Pills, Placeholders, SearchField, Section } from './catalog/parts';

type SourceTab = 'ollama' | 'media' | 'servers' | 'import';
type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

const SOURCE_TABS: Array<{ id: SourceTab; label: string; logo?: string }> = [
  { id: 'ollama', label: 'Ollama library', logo: 'ollama' },
  { id: 'media', label: 'Media models', logo: 'huggingface' },
  { id: 'servers', label: 'Local servers' },
  { id: 'import', label: 'Import a file' },
];

const OLLAMA_CATS = [
  { id: 'all', label: 'All' },
  { id: 'coding', label: 'Code' },
  { id: 'vision', label: 'Pictures' },
  { id: 'thinking', label: 'Reasoning' },
  { id: 'tools', label: 'Tools' },
  { id: 'embedding', label: 'Search' },
];

const MEDIA_TASKS = [
  { id: 'text-to-image', label: 'Pictures' },
  { id: 'image-to-image', label: 'Picture edits' },
  { id: 'text-to-video', label: 'Video' },
  { id: 'text-to-speech', label: 'Speech' },
  { id: 'automatic-speech-recognition', label: 'Transcribe' },
  { id: 'text-to-audio', label: 'Music and sound' },
  { id: 'object-detection', label: 'Detection' },
  { id: 'image-to-3d', label: '3D' },
  { id: 'feature-extraction', label: 'Search vectors' },
];

const OMNIROUTE = 'http://127.0.0.1:20128/v1';

function OllamaLibrary({ onPull }: { onPull: (model: string) => Promise<void> }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [items, setItems] = useState<OllamaLibraryEntry[]>();
  const [live, setLive] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async (q: string, cat: string) => {
    setItems(undefined);
    setError('');
    try {
      const res = await sourcesApi.ollamaLibrary(q, cat);
      setItems(res.models);
      setLive(res.live);
      setError(res.error ?? '');
    } catch (err) {
      setItems([]);
      setLive(false);
      setError(errorText(err));
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void load(query.trim(), category), query ? 300 : 0);
    return () => clearTimeout(timer);
  }, [query, category, load]);
  return (
    <>
      <Note>{live ? 'The official Ollama catalogue. Anything here downloads straight to this computer.' : 'Showing built-in favourites, because ollama.com could not be reached.'}</Note>
      <SearchField label="Search Ollama library" placeholder="Search the Ollama library, such as qwen or gemma" value={query} onChange={setQuery} busy={!items} />
      <Pills label="Category" items={OLLAMA_CATS} value={category} onChange={setCategory} />
      {error && !live && <Note>{error}</Note>}
      <Grid busy={!items} label="Ollama library">
        {items
          ? items.map((item, index) => (
              <Card
                key={item.name}
                index={index}
                logo={<LogoTile of={[item.name]} size="l" />}
                title={item.name}
                by={[item.pulls && `${item.pulls} pulls`, item.tagsCount].filter(Boolean).join(', ') || 'Ollama library'}
                badges={
                  (
                    <>
                      <ModelOfferBadges name={item.pullRef} downloadable />
                      <DeviceFitBadge name={item.pullRef} />
                      {item.capabilities.map((cap) => (
                        <Badge key={cap} tone="iris">
                          {cap}
                        </Badge>
                      ))}
                      {item.sizes.slice(0, 3).map((size) => (
                        <Badge key={size}>{size}</Badge>
                      ))}
                    </>
                  )
                }
                actions={
                  <>
                    <button type="button" className="btn primary" onClick={() => void onPull(item.pullRef)}>
                      <Download /> Get {item.pullRef.includes(':') ? item.pullRef.split(':')[1] : 'latest'}
                    </button>
                    <span className="cat-card-tools">
                      <a className="cat-icon-btn" href={item.url} target="_blank" rel="noreferrer" aria-label={`Open ${item.name} on ollama.com`} title="Open on ollama.com">
                        <ExternalLink />
                      </a>
                    </span>
                  </>
                }
              >
                {item.description && <p className="cat-clamp">{item.description}</p>}
              </Card>
            ))
          : <Placeholders />}
      </Grid>
    </>
  );
}

function MediaModels({ onToast }: { onToast: Toast }) {
  const [task, setTask] = useState('text-to-image');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<HfMediaModelEntry[]>();
  const [error, setError] = useState('');
  const load = useCallback(async (q: string, kind: string) => {
    setItems(undefined);
    setError('');
    try {
      const res = await sourcesApi.hfMedia(q, kind);
      setItems(res.models);
      setError(res.error ?? '');
    } catch (err) {
      setItems([]);
      setError(errorText(err));
    }
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void load(query.trim(), task), query ? 300 : 0);
    return () => clearTimeout(timer);
  }, [query, task, load]);
  return (
    <>
      <Note>Picture, video, speech, music, detection and 3D models from Hugging Face. Ollama can’t run these, so open one to look at it or copy its name.</Note>
      <SearchField label="Search media models" placeholder="Search media models" value={query} onChange={setQuery} busy={!items} />
      <Pills label="Task" items={MEDIA_TASKS} value={task} onChange={setTask} />
      {error && <Note alert>{error}</Note>}
      <Grid busy={!items} label="Media models">
        {items
          ? items.map((item, index) => {
              const name = item.id.split('/').slice(1).join('/') || item.id;
              return (
                <Card
                  key={item.id}
                  index={index}
                  logo={<LogoTile of={[item.author, item.id]} size="l" />}
                  title={name}
                  by={item.author}
                  badges={<><ModelOfferBadges name={item.id} catalogEntry licence={item.tags.find(t=>t.startsWith('license:'))?.slice(8)} licenceOrigin="catalog" />{item.library && <Badge>{item.library}</Badge>}</>}
                  facts={
                    <span className="cat-facts">
                      <span title="Downloads">
                        <Download aria-hidden="true" /> {compact.format(item.downloads)}
                      </span>
                      <span title="Likes">
                        <Heart aria-hidden="true" /> {compact.format(item.likes)}
                      </span>
                    </span>
                  }
                  actions={
                    <>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          void navigator.clipboard?.writeText(item.id);
                          onToast(`Copied ${item.id}`, 'success');
                        }}
                      >
                        <Copy /> Copy name
                      </button>
                      <span className="cat-card-tools">
                        <a className="cat-icon-btn" href={item.url} target="_blank" rel="noreferrer" aria-label={`Open ${item.id} at its source`} title="Open its page">
                          <ExternalLink />
                        </a>
                      </span>
                    </>
                  }
                />
              );
            })
          : <Placeholders />}
      </Grid>
      {items?.length === 0 && !error && <Note>Nothing found. Try a shorter word.</Note>}
    </>
  );
}

function LocalServers({ settings, onUseServer, onToast }: { settings: AppSettings; onUseServer: (patch: Partial<AppSettings>) => Promise<void>; onToast: Toast }) {
  const [servers, setServers] = useState<DetectedLocalServer[]>();
  const [scanning, setScanning] = useState(false);
  const scan = useCallback(async () => {
    setScanning(true);
    try {
      setServers(await sourcesApi.detectServers());
    } catch (err) {
      onToast(errorText(err), 'error');
    } finally {
      setScanning(false);
    }
  }, [onToast]);
  useEffect(() => {
    if (!servers) void scan();
  }, [servers, scan]);
  const omni = servers?.find((server) => server.id === 'omniroute');
  return (
    <>
      <Panel
        className="cat-feature"
        icon={Route}
        title={
          <span className="cat-feature-title">
            <LogoTile of={['omniroute']} size="m" /> OmniRoute, one gateway to many providers
          </span>
        }
        action={omni?.online ? <Live>Online, {omni.modelCount ?? 0} models</Live> : <Badge>Not running here</Badge>}
      >
        <p className="cat-panel-text">
          Optional gateway. Configure providers in its own dashboard; U1 cannot certify the prices or fallback rules behind it. Free-only mode disables this gateway. U1 respects your selected model and approval settings.
        </p>
        <div className="cat-form-actions">
          <button
            type="button"
            className="btn primary"
            disabled={!settings.allowPaidModels || !omni?.online}
            onClick={() =>
              void onUseServer({ provider: 'local_api', localApiUrl: OMNIROUTE }).then(() =>
                onToast(`U1 now uses OmniRoute. Choose an available model explicitly.`, 'success'),
              )
            }
          >
            Use OmniRoute
          </button>
          <a className="btn" href="http://localhost:20128" target="_blank" rel="noreferrer">
            <ExternalLink /> Open its dashboard
          </a>
          <button
            type="button"
            className="btn quiet"
            onClick={() => {
              void navigator.clipboard?.writeText('npm install -g omniroute && omniroute');
              onToast('Copied: npm install -g omniroute && omniroute', 'info');
            }}
          >
            <Copy /> Copy the install command
          </button>
        </div>
      </Panel>

      <Section
        title="Found on this computer"
        note="Common model servers on this computer’s own ports."
        action={
          <button type="button" className="btn" disabled={scanning} onClick={() => void scan()}>
            {scanning ? <LoaderCircle className="cat-spin" /> : <RefreshCw />}
            Look again
          </button>
        }
      >
        <ul className="cat-rows">
          {(servers ?? []).map((server) => {
            const current =
              server.provider === 'ollama'
                ? settings.provider === 'ollama' && settings.ollamaUrl.replace(/\/+$/, '') === server.url
                : settings.provider === 'local_api' && settings.localApiUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '') === server.url;
            return (
              <li key={server.id} className="cat-row" data-off={!server.online || undefined}>
                <div className="cat-row-main">
                  <LogoTile of={[server.id, server.name]} size="m" />
                  <span className="cat-row-name">
                    <b>{server.name}</b>
                    <small className="cat-facts">
                      <span className="num">{server.url}</span>
                      <span>{server.note}</span>
                    </small>
                    {server.sampleModels.length > 0 && <small>{server.sampleModels.join(', ')}</small>}
                  </span>
                  <span className="cat-row-badges">
                    {server.online ? (
                      <Live>
                        {server.modelCount} {server.modelCount === 1 ? 'model' : 'models'}
                      </Live>
                    ) : (
                      <Badge>Not running</Badge>
                    )}
                  </span>
                  <span className="cat-row-actions">
                    {current ? (
                      <Badge tone="iris" dot>
                        In use
                      </Badge>
                    ) : (
                      server.online && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() =>
                            void onUseServer(
                              server.provider === 'ollama'
                                ? { provider: 'ollama', ollamaUrl: server.url }
                                : server.id === 'omniroute'
                                  ? { provider: 'local_api', localApiUrl: `${server.url}/v1`, defaultModel: 'auto', autoSwitchModels: true }
                                  : { provider: 'local_api', localApiUrl: `${server.url}/v1` },
                            ).then(() => onToast(`Switched to ${server.name}`, 'success'))
                          }
                        >
                          Use
                        </button>
                      )
                    )}
                  </span>
                </div>
              </li>
            );
          })}
          {!servers && (
            <li className="cat-row">
              <p className="cat-loading" role="status">
                <LoaderCircle className="cat-spin" aria-hidden="true" /> Looking at this computer’s ports…
              </p>
            </li>
          )}
        </ul>
      </Section>
    </>
  );
}

function ImportFile({ onRefreshModels, onToast }: { onRefreshModels: () => Promise<void>; onToast: Toast }) {
  const [filePath, setFilePath] = useState('');
  const [modelName, setModelName] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [importing, setImporting] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setImporting(true);
    try {
      const result = await sourcesApi.importGguf({ filePath: filePath.trim(), name: modelName.trim(), system: systemPrompt.trim() || undefined });
      onToast(`Imported ${result.model} into Ollama`, 'success');
      setFilePath('');
      setModelName('');
      setSystemPrompt('');
      await onRefreshModels();
    } catch (err) {
      onToast(errorText(err), 'error');
    } finally {
      setImporting(false);
    }
  };
  return (
    <Panel className="cat-import" title="Import a model file" icon={FileBox}>
      <p className="cat-panel-text">
        Bring a downloaded <code>.gguf</code> file from anywhere in your home folder into Ollama. No internet is needed.
      </p>
      <form className="cat-form" onSubmit={(event) => void submit(event)}>
        <label>
          File path
          <input className="cat-field" required spellCheck={false} placeholder="~/Downloads/model-Q4_K_M.gguf" value={filePath} onChange={(event) => setFilePath(event.target.value)} />
        </label>
        <label>
          Model name
          <input className="cat-field" required spellCheck={false} placeholder="my-local-model:latest" value={modelName} onChange={(event) => setModelName(event.target.value)} />
        </label>
        <label>
          Instructions it always follows
          <textarea className="cat-field" rows={3} placeholder="Optional, saved with the model" value={systemPrompt} onChange={(event) => setSystemPrompt(event.target.value)} />
        </label>
        <div className="cat-form-actions">
          <button className="btn primary" disabled={importing || !filePath.trim() || !modelName.trim()}>
            {importing ? 'Importing…' : 'Import into Ollama'}
          </button>
        </div>
      </form>
    </Panel>
  );
}

/** Other places models come from: the Ollama library, media models, servers on this computer and files. */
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
  return (
    <div className="cat-sources">
      <Pills label="More model sources" items={SOURCE_TABS} value={source} onChange={setSource} />
      {source === 'ollama' && <OllamaLibrary onPull={onPull} />}
      {source === 'media' && <MediaModels onToast={onToast} />}
      {source === 'servers' && <LocalServers settings={settings} onUseServer={onUseServer} onToast={onToast} />}
      {source === 'import' && <ImportFile onRefreshModels={onRefreshModels} onToast={onToast} />}
    </div>
  );
}
