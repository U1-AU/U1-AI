import { useState, type FormEvent } from 'react';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { displayModelName } from '../../../../shared/models';
import type { BotDomain } from '../../../../shared/botDomains';
import { BOT_JOB_TITLES, botProfileCategory, botProfileBio } from '../../../../shared/botIdentity';
import { Panel } from '../../../ui';

export interface Draft {
  id?: string;
  name: string;
  description: string;
  instructions: string;
  model?: string;
  hue?: number;
  category?: BotDomain;
  jobTitle?: string;
  bio?: string;
  artworkSeed?: string;
  /** Something to know about a downloaded skill, and where it came from */
  note?: string;
  link?: string;
  from?:{link:string;pack?:string};
}

export const EMPTY: Draft = { name: '', description: '', instructions: '' };

/** Writes or changes a plugin, a skill or a bot. A downloaded skill is read here before it is saved. */
export function Editor({
  title,
  draft,
  models,
  onSave,
  onCancel,
}: {
  title: string;
  draft: Draft;
  /** Given for bots, which can have their own model */
  models?: Array<{ name: string; label?: string }>;
  onSave: (draft: Draft) => Promise<void>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(draft);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    await onSave(value);
    setBusy(false);
  };
  return (
    <div className="cat-editor">
      <button type="button" className="btn quiet cat-back" onClick={onCancel}>
        <ArrowLeft /> Back
      </button>
      <Panel title={title}>
        {draft.link && (
          <p className="cat-callout" data-tone="ember">
            Read this before you save it, because a skill steers what the model does.{' '}
            <a className="link" href={draft.link} target="_blank" rel="noreferrer">
              See it on GitHub <ExternalLink />
            </a>
          </p>
        )}
        {draft.note && <p className="cat-callout">{draft.note}</p>}
        <form className="cat-form" onSubmit={(event) => void submit(event)}>
          <label>
            Name
            <input className="cat-field" autoFocus required maxLength={60} value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} />
          </label>
          {models && <label>
            Job title
            <input className="cat-field" required maxLength={80} value={value.jobTitle ?? BOT_JOB_TITLES[botProfileCategory(value)]} onChange={event=>setValue({...value,jobTitle:event.target.value})} />
          </label>}
          {models && <label>
            Profile bio
            <textarea aria-label="Profile bio" className="cat-field" rows={3} maxLength={280} value={value.bio ?? botProfileBio(value)} onChange={event=>setValue({...value,bio:event.target.value})} />
          </label>}
          <label>
            What it does
            <input className="cat-field" maxLength={200} value={value.description} onChange={(event) => setValue({ ...value, description: event.target.value })} />
          </label>
          <label>
            Instructions
            <textarea className="cat-field cat-mono" required rows={9} maxLength={12000} value={value.instructions} onChange={(event) => setValue({ ...value, instructions: event.target.value })} />
          </label>
          {models && (
            <label>
              Model
              <select className="cat-select" value={value.model ?? ''} onChange={(event) => setValue({ ...value, model: event.target.value || undefined })}>
                <option value="">The one in use</option>
                {models.map((model) => (
                  <option key={model.name} value={model.name}>
                    {displayModelName(model)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="cat-form-actions">
            <button className="btn primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className="btn quiet" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </form>
      </Panel>
    </div>
  );
}
