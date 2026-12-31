import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { SmilePlus } from 'lucide-react';
import { REACTIONS, type Reaction } from '../../../shared/types';
import { moveBetween } from '../../lib/focus';

/** What each reaction is called, for screen readers and tooltips */
const REACTION_NAMES: Record<Reaction, string> = { '👍': 'Thumbs up', '❤️': 'Love', '😂': 'Funny', '🤯': 'Mind blown', '🔥': 'Fire', '👀': 'Looking' };

/** The emoji reactions under an answer. The chosen one stays; the rest open on a press. */
export function ReactionBar({ current, onPick }: { current?: Reaction; onPick: (reaction: Reaction | null) => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    // The keyboard starts on the chosen reaction, or the first.
    if (open) (picker.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? picker.current?.querySelector<HTMLElement>('button'))?.focus();
  }, [open]);
  /** Closes the picker; if the keyboard was in it, it goes back to the button that opened it. */
  const close = () => {
    if (picker.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(false);
  };
  return (
    <span
      className="chat-reactions"
      onMouseLeave={() => open && close()}
      onBlur={(event) => open && !event.currentTarget.contains(event.relatedTarget as Node | null) && setOpen(false)}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === 'Escape') {
          event.stopPropagation();
          close();
        } else if (picker.current?.contains(document.activeElement)) {
          moveBetween(event, [...picker.current.querySelectorAll<HTMLElement>('button')], 'both');
        }
      }}
    >
      {current && (
        <motion.button key={current} type="button" className="chat-reaction-chosen" aria-label={`Remove reaction: ${REACTION_NAMES[current]}`} title="Remove reaction" initial={{ scale: 0.3, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 600, damping: 18 }} onClick={() => onPick(null)}>
          {current}
        </motion.button>
      )}
      <button ref={trigger} type="button" className="chat-act" title="React" aria-label="React to this answer" aria-haspopup="menu" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        <SmilePlus />
      </button>
      <AnimatePresence>
        {open && (
          <motion.span ref={picker} className="chat-reaction-pick" role="menu" aria-label="Reactions" initial={{ opacity: 0, y: 8, scale: 0.88 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 4, scale: 0.95 }} transition={{ type: 'spring', stiffness: 520, damping: 30 }}>
            {REACTIONS.map((reaction, index) => (
              <motion.button
                key={reaction}
                type="button"
                role="menuitemradio"
                aria-label={REACTION_NAMES[reaction]}
                title={REACTION_NAMES[reaction]}
                aria-checked={current === reaction}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.025, type: 'spring', stiffness: 520, damping: 26 }}
                whileHover={{ scale: 1.3, y: -3 }}
                whileTap={{ scale: 0.9 }}
                onClick={() => {
                  close();
                  onPick(current === reaction ? null : reaction);
                }}
              >
                {reaction}
              </motion.button>
            ))}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
