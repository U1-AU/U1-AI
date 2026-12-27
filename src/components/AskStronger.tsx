import { useState } from 'react';
import { Send, X } from 'lucide-react';
import { handoffText, likelyCost } from '../../shared/handoff';
import { runsOnline } from '../../shared/models';
import { money } from '../../shared/prices';
import type { Conversation, InstalledModel } from '../../shared/types';
import { ModelSelect } from './ModelSelect';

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
    <dialog
      className="editor ask-stronger"
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      onCancel={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSend(model, text.trim());
        }}
      >
        <h2>
          Get a second opinion
          <button type="button" title="Close" onClick={onClose}>
            <X />
          </button>
        </h2>
        <p>{online ? 'It gets only the text below, not the rest of this chat. Take out anything that should stay on this computer.' : 'Another model on this computer reads the text below and answers on its own. Nothing leaves this computer.'}</p>
        <label>
          Model
          <ModelSelect label="Model" models={models} value={model} onChange={setModel} />
        </label>
        <label>
          What it gets
          <textarea rows={14} required maxLength={100_000} spellCheck={false} value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <footer>
          <small>{!online ? 'Free.' : cost === undefined ? 'U1 does not know the price of this model.' : `Probably about ${money(cost)}.`}</small>
          <button className="save" disabled={!text.trim()}>
            <Send /> Send
          </button>
        </footer>
      </form>
    </dialog>
  );
}
