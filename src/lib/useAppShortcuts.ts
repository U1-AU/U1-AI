import { useEffect, useRef } from 'react';
import type { StudioView } from '../components/ChatHeader';

export interface AppShortcutHandlers {
  onTogglePalette: () => void;
  onStartFind: () => void;
  onToggleSidebar: () => void;
  onNewChat: () => void;
  onStopAll: () => void;
  onSelectStudioView: (view: StudioView) => void;
  /** Opens Settings, as in other Mac apps */
  onSettings?: () => void;
}

export function useAppShortcuts(handlers: AppShortcutHandlers): void {
  const latest = useRef(handlers);
  latest.current = handlers;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      if (!e.metaKey && !e.ctrlKey) return;
      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        latest.current.onTogglePalette();
      } else if (key === 'f') {
        // A file that is being edited has its own search.
        if (!document.querySelector('main .turn') || (e.target as HTMLElement).closest?.('.file-editor')) return;
        e.preventDefault();
        latest.current.onStartFind();
        window.dispatchEvent(new Event('u1:find'));
      } else if (key === 'b') {
        e.preventDefault();
        latest.current.onToggleSidebar();
      } else if (key === 'n') {
        e.preventDefault();
        latest.current.onNewChat();
      } else if (e.key === '.') {
        e.preventDefault();
        latest.current.onStopAll();
      } else if (e.key === ',' && latest.current.onSettings) {
        e.preventDefault();
        latest.current.onSettings();
      } else if (e.key === '1') {
        e.preventDefault();
        latest.current.onSelectStudioView('chat');
      } else if (e.key === '2') {
        e.preventDefault();
        latest.current.onSelectStudioView('code');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
