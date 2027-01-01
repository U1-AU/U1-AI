import { useEffect, useId, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Box, ChevronsUpDown, Command, Keyboard, LayoutGrid, Monitor, Moon, Puzzle, Settings, Sun } from 'lucide-react';
import { openShortcuts } from './ShortcutsSheet';
import type { AppSettings } from '../../shared/types';
import { moveBetween } from '../lib/focus';
import { Keys } from './overlays/Keys';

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

const SPRING = { type: 'spring', stiffness: 520, damping: 34, mass: 0.7 } as const;

/** The button at the foot of the sidebar, and the menu it opens: settings, theme and the places you visit less often. */
export function AccountMenu(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const cardId = useId();
  useEffect(() => {
    if (!p.open) return;
    const away = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) p.onOpenChange(false);
    };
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
  const places = [
    ['Settings', Settings, p.onSettings, '⌘ ,'],
    ['Models', Box, p.onModels, ''],
    ['Plugins', Puzzle, p.onPlugins, ''],
    ['Library', LayoutGrid, p.onLibrary, ''],
  ] as const;
  const keys = [
    ['Command menu', Command, p.onShortcuts, '⌘ K'],
    ['Keyboard shortcuts', Keyboard, openShortcuts, '⌘ /'],
  ] as const;
  const item = ([label, Icon, run, hint]: (typeof places)[number] | (typeof keys)[number], index: number) => (
    <motion.button
      key={label}
      type="button"
      role="menuitem"
      className="ov-item"
      onClick={go(run)}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.025 * index, duration: 0.2 }}
    >
      <span className="ov-item-icon" aria-hidden="true">
        <Icon />
      </span>
      <span className="ov-item-label">{label}</span>
      {hint && <Keys keys={hint} />}
    </motion.button>
  );
  const busy = p.working > 0;

  return (
    <div className="acct" ref={box}>
      <AnimatePresence>
        {p.open && (
          <motion.div
            className="ov-surface ov-menu ov-acct"
            role="menu"
            aria-label="U1 menu"
            aria-describedby={cardId}
            onKeyDown={move}
            initial={{ opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97, transition: { duration: 0.14 } }}
            transition={SPRING}
          >
            <div className="ov-acct-card" id={cardId}>
              <span className="acct-orb" data-working={busy || undefined} aria-hidden="true">
                U1
              </span>
              <span className="ov-acct-who">
                <b>This computer</b>
                <small>{p.status}</small>
              </span>
              <span className="ov-acct-state" data-tone={!p.online ? 'bad' : busy ? 'aqua' : 'good'}>
                <i aria-hidden="true" />
                {!p.online ? 'Offline' : busy ? `${p.working} working` : 'Ready'}
              </span>
            </div>
            <div className="ov-sep" role="separator" />
            {places.map(item)}
            <div className="ov-sep" role="separator" />
            {keys.map((entry, index) => item(entry, index + places.length))}
            {p.onTheme && (
              <>
                <div className="ov-sep" role="separator" />
                <div className="ov-segment" role="group" aria-label="Theme">
                  {THEMES.map(([id, label, Icon]) => (
                    <button key={id} type="button" role="menuitemradio" aria-checked={p.theme === id} title={label} onClick={() => p.onTheme?.(id)}>
                      {p.theme === id && <motion.i layoutId="acct-theme" className="ov-segment-glow" transition={{ type: 'spring', stiffness: 520, damping: 36 }} />}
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
        <span className="acct-orb" data-on={p.online} data-working={busy || undefined} aria-hidden="true">
          U1
        </span>
        <span className="acct-who sb-label">
          <b>This computer</b>
          <small>{p.status}</small>
        </span>
        <ChevronsUpDown className="sb-label" />
      </button>
    </div>
  );
}
