import { useEffect, useId, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Box, ChevronsUpDown, Command, Keyboard, LayoutGrid, Monitor, Moon, Puzzle, Settings, Sun } from 'lucide-react';
import { openShortcuts } from './ShortcutsSheet';
import type { AppSettings } from '../../shared/types';
import { moveBetween } from '../lib/focus';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: string;
  online: boolean;
  working: number;
  slim: boolean;
  theme?: AppSettings['theme'];
  onTheme?: (theme: AppSettings['theme']) => void;
  onSettings: () => void;
  onModels: () => void;
  onPlugins: () => void;
  onLibrary: () => void;
  onShortcuts: () => void;
}

const THEMES = [
  ['light', 'Light', Sun],
  ['dark', 'Dark', Moon],
  ['system', 'System', Monitor],
] as const;

/** The button at the foot of the sidebar, and the menu it opens: settings, theme and the places you visit less often. */
export function AccountMenu(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const cardId = useId();
  useEffect(() => {
    if (!p.open) return;
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) p.onOpenChange(false); };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // The keyboard goes back to the button that opened the menu.
      if (box.current?.contains(document.activeElement)) button.current?.focus();
      p.onOpenChange(false);
    };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    // The first item takes the keyboard, so arrows and Enter work at once.
    box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key);
    };
  }, [p.open]);
  const go = (run: () => void) => () => {
    // The keyboard rests on the menu's button, unless what runs takes it elsewhere.
    button.current?.focus();
    p.onOpenChange(false);
    run();
  };
  const move = (event: React.KeyboardEvent) => {
    // Tab leaves the menu, and the menu closes behind it.
    if (event.key === 'Tab') return p.onOpenChange(false);
    moveBetween(event, [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]') ?? [])]);
  };
  const items = [
    ['Settings', Settings, p.onSettings, '⌘,'],
    ['Models', Box, p.onModels, ''],
    ['Plugins', Puzzle, p.onPlugins, ''],
    ['Library', LayoutGrid, p.onLibrary, ''],
    ['Search and commands', Command, p.onShortcuts, '⌘K'],
    ['Keyboard shortcuts', Keyboard, openShortcuts, '⌘/'],
  ] as const;

  return (
    <div className="acct" ref={box}>
      <AnimatePresence>
        {p.open && (
          <motion.div
            className="acct-menu"
            role="menu"
            aria-label="U1 menu"
            aria-describedby={cardId}
            onKeyDown={move}
            initial={{ opacity: 0, y: 8, scale: 0.96, filter: 'blur(4px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: 6, scale: 0.97, filter: 'blur(3px)' }}
            transition={{ type: 'spring', stiffness: 520, damping: 34, mass: 0.7 }}
          >
            <div className="acct-card" id={cardId}>
              <span className="acct-orb" data-working={p.working > 0 || undefined} aria-hidden="true">U1</span>
              <span>
                <b>This computer</b>
                <small>{p.status}</small>
              </span>
            </div>
            <div className="acct-sep" role="separator" />
            {items.map(([label, Icon, run, keys], index) => (
              <motion.button
                key={label}
                type="button"
                role="menuitem"
                className="acct-item"
                onClick={go(run)}
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.03 * index, duration: 0.18 }}
              >
                <Icon />
                <span>{label}</span>
                {keys && <kbd>{keys}</kbd>}
              </motion.button>
            ))}
            {p.onTheme && (
              <>
                <div className="acct-sep" role="separator" />
                <div className="acct-theme" role="group" aria-label="Theme">
                  {THEMES.map(([id, label, Icon]) => (
                    <button key={id} type="button" role="menuitemradio" aria-checked={p.theme === id} title={label} onClick={() => p.onTheme?.(id)}>
                      {p.theme === id && <motion.i layoutId="acct-theme" transition={{ type: 'spring', stiffness: 520, damping: 36 }} />}
                      <Icon />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <button
        ref={button}
        type="button"
        className="acct-button"
        aria-haspopup="menu"
        aria-expanded={p.open}
        aria-label={p.slim ? `This computer: ${p.status}` : undefined}
        title={p.slim ? `This computer: ${p.status}` : undefined}
        onClick={() => p.onOpenChange(!p.open)}
      >
        <span className="acct-orb" data-on={p.online} data-working={p.working > 0 || undefined} aria-hidden="true">U1</span>
        <span className="acct-who sb-label">
          <b>This computer</b>
          <small>{p.status}</small>
        </span>
        <ChevronsUpDown className="sb-label" />
      </button>
    </div>
  );
}
