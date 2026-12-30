import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type {
  AppSettings,
  DownloadJob,
  InstalledModel,
  ModelDetailsInfo,
} from '../../shared/types';
import { api } from '../lib/api';
import { compressionWords, contextWords, licenceWords, supportsChat, tagById, tagsOfInstalled } from '../../shared/modelTags';
import type { Library } from '../lib/useLibrary';
import { formatBytes } from '../lib/utils';
import { modelName, timeLeft } from '../../shared/progress';
import { ProgressBar } from './ProgressBar';
import { RecommendedModels } from './RecommendedModels';
import { ComputerCheck } from './ComputerCheck';
import { Files } from './HuggingFaceHub';
import type { ModelOption } from '../../shared/pulls';
import { pullsApi } from '../lib/pulls';
import { ModelFacts, Tags } from './ModelTags';
import { WhatItIsLike } from './WhatItIsLike';
import { ModelScores } from './ModelScores';
import { sure } from './Sure';
import { BrandIcon } from './BrandIcon';

const CloudModels = lazy(() => import('./CloudModels').then((m) => ({ default: m.CloudModels })));
const UnifiedPullModels = lazy(() =>
  import('./UnifiedPullModels').then((m) => ({ default: m.UnifiedPullModels })),
);
const ModelComparisonView = lazy(() =>
  import('./ModelComparisonView').then((m) => ({ default: m.ModelComparisonView })),
);
const ModelSourcesView = lazy(() =>
  import('./ModelSourcesView').then((m) => ({ default: m.ModelSourcesView })),
);

const TABS = [
  ['yours', 'Yours'],
  ['suggested', 'Pull Models'],
  ['compare', 'Compare'],
  ['more', 'More sources'],
  ['cloud', 'Cloud'],
] as const;

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

interface Props {
  library: Library;
  firstTab?: (typeof TABS)[number][0] | 'hub';
  settings: AppSettings;
  activeModel: string;
  diskFreeBytes?: number;
  onSelectModel: (name: string) => void;
  onCompare: () => void;
  onUpdate: (patch: Partial<AppSettings>) => Promise<void>;
  onToast: Toast;
}

function DownloadRow({ job, onChange }: { job: DownloadJob; onChange: (jobs: DownloadJob[]) => void }) {
  const active = job.state === 'downloading';
  const end = async () => {
    const result = await (active ? api.cancelDownload(job.id) : api.dismissDownload(job.id));
    onChange(result.downloads ?? []);
  };
  return (
    <li>
      <span>
        {modelName(job.model)} {active && <b className="percent">{Math.round(job.percent)}%</b>}
        <small>
          {job.error ||
            (active && job.total
              ? `${formatBytes(job.completed)} of ${formatBytes(job.total)}${job.bytesPerSec > 0 ? `, ${formatBytes(job.bytesPerSec, 1)}/s, ${timeLeft(job)}` : ''}`
              : job.status)}
        </small>
        {active && <ProgressBar percent={job.percent} label={`Downloading ${modelName(job.model)}`} />}
      </span>
      <button type="button" className="link" onClick={() => void end()}>
        {active ? 'Cancel' : 'Dismiss'}
      </button>
    </li>
  );
}

function CustomiseForm({
  model,
  details,
  settings,
  onDone,
  onToast,
}: {
  model: string;
  details: ModelDetailsInfo;
  settings: AppSettings;
  onDone: () => Promise<void>;
  onToast: Toast;
}) {
  const [draft, setDraft] = useState({
    name: model,
    system: details.system || '',
    temperature: String(details.temperature ?? settings.temperature),
    topP: String(details.topP ?? 0.9),
    numCtx: String(details.numCtx ?? (settings.contextLimit || 8192)),
  });
  const [saving, setSaving] = useState(false);
  const set = (key: keyof typeof draft) => (event: { target: { value: string } }) =>
    setDraft({ ...draft, [key]: event.target.value });
  return (
    <form
      className="stack-form"
      onSubmit={async (event) => {
        event.preventDefault();
        setSaving(true);
        try {
          await api.saveCustomModel({
            model: draft.name.trim(),
            from: model,
            system: draft.system,
            temperature: Number(draft.temperature),
            topP: Number(draft.topP),
            numCtx: Number(draft.numCtx),
          });
          onToast(`Saved ${draft.name.trim()}`, 'success');
          await onDone();
        } catch (error) {
          onToast(error instanceof Error ? error.message : String(error), 'error');
        } finally {
          setSaving(false);
        }
      }}
    >
      <label>
        Save as
        <input required value={draft.name} onChange={set('name')} />
        <small>Keep the name to change this model, or enter a new one to make a copy.</small>
      </label>
      <label>
        Instructions it always follows
        <textarea rows={3} value={draft.system} onChange={set('system')} />
      </label>
      <div>
        <label>
          Randomness
          <input type="number" min={0} max={2} step={0.05} required value={draft.temperature} onChange={set('temperature')} />
        </label>
        <label>
          Word variety
          <input type="number" min={0.05} max={1} step={0.05} required value={draft.topP} onChange={set('topP')} />
        </label>
      </div>
      <button className="btn primary" disabled={saving}>
        Save model
      </button>
    </form>
  );
}

