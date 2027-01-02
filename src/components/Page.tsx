import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Maximize2, Minimize2, X } from 'lucide-react';
import { sounds } from '../lib/sounds';
import { SidebarButton, type DockTab } from './ChatHeader';

const TITLES: Record<Exclude<DockTab, 'canvas'>, [string, string]> = {
  bots: ['Bots', 'Create dedicated assistants, configure profiles, and schedule reviewed work.'],
  companion: ['U1 Companion', 'Your personal assistant, reminders, memory and activity.'],
  inbox: ['Inbox', 'What U1 finished, and what waits for you.'],
  mission: ['Mission Control', 'Safety switches, approvals, memory and a record of what U1 did.'],
  apps: ['Library', 'Tools, pictures, and apps and projects to explore.'],
  models: ['Models', 'What is on this computer, what you can pull, and cloud models with your own key.'],
  plugins: ['Plugins', 'Add skills, bots and connections to other apps.'],
  system: ['Settings', 'How U1 looks, what it may do, and how it looks after itself.'],
  analytics: ['Analytics', 'What you used U1 for. This stays on this computer.'],
};

const EASE = [0.2, 0.8, 0.2, 1] as const;

/** A whole screen in the middle, such as Models or Settings. */
export function Page({ tab, onOpenSidebar, onClose, children }: { tab: Exclude<DockTab, 'canvas'>; onOpenSidebar?: () => void; onClose: () => void; children: ReactNode }) {
  const [title, about] = TITLES[tab];
  useEffect(() => sounds.open(), []);
  return (
    <motion.section className="page" data-page={tab} aria-label={title} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.24, ease: EASE }}>
      <header>
        <SidebarButton onOpen={onOpenSidebar} />
        <div>
          <h1>{title}</h1>
          <p>{about}</p>
        </div>
        <button type="button" className="btn quiet" aria-label={`Close ${title}`} title="Back to the chat" onClick={onClose}>
          <X />
        </button>
      </header>
      <div className="page-body">{children}</div>
    </motion.section>
  );
}

/** A panel beside the chat that can be widened by dragging its edge. */
export function SidePanel({ open, title, onClose, children, inert }: { open: boolean; title: string; onClose: () => void; children: ReactNode; inert?: boolean }) {
  const [width, setWidth] = useState(() => Number(localStorage.getItem('u1:canvas-width')) || Math.round(Math.max(420, window.innerWidth * 0.4)));
  const [wide, setWide] = useState(false);
  const latest = useRef(width);
  const resize = (event: React.PointerEvent<HTMLDivElement>) => {
    const edge = event.currentTarget;
    edge.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => {
      latest.current = Math.round(Math.max(340, Math.min(window.innerWidth * 0.7, window.innerWidth - e.clientX)));
      setWidth(latest.current);
    };
    edge.addEventListener('pointermove', move);
    edge.addEventListener(
      'pointerup',
      () => {
        edge.removeEventListener('pointermove', move);
        localStorage.setItem('u1:canvas-width', String(latest.current));
      },
      { once: true },
    );
  };
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.aside className="side-panel" inert={inert} aria-label={title} data-wide={wide} initial={{ width: 0, opacity: 0 }} animate={{ width: wide ? '70vw' : width, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={{ duration: 0.3, ease: EASE }}>
          <div className="panel-resize" onPointerDown={resize} title="Drag to resize" />
          <div className="side-panel-body" style={{ width: wide ? '70vw' : width }}>
            <header>
              <strong>{title}</strong>
              <button type="button" aria-label={wide ? 'Make smaller' : 'Make larger'} title={wide ? 'Make smaller' : 'Make larger'} onClick={() => setWide(!wide)}>
                {wide ? <Minimize2 /> : <Maximize2 />}
              </button>
              <button type="button" aria-label={`Close ${title}`} title="Close" onClick={onClose}>
                <X />
              </button>
            </header>
            <div className="side-panel-content">{children}</div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
