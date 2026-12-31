import { useState } from 'react';
import { Scale, Send } from 'lucide-react';
import { handoffText, likelyCost } from '../../shared/handoff';
import { runsOnline } from '../../shared/models';
import { money } from '../../shared/prices';
import type { Conversation, InstalledModel } from '../../shared/types';
import { ModelChoice as ModelSelect } from './overlays/ModelChoice';
import { Sheet } from './overlays/Sheet';

/** Asks another model about the last answer, and shows exactly what it gets before anything is sent. */
export function AskStronger({
  conversation,
  models,
  onSend,
  onClose,
}: {
  conversation: Conversation;
  /** Every other model, those on this computer first */
  models: InstalledModel[];
  onSend: (model: string, text: string) => void;
  onClose: () => void;
}) {
  const [model, setModel] = useState(models[0].name);
  const [text, setText] = useState(() => handoffText(conversation));
  const cost = likelyCost(model, text);
  const online = runsOnline(model);
  return (
    <Sheet
      title="Get a second opinion"
      icon={Scale}
      about={online ? 'It gets only the text below, not the rest of this chat. Take out anything that should stay on this computer.' : 'Another model on this computer reads the text below and answers on its own. Nothing leaves this computer.'}
      size="l"
      className="ov-ask"
      focus="textarea"
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        onSend(model, text.trim());
      }}
      footer={
        <>
          <span className="ov-foot-note" data-tone={online ? 'ember' : 'aqua'}>
            {!online ? 'Free.' : cost === undefined ? 'U1 does not know the price of this model.' : `Probably about ${money(cost)}.`}
          </span>
          <button type="button" className="btn quiet" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!text.trim()}>
            <Send /> Send
          </button>
        </>
      }
    >
      <div className="ov-field">
        <span className="ov-field-label">Model</span>
        <ModelSelect label="Model" models={models} value={model} onChange={setModel} />
      </div>
      <label className="ov-field">
        <span className="ov-field-label">What it gets</span>
        <textarea className="ov-textarea custom-scroll" rows={14} required maxLength={100_000} spellCheck={false} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
    </Sheet>
  );
}
