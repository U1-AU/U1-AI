import { useState, type ReactNode } from 'react';
import { ChevronRight, Ellipsis, FolderOpen, Layers, PanelLeft } from 'lucide-react';

export type DockTab = 'canvas' | 'mission' | 'inbox' | 'models' | 'apps' | 'plugins' | 'system' | 'analytics';
export type StudioView = 'chat' | 'code';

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
  return (
    <header className="code-head workspace-chat-head">
      <SidebarButton onOpen={onOpenSidebar} />
      <div className="workspace-chat-title">
        {project && <><span title={project}>{project}</span><ChevronRight aria-hidden="true" /></>}
        <strong title={title}>{title}</strong>
      </div>
      {artifactCount > 0 && (
        <button type="button" className="btn quiet" aria-label="Open Canvas" onClick={onCanvas}>
          <Layers /> <span>Canvas</span>
        </button>
      )}
      <button
        type="button"
        className="btn quiet"
        aria-label="Work in a folder"
        title="Give U1 a folder to work in. This chat then opens in Code."
        onClick={onOpenFolder}
      >
        <FolderOpen /> <span>Work in a folder</span>
      </button>
      <div className="place" onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}>
        <button type="button" aria-label="More actions" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Ellipsis />
        </button>
        {open && (
          <>
            <button className="menu-shade" aria-label="Close menu" onClick={() => setOpen(false)} />
            <div className="menu more-menu">
              {actions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  disabled={action.disabled}
                  onClick={() => {
                    setOpen(false);
                    action.run();
                  }}
                >
                  {action.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </header>
  );
}
