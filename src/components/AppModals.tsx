import type {
  AppSettings,
  Conversation,
  DownloadJob,
  LocalTask,
  InstalledModel,
} from '../../shared/types';
import { AskStronger } from './AskStronger';
import type { DockTab, StudioView } from './ChatHeader';
import { CommandPalette } from './CommandPalette';
import { CompareModal } from './CompareModal';
import { FolderPicker } from './FolderPicker';
import type { LibraryTab } from './LibraryPanel';
import { DownloadTray, Toasts, type ToastItem } from './Overlays';
import { SaveDialog } from './SaveAs';
import { Senses } from './Senses';
import { Setup } from './Setup';
import { SureDialog } from './Sure';
import { Tasks } from './Tasks';
import { TemporaryChat } from './TemporaryChat';
import { VoiceChat } from './VoiceChat';

export interface AppModalsProps {
  settings: AppSettings | null;
  models: InstalledModel[];
  usableModels: InstalledModel[];
  otherModels: InstalledModel[];
  activeModel: string;
  activeConv: Conversation | null;
  /** For the recent chats in the command menu */
  conversations?: Conversation[];
  activeWorkspace: string | null;
  studioView: StudioView;
  sidebarOpen: boolean;
  homeOpen: boolean;
  streaming: boolean;
  lastAssistantReply: string;
  downloads: DownloadJob[];
  toasts: ToastItem[];
  folderModalOpen: boolean;
  temporary: boolean;
  tasksOpen: boolean;
  reviewTaskId?: string;
  askingStronger: boolean;
  paletteOpen: boolean;
  compareModalOpen: boolean;
  voiceModalOpen: boolean;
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
  onNewChat: () => void;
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
  onVoiceSend: (text: string) => void;
  onVoiceStop: () => void;
  onCloseVoice: () => void;
  onCancelDownload: (id: string) => Promise<void>;
  onFinishSetup: (result: { settings: Partial<AppSettings>; download?: string; cloud?: boolean }) => Promise<void>;
  onDismissToast: (id: number) => void;
  onToast: (message: string, kind?: ToastItem['kind']) => void;
}

export function AppModals(props: AppModalsProps) {
  const { settings, models, activeModel, activeConv } = props;
  return (
    <>
      {props.folderModalOpen && (
        <FolderPicker
          recent={settings?.recentWorkspaces ?? []}
          active={props.activeWorkspace}
          onChoose={props.onAttachWorkspace}
          onLeave={props.onDetachWorkspace}
          onClose={props.onCloseFolderModal}
        />
      )}

      {props.temporary && <TemporaryChat models={models} model={activeModel} onClose={props.onCloseTemporary} />}
      {props.tasksOpen && (
        <Tasks
          models={models}
          model={activeModel}
          onClose={props.onCloseTasks}
          reviewId={props.reviewTaskId}
          folders={settings?.recentWorkspaces ?? []}
          onResult={props.onOpenTask}
        />
      )}
      {props.askingStronger && activeConv && props.otherModels.length > 0 && (
        <AskStronger
          conversation={activeConv}
          models={props.otherModels}
          onClose={props.onCloseAskStronger}
          onSend={props.onAskStrongerSend}
        />
      )}
      {props.paletteOpen && (
        <CommandPalette
          models={models}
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
      )}

      {props.compareModalOpen && (
        <CompareModal
          models={props.usableModels}
          activeModel={activeModel}
          conversationId={activeConv?.id}
          onClose={props.onCloseCompare}
          onKeep={props.onKeepCompared}
        />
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
        <VoiceChat
          model={models.find((model) => model.name === activeModel)?.label ?? activeModel}
          streaming={props.streaming}
          reply={props.lastAssistantReply}
          opening={props.wokenWith}
          onSend={props.onVoiceSend}
          onStop={props.onVoiceStop}
          onClose={props.onCloseVoice}
        />
      )}

      <DownloadTray
        downloads={props.sidebarOpen || props.homeOpen ? [] : props.downloads}
        onOpen={() => props.onOpenDock('models')}
        onCancel={props.onCancelDownload}
      />
      {settings && (props.setupOpen || !settings.setupDone) && <Setup onFinish={props.onFinishSetup} />}
      <Toasts items={props.toasts} onDismiss={props.onDismissToast} />
    </>
  );
}
