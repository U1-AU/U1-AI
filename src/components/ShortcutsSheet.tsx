import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Keyboard, X } from 'lucide-react';
import { keepFocusIn, useReturnFocus } from '../lib/focus';

export const SHORTCUTS_EVENT = 'u1:shortcuts';
/** Opens the sheet from anywhere, such as a menu. */
export const openShortcuts = () => window.dispatchEvent(new Event(SHORTCUTS_EVENT));

const GROUPS: Array<[string, Array<[string, string]>]> = [
  ['Anywhere', [['⌘ K', 'Search chats, models and actions'], ['⌘ N', 'New chat or task'], ['⌘ ,', 'Settings'], ['⌘ B', 'Show or hide the sidebar'], ['⌘ /', 'This list of shortcuts'], ['⌘ .', 'Stop everything U1 is doing']]],
  ['Screens', [['⌘ 1', 'Chat'], ['⌘ 2', 'Code']]],
  ['In a chat', [['⌘ F', 'Find in this chat'], ['Enter', 'Send'], ['Shift Enter', 'New line'], ['/', 'Pick a skill'], ['Tab', 'Use the suggested next step'], ['Esc', 'Close a menu or dismiss a suggestion']]],
  ['Voice', [['⌥ ⇧ Space', 'Dictate into any app'], ['Control Esc', 'Stop U1 using this Mac']]],
];

/** Every keyboard shortcut on one sheet. */
export function ShortcutsSheet() {
  const [open, setOpen] = useState(false);
  const sheet = useRef<HTMLElement>(null);
  useReturnFocus(open, sheet);
  useEffect(() => {
    const show = () => setOpen(true);
    const key = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === '/') {
        if (document.querySelector('dialog[open]')) return;
        event.preventDefault();
        setOpen((now) => !now);
      } else if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener(SHORTCUTS_EVENT, show);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener(SHORTCUTS_EVENT, show);
      window.removeEventListener('keydown', key);
    };
  }, []);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="sheet-shade" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)}>
          <motion.section
            ref={sheet}
            className="shortcuts"
            role="dialog"
            aria-modal="true"
            aria-labelledby="shortcuts-title"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => keepFocusIn(event, sheet.current)}
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          >
            <header>
              <span className="settings-part-icon" aria-hidden="true"><Keyboard /></span>
              <h2 id="shortcuts-title">Keyboard shortcuts</h2>
              <button type="button" className="sb-icon-btn" aria-label="Close" autoFocus onClick={() => setOpen(false)}><X /></button>
            </header>
            <div className="shortcuts-groups">
              {GROUPS.map(([name, list]) => (
                <div key={name}>
                  <h3>{name}</h3>
                  <dl>
                    {list.map(([keys, what]) => (
                      <div key={keys}>
                        <dt>{what}</dt>
                        <dd>{keys.split(' ').map((part) => <kbd key={part}>{part}</kbd>)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