function InstalledRow({
  model,
  active,
  settings,
  update,
  onUse,
  onRefresh,
  onPull,
  onToast,
}: {
  model: InstalledModel;
  active: boolean;
  settings: AppSettings;
  update: boolean;
  onUse: (name: string) => void;
  onRefresh: () => Promise<void>;
  onPull: (model: string) => Promise<void>;
  onToast: Toast;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [details, setDetails] = useState<ModelDetailsInfo>();
  const tags = tagsOfInstalled(model);
  const chats = supportsChat(model);
  const toggle = () => {
    setOpen(!open);
    if (open || settings.provider !== 'ollama') return;
    api.inspectModel(model.name).then(setDetails, (error) => onToast(error instanceof Error ? error.message : String(error), 'error'));
  };
  const act = (work: () => Promise<unknown>, done: string) => async () => {
    setBusy(true);
    try {
      await work();
      await onRefresh();
      onToast(done, 'success');
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
    }
  };
  const summary = [model.sizeBytes > 0 && formatBytes(model.sizeBytes), model.parameterSize, model.loaded && 'in memory'].filter(Boolean).join(' · ');
  const compression = model.quantization && compressionWords(model.quantization);
  const context = details?.maxContext ?? model.maxContext;
  const copy = () => {
    const name = prompt('Name for the copy', '')?.trim();
    if (!name || name === model.name) return;
    void act(() => api.copyModel(model.name, name), `Saved a copy as ${name}`)();
  };
  return (
    <li className="model-row" data-open={open}>
      <div>
        <button type="button" className="model-name" aria-expanded={open} onClick={toggle}>
          <span className="model-title"><BrandIcon of={[model.name, model.family]} size={18} />{model.name}</span>
          <small>{summary || (chats ? 'Available through the engine' : 'For search and retrieval')}</small>
          <Tags tags={tags} max={5} />
        </button>
        {update && (
          <button type="button" className="btn" onClick={() => void onPull(model.name)}>
            Update
          </button>
        )}
        {active && chats ? (
          <small>In use</small>
        ) : (
          chats && (
            <button type="button" className="btn" onClick={() => onUse(model.name)}>
              Use
            </button>
          )
        )}
        {!chats && <small>Search only</small>}
      </div>
      {open && chats && <WhatItIsLike model={model.name} />}
      {open && (
        <ModelFacts
          tags={tags}
          facts={[
            ['Reads at once', context && contextWords(context)],
            ['Compression', compression && `${model.quantization}, ${compression}`],
            ['Licence', details?.licence && licenceWords(details.licence)],
            ['Made from', details?.madeFrom],
            ['Added', model.modifiedAt && new Date(model.modifiedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })],
          ]}
        />
      )}
      {open && settings.provider === 'ollama' && (
        <>
          <p className="model-actions">
            {chats && <button
              type="button"
              className="link"
              disabled={busy}
              onClick={
                model.loaded
                  ? act(() => api.unloadModel(model.name), 'Removed from memory')
                  : act(() => api.loadModel(model.name), 'Ready to answer')
              }
            >
              {model.loaded ? 'Remove from memory' : 'Load now'}
            </button>}
            <button type="button" className="link" disabled={busy} onClick={copy}>
              Save a copy
            </button>
          </p>
          {details && (
            <CustomiseForm
              model={model.name}
              details={details}
              settings={settings}
              onToast={onToast}
              onDone={async () => {
                setOpen(false);
                await onRefresh();
              }}
            />
          )}
        </>
      )}
    </li>
  );
}

