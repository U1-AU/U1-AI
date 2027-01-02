import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { moveBetween } from '../lib/focus';
import { Brain, Ellipsis, FolderClosed, FolderOpen, Layers, PanelLeft } from 'lucide-react';
import { showSettingsPart } from './SettingsPart';
import { UpdateReadyBanner } from './UpdateReadyBanner';

export type DockTab = 'canvas' | 'bots' | 'companion' | 'inbox' | 'mission' | 'models' | 'apps' | 'plugins' | 'system' | 'analytics';
export type StudioView = 'chat' | 'code';

interface BrainProfilesPayload {
  activeId?: string;
  profiles?: Array<{
    id: string;
    name: string;
    autoSwitchModels?: boolean;
  }>;
}

/** Opens the sidebar. It is only shown while the sidebar is closed. */
export function SidebarButton({ onOpen }: { onOpen?: () => void }) {
  if (!onOpen) return null;
  return (
    <button type="button" className="btn quiet" title="Open sidebar (⌘B)" aria-label="Open sidebar" onClick={onOpen}>
      <PanelLeft />
    </button>
  );
}

export function ChatHeader({
  title,
  project,
  artifactCount,
  onOpenSidebar,
  onCanvas,
  onOpenFolder,
  actions,
}: {
  title: string;
  project?: string;
  artifactCount: number;
  onOpenSidebar?: () => void;
  onCanvas: () => void;
  onOpenFolder: () => void;
  /** Less common actions, kept in one menu */
  actions: Array<{ label: string; run: () => void; disabled?: boolean }>;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const [brainName, setBrainName] = useState<string>('Auto');
  const [autoSwitchEnabled, setAutoSwitchEnabled] = useState<boolean>(true);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/brain/profiles', { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<BrainProfilesPayload>) : null))
      .then((data) => {
        if (!data?.profiles?.length) return;
        const active = data.profiles.find((profile) => profile.id === data.activeId) ?? data.profiles[0];
        if (active?.name?.trim()) {
          setBrainName(active.name.trim());
        }
        setAutoSwitchEnabled(active?.autoSwitchModels !== false);
      })
      .catch(() => {
        // Silent fallback to default "Auto" label
      });
    return () => controller.abort();
  }, []);

  return (
    <header className="chat-head">
      <SidebarButton onOpen={onOpenSidebar} />
      <div className="chat-head-title">
        <motion.strong key={title} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}>
          {title}
        </motion.strong>
        {project && (
          <span className="chat-head-project">
            <FolderClosed aria-hidden="true" />
            {project}
          </span>
        )}
      </div>
      <span className="chat-head-grow" />
      <UpdateReadyBanner />
      <button
        type="button"
        className="chat-head-btn"
        title={`Brain: ${brainName}${autoSwitchEnabled ? ', switches between chat and code by itself' : ''}. Open Brain settings.`}
        aria-label={`Active brain: ${brainName}. Open Brain settings.`}
        onClick={() => showSettingsPart('Brain')}
      >
        <Brain aria-hidden="true" /> <span>{brainName}</span>
      </button>
      {artifactCount > 0 && (
        <button type="button" className="chat-head-btn" onClick={onCanvas}>
          <Layers aria-hidden="true" /> <span>Canvas</span>
          <small className="num">{artifactCount}</small>
        </button>
      )}
      <button type="button" className="chat-head-btn" title="Open a workspace folder. This chat then switches to Code mode." onClick={onOpenFolder}>
        <FolderOpen aria-hidden="true" /> <span>Work in a folder</span>
      </button>
      <div className="chat-head-more">
        <button type="button" className="chat-head-btn" data-icon aria-label="More actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Ellipsis aria-hidden="true" />
        </button>
        <AnimatePresence>
          {open && (
            <>
              <button type="button" className="chat-shade" aria-label="Close menu" onClick={() => setOpen(false)} />
              <motion.div
                className="chat-pop chat-head-menu"
                role="menu"
                initial={{ opacity: 0, y: -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.12 } }}
                transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setOpen(false);
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') moveBetween(event, [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')]);
                }}
              >
                {actions.map((action) => {
                  const [label, keys] = action.label.split(/\s{2,}/);
                  return (
                    <button
                      key={action.label}
                      type="button"
                      role="menuitem"
                      disabled={action.disabled}
                      onClick={() => {
                        setOpen(false);
                        action.run();
                      }}
                    >
                      <span>{label}</span>
                      {keys && <kbd>{keys}</kbd>}
                    </button>
                  );
                })}
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
