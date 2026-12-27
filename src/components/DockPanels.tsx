import type { ComponentProps } from 'react';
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
import { Analytics } from './Analytics';
import { AssistantSettings } from './AssistantSettings';
import { CanvasPanel } from './CanvasPanel';
import { InboxPanel } from './InboxPanel';
import { LibraryPanel, type LibraryTab } from './LibraryPanel';
import type { StudySource } from './StudyPanel';
import { ModelsPanel } from './ModelsPanel';
import { MissionControl } from './MissionControl';
import { PluginsPanel } from './PluginsPanel';
import { SettingsPanel } from './SettingsPanel';
import { SystemPanel } from './SystemPanel';
import { Upkeep } from './Upkeep';
import type { DockTab } from './ChatHeader';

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
  onOpenDock?: (tab: DockTab) => void;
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
  onOpenDock,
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
    <>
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
      {tab === 'mission' && (
        <MissionControl
          settings={settings}
          activeModel={activeModel}
          onUpdateSettings={onUpdateSettings}
          onSelectModel={onSelectModel}
          onOpenFolder={onOpenFolder}
          onOpenDock={onOpenDock}
          onToast={onToast}
        />
      )}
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
            mode={
              settings.contextLimit === 4096 && !settings.enableThinking
                ? 'quiet'
                : settings.contextLimit !== 0 || !settings.enableThinking
                  ? undefined
                  : settings.selfCritiqueEnabled
                    ? 'peak'
                    : 'balanced'
            }
            onUnload={async (model) => {
              await api.unloadModel(model).catch(() => {});
              await library.refreshModels();
              onToast(`${model} left memory`);
            }}
            onApplyPerfMode={async (mode) => {
              if (mode === 'quiet') {
                await onUpdateSettings({ contextLimit: 4096, selfCritiqueEnabled: false, enableThinking: false });
                for (const rm of telemetry?.runningModels ?? []) {
                  void api.unloadModel(rm.name).catch(() => {});
                }
                onToast('Quiet: shorter memory, no thinking, idle models closed', 'success');
              } else if (mode === 'balanced') {
                await onUpdateSettings({ contextLimit: 0, selfCritiqueEnabled: false, enableThinking: true });
                onToast('Balanced: thinking on, one pass', 'success');
              } else {
                await onUpdateSettings({ contextLimit: 0, selfCritiqueEnabled: true, enableThinking: true });
                onToast('Best quality: thinking on, and each answer is checked twice', 'success');
              }
            }}
          />
        </SettingsPanel>
      )}
    </>
  );
}