/** Every version of one model on ollama.com. */
function Versions({ model, memoryBytes, downloads, pull }: { model: string; memoryBytes: number; downloads: DownloadJob[]; pull: (model: string) => Promise<void> }) {
  const [options, setOptions] = useState<ModelOption[]>();
  const [error, setError] = useState('');
  const [everything, setEverything] = useState(false);
  useEffect(() => {
    let alive = true;
    setOptions(undefined);
    setError('');
    pullsApi.modelOptions(model).then(
      (found) => alive && setOptions(found),
      (failure) => alive && setError(failure instanceof Error ? failure.message : String(failure)),
    );
    return () => {
      alive = false;
    };
  }, [model]);
  // The plain names are the maker's own choice of compression for each size.
  const plain = options?.filter((option) => !option.quant) ?? [];
  const others = (options?.length ?? 0) - plain.length;
  const listed = (everything || !plain.length ? (options ?? []) : plain).sort((a, b) => a.sizeBytes - b.sizeBytes);
  return (
    <div className="hub-files versions-list">
      {error && <small role="alert">{error}</small>}
      {!options && !error && <small>Looking up the versions…</small>}
      {options && (
        <Files
          files={listed.map((option) => ({ pullRef: option.name, sizeBytes: option.sizeBytes, quant: option.quant ?? '' }))}
          nameOf={(file) => file.pullRef.slice(file.pullRef.indexOf(':') + 1)}
          bestWords="Largest that fits"
          memoryBytes={memoryBytes}
          downloads={downloads}
          onPull={pull}
        />
      )}
      {plain.length > 0 && others > 0 && !everything && (
        <button type="button" className="link" onClick={() => setEverything(true)}>
          Also show {others} other compressions
        </button>
      )}
    </div>
  );
}

