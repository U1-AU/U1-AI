import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Eye, Hand, PencilLine, Zap, type LucideIcon } from 'lucide-react';
import { moveBetween } from '../../lib/focus';

export type Permission = 'ask' | 'edits' | 'auto' | 'plan';

const OPTIONS: Array<[Permission, string, string, LucideIcon]> = [
  ['ask', 'Ask first', 'U1 asks before every edit and command.', Hand],
  ['edits', 'Accept edits', 'U1 saves file edits without asking. It still asks before deletions, commands and hidden files.', PencilLine],
  ['auto', 'Work by itself', 'U1 edits files, builds and tests without asking. It still asks before it deletes, moves or commits, goes online, or does something risky. Commands need the macOS sandbox for this.', Zap],
  ['plan', 'Plan only', 'U1 can read files but cannot change anything.', Eye],
];

/** What U1 may do in the folder, as a menu that says what each choice means. */
export function PermissionPicker({
  value,
  disabled,
  onChange,
}: {
  value: Permission;
  disabled: boolean;
  onChange: (value: Permission) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [, label, hint, Icon] = OPTIONS.find(([id]) => id === value) ?? OPTIONS[0];
  // A run that starts while the menu is open closes it, as the old disabled dropdown did.
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // The keyboard goes back to the button that opened the menu.
      if (box.current?.contains(document.activeElement)) button.current?.focus();
      setOpen(false);
    };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    box.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div className="chat-permission" ref={box} data-value={value}>
      <button ref={button} type="button" className="chat-pill" data-open={open || undefined} aria-label={`What U1 may do: ${label}`} aria-haspopup="menu" aria-expanded={open} title={hint} disabled={disabled} onClick={() => setOpen(!open)}>
        <Icon aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown className="chat-pill-chevron" aria-hidden="true" />
      </button>
      <AnimatePresence>
        {open && !disabled && (
          <motion.div
            className="chat-pop chat-permission-menu"
            role="menu"
            aria-label="What U1 may do"
            onKeyDown={(event) => {
              if (event.key === 'Tab') return setOpen(false);
              moveBetween(event, [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])]);
            }}
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 520, damping: 34 }}
          >
            {OPTIONS.map(([id, name, about, ItemIcon]) => (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={id === value}
                onClick={() => {
                  button.current?.focus();
                  onChange(id);
                  setOpen(false);
                }}
              >
                <span className="chat-opts-icon" aria-hidden="true"><ItemIcon /></span>
                <span>
                  <b>{name}</b>
                  <small>{about}</small>
                </span>
                {id === value && <Check className="chat-permission-check" aria-hidden="true" />}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
