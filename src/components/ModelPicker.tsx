import { ModelOfferBadges } from './ModelOfferBadges';
import { modelOffer } from '../../shared/modelOffers';
import { useDeviceFitContext } from '../lib/deviceFitContext';
import { DeviceFitBadge } from './DeviceFitBadge';
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { modelPickerPlacement } from '../../shared/modelPickerPlacement';
import { AnimatePresence, motion } from 'framer-motion';
import { moveBetween, radioKeys } from '../lib/focus';
import { Toggle } from '../ui';
import { Brain, Check, ChevronDown, Download, Search, SlidersHorizontal, Sparkles, Zap } from 'lucide-react';
import type { CloudProviderId, Effort, InstalledModel } from '../../shared/types';
import { CLOUD, CLOUD_IDS, runsOnline, displayModelName } from '../../shared/models';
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
  onClearApprovals,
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
  onClearApprovals?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const offerSettings=useDeviceFitContext()?.settings;
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [style,setStyle] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const place=()=>{
      if (!anchor.current) return;
      const p=modelPickerPlacement(anchor.current.getBoundingClientRect(),window.innerWidth,window.innerHeight,document.documentElement.classList.contains('mac-app')?44:0);
      setStyle({position:'fixed',left:p.left,width:p.width,maxHeight:p.maxHeight,top:p.top,bottom:p.bottom,right:'auto'});
    };
    place();
    window.addEventListener('resize',place);
    window.addEventListener('scroll',place,true);
    return ()=>{window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true)};
  },[open]);
  const [query, setQuery] = useState('');
  const [all, setAll] = useState<string[]>([]);
  const model = models.find((item) => item.name === active);
  const selectedLabel = displayModelName(model ?? { name: active });
  const level = effortOf(model, effort);
  const levels = EFFORTS.filter(([id]) => model?.efforts?.includes(id));
  const close = () => {
    setOpen(false);
    setQuery('');
    trigger.current?.focus({preventScroll:true});
  };
  const pick = (run: () => void) => () => {
    close();
    run();
  };
  const tagsOf = (item: InstalledModel) => (item.cloud ? [] : tagsOfInstalled(item));
  // Typing "uncensored" or "vision" finds every model with that tag.
  const words = (item: InstalledModel) => `${displayModelName(item)} ${item.name} ${item.usageCost ?? ''} ${modelOffer({...item,licenceOrigin:'engine'},offerSettings).labels.map(t=>t.label).join(' ')} ${tagWords(tagsOf(item))}`.toLowerCase();
  const found = models.filter((item) => words(item).includes(query.trim().toLowerCase()));
  const move = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    moveBetween(event, [...event.currentTarget.querySelectorAll<HTMLElement>('.ov-picker-list .ov-item, .ov-picker-foot .ov-item')]);
  };
  return (
    <div ref={anchor} className="model-picker" onKeyDown={(event) => event.key === 'Escape' && close()}>
      <button
        type="button"
        ref={trigger}
        aria-label="Select model"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        title={auto ? `Recommends a model for each message and asks before switching. Active: ${selectedLabel}` : active}
        onClick={() => setOpen(!open)}
      >
        {fast && model?.fast && <Zap className="lit" aria-label="Fast" />}
        {auto ? <Sparkles className="picker-auto" aria-hidden="true" /> : <BrandIcon of={[active, model?.label, model?.family, model?.cloud]} size={16} fallback={<BrandLogo id={model?.cloud ?? active} name={selectedLabel} size={16} />} />}
        <b>{auto ? `Auto · ${selectedLabel}` : selectedLabel}{!model ? ' · unavailable' : ''}</b>
        {level && <small>{effortLabel(level)}</small>}
        <ChevronDown />
      </button>
      {createPortal(<AnimatePresence>
        {open && (
          <>
            <button type="button" className="ov-shade" aria-label="Close menu" onClick={close} />
            <motion.div
              className="ov-surface ov-menu ov-picker ov-model-portal"
              role="dialog" aria-label="Choose model"
              style={style}
              onKeyDown={move}
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98, transition: { duration: 0.13 } }}
              transition={{ type: 'spring', stiffness: 520, damping: 36 }}
            >
              {models.length > 0 && (
                <label className="ov-search">
                  <Search aria-hidden="true" />
                  <input autoFocus aria-label="Find a model" placeholder="Find a model or tag" value={query} onChange={(event) => setQuery(event.target.value)} />
                </label>
              )}
              <div className="ov-picker-list custom-scroll">
                {!query && (
                  <button type="button" className="ov-item" aria-current={auto || undefined} onClick={pick(() => !auto && onAuto())}>
                    <span className="ov-item-icon ov-item-auto" aria-hidden="true">
                      <Sparkles />
                    </span>
                    <span className="ov-item-label">
                      Auto
                      <small>Recommends a model and asks before switching</small>
                    </span>
                    {auto && <Check className="ov-item-check" />}
                  </button>
                )}
                {GROUPS.map(([place, title]) => {
                  const group = found.filter((item) => placeOf(item) === place);
                  if (!group.length) return null;
                  const short = !query && !all.includes(title) && group.length > SHORT + 1;
                  const shown = short ? group.filter((item, index) => index < SHORT || item.name === active) : group;
                  return (
                    <section key={title} className="ov-group">
                      <p className="ov-group-title">{title}</p>
                      {shown.map((item) => (
                        <button key={item.name} type="button" className="ov-item" aria-current={(!auto && active === item.name) || undefined} title={noteFor(item.name)?.about} onClick={pick(() => onSelect(item.name))}>
                          <span className="ov-item-icon" aria-hidden="true">
                            <BrandIcon of={[item.name, item.label, item.family, item.cloud]} size={16} fallback={<i className="ov-model-dot" data-cloud={place} />} />
                            {item.loaded && <i className="ov-loaded" title="In memory" />}
                          </span>
                          <span className="ov-item-label">
                            <span className="ov-item-name">{displayModelName(item)}</span>
                            <ModelOfferBadges {...item} licenceOrigin="engine" />
                            <Tags tags={tagsOf(item).filter((tag) => tag.kind !== 'made' && tag.id !== 'online')} max={3} />
                            <DeviceFitBadge name={item.name} sizeBytes={item.sizeBytes} installed={place==='local'} remote={place!=='local'} />
                          </span>
                          {place === 'local' && item.sizeBytes > 0 && <small className="ov-item-meta num">{formatBytes(item.sizeBytes)}</small>}
                          {!auto && active === item.name && <Check className="ov-item-check" />}
                        </button>
                      ))}
                      {short && (
                        <button type="button" className="ov-item ov-item-more" onClick={() => setAll([...all, title])}>
                          <span className="ov-item-icon" aria-hidden="true">
                            <ChevronDown />
                          </span>
                          <span className="ov-item-label">Show all {group.length}</span>
                        </button>
                      )}
                    </section>
                  );
                })}
                {!found.length && <p className="ov-none">You have no model with that name.</p>}
              </div>
              {level && (
                <fieldset className="ov-effort" data-level={level}>
                  <legend>
                    <Brain aria-hidden="true" /> Effort <small>{levels.find(([id]) => id === level)?.[2]}</small>
                  </legend>
                  <div className="ov-segment" role="radiogroup" aria-label="Effort" onKeyDown={radioKeys}>
                    {levels.map(([id, label]) => (
                      <button key={id} type="button" role="radio" aria-checked={id === level} tabIndex={id === level ? 0 : -1} onClick={() => onEffort(id)}>
                        {id === level && <motion.i layoutId="picker-effort" className="ov-segment-glow" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}
              {model?.fast && (
                <div className="ov-picker-fast">
                  <Toggle checked={fast} onChange={() => onFast()} label="Fast mode" hint="Quicker answers at about twice the price." />
                </div>
              )}
              <div className="ov-picker-foot">
                {onClearApprovals && <button type="button" className="ov-item" onClick={pick(onClearApprovals)}><span className="ov-item-icon" aria-hidden="true"><SlidersHorizontal /></span><span className="ov-item-label">Clear model approvals</span></button>}
                {onPull && (
                  <button type="button" className="ov-item" onClick={pick(onPull)}>
                    <span className="ov-item-icon" aria-hidden="true">
                      <Download />
                    </span>
                    <span className="ov-item-label">Pull a new model</span>
                  </button>
                )}
                <button type="button" className="ov-item" onClick={pick(onManage)}>
                  <span className="ov-item-icon" aria-hidden="true">
                    <SlidersHorizontal />
                  </span>
                  <span className="ov-item-label">Manage models</span>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>,document.body)}
    </div>
  );
}
