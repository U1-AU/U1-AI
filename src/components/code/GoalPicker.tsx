import { useState } from 'react';
import { Check, Target, TriangleAlert } from 'lucide-react';
import type { ChatGoal } from '../../../shared/types';
import { useMenuRoom } from '../../lib/useMenuRoom';

const STATES: Record<ChatGoal['state'], string> = {
  open: 'U1 keeps working until this command succeeds.',
  met: 'Reached. The next message checks it again.',
  gave_up: 'Not reached. Send a message to try again.',
};

/** Lets U1 go on by itself until a check of the person succeeds. */
export function GoalPicker({ goal, disabled, onChange }: { goal?: ChatGoal; disabled: boolean; onChange: (goal: Pick<ChatGoal, 'command' | 'limit'> | null) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [command, setCommand] = useState(goal?.command ?? '');
  const [limit, setLimit] = useState(goal?.limit ?? 8);
  const [busy, setBusy] = useState(false);
  const { anchor, style } = useMenuRoom(open);
  const save = async (next: Pick<ChatGoal, 'command' | 'limit'> | null) => {
    setBusy(true);
    if (await onChange(next)) setOpen(false);
    setBusy(false);
  };
  const Icon = goal?.state === 'met' ? Check : goal?.state === 'gave_up' ? TriangleAlert : Target;
  return (
    <div ref={anchor} className="chat-goal" onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}>
      <button
        type="button"
        className="chat-pill"
        data-open={open || undefined}
        data-state={goal?.state}
        aria-expanded={open}
        title={goal ? `${goal.command}\n${STATES[goal.state]}` : 'Let U1 work until a check succeeds'}
        onClick={() => {
          setCommand(goal?.command ?? '');
          setLimit(goal?.limit ?? 8);
          setOpen(!open);
        }}
      >
        <Icon aria-hidden="true" /> {goal ? <span className="chat-pill-text">{goal.command}</span> : 'Goal'}
      </button>
      {open && (
        <>
          <button type="button" className="chat-shade" aria-label="Close menu" onClick={() => setOpen(false)} />
          <form
            className="chat-pop chat-goal-form"
            style={style}
            onSubmit={(event) => {
              event.preventDefault();
              void save({ command: command.trim(), limit });
            }}
          >
            <label>
              Work until this command succeeds
              <input required autoFocus spellCheck={false} maxLength={500} placeholder="npm test" value={command} onChange={(event) => setCommand(event.target.value)} />
              <small>{goal ? STATES[goal.state] : 'U1 runs it when it thinks it is done, and goes on when it fails. The check runs without asking. Your approval rules stay as they are.'}</small>
            </label>
            <label>
              Give up after
              <select value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
                {[...new Set([3, 8, 15, 30, limit])].sort((a, b) => a - b).map((tries) => (
                  <option key={tries} value={tries}>
                    {tries} tries
                  </option>
                ))}
              </select>
            </label>
            <div className="chat-goal-actions">
              <button className="btn primary" disabled={busy || disabled}>
                {goal ? 'Save' : 'Set goal'}
              </button>
              {goal && (
                <button type="button" className="btn quiet" disabled={busy || disabled} onClick={() => void save(null)}>
                  Remove
                </button>
              )}
            </div>
          </form>
        </>
      )}
    </div>
  );
}