function Suggested({ library, pull }: { library: Library; pull: (model: string) => Promise<void> }) {
  const [name, setName] = useState('');
  const [open, setOpen] = useState('');
  const memoryBytes = library.hardware?.totalRamBytes ?? 16 * 1024 ** 3;
  const typed = name.trim();
  const page = typed.match(/^(?:https?:\/\/)?(?:hf\.co|huggingface\.co)\/([^/\s]+\/[^/\s?#]+)/);
  return (
    <>
      <form
        className="model-search"
        onSubmit={(event) => {
          event.preventDefault();
          // Without a version there is something to choose.
          if (page || typed.includes(':')) void pull(page && !/^https?:/i.test(typed) ? `https://${typed}` : typed).then(() => setName(''));
          else setOpen(typed);
        }}
      >
        <input aria-label="Model name" spellCheck={false} placeholder="Any model, such as qwen3.5 or qwen3.5:9b" value={name} onChange={(event) => setName(event.target.value)} />
        <button className="btn primary" disabled={!typed}>
          {page || typed.includes(':') || !typed ? 'Pull' : 'See versions'}
        </button>
      </form>
      {open && (
        <div className="model-row">
          <div>
            <span className="model-name">{open}</span>
            <button type="button" className="link" onClick={() => setOpen('')}>
              Close
            </button>
          </div>
          <Versions model={open} memoryBytes={memoryBytes} downloads={library.downloads} pull={pull} />
        </div>
      )}
      {library.hardware && (
        <RecommendedModels computer={library.hardware.computer} installed={library.models.map((model) => model.name)} downloads={library.downloads} onPull={pull} />
      )}
    </>
  );
}

/** Pick, download and compare the models on this computer. */
export function ModelsPanel({ library, firstTab, settings, activeModel, diskFreeBytes, onSelectModel, onCompare, onUpdate, onToast }: Props) {
  const { downloads, modelUpdates, refreshModels, setDownloads, setModelUpdates } = library;
  const resolvedInitialTab: (typeof TABS)[number][0] =
    firstTab === 'hub'
      ? 'suggested'
      : firstTab ?? (library.models.some((model) => !model.cloud) ? 'yours' : 'suggested');
  const [tab, setTab] = useState<(typeof TABS)[number][0]>(resolvedInitialTab);
  const [compareIds, setCompareIds] = useState<string[] | undefined>(undefined);
  const models = library.models.filter((model) => !model.cloud);
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const categories = ['all', 'chat', 'embedding', 'code', 'reasoning', 'vision', 'abliterated', 'obliterated', 'uncensored', 'heretic'];
  const filtered = models.filter((model) => {
    const tags = tagsOfInstalled(model);
    const matches = category === 'all' || (category === 'chat' ? supportsChat(model) :
      category === 'embedding' ? !supportsChat(model) : tags.some((tag) => tag.id === category));
    return matches && [model.name, ...tags.map((tag) => tag.label)].join(' ').toLowerCase().includes(query.trim().toLowerCase());
  });
  const [checking, setChecking] = useState(false);
  const updates = new Set(modelUpdates.filter((item) => item.updateAvailable).map((item) => item.name));
  const memoryBytes = library.hardware?.totalRamBytes ?? 16 * 1024 ** 3;
  const installedNames = library.models.map((model) => model.name);
  const handleCompareIds = useCallback((ids: string[]) => {
    setCompareIds(ids);
    setTab('compare');
  }, []);

  const pull = useCallback(
    async (model: string) => {
      try {
        const result = await api.startDownload(model);
        setDownloads(result.downloads ?? []);
        onToast(`Downloading ${result.job.model}. You can keep working.`, 'info');
      } catch (error) {
        onToast(error instanceof Error ? error.message : String(error), 'error');
      }
    },
    [onToast, setDownloads],
  );
  const check = async () => {
    setChecking(true);
    try {
      const result = await api.checkModelUpdates(true);
      setModelUpdates(result.updates ?? []);
      const count = (result.updates ?? []).filter((item) => item.updateAvailable).length;
      onToast(count ? `Updates available: ${count}` : 'No updates found', count ? 'info' : 'success');
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setChecking(false);
    }
  };
  const jobs = downloads.filter((job) => job.state !== 'completed');
  const total = models.reduce((sum, model) => sum + model.sizeBytes, 0);

  return (
    <div className="models">
      <div role="tablist" className="panel-tabs">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="panel-scroll custom-scroll">
        {jobs.length > 0 && (
          <ul className="connections">
            {jobs.map((job) => (
              <DownloadRow key={job.id} job={job} onChange={setDownloads} />
            ))}
          </ul>
        )}
        {tab === 'yours' ? (
          <>
            <div className="model-search">
              <input aria-label="Find installed models" placeholder="Find a model or tag" value={query} onChange={(event) => setQuery(event.target.value)} />
              <button type="button" className="btn" onClick={() => void refreshModels().catch((error) => onToast(String(error), 'error'))}>Refresh</button>
            </div>
            <div className="chips" role="group" aria-label="Installed model category">
              {categories.map((id) => (
                <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>
                  {id === 'all' ? 'All models' : id === 'chat' ? 'Chat' : id === 'embedding' ? 'Search and retrieval' : tagById(id)?.label ?? id}
                </button>
              ))}
            </div>
            {models.length > 0 && filtered.length === 0 && <p className="muted">No installed models match these filters.</p>}
            <ul>
              {filtered.map((model) => (
                <InstalledRow
                  key={model.name}
                  model={model}
                  active={model.name === activeModel}
                  settings={settings}
                  update={updates.has(model.name)}
                  onUse={onSelectModel}
                  onRefresh={refreshModels}
                  onPull={pull}
                  onToast={onToast}
                />
              ))}
            </ul>
            {models.length ? (
              <p className="muted">
                {formatBytes(total)} used{diskFreeBytes ? `, ${formatBytes(diskFreeBytes, 0)} free on this disk` : ''}
              </p>
            ) : (
              <p className="muted">No models are installed yet. Open Pull Models to search and download one.</p>
            )}
            <div className="models-actions">
              {models.filter(supportsChat).length > 1 && (
                <button type="button" className="btn" onClick={onCompare}>
                  Compare two models
                </button>
              )}
              {settings.provider === 'ollama' && models.length > 0 && (
                <button type="button" className="btn quiet" disabled={checking} onClick={() => void check()}>
                  {checking ? 'Checking…' : 'Check for updates'}
                </button>
              )}
            </div>
            <ModelScores models={models} onToast={onToast} />
          </>
        ) : (
          <Suspense fallback={<p className="muted" style={{ padding: 16 }}>Loading models…</p>}>
            {tab === 'compare' ? (
              <ModelComparisonView
                initialIds={compareIds}
                memoryBytes={memoryBytes}
                installed={installedNames}
                onPull={pull}
              />
            ) : tab === 'cloud' ? (
              <CloudModels models={library.models} blocked={settings.blockOutside} onRefresh={refreshModels} limits={{ day: settings.dailyLimit, month: settings.monthlyLimit }} onLimits={onUpdate} />
            ) : tab === 'more' ? (
              <ModelSourcesView
                settings={settings}
                onPull={pull}
                onUseServer={onUpdate}
                onRefreshModels={refreshModels}
                onToast={onToast}
              />
            ) : (
              <>
                <ComputerCheck hardware={library.hardware} installed={installedNames} downloads={downloads} onPull={(model) => void pull(model)} onUse={onSelectModel} />
                <UnifiedPullModels
                  memoryBytes={memoryBytes}
                  downloads={downloads}
                  installed={installedNames}
                  onPull={pull}
                  onCompareIds={handleCompareIds}
                />
                {settings.provider === 'ollama' && <Suggested library={library} pull={pull} />}
              </>
            )}
          </Suspense>
        )}
      </div>
    </div>
  );
}
