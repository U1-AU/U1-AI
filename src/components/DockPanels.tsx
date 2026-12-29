import { workloadProfile } from '../../shared/workload';
import { lazy, Suspense, type ComponentProps } from 'react';
import type {
    AppSettings,
    ArtifactItem,
    Bot,
    Conversation,
    SpeedSample,
    SystemTelemetry,
  MadeImage } from '../../shared/types';
import { api } from '../lib/api';
import type { Library } from '../lib/useLibrary';
import { CanvasPanel } from './CanvasPanel';
import { InboxPanel } from './InboxPanel';
import type { LibraryTab } from './LibraryPanel';
import type { StudySource } from './StudyPanel';
import { SystemPanel } from './SystemPanel';
import type { DockTab } from './ChatHeader';

const Analytics = lazy(() => import('./Analytics').then((m) => ({ default: m.Analytics })));
const AssistantSettings = lazy(() =>
  import('./AssistantSettings').then((m) => ({ default: m.AssistantSettings })),
);
const LibraryPanel = lazy(() => import('./LibraryPanel').then((m) => ({ default: m.LibraryPanel })));
const MissionControlPanel = lazy(() =>
  import('./MissionControlPanel').then((m) => ({ default: m.MissionControlPanel })),
);
const ModelsPanel = lazy(() => import('./ModelsPanel').then((m) => ({ default: m.ModelsPanel })));
const PluginsPanel = lazy(() => import('./PluginsPanel').then((m) => ({ default: m.PluginsPanel })));
const SettingsPanel = lazy(() => import('./SettingsPanel').then((m) => ({ default: m.SettingsPanel })));
const Upkeep = lazy(() => import('./Upkeep').then((m) => ({ default: m.Upkeep })));

interface Props {
  inbox: ComponentProps<typeof InboxPanel>;
  tab: DockTab;
  settings: AppSettings;
  library: Library;
  activeModel: string;
  artifacts: ArtifactItem[];
  activeArtifactId: string | null;
  telemetry: SystemTelemetry | null;
  cpuHistory: number[];
  speedSamples: SpeedSample[];
  modelsTab?: 'cloud' | 'hub' | 'suggested';
  pluginsTab?: 'store';
  libraryTab: LibraryTab;
  onLibraryTab: (tab: LibraryTab) => void;
  studySource?: StudySource;
  onStudySourceUsed: () => void;
  onSelectArtifact: (id: string) => void;
  onOpenArtifact: (artifact: ArtifactItem) => void;
  onSettings: (settings: AppSettings) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onSelectModel: (name: string) => void;
  onSend: (prompt: string) => Promise<void>;
  onOpenConversation: (conversation: Conversation) => void;
  onImported: (chats: Conversation[]) => void;
  /** Starts a coding task in a folder */
  onWriteTask: ComponentProps<typeof Upkeep>['onWrite'];
  onOpenFolder?: (dirPath: string) => Promise<void>;
  /** Puts a beginning in the message box */
  onWrite: (text: string) => void;
  onMakePicture: (from?: MadeImage) => void;
  onCompare: () => void;
  onUseSkill: (id: string) => void;
  onStartBot: (bot: Bot) => Promise<void>;
  sound: boolean;
  onSound: () => void;
  onToast: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

/** The tools beside the chat: canvas, files, models, apps and system settings. */
export function DockPanels({
  inbox,
  tab,
  settings,
  library,
  activeModel,
  artifacts,
  activeArtifactId,
  telemetry,
  cpuHistory,
  speedSamples,
  modelsTab,
  pluginsTab,
  libraryTab,
  onLibraryTab,
  studySource,
  onStudySourceUsed,
  onSelectArtifact,
  onOpenArtifact,
  onSettings,
  onUpdateSettings,
  onSelectModel,
  onSend,
  onOpenConversation,
  onImported,
  onWriteTask,
  onOpenFolder,
  onWrite,
  onMakePicture,
  onCompare,
  onUseSkill,
  onStartBot,
  sound,
  onSound,
  onToast,
}: Props) {
  const { hardware } = library;
  return (
    <Suspense fallback={<div className="panel-loading muted" style={{ padding: 24 }}>Loading…</div>}>
      {tab === 'canvas' && (
        <CanvasPanel
          offline={settings.blockOutside}
          onCreate={onOpenArtifact}
          artifacts={artifacts}
          activeId={activeArtifactId}
          onSelectId={onSelectArtifact}
        />
      )}
      {tab === 'inbox' && <InboxPanel {...inbox} />}
      {tab === 'mission' && <MissionControlPanel onToast={onToast} />}
      {tab === 'models' && (
        <ModelsPanel
          library={library}
          key={modelsTab}
          firstTab={modelsTab}
          settings={settings}
          activeModel={activeModel}
          diskFreeBytes={telemetry?.diskFreeBytes}
          onSelectModel={onSelectModel}
          onCompare={onCompare}
          onUpdate={onUpdateSettings}
          onToast={onToast}
        />
      )}
      {tab === 'apps' && (
        <LibraryPanel tab={libraryTab} onTab={onLibraryTab} source={studySource} onSourceUsed={onStudySourceUsed} blocked={settings.blockOutside} onOpen={onOpenArtifact} onWrite={onWrite} onMakePicture={onMakePicture} onOpenFolder={onOpenFolder} onToast={onToast} />
      )}
      {tab === 'plugins' && (
        <PluginsPanel key={pluginsTab} firstTab={pluginsTab} library={library} onSettings={onSettings} onUseSkill={onUseSkill} onStartBot={onStartBot} onToast={onToast} />
      )}
      {tab === 'analytics' && <Analytics on={settings.analytics} onSwitch={(on) => void onUpdateSettings({ analytics: on })} models={library.models} onToast={onToast} />}
      {tab === 'system' && (
        <SettingsPanel
          settings={settings}
          sound={sound}
          onSound={onSound}
          onUpdate={onUpdateSettings}
          assistant={
            <AssistantSettings
              settings={settings}
              library={library}
              onUpdate={onUpdateSettings}
              onSend={onSend}
              onOpenConversation={onOpenConversation}
              onImported={onImported}
              onToast={onToast}
            />
          }
          upkeep={
            <Upkeep
              daily={settings.dailyChecks}
              automatic={Boolean(settings.autoInstallUpdates)}
              onAutomatic={(on) => void onUpdateSettings({ autoInstallUpdates: on, ...(on ? { dailyChecks: true } : {}) })}
              autoUpdateFromGithub={settings.autoUpdateFromGithub !== false}
              onAutoUpdateFromGithub={(on) => void onUpdateSettings({ autoUpdateFromGithub: on })}
              blocked={settings.blockOutside}
              onDaily={(on) => void onUpdateSettings({ dailyChecks: on })}
              onWrite={onWriteTask}
            />
          }
        >
          <SystemPanel
            hardware={hardware}
            telemetry={telemetry}
            cpuHistory={cpuHistory}
            speedSamples={speedSamples}
            mode={workloadProfile(settings.workloadProfile)}
            onUnload={async (model) => {
              try {
                await api.unloadModel(model);
                await library.refreshModels();
                onToast(`${model} left memory`, 'success');
              } catch (error) {
                onToast(error instanceof Error ? error.message : 'Could not unload the model', 'error');
              }
            }}
            onApplyPerfMode={async (mode) => {
              try {
                await onUpdateSettings({ workloadProfile: mode });
                onToast('Workload settings saved for new chat turns', 'success');
              } catch (error) {
                onToast(error instanceof Error ? error.message : 'Could not save workload settings', 'error');
              }
            }}
          />
        </SettingsPanel>
      )}
    </Suspense>
  );
}
