import type {
  AppSettings,
  Conversation,
  DownloadJob,
  LocalTask,
  InstalledModel,
  McpServerConfig,
} from '../../shared/types';
import { lazy, Suspense, useEffect } from 'react';
import type { DockTab, StudioView } from './ChatHeader';
import type { LibraryTab } from './LibraryPanel';
import { DownloadTray, Toasts, type ToastItem } from './Overlays';
import { SaveDialog } from './SaveAs';
import { Senses } from './Senses';
import { SureDialog } from './Sure';

/* Windows that open on demand load on first use, so the first screen comes up faster. */
const loadCommandPalette = () => import('./CommandPalette');
const AskStronger = lazy(() => import('./AskStronger').then((m) => ({ default: m.AskStronger })));
const CommandPalette = lazy(() => loadCommandPalette().then((m) => ({ default: m.CommandPalette })));
const CompareModal = lazy(() => import('./CompareModal').then((m) => ({ default: m.CompareModal })));
const FolderPicker = lazy(() => import('./FolderPicker').then((m) => ({ default: m.FolderPicker })));
const Setup = lazy(() => import('./Setup').then((m) => ({ default: m.Setup })));
const Tasks = lazy(() => import('./Tasks').then((m) => ({ default: m.Tasks })));
const TemporaryChat = lazy(() => import('./TemporaryChat').then((m) => ({ default: m.TemporaryChat })));
const VoiceChat = lazy(() => import('./VoiceChat').then((m) => ({ default: m.VoiceChat })));

export interface AppModalsProps {
  settings: AppSettings | null;
  models: InstalledModel[];
  usableModels: InstalledModel[];
  otherModels: InstalledModel[];
  activeModel: string;
  activeConv: Conversation | null;
  /** For the recent chats in the command menu */
  conversations?: Conversation[];
  connections?: McpServerConfig[];
  activeWorkspace: string | null;
  studioView: StudioView;
  sidebarOpen: boolean;
  homeOpen: boolean;
  streaming: boolean;
  lastAssistantReply: string;
  lastAssistantReplyId: string;
  downloads: DownloadJob[];
  toasts: ToastItem[];
  folderModalOpen: boolean;
  temporary: boolean;
  tasksOpen: boolean;
  reviewTaskId?: string;
  initialTaskBot?: import('../../shared/types').Bot;
  askingStronger: boolean;
  paletteOpen: boolean;
  compareModalOpen: boolean;
  voiceModalOpen: boolean;
  voiceContext: string;
  wokenWith: string;
  setupOpen: boolean;
  screenOn: boolean;
  onCloseFolderModal: () => void;
  onAttachWorkspace: (dirPath: string) => Promise<void>;
  onDetachWorkspace: () => Promise<void>;
  onCloseTemporary: () => void;
  onCloseTasks: () => void;
  onOpenTask: (task: LocalTask) => Promise<void>;
  onCloseAskStronger: () => void;
  onAskStrongerSend: (model: string, text: string) => void;
  onClosePalette: () => void;
  onSelectModel: (name: string) => void;
  onNewChat: (where?: { project?: string }) => void;
  onOpenChat: (id: string) => void;
  onHome: () => void;
  onStopAll: () => void;
  onOpenModels: (tab?: 'cloud' | 'hub' | 'suggested') => void;
  onOpenPluginsStore: () => void;
  onOpenTasks: () => void;
  onStartPicture: () => void;
  onToggleThinking: () => void;
  onOpenTemporary: () => void;
  onSelectView: (view: StudioView) => void;
  onOpenDock: (tab: DockTab) => void;
  onOpenLibrary: (tab: LibraryTab) => void;
  onOpenCompare: () => void;
  onCompactChat: () => void;
  onToggleSound: () => void;
  onOpenFolder: () => void;
  onSelectTheme: (theme: AppSettings['theme']) => void;
  onCloseCompare: () => void;
  onKeepCompared: (prompt: string, answer: string, model: string) => Promise<void>;
  onWakeVoice: (words: string) => void;
  onStopListening: () => void;
  onStopScreen: () => void;
  onVoiceSend: (text: string) => Promise<string | undefined>;
  onVoiceStop: () => void;
  onCloseVoice: () => void;
  onCancelDownload: (id: string) => Promise<void>;
  onFinishSetup: (result: { settings: Partial<AppSettings>; download?: string; cloud?: boolean; starter?: boolean }) => Promise<void>;
  onDismissToast: (id: number) => void;
  onToast: (message: string, kind?: ToastItem['kind']) => void;
}

