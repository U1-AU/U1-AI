import { useEffect, useState, type ReactNode } from 'react';
import { Brain, Ellipsis, FolderOpen, Layers, PanelLeft } from 'lucide-react';
import { showSettingsPart } from './SettingsPart';
import { UpdateReadyBanner } from './UpdateReadyBanner';

export type DockTab = 'canvas' | 'inbox' | 'mission' | 'models' | 'apps' | 'plugins' | 'system' | 'analytics';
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
    <header className="code-head">
      <SidebarButton onOpen={onOpenSidebar} />
      <strong>{title}</strong>
      {project && <span className="muted">{project}</span>}
      <span className="grow" />
      <UpdateReadyBanner />
      <button
        type="button"
        className="btn quiet"
        title={`Active brain: ${brainName}${autoSwitchEnabled ? ' (Auto Chat↔Code)' : ''} — Click to open Brain settings`}
        aria-label={`Active brain: ${brainName}. Open Brain settings.`}
        onClick={() => showSettingsPart('Brain')}
      >
        <Brain /> <span>Brain · {brainName}</span>
      </button>
      {artifactCount > 0 && (
        <button type="button" className="btn quiet" onClick={onCanvas}>
          <Layers /> <span>Canvas</span>
        </button>
      )}
      <button
        type="button"
        className="btn quiet"
        title="Open a workspace folder. This chat then switches to Code mode."
        onClick={onOpenFolder}
      >
        <FolderOpen /> <span>Work in a folder</span>
      </button>
      <div className="place">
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
