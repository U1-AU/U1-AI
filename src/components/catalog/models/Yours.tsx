import { useState } from 'react';
import { GitCompare, HardDrive, RefreshCw, Search } from 'lucide-react';
import type { AppSettings, InstalledModel, ModelUpdateInfo } from '../../../../shared/types';
import { displayModelName } from '../../../../shared/models';
import { supportsChat, tagById, tagsOfInstalled } from '../../../../shared/modelTags';
import { api } from '../../../lib/api';
import { formatBytes } from '../../../lib/utils';
import { Empty, Ring } from '../../../ui';
import { ModelScores } from '../../ModelScores';
import { errorText } from '../discover';
import { Live, Note, Pills, SearchField, Toolbar } from '../parts';
import { InstalledRow } from './InstalledRow';

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

const CATEGORIES = ['all', 'chat', 'embedding', 'code', 'reasoning', 'vision', 'abliterated', 'obliterated', 'uncensored', 'heretic'];
const categoryLabel = (id: string) => (id === 'all' ? 'All' : id === 'chat' ? 'Chat' : id === 'embedding' ? 'Search and retrieval' : (tagById(id)?.label ?? id));

/** The models on this computer: how much room they take, which one answers, and each one's details. */
export function Yours({
  models,
  activeModel,
  settings,
  diskFreeBytes,
  modelUpdates,
  onSelectModel,
  onCompare,
  onRefresh,
  onUpdates,
  onPull,
  onGetModels,
  onToast,
}: {
  models: InstalledModel[];
  activeModel: string;
  settings: AppSettings;
  diskFreeBytes?: number;
  modelUpdates: ModelUpdateInfo[];
  onSelectModel: (name: string) => void;
  onCompare: () => void;
  onRefresh: () => Promise<void>;
  onUpdates: (updates: ModelUpdateInfo[]) => void;
  onPull: (model: string) => Promise<void>;
  onGetModels: () => void;
  onToast: Toast;
}) {
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [sort,setSort]=useState<'name'|'size'|'recent'>('name');
  const [checking, setChecking] = useState(false);
  const updates = new Set(modelUpdates.filter((item) => item.updateAvailable).map((item) => item.name));
  const filtered = models.filter((model) => {
    const tags = tagsOfInstalled(model);
    const matches = category === 'all' || (category === 'chat' ? supportsChat(model) : category === 'embedding' ? !supportsChat(model) : tags.some((tag) => tag.id === category));
    return matches && [model.name, displayModelName(model), ...tags.map((tag) => tag.label)].join(' ').toLowerCase().includes(query.trim().toLowerCase());
  });
  filtered.sort((a,b)=>Number(b.name===activeModel)-Number(a.name===activeModel)||(sort==='size'?b.sizeBytes-a.sizeBytes:sort==='recent'?b.modifiedAt.localeCompare(a.modifiedAt):displayModelName(a).localeCompare(displayModelName(b)))||a.name.localeCompare(b.name));
  // Only the kinds that some model here has are worth a pill.
  const present = CATEGORIES.filter((id) => id === 'all' || models.some((model) => (id === 'chat' ? supportsChat(model) : id === 'embedding' ? !supportsChat(model) : tagsOfInstalled(model).some((tag) => tag.id === id))));
  const total = models.filter(model=>!model.remote&&!model.cloud).reduce((sum, model) => sum + model.sizeBytes, 0);
  const loaded = models.filter((model) => model.loaded);
  const chatting = models.filter(supportsChat);
  const check = async () => {
    setChecking(true);
    try {
      const result = await api.checkModelUpdates(true);
      onUpdates(result.updates ?? []);
      const count = (result.updates ?? []).filter((item) => item.updateAvailable).length;
      onToast(count ? `Updates available: ${count}` : 'No updates found', count ? 'info' : 'success');
    } catch (error) {
      onToast(errorText(error), 'error');
    } finally {
      setChecking(false);
    }
  };

  if (!models.length) {
    return (
      <div className="cat-empty-hero">
        <Empty icon={HardDrive} title="No models on this computer yet" action={<button type="button" className="btn primary" onClick={onGetModels}>Find a model</button>}>
          Models you get run here, privately and without the internet. Get models shows the best ones for this computer.
        </Empty>
        <ModelScores models={models} onToast={onToast} />
      </div>
    );
  }

  const share = diskFreeBytes ? total / (total + diskFreeBytes) : 0;
  return (
    <>
      <div className="cat-summary">
        <div className="cat-summary-storage">
          <Ring share={share} size={56} label="Disk space the models take, out of what is left">
            <HardDrive aria-hidden="true" />
          </Ring>
          <span>
            <b className="num">{formatBytes(total)}</b>
            <small>{diskFreeBytes ? `used by models, ${formatBytes(diskFreeBytes, 0)} free on this disk` : 'used by models'}</small>
          </span>
        </div>
        <dl className="cat-summary-stats">
          <div>
            <dt>Models</dt>
            <dd className="num">{models.length}</dd>
          </div>
          <div>
            <dt>In memory</dt>
            <dd>{loaded.length ? <Live>{loaded.length === 1 ? loaded[0].name : `${loaded.length} models`}</Live> : <span className="cat-quiet">None</span>}</dd>
          </div>
          {updates.size > 0 && (
            <div>
              <dt>Updates</dt>
              <dd className="num cat-ember">{updates.size}</dd>
            </div>
          )}
        </dl>
        <span className="cat-summary-actions">
          {chatting.length > 1 && (
            <button type="button" className="btn" onClick={onCompare}>
              <GitCompare /> Compare two models
            </button>
          )}
          {settings.provider === 'ollama' && (
            <button type="button" className="btn quiet" disabled={checking} onClick={() => void check()}>
              <RefreshCw className={checking ? 'cat-spin' : undefined} />
              {checking ? 'Checking…' : 'Check for updates'}
            </button>
          )}
        </span>
      </div>

      <Note>{models.some(model=>model.name===activeModel)?`Selected: ${displayModelName(models.find(model=>model.name===activeModel)!)}`:`Selected model unavailable: ${activeModel}. Choose a model to resume chat or code.`}</Note>
      <Toolbar>
        <SearchField label="Find installed models" placeholder="Find a model or tag" value={query} onChange={setQuery} />
        <label className="cat-field">Sort <select value={sort} aria-label="Sort installed models" onChange={e=>setSort(e.target.value as typeof sort)}><option value="name">Name</option><option value="size">Largest first</option><option value="recent">Recently added</option></select></label>
        <button type="button" className="btn" onClick={() => void onRefresh().catch((error) => onToast(String(error), 'error'))}>
          <RefreshCw /> Refresh
        </button>
      </Toolbar>
      {present.length > 2 && <Pills label="Installed model category" items={present.map((id) => ({ id, label: categoryLabel(id) }))} value={category} onChange={setCategory} />}

      {filtered.length === 0 ? (
        <Note>
          <Search aria-hidden="true" /> No installed models match these filters.
        </Note>
      ) : (
        <ul className="cat-rows cat-installed-list">
          {filtered.map((model, index) => (
            <InstalledRow
              key={model.name}
              index={index}
              model={model}
              active={model.name === activeModel}
              settings={settings}
              update={updates.has(model.name)}
              onUse={onSelectModel}
              onRefresh={onRefresh}
              onPull={onPull}
              onToast={onToast}
            />
          ))}
        </ul>
      )}
      <ModelScores models={models} onToast={onToast} />
    </>
  );
}
