import { ModelOfferBadges } from '../../ModelOfferBadges';
import { DeviceFitBadge } from '../../DeviceFitBadge';
import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Copy, Power, RefreshCw, Trash2 } from 'lucide-react';
import type { AppSettings, InstalledModel, ModelDetailsInfo } from '../../../../shared/types';
import { displayModelName } from '../../../../shared/models';
import { compressionWords, contextWords, licenceWords, supportsChat, tagsOfInstalled } from '../../../../shared/modelTags';
import { api } from '../../../lib/api';
import { formatBytes } from '../../../lib/utils';
import { Badge } from '../../../ui';
import { ModelFacts, Tags } from '../../ModelTags';
import { WhatItIsLike } from '../../WhatItIsLike';
import { errorText } from '../discover';
import { sure } from '../../Sure';
import { Live, LogoTile } from '../parts';

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

/** Changes the way a model answers, saved as itself or as a copy under a new name. */
function CustomiseForm({ model, details, settings, onDone, onToast }: { model: string; details: ModelDetailsInfo; settings: AppSettings; onDone: () => Promise<void>; onToast: Toast }) {
  const [draft, setDraft] = useState({
    name: model,
    system: details.system || '',
    temperature: String(details.temperature ?? settings.temperature),
    topP: String(details.topP ?? 0.9),
    numCtx: String(details.numCtx ?? (settings.contextLimit || 8192)),
  });
  const [saving, setSaving] = useState(false);
  const set = (key: keyof typeof draft) => (event: { target: { value: string } }) => setDraft({ ...draft, [key]: event.target.value });
  return (
    <form
      className="cat-form"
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
          onToast(errorText(error), 'error');
        } finally {
          setSaving(false);
        }
      }}
    >
      <h4>Change how it answers</h4>
      <label>
        Save as
        <input className="cat-field" required value={draft.name} onChange={set('name')} />
        <small>Keep the name to change this model, or enter a new one to make a copy.</small>
      </label>
      <label>
        Instructions it always follows
        <textarea className="cat-field" rows={3} value={draft.system} onChange={set('system')} />
      </label>
      <div className="cat-form-pair">
        <label>
          Randomness
          <input className="cat-field" type="number" min={0} max={2} step={0.05} required value={draft.temperature} onChange={set('temperature')} />
        </label>
        <label>
          Word variety
          <input className="cat-field" type="number" min={0.05} max={1} step={0.05} required value={draft.topP} onChange={set('topP')} />
        </label>
      </div>
      <div className="cat-form-actions">
        <button className="btn primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save model'}
        </button>
      </div>
    </form>
  );
}

/** One model on this computer: its logo, size and state, and what can be done with it. */
export function InstalledRow({
  model,
  index,
  active,
  settings,
  update,
  onUse,
  onRefresh,
  onPull,
  onToast,
}: {
  model: InstalledModel;
  index: number;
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
  const engine = settings.provider === 'ollama';
  const localEngine = engine && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/?$/.test(settings.ollamaUrl) && !model.remote && !model.cloud;
  const toggle = () => {
    setOpen(!open);
    if (open || !engine) return;
    api.inspectModel(model.name).then(setDetails, (error) => onToast(errorText(error), 'error'));
  };
  const act = (work: () => Promise<unknown>, done: string) => async () => {
    setBusy(true);
    try {
      await work();
      await onRefresh();
      onToast(done, 'success');
    } catch (error) {
      onToast(errorText(error), 'error');
    } finally {
      setBusy(false);
    }
  };
  const facts = [model.sizeBytes > 0 && formatBytes(model.sizeBytes), model.parameterSize, model.quantization].filter(Boolean) as string[];
  const compression = model.quantization && compressionWords(model.quantization);
  const context = details?.maxContext ?? model.maxContext;
  const copy = () => {
    const name = prompt('Name for the copy', '')?.trim();
    if (!name || name === model.name) return;
    void act(() => api.copyModel(model.name, name), `Saved a copy as ${name}`)();
  };
  return (
    <motion.li
      className="cat-row cat-installed"
      data-open={open || undefined}
      data-active={(active && chats) || undefined}
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 440, damping: 34, delay: Math.min(index, 10) * 0.03 }}
    >
      <div className="cat-row-main">
        <button type="button" className="cat-row-open" aria-expanded={open} onClick={toggle}>
          <LogoTile of={[model.name, model.label, model.family, model.cloud]} size="l" />
          <span className="cat-row-name">
            <b title={model.name}>{displayModelName(model)}</b>
            <small className="cat-facts">
              {facts.length ? facts.map((fact) => <span key={fact}>{fact}</span>) : <span>{chats ? 'Available through the engine' : 'For search and retrieval'}</span>}
            </small>
          </span>
          <ChevronDown className="cat-row-chevron" aria-hidden="true" />
        </button>
        <span className="cat-row-badges">
          {model.loaded && <Live>In memory</Live>}
          <Tags tags={tags} max={3} />
          <ModelOfferBadges {...model} licence={details?.licence??model.licence} licenceOrigin="engine" />
          <DeviceFitBadge name={model.name} sizeBytes={model.sizeBytes} installed={!model.remote&&!model.cloud} remote={Boolean(model.remote||model.cloud)} />
        </span>
        <span className="cat-row-actions">
          {update && (
            <button type="button" className="btn" onClick={() => void onPull(model.name)}>
              <RefreshCw /> Update
            </button>
          )}
          {localEngine && (
            <button type="button" className="btn quiet danger" aria-label={`Delete ${model.name}`} disabled={busy||model.loaded} title={model.loaded?'Unload the model first':'Remove model files; chats remain'} onClick={async()=>{
              if(await sure(`Delete ${model.name}?`,'Delete model','This removes its local model files. Chats and settings are kept. You can download it again.'))await act(()=>api.deleteLocalModel(model.name),`Deleted ${model.name}`)();
            }}><Trash2 /> Delete</button>
          )}
          {!chats ? (
            <Badge>Search only</Badge>
          ) : active ? (
            <Badge tone="iris" dot>
              Selected
            </Badge>
          ) : (
            <button type="button" className="btn" onClick={() => onUse(model.name)}>
              Use
            </button>
          )}
        </span>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="cat-row-more" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 36 }}>
            <div className="cat-row-more-inner">
              {chats && <WhatItIsLike model={model.name} />}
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
              {engine && (
                <>
                  <p className="cat-row-tools">
                    {chats && (
                      <button
                        type="button"
                        className="btn quiet"
                        disabled={busy}
                        onClick={model.loaded ? act(() => api.unloadModel(model.name), 'Removed from memory') : act(() => api.loadModel(model.name), 'Ready to answer')}
                      >
                        <Power /> {model.loaded ? 'Remove from memory' : 'Load now'}
                      </button>
                    )}
                    <button type="button" className="btn quiet" disabled={busy} onClick={copy}>
                      <Copy /> Save a copy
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
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}
