import { useMenuRoom } from '../lib/useMenuRoom';
import { useState } from 'react';
import { Brain, Check, ChevronDown, Download, Search, SlidersHorizontal, Sparkles, Zap } from 'lucide-react';
import type { CloudProviderId, Effort, InstalledModel } from '../../shared/types';
import { CLOUD, CLOUD_IDS, runsOnline } from '../../shared/models';
import { noteFor } from '../../shared/modelNotes';
import { tagsOfInstalled, tagWords } from '../../shared/modelTags';
import { formatBytes } from '../lib/utils';
import { Tags } from './ModelTags';
import { BrandIcon } from './BrandIcon';
import { BrandLogo } from './BrandLogo';

const EFFORTS: Array<[Effort, string, string]> = [
  ['low', 'Low', 'Answers straight away'],
  ['medium', 'Medium', 'Thinks when it helps'],
  ['high', 'High', 'Thinks carefully'],
  ['xhigh', 'Extra high', 'Slower, for hard work'],
  ['max', 'Max', 'The slowest and most thorough'],
];
const placeOf = (model: InstalledModel): CloudProviderId | 'local' | 'ollama' => model.cloud ?? (model.remote || runsOnline(model.name) ? 'ollama' : 'local');
const GROUPS: Array<[ReturnType<typeof placeOf>, string]> = [
  ['local', 'On this computer'],
  ['ollama', 'Sent to Ollama'],
  ...CLOUD_IDS.map((id): [CloudProviderId, string] => [id, CLOUD[id].name === CLOUD[id].company ? `Sent through ${CLOUD[id].name}` : `${CLOUD[id].name}, sent to ${CLOUD[id].company}`]),
];
/** How many models a group shows before "Show all" */
const SHORT = 5;

/** The nearest level that this model has, looking down first, as the server does. */
export function effortOf(model: InstalledModel | undefined, wanted: Effort): Effort | undefined {
  const levels = model?.efforts;
  if (!levels?.length) return undefined;
  const order = EFFORTS.map(([id]) => id);
  return [...levels].reverse().find((level) => order.indexOf(level) <= order.indexOf(wanted)) ?? levels[0];
}

export const effortLabel = (effort: Effort) => EFFORTS.find(([id]) => id === effort)![1];

/** Chooses the model for the open chat, how hard it thinks, and its speed. It opens upwards from the message box. */
export function ModelPicker({
  models,
  active,
  auto,
  effort,
  fast,
  disabled,
  onSelect,
  onAuto,
  onEffort,
  onFast,
  onManage,
  onPull,
}: {
  models: InstalledModel[];
  active: string;
  auto: boolean;
  effort: Effort;
  fast: boolean;
  disabled: boolean;
  onSelect: (name: string) => void;
  onAuto: () => void;
  onEffort: (effort: Effort) => void;
  onFast: () => void;
  onManage: () => void;
  /** Opens the versions to pull. Missing when the engine can't download */
  onPull?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { anchor, style } = useMenuRoom(open);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState<string[]>([]);
  const model = models.find((item) => item.name === active);
  const level = effortOf(model, effort);
  const levels = EFFORTS.filter(([id]) => model?.efforts?.includes(id));
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const pick = (run: () => void) => () => {
    close();
    run();
  };
  const tagsOf = (item: InstalledModel) => (item.cloud ? [] : tagsOfInstalled(item));
  // Typing "uncensored" or "vision" finds every model with that tag.
  const words = (item: InstalledModel) => `${item.label ?? ''} ${item.name}${tagWords(tagsOf(item))}`.toLowerCase();
  const found = models.filter((item) => words(item).includes(query.trim().toLowerCase()));
  return (
    <div ref={anchor} className="model-picker" onKeyDown={(event) => event.key === 'Escape' && close()}>
      <button
        type="button"
        aria-expanded={open}
        disabled={disabled}
        title={auto ? `Automatically selects the best model for each message. Active: ${model?.label ?? active}` : active}
        onClick={() => setOpen(!open)}
      >
        {!auto && <BrandLogo id={model?.cloud ?? active} name={model?.label ?? active} size={16} />}
        {fast && model?.fast && <Zap className="lit" aria-label="Fast" />}
        {auto ? <Sparkles className="picker-auto" aria-hidden="true" /> : <BrandIcon of={[active, model?.family, model?.cloud]} size={16} />}
        <b>{auto ? 'Auto' : (model?.label ?? active)}</b>
        {level && <small>{effortLabel(level)}</small>}
        <ChevronDown />
      </button>
      {open && (
        <>
          <button type="button" className="menu-shade" aria-label="Close menu" onClick={close} />
          <div className="menu picker-menu" style={style}>
            {models.length > 6 && (
              <label className="picker-search">
                <Search />
                <input autoFocus aria-label="Find a model" placeholder="Find a model or tag" value={query} onChange={(event) => setQuery(event.target.value)} />
              </label>
            )}
            <div className="picker-list custom-scroll">
              {!query && (
                <button type="button" onClick={pick(() => !auto && onAuto())}>
                  <Sparkles />
                  <span>Auto</span>
                  <small>Picks the best model automatically</small>
                  {auto && <Check />}
                </button>
              )}
              {GROUPS.map(([place, title]) => {
                const group = found.filter((item) => placeOf(item) === place);
                if (!group.length) return null;
                const short = !query && !all.includes(title) && group.length > SHORT + 1;
                const shown = short ? group.filter((item, index) => index < SHORT || item.name === active) : group;
                return (
                  <section key={title}>
                    <p className="muted">{title}</p>
                    {shown.map((item) => (
                      <button key={item.name} type="button" title={noteFor(item.name)?.about} onClick={pick(() => onSelect(item.name))}>
                        <BrandIcon of={[item.name, item.label, item.family, item.cloud]} size={18} className="picker-brand" fallback={<i data-cloud={place} data-loaded={item.loaded} />} />
                        <span>
                          {item.label ?? item.name}
                          <Tags tags={tagsOf(item).filter((tag) => tag.kind !== 'made' && tag.id !== 'online')} max={4} />
                        </span>
                        {place === 'local' && item.sizeBytes > 0 && <small>{formatBytes(item.sizeBytes)}</small>}
                        {!auto && active === item.name && <Check />}
                      </button>
                    ))}
                    {short && (
                      <button type="button" onClick={() => setAll([...all, title])}>
                        <i />
                        <small>Show all {group.length}</small>
                      </button>
                    )}
                  </section>
                );
              })}
              {!found.length && <p className="muted">You have no model with that name.</p>}
            </div>
            {level && (
              <fieldset className="effort" data-level={level}>
                <legend>
                  <Brain /> Effort <small>{levels.find(([id]) => id === level)?.[2]}</small>
                </legend>
                <div role="radiogroup" aria-label="Effort">
                  {levels.map(([id, label]) => (
                    <button key={id} type="button" role="radio" aria-checked={id === level} onClick={() => onEffort(id)}>
                      {label}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            {model?.fast && (
              <label className="setting">
                <span>
                  Fast mode
                  <small>Quicker answers at about twice the price.</small>
                </span>
                <input type="checkbox" role="switch" checked={fast} onChange={onFast} />
              </label>
            )}
            {onPull && (
              <button type="button" className="picker-manage" onClick={pick(onPull)}>
                <Download />
                <span>Pull a new model</span>
              </button>
            )}
            <button type="button" className="picker-manage" onClick={pick(onManage)}>
              <SlidersHorizontal />
              <span>Manage models</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