export function AppModals(props: AppModalsProps) {
  const { settings, models, activeModel, activeConv } = props;
  // The command menu is opened by a key press, so fetch it early to keep that press instant.
  useEffect(() => {
    const timer = globalThis.setTimeout(() => void loadCommandPalette().catch(() => undefined), 1200);
    return () => globalThis.clearTimeout(timer);
  }, []);
  return (
    <>
      {props.folderModalOpen && (
        <Suspense fallback={null}>
          <FolderPicker
            recent={settings?.recentWorkspaces ?? []}
            active={props.activeWorkspace}
            onChoose={props.onAttachWorkspace}
            onLeave={props.onDetachWorkspace}
            onClose={props.onCloseFolderModal}
          />
        </Suspense>
      )}

      {props.temporary && (
        <Suspense fallback={null}>
          <TemporaryChat models={models} model={activeModel} onClose={props.onCloseTemporary} />
        </Suspense>
      )}
      {props.tasksOpen && (
        <Suspense fallback={null}>
          <Tasks
            models={models}
            model={activeModel}
            onClose={props.onCloseTasks}
            reviewId={props.reviewTaskId}
            initialBot={props.initialTaskBot}
            folders={settings?.recentWorkspaces ?? []}
            onResult={props.onOpenTask}
          />
        </Suspense>
      )}
      {props.askingStronger && activeConv && props.otherModels.length > 0 && (
        <Suspense fallback={null}>
          <AskStronger
            conversation={activeConv}
            models={props.otherModels}
            onClose={props.onCloseAskStronger}
            onSend={props.onAskStrongerSend}
          />
        </Suspense>
      )}
      {props.paletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            models={models}
            projects={settings?.projects ?? []}
            connections={props.connections ?? []}
            conversations={props.conversations ?? []}
            workspace={props.activeWorkspace}
            conversationId={activeConv?.id}
            onProjectChat={(projectId) => props.onNewChat({ project: projectId })}
            recent={(props.conversations ?? []).filter((chat) => chat.messages.length && !chat.archived).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5)}
            onClose={props.onClosePalette}
            onSelectModel={props.onSelectModel}
            onNewChat={props.onNewChat}
            onOpenChat={props.onOpenChat}
            onHome={props.onHome}
            onStopAll={props.onStopAll}
            onPull={() => props.onOpenModels('suggested')}
            onStore={props.onOpenPluginsStore}
            onTasks={props.onOpenTasks}
            onPicture={props.onStartPicture}
            onToggleThinking={props.onToggleThinking}
            onTemporary={props.onOpenTemporary}
            onView={props.onSelectView}
            onOpenDock={props.onOpenDock}
            onLibrary={props.onOpenLibrary}
            onHuggingFace={() => props.onOpenModels('hub')}
            onCompare={props.onOpenCompare}
            onCompact={props.onCompactChat}
            onToggleSound={props.onToggleSound}
            onFolder={props.onOpenFolder}
            onTheme={props.onSelectTheme}
          />
        </Suspense>
      )}

      {props.compareModalOpen && (
        <Suspense fallback={null}>
          <CompareModal
            models={props.usableModels}
            activeModel={activeModel}
            conversationId={activeConv?.id}
            onClose={props.onCloseCompare}
            onKeep={props.onKeepCompared}
          />
        </Suspense>
      )}

      <SureDialog />
      <SaveDialog />
      <Senses
        listen={Boolean(settings?.wakeWord)}
        paused={props.voiceModalOpen}
        screen={props.screenOn}
        onWake={props.onWakeVoice}
        onStopListening={props.onStopListening}
        onStopScreen={props.onStopScreen}
        onProblem={(text) => props.onToast(text, 'error')}
      />
      {props.voiceModalOpen && (
        <Suspense fallback={null}>
          <VoiceChat
            model={models.find((model) => model.name === activeModel)?.label ?? activeModel}
            conversationTitle={props.voiceContext}
            streaming={props.streaming}
            reply={props.lastAssistantReply}
            replyId={props.lastAssistantReplyId}
            opening={props.wokenWith}
            onSend={props.onVoiceSend}
            onStop={props.onVoiceStop}
            onClose={props.onCloseVoice}
          />
        </Suspense>
      )}

      <DownloadTray
        downloads={props.sidebarOpen || props.homeOpen ? [] : props.downloads}
        onOpen={() => props.onOpenDock('models')}
        onCancel={props.onCancelDownload}
      />
      {settings && (props.setupOpen || !settings.setupDone) && (
        <Suspense fallback={null}>
          <Setup firstRun={!settings.setupDone} verifyInstalled={settings.provider === 'ollama'} onFinish={props.onFinishSetup} />
        </Suspense>
      )}
      <Toasts items={props.toasts} onDismiss={props.onDismissToast} />
    </>
  );
}
