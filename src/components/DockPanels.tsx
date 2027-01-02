import { workloadProfile } from '../../shared/workload';
import { lazy, Suspense, useEffect, type ComponentProps } from 'react';
import type {
    AppSettings,
    ArtifactItem,
    Bot,
    Conversation,
    LocalTask,
    SpeedSample,
    SystemTelemetry,
  MadeImage } from '../../shared/types';
import { api } from '../lib/api';
import type { Library } from '../lib/useLibrary';
import type { InboxPanel } from './InboxPanel';
import type { LibraryTab } from './LibraryPanel';
import type { StudySource } from './StudyPanel';
import type { Upkeep } from './Upkeep';
import type { DockTab } from './ChatHeader';

/* The pages beside the chat load on first use, so the first screen comes up faster. */
const loadAnalytics = () => import('./Analytics');
const loadAssistantSettings = () => import('./AssistantSettings');
const loadCanvasPanel = () => import('./CanvasPanel');
const loadInboxPanel = () => import('./InboxPanel');
const loadCompanionPanel = () => import('./CompanionPanel');
const loadLibraryPanel = () => import('./LibraryPanel');
const loadMissionControlPanel = () => import('./MissionControlPanel');
const loadModelsPanel = () => import('./ModelsPanel');
const loadPluginsPanel = () => import('./PluginsPanel');
const loadSettingsPanel = () => import('./SettingsPanel');
const loadSystemPanel = () => import('./SystemPanel');
const loadUpkeep = () => import('./Upkeep');

const Analytics = lazy(() => loadAnalytics().then((m) => ({ default: m.Analytics })));
const AssistantSettings = lazy(() => loadAssistantSettings().then((m) => ({ default: m.AssistantSettings })));
const CanvasPanel = lazy(() => loadCanvasPanel().then((m) => ({ default: m.CanvasPanel })));
const CompanionPanel = lazy(() => loadCompanionPanel().then(m => ({ default: m.CompanionPanel })));
const LazyInboxPanel = lazy(() => loadInboxPanel().then((m) => ({ default: m.InboxPanel })));
const LibraryPanel = lazy(() => loadLibraryPanel().then((m) => ({ default: m.LibraryPanel })));
const MissionControlPanel = lazy(() => loadMissionControlPanel().then((m) => ({ default: m.MissionControlPanel })));
const ModelsPanel = lazy(() => loadModelsPanel().then((m) => ({ default: m.ModelsPanel })));
const PluginsPanel = lazy(() => loadPluginsPanel().then((m) => ({ default: m.PluginsPanel })));
const SettingsPanel = lazy(() => loadSettingsPanel().then((m) => ({ default: m.SettingsPanel })));
const SystemPanel = lazy(() => loadSystemPanel().then((m) => ({ default: m.SystemPanel })));
const LazyUpkeep = lazy(() => loadUpkeep().then((m) => ({ default: m.Upkeep })));

let warmed = false;
/** Fetches the page code once the app is idle, so opening a page later feels instant. */
function warmDockPanels() {
  if (warmed || typeof window === 'undefined') return;
  warmed = true;
  const loaders = [
    loadSettingsPanel, loadAssistantSettings, loadUpkeep, loadSystemPanel, loadModelsPanel, loadLibraryPanel,
    loadPluginsPanel, loadCanvasPanel, loadInboxPanel, loadCompanionPanel, loadMissionControlPanel, loadAnalytics,
  ];
  const next = () => {
    const load = loaders.shift();
    if (!load) return;
    load().catch(() => undefined).finally(() => schedule(next));
  };
  const schedule = (run: () => void) => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 4000 });
    else globalThis.setTimeout(run, 200);
  };
  globalThis.setTimeout(() => schedule(next), 1500);
}

interface Props {
  inbox: ComponentProps<typeof InboxPanel>;
  catalogConversationId?: string;
  catalogWebAllowed?: boolean;
  tasks: LocalTask[];
  onRefreshTasks: () => Promise<void>;
  onOpenTask: (task: LocalTask) => void;
  onOpenInbox: () => void;
  onCompanionAsk: (prompt: string) => void;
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
  pluginsTab?: 'store' | 'skills' | 'connectors';
  onOpenPacksSection:(tab:'skills'|'connectors')=>void;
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
  onScheduleBot: (bot: Bot) => void;
  sound: boolean;
  onSound: () => void;
  onToast: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

/** The tools beside the chat: canvas, files, models, apps and system settings. */
export function DockPanels({
  inbox,
  catalogConversationId,
  catalogWebAllowed,
  tasks,
  onRefreshTasks,
  onOpenTask,
  onOpenInbox,
  onCompanionAsk,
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
  onOpenPacksSection,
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
  onScheduleBot,
  sound,
  onSound,
  onToast,
}: Props) {
  const { hardware } = library;
  useEffect(warmDockPanels, []);
  return (
    <Suspense fallback={<div className="page-loading" aria-busy="true" />}>
      {tab === 'canvas' && (
        <CanvasPanel
          offline={settings.blockOutside}
          onCreate={onOpenArtifact}
          artifacts={artifacts}
          activeId={activeArtifactId}
          onSelectId={onSelectArtifact}
        />
      )}
      {tab === 'inbox' && <LazyInboxPanel {...inbox} />}
      {tab === 'companion' && <CompanionPanel settings={settings} library={library} inbox={inbox.state} tasks={tasks} onRefreshTasks={onRefreshTasks} onOpenTask={onOpenTask} onOpenInbox={onOpenInbox} onManageTasks={inbox.onTasks} onSettings={onUpdateSettings} onAsk={onCompanionAsk} onToast={onToast} />}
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
          onOpenPacksSection={onOpenPacksSection}
          onToast={onToast}
        />
      )}
      {tab === 'apps' && (
        <LibraryPanel tab={libraryTab} onTab={onLibraryTab} source={studySource} onSourceUsed={onStudySourceUsed} blocked={settings.blockOutside} onOpen={onOpenArtifact} onWrite={onWrite} onMakePicture={onMakePicture} onOpenFolder={onOpenFolder} onToast={onToast} />
      )}
      {(tab === 'plugins' || tab === 'bots') && (
        <PluginsPanel conversationId={catalogConversationId} allowWebResearch={catalogWebAllowed} key={tab === 'bots' ? 'bots' : pluginsTab} firstTab={tab === 'bots' ? 'bots' : pluginsTab} library={library} onSettings={onSettings} onUseSkill={onUseSkill} onStartBot={onStartBot} onScheduleBot={onScheduleBot} onToast={onToast} />
      )}
      {tab === 'analytics' && <Analytics on={settings.analytics} onSwitch={(on) => void onUpdateSettings({ analytics: on })} models={library.models} onToast={onToast} />}
      {tab === 'system' && (
        <SettingsPanel
          connections={library.mcpServers}
          onOpenConnections={() => onOpenPacksSection('connectors')}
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
            <LazyUpkeep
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
