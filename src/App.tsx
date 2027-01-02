import { DeviceFitProvider } from './lib/deviceFitContext';
import { defaultBriefingSubscriptions, updateBriefingItem } from '../shared/briefingPreferences';
import { supportsChat } from '../shared/modelTags';
import { parseRelativeReminder } from '../shared/reminders';
import { detectBotCreationIntent } from '../shared/botIntent';
import { studio } from './lib/studio';
import { every } from './lib/every';
import { canRequestLocalSuggestion, mayPublishSuggestion, suggestionIdentity, suggestionKey, SuggestionAttempts, type SuggestionIdentity } from '../shared/suggestionPolicy';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type {
    AppSettings,
    LocalTask,
    ArtifactItem,
    AssistantMode,
    AttachmentItem,
    AuditEntry, Conversation, SpeedSample,
    StreamEvent,
    ImageRequest,
    Skill,
} from '../shared/types';
import { api } from './lib/api';
import { extractArtifactsFromMessages } from './lib/artifacts';
import { cloudProviderOf } from '../shared/models';
import { notify, setBadge } from './lib/notify';
import { pickSmartModel } from './lib/smartRouter';
import { ModelApprovals, type ModelApprovalScope } from './lib/modelApprovals';
import { ModelApprovalCard } from './components/ModelApprovalCard';
import { getSuperpower } from './lib/superpowers';
import { applyStreamEvent } from './lib/streamEvents';
import { applyTheme, useReducedMotionPreference } from './lib/theme';
import { messageInHash, openWidget, widgetChannel, type WidgetMessage } from './lib/widget';
import { Warnings } from './components/Warnings';
import { useTurns } from './lib/useTurns';
import { classifyTurnOutcome } from './lib/turnOutcome';
import { useAlertHistory, type AlertRecord } from './lib/alertHistory';
import { isSoundEnabled, setSoundEnabled, setSpeechActive, sounds } from './lib/sounds';
import { playLocalSpeech, readVoicePreference, readVoiceRate } from './components/overlays/voice/voiceParts';
import { NewChatOrbit } from './components/NewChatOrbit';
import { ShieldCheck, X } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { ShortcutsSheet } from './components/ShortcutsSheet';
import { ChatHeader, type DockTab, type StudioView } from './components/ChatHeader';
import { ModelPicker } from './components/ModelPicker';
import { CodeScreen } from './components/code/CodeScreen';
import { PermissionPicker, type Permission } from './components/code/PermissionPicker';
import { GoalPicker } from './components/code/GoalPicker';
import { FindInChat } from './components/FindInChat';
import { chatApi } from './lib/plugins';
import type { Decision } from './components/ApprovalCard';
import { DockPanels } from './components/DockPanels';
import type { LibraryTab } from './components/LibraryPanel';
import type { StudySource } from './components/StudyPanel';
import { Alerts, type AlertItem } from './components/Alerts';
import { DropOverlay, type ToastItem } from './components/Overlays';
import { isNewBriefing, stopEverything, useInbox } from './lib/useInbox';
import { request } from './lib/local';
import { useLibrary } from './lib/useLibrary';
import { useImageMode } from './lib/useImageMode';
import { useStickToBottom } from './lib/useStickToBottom';
import { Transcript, type TranscriptActions } from './components/Transcript';
import { Composer } from './components/Composer';
import { Home, bodiesOf } from './components/Home';
import { chooseResume, isProjectConversation, readPreference, writePreference } from './lib/homePolicy';
import { useTasks } from './lib/useTasks';
import { Page, SidePanel } from './components/Page';
import { AppModals } from './components/AppModals';
import {
  buildDurableAlerts,
  cleanTextForSpeech,
  estimateContextTokens,
  exportFilenameForTitle,
  formatConversationMarkdown,
  isModelOnline,
  parseDroppedFiles,
  rankSecondOpinionModels,
  viewOf,
} from './lib/appHelpers';
import { BuildNotice } from './components/BuildNotice';
import { canReloadUI } from './lib/buildNoticePolicy';
import { useTelemetryPolling } from './lib/useTelemetryPolling';
import { useAppShortcuts } from './lib/useAppShortcuts';
import { useScreen } from './lib/useScreen';
import { IN_APP, ON_MAC } from './lib/utils';

type SendOptions = { retry?: boolean; image?: ImageRequest; research?: boolean; askModel?: string; approvedModel?: string; grantChat?: boolean; skipScreen?: boolean };
interface PendingModelApproval { before: string; after: string; reason: string; text: string; attachments: AttachmentItem[]; options: SendOptions; project: string | null }

interface Queued {
  key: string;
  chat: string;
  text: string;
  attachments: AttachmentItem[];
  image?: ImageRequest;
  research?: boolean;
}

export default function App() {
  const reduceMotion = useReducedMotionPreference();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, showConv] = useState<string | null>(null);
  /** The dashboard is the first screen. Opening any chat leaves it. */
  const [homeOpen, setHomeOpen] = useState(true);
  const [resumeOnLaunch, setResumeOnLaunch] = useState(() => readPreference('resume') === 'on');
  const [lastProjectId, setLastProjectId] = useState(() => readPreference('last-project'));
  const resumeChecked = useRef(false);
  const setActiveConvId = useCallback((id: string | null) => {
    showConv(id);
    setHomeOpen(false);
  }, []);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [speedSamples, setSpeedSamples] = useState<SpeedSample[]>([]);

  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 800);
  const [narrowSidebar, setNarrowSidebar] = useState(() => window.innerWidth < 800);
  const sidebarModal = sidebarOpen && narrowSidebar;
  useEffect(() => {
    const media = window.matchMedia('(max-width:799px)');
    const sync = () => { setNarrowSidebar(media.matches); setSidebarOpen(!media.matches); };
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  const [studioView, setStudioView] = useState<StudioView>('chat');
  const [dockOpen, setDockOpen] = useState(false);
  const [dockTab, setDockTab] = useState<DockTab>('models');
  const [temporary,setTemporary]=useState(false);
  const [tasksOpen,setTasksOpen]=useState(false);
  const [reviewTaskId, setReviewTaskId] = useState<string>();
  const [initialTaskBot, setInitialTaskBot] = useState<import('../shared/types').Bot>();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  /** Messages that were written while an answer was still coming */
  const [queue, setQueue] = useState<Queued[]>([]);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  /** What was said right after "Hey U1" */
  const [wokenWith, setWokenWith] = useState('');
  const [setupOpen, setSetupOpen] = useState(false);
  const [modelsTab, setModelsTab] = useState<'cloud' | 'openrouter' | 'hub' | 'suggested' | undefined>();
  const [libraryTab, setLibraryTab] = useState<LibraryTab>('tools');
  const [studySource, setStudySource] = useState<StudySource>();
  const forgetSource = useCallback(() => setStudySource(undefined), []);
  const [pluginsTab, setPluginsTab] = useState<'store' | 'skills' | 'connectors' | undefined>();
  /** Only the next message becomes a report */
  const [research, setResearch] = useState(false);
  const [askingStronger, setAskingStronger] = useState(false);
  const [openRace, setOpenRace] = useState<{ id: string }>();
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);
  const [customArtifacts, setCustomArtifacts] = useState<ArtifactItem[]>([]);

  const [resolvingIds, setResolvingIds] = useState<Set<string>>(new Set());
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [windowDragging, setWindowDragging] = useState(false);
  const [incomingAttachments, setIncomingAttachments] = useState<AttachmentItem[]>([]);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  useEffect(() => { setSpeechActive(Boolean(speakingId) || voiceModalOpen); return () => setSpeechActive(false); }, [speakingId, voiceModalOpen]);
  const [compacting, setCompacting] = useState(false);
  const [activeSuperpower, setActiveSuperpower] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const [fileSkills, setFileSkills] = useState<Skill[]>([]);
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => isSoundEnabled());
  const [autoRouteEnabled, setAutoRouteEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('aether:autoRoute');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const [pendingModels, setPendingModels] = useState<Record<string, PendingModelApproval>>({});
  const [modelApprovals] = useState(() => {
    try { return new ModelApprovals(window.localStorage); } catch { return new ModelApprovals(); }
  });
  const pendingKey = activeConvId ?? 'new';
  const pendingModel = pendingModels[pendingKey];
  const dragDepthRef = useRef(0);

  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const recordAlert = useRef<(record: AlertRecord) => void>(() => {});
  /** Shows a short message. Problems, and what can be opened, also stay under the bell. */
  const pushToast = useCallback((message: string, kind: ToastItem['kind'] = 'info', action?: ToastItem['open'] | ToastItem['action'], sessionHistory = true) => {
    const id = Date.now() + Math.random();
    const open = typeof action === 'function' ? action : undefined;
    const own = typeof action === 'object' ? action : undefined;
    const item = { id, message, kind, open, action: own };
    setToasts((prev) => [...prev.slice(-3), item]);
    if (sessionHistory && (open || kind === 'error')) setAlerts((prev) => [{ ...item, at: Date.now(), seen: false }, ...prev].slice(0, 40));
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), open || own ? 9000 : 3600);
  }, []);

  const library = useLibrary(setSettings, pushToast);
  const noticeShown = useRef(false);
  const {
    models,
    downloads,
    modelStats,
    hasActiveDownloads,
    refreshModels,
    syncDownloads,
    setBuildInfo,
    setMemories,
    setModelStats,
    setPlaybooks,
  } = library;

  const toggleAutoRoute = useCallback(() => {
    setAutoRouteEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('aether:autoRoute', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      pushToast(
        next ? 'Auto model recommendations enabled (asks before switching)' : 'Manual model pinning enabled',
        'info',
      );
      return next;
    });
  }, [pushToast]);

  const refreshState = useCallback(async () => {
    const data = await api.getState();
    setSettings(data.settings);
    setConversations(data.conversations);
    setAuditLog(data.auditLog);
    setSpeedSamples(data.speedSamples);
    library.load(data);
    if (data.notice && !noticeShown.current) {
      noticeShown.current = true;
      pushToast(data.notice, 'error');
    }
    document.documentElement.dataset.accent = data.settings.accent;
  }, [library.load, pushToast]);

  const readAloud = useRef<AbortController>(undefined);
  useEffect(()=>()=>readAloud.current?.abort(),[]);
  const speakMessage = useCallback(
    (msgId: string, rawText: string) => {
      readAloud.current?.abort();
      readAloud.current=undefined;
      if (speakingId === msgId) { setSpeakingId(null); return; }
      const plain = cleanTextForSpeech(rawText);
      if (!plain) { setSpeakingId(null); return; }
      const controller=new AbortController();
      readAloud.current=controller;
      setSpeakingId(msgId);
      void playLocalSpeech(plain.slice(0,1400),readVoicePreference(),readVoiceRate(),controller.signal,true)
        .then(played=>{if(readAloud.current===controller&&!controller.signal.aborted&&!played)pushToast('No installed local voice could play this message. Open Voice to choose an available voice.', 'info');})
        .catch(()=>{if(readAloud.current===controller&&!controller.signal.aborted)pushToast('Local playback is unavailable.', 'info');})
        .finally(()=>{if(readAloud.current===controller){readAloud.current=undefined;setSpeakingId(null);}});
    },
    [speakingId, pushToast],
  );

  const [unread, setUnread] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (activeConvId) setUnread((prev) => new Set([...prev].filter((id) => id !== activeConvId)));
  }, [activeConvId]);
  const voiceOpenRef = useRef(voiceModalOpen);
  voiceOpenRef.current = voiceModalOpen;
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;
  const openChatRef = useRef<(id: string) => void>(() => {});
  const activeConvIdRef = useRef(activeConvId);
  activeConvIdRef.current = activeConvId;
  const handleStreamEvent = (convId: string, event: StreamEvent) => {
    setConversations((prev) => applyStreamEvent(prev, convId, event));
    const visible = activeConvIdRef.current === convId;
    const show = () => openChatRef.current(convId);
    if (event.type === 'error') {
      sounds.alert();
      pushToast(event.error, 'error', show);
      notify('U1 could not finish', 'Open the chat to review the problem.', show);
      return;
    }
    if (event.type !== 'done') return;
    const bot = event.createdBot;
    if (bot) {
      library.setExtras((prev) => ({ ...prev, bots: [bot, ...prev.bots.filter((item) => item.id !== bot.id)] }));
    }
    const outcome = classifyTurnOutcome(event.message);
    if (outcome !== 'approval') recordAlert.current({ id: `chat:${event.message.id}:${event.conversation.updatedAt}:${outcome}`, target: 'chat', targetId: convId, outcome, at: event.conversation.updatedAt, seen: false });
    if (outcome !== 'finished' && lastFinished.current === event.message.id) lastFinished.current = '';
    if (!visible) setUnread((prev) => new Set(prev).add(convId));
    const title = event.conversation?.title ?? conversationsRef.current.find((item) => item.id === convId)?.title ?? 'A chat';
    if (event.speedSample) {
      setSpeedSamples((prev) => [...prev.slice(-39), event.speedSample!]);
    }
    if (event.message.toolCalls?.length) {
      void api.getAuditLog().then(setAuditLog, () => {});
    }
    if (outcome === 'approval') {
      notify('U1 needs your approval', title, show, 'urgent');
      pushToast(`${title} needs your approval`, 'info', show, false);
      if (!voiceOpenRef.current) sounds.notify();
      return;
    }
    if (outcome === 'failed') {
      notify('U1 could not finish', title, show);
      pushToast(`${title} could not finish: ${event.message.error}`, 'error', show, false);
      if (!voiceOpenRef.current) sounds.alert();
      return;
    }
    if (outcome === 'stopped' || outcome === 'interrupted') {
      pushToast(outcome === 'stopped' ? `${title} was stopped` : `${title} was interrupted`, 'info', show, false);
      return;
    }
    if (bot) notify('Your bot is ready', 'Open U1 to review it or start a chat.', show);
    else notify('U1 has finished', title, show);
    if (!visible) pushToast(`${title} is ready`, 'success', show, false);
    lastFinished.current = event.message.id;
    lastSuggestionCompletion.current = visible && !homeOpen ? suggestionIdentity(event.conversation) : undefined;
    // Only the chat on screen may open panels or speak.
    const preview = extractArtifactsFromMessages([event.message]).find(
      (item) => item.kind === 'html' || item.kind === 'svg',
    );
    if (visible && preview && studioView === 'chat') {
      setActiveArtifactId(preview.id);
      setDockOpen(true);
      setDockTab('canvas');
    }
    if (visible && settings?.voiceAutoSpeak && !voiceOpenRef.current && event.message.content) {
      speakMessage(event.message.id, event.message.content);
    } else if (!voiceOpenRef.current) {
      sounds.complete();
    }
  };
  useEffect(() => setBadge(unread.size), [unread]);
  const { turns, follow } = useTurns(handleStreamEvent);
  const anyTurn = Object.keys(turns).length > 0;
  const activeTurn = activeConvId ? turns[activeConvId] : undefined;
  const streaming = Boolean(activeTurn);
  const streamStartedAt = activeTurn?.startedAt ?? null;

  // When an answer is finished, think of what the person may want next.
  const [suggestionState, setSuggestionState] = useState<{ key: string; text: string }>();
  const lastFinished = useRef('');
  const lastSuggestionCompletion = useRef<SuggestionIdentity | undefined>(undefined);
  const suggestionAttempts = useRef(new SuggestionAttempts());
  const completion = lastSuggestionCompletion.current;
  const suggestionChat = conversations.find(item => item.id === activeConvId);
  const candidate = settings?.suggestNext && !anyTurn && !voiceModalOpen && !homeOpen && completion?.conversationId === activeConvId
    && suggestionChat && canRequestLocalSuggestion(settings,suggestionChat.model)
    ? suggestionIdentity(suggestionChat) : undefined;
  const requestKey = candidate && completion && suggestionKey(candidate) === suggestionKey(completion) ? suggestionKey(candidate) : undefined;
  const activeSuggestion = useRef(requestKey);
  activeSuggestion.current = requestKey;
  const suggestion = requestKey && suggestionState?.key === requestKey ? suggestionState.text : '';
  useEffect(() => {
    if (!candidate || !requestKey) { setSuggestionState(undefined); return; }
    if (!suggestionAttempts.current.reserve(requestKey)) return;
    const stop = new AbortController();
    api.suggestNext(candidate, stop.signal).then(text => {
      if (mayPublishSuggestion(requestKey,activeSuggestion.current,stop.signal.aborted)) setSuggestionState({key:requestKey,text});
    }, () => {});
    return () => stop.abort();
  }, [requestKey]);

  // Then see whether the message said something worth remembering.
  const learnFor = settings?.autoLearnMemory && !streaming ? activeConvId : null;
  useEffect(() => {
    const conversation = conversationsRef.current.find((item) => item.id === learnFor);
    const last = conversation?.messages.at(-1);
    if (!conversation || last?.role !== 'assistant' || last.id !== lastFinished.current) return;
    void api.learnFrom(conversation.id).then(
      ({ learned, memories }) => {
        if (!learned.length) return;
        setMemories(memories);
        for (const item of learned) {
          pushToast(`${item.before ? 'Now remembers' : 'Remembered'}: ${item.text}`, 'success', {
            label: 'Undo',
            run: () => void api.undoMemory(item.id).then(setMemories, () => pushToast('That could not be undone', 'error')),
          });
        }
      },
      () => {},
    );
  }, [learnFor]);

  // Initial load
  useEffect(() => {
    void (async () => {
      try {
        await refreshState();
        await Promise.all([refreshModels(), syncDownloads()]);
        // macOS takes a while to say which graphics chip it has.
        window.setTimeout(() => void api.getState().then((data) => library.setHardware(data.hardware), () => {}), 12_000);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to connect to local server', 'error');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { telemetry, cpuHistory, streamElapsedMs, buildNotice } = useTelemetryPolling({
    streamStartedAt,
    setBuildInfo,
  });

  // Sync accent theme
  useEffect(() => {
    if (!settings) return;
    document.documentElement.dataset.accent = settings.accent;
    return applyTheme(settings.theme, settings);
  }, [settings?.accent, settings?.theme, settings?.reduceMotion, settings?.highContrast]);

  useAppShortcuts({
    onTogglePalette: () => setPaletteOpen((v) => !v),
    onStartFind: () => setFinding(true),
    onToggleSidebar: () => setSidebarOpen((v) => !v),
    onNewChat: () => startNew(),
    onStopAll: () => stopAllRef.current(),
    onSelectStudioView: (view) => handleSelectStudioView(view),
    onSettings: () => openDockRef.current('system'),
  });

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConvId) ?? null,
    [conversations, activeConvId],
  );

  useEffect(() => {
    if (!homeOpen && activeConv && isProjectConversation(activeConv)) setLastProjectId(activeConv.id);
  }, [homeOpen, activeConv]);
  useEffect(() => {
    writePreference('resume', resumeOnLaunch ? 'on' : 'off');
    writePreference('last-project', resumeOnLaunch ? lastProjectId : null);
  }, [resumeOnLaunch, lastProjectId]);

  // The list holds only the end of each chat, so opening one reads the rest.
  const missing = activeConv?.partial ? activeConv.id : undefined;
  useEffect(() => {
    if (!missing) return;
    api.getConversation(missing).then(
      (chat) => setConversations((prev) => prev.map((item) => (item.id === chat.id && item.partial ? chat : item))),
      (error: Error) => pushToast(error.message, 'error'),
    );
  }, [missing, pushToast]);

  const activeModel = activeConv?.model || settings?.defaultModel || models[0]?.name || 'qwen3.5:4b';
  const activeMode: AssistantMode =
    studioView === 'chat' ? 'chat' : activeConv?.mode === 'plan' ? 'plan' : 'agent';
  const activeWorkspace = activeConv ? activeConv.workspacePath : (settings?.workspacePath ?? null);
  const approvalProject = activeConv?.projectId ? `project:${activeConv.projectId}` : activeWorkspace ? `workspace:${activeWorkspace}` : null;

  const artifacts = useMemo(() => {
    const extracted = activeConv ? extractArtifactsFromMessages(activeConv.messages) : [];
    const seen = new Set(extracted.map((a) => a.id));
    return [...extracted, ...customArtifacts.filter((a) => !seen.has(a.id))];
  }, [activeConv, customArtifacts]);

  // Skills that a project, or the person, keeps for Claude Code and Codex.
  useEffect(() => {
    let alive = true;
    chatApi.skills(activeWorkspace).then((list) => alive && setFileSkills(list), () => alive && setFileSkills([]));
    return () => {
      alive = false;
    };
  }, [activeWorkspace]);
  const ownSkills = useMemo(() => [...library.extras.skills, ...fileSkills], [library.extras.skills, fileSkills]);
  useEffect(() => setFinding(false), [activeConvId, studioView, homeOpen]);
  const screen = useScreen(Boolean(settings?.screenLook), (text) => pushToast(text, 'info'));
  const imageMode = useImageMode();
  const scroll = useStickToBottom(activeConv?.messages);
  const empty = !activeConv?.messages.length;
  const handleSelectStudioView = (next: StudioView) => {
    const page = dockOpen && dockTab !== 'canvas';
    if (next === studioView && !page && !(homeOpen && next === 'code')) return;
    if (next === 'code') sounds.power();
    else sounds.tick();
    if (narrow()) setSidebarOpen(false);
    // Each chat belongs to one view. Its first screen is where a new one starts.
    const stays = activeConv && viewOf(activeConv) === next;
    if (next === 'chat' && !stays) return goHome();
    setStudioView(next);
    setDockOpen(false);
    if (!stays) setActiveConvId(null);
  };
  const narrow = () => window.innerWidth < 800;
  const goHome = () => {
    showConv(null);
    setHomeOpen(true);
    setStudioView('chat');
    setDockOpen(false);
    setActiveSuperpower(null);
    if (narrow()) setSidebarOpen(false);
  };
  const openModels = (tab?: 'cloud' | 'openrouter' | 'hub' | 'suggested') => {
    openDock('models');
    setModelsTab(tab);
  };
  const openLibrary = (tab: LibraryTab) => {
    setLibraryTab(tab);
    openDock('apps');
  };
  const openDockRef = useRef<(tab: DockTab) => void>(() => {});
  const openDock = (tab:DockTab) => {
    setPluginsTab(undefined);
    setModelsTab(undefined);
    setDockTab(tab);
    setDockOpen(true);
    if(narrow()) setSidebarOpen(false);
  };
  openDockRef.current = openDock;
  const previousDownloads = useRef(downloads);
  useEffect(() => {
    for (const job of downloads) {
      const prior = previousDownloads.current.find((item) => item.id === job.id && item.startedAt === job.startedAt);
      if (prior?.state !== 'downloading' || (job.state !== 'completed' && job.state !== 'failed')) continue;
      notify(job.state === 'completed' ? 'Model ready' : 'Model download failed',
        job.state === 'completed' ? 'Open U1 to choose your new model.' : 'Open U1 to review the download and retry.',
        () => openDockRef.current('models'));
    }
    previousDownloads.current = downloads;
  }, [downloads]);
  const project = settings?.projects?.find(item=>item.id===activeConv?.projectId);
  const localOnly = Boolean(activeConv?.projectId && (!project || project.localOnly));
  const isOnline = (name: string) => isModelOnline(name, models);
  const chatModels = models.filter(supportsChat);
  const usableModels = localOnly ? chatModels.filter((model) => !isOnline(model.name)) : chatModels;
  const otherModels = rankSecondOpinionModels(chatModels, activeModel, localOnly);

  /** A plain chat starts on the first screen, so nothing is saved until something is sent. */
  const startNew = (where?: { project?: string; folder?: string }) => {
    setDockOpen(false);
    if (narrow()) setSidebarOpen(false);
    if (where?.folder) {
      setStudioView('code');
      void handleNewChat('agent', undefined, where.folder);
    } else if (where?.project) {
      setStudioView('chat');
      // A different project must never inherit the previous project's attached folder.
      void handleNewChat('chat', where.project, activeConv?.projectId === where.project ? undefined : null);
    } else if (studioView === 'code') void handleNewChat('agent', project?.id);
    else {
      goHome();
      window.setTimeout(() => window.dispatchEvent(new Event('u1:focus-composer')), 260);
    }
  };

  const openTask = async (task: LocalTask) => {
    try {
      if (task.error) { setReviewTaskId(task.id); setTasksOpen(true); return; }
      if (task.raceId && task.folder) {
        const chat =
          conversations.filter((item) => item.workspacePath === task.folder && viewOf(item) === 'code').sort((a, b) => b.updatedAt - a.updatedAt)[0] ??
          (await api.createConversation({ model: activeModel, mode: 'agent', workspacePath: task.folder }));
        setConversations((prev) => (prev.some((item) => item.id === chat.id) ? prev : [chat, ...prev]));
        setActiveConvId(chat.id);
        setStudioView('code');
        setOpenRace({ id: task.raceId });
      } else if (task.resultId) {
        const result = await api.getConversation(task.resultId!).catch(() => undefined);
        if (!result) throw new Error('This result was removed from chat history.');
        setConversations((prev) => [result, ...prev.filter((item) => item.id !== result.id)]);
        setActiveConvId(result.id);
        setStudioView('chat');
        setCustomArtifacts([]);
      } else {
        setReviewTaskId(task.id);
        setTasksOpen(true);
        return;
      }
      setTasksOpen(false);
      setReviewTaskId(undefined);
      setDockOpen(false);
      if (narrow()) setSidebarOpen(false);
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error');
    }
  };
  const { tasks, load: loadTasks } = useTasks((task) => {
    if (task.finishedAt) recordAlert.current({ id: `task:${task.id}:${task.finishedAt}`, target: 'task', targetId: task.id, outcome: task.error ? 'failed' : 'finished', at: task.finishedAt, seen: false });
    if (task.error) sounds.alert();
    else sounds.complete();
    notify(task.error ? 'A scheduled task did not finish' : task.kind === 'reminder' ? 'U1 reminder' : 'A scheduled task has finished', task.kind === 'reminder' ? 'Open U1 to view your reminder.' : task.name, () => void openTask(task));
    pushToast(task.error ? `${task.name}: ${task.error}` : task.kind === 'reminder' ? `Reminder: ${task.prompt}` : `${task.name} has finished`, task.error ? 'error' : 'success', () => void openTask(task), false);
  });

  const inbox = useInbox(Object.keys(turns).length + tasks.filter((task) => task.running).length);
  const alertHistory = useAlertHistory(inbox.inbox?.needs, inbox.inbox?.results);
  recordAlert.current = alertHistory.add;
  const durableAlerts: AlertItem[] = buildDurableAlerts(alertHistory.records, conversations, tasks, {
    openChat: (chatId) => openChatRef.current(chatId),
    openTask: (task) => void openTask(task),
    reviewTask: (taskId) => {
      setReviewTaskId(taskId);
      setTasksOpen(true);
    },
    snooze: (recordId) => alertHistory.snooze(recordId),
  });
  const allAlerts = [...durableAlerts, ...alerts].sort((a, b) => b.at - a.at);
  const stopAll = () =>
    void stopEverything().then(
      ({ stopped }) => {
        pushToast(stopped ? 'Stopped everything' : 'Nothing was running', 'success');
        void inbox.load();
      },
      (error: Error) => pushToast(error.message, 'error'),
    );
  const stopAllRef = useRef(stopAll);
  stopAllRef.current = stopAll;
  // A saved local briefing replaces the old on-open summary; never emit both.
  const briefing = settings?.morningSummary ? inbox.inbox?.briefing : undefined;
  useEffect(() => {
    if (!briefing || !isNewBriefing(briefing)) return;
    const text = 'Your daily briefing is ready. Open the inbox to review it.';
    notify('U1 daily briefing', text, () => openDock('inbox'));
    sounds.notify();
    pushToast(text, 'info', () => openDock('inbox'));
  }, [briefing?.id]);

  const firstBenchmark = telemetry?.firstBenchmark;
  useEffect(() => {
    if (!firstBenchmark) return;
    const key = 'u1:first-benchmark-seen';
    try {
      if (localStorage.getItem(key) === String(firstBenchmark.at)) return;
      localStorage.setItem(key,String(firstBenchmark.at));
    } catch { return; }
    const text='Your first-launch benchmark is ready in System. Export it to share the measurements.';
    pushToast(text,'info',()=>openDock('system'));
    notify('U1 benchmark ready',text,()=>openDock('system'));
  },[firstBenchmark?.at]);

  // Less motion on battery, and while a model on this computer needs the processor.
  const calm =
    telemetry?.thermal?.powerSource === 'Battery' || Object.values(turns).some((turn) => turn.state === 'running' && !isOnline(turn.model)) || tasks.some((task) => task.running);
  useEffect(() => {
    document.documentElement.dataset.calm = String(calm);
  }, [calm]);

  const applyUpdateSettings = async (patch: Partial<AppSettings>) => {
    const updated = await api.updateSettings(patch);
    setSettings(updated);
  };

  const briefingKnown = useRef<{projects:Set<string>;bots:Set<string>}|undefined>(undefined);
  const briefingSettings = useRef(settings);
  briefingSettings.current=settings;
  useEffect(()=>{
    if(!settings)return;
    const next={projects:new Set((settings.projects??[]).map(p=>p.id)),bots:new Set(library.extras.bots.map(b=>b.id))};
    const prior=briefingKnown.current;
    briefingKnown.current=next;
    if(!prior||!settings.morningSummary)return;
    const offer=(kind:'projectIds'|'botIds',id:string,name:string)=>{
      pushToast(`Add ${name} to your daily briefing?`,'info',{label:'Add to briefing',run:()=>{
        const current=briefingSettings.current;
        if(!current?.morningSummary)return;
        void applyUpdateSettings({briefingSubscriptions:updateBriefingItem(current.briefingSubscriptions??defaultBriefingSubscriptions(),kind,id,true)})
          .then(()=>pushToast('Added to daily briefing.','success'),error=>pushToast(error instanceof Error?error.message:'Could not save briefing preference','error'));
      }},false);
    };
    for(const p of settings.projects??[])if(!prior.projects.has(p.id))offer('projectIds',p.id,p.name);
    for(const b of library.extras.bots)if(!prior.bots.has(b.id))offer('botIds',b.id,b.name);
  },[settings?.projects,library.extras.bots,settings?.morningSummary]);

  const handleNewChat = async (modeOverride?: AssistantMode, projectId?: string, folder?: string | null) => {
    if(!homeOpen && activeConv?.messages.length===0 && (folder === undefined || activeConv.workspacePath === folder) && (activeConv.projectId??null)===(projectId??null) && activeConv.mode===modeOverride && !sessionStorage.getItem('u1:draft:'+activeConv.id)){
      window.dispatchEvent(new Event('u1:focus-composer'));
      return;
    }
    const nextMode = modeOverride ?? settings?.defaultMode ?? 'chat';
    const conv = await api.createConversation({
      model: activeModel,
      mode: nextMode,
      projectId,
      workspacePath: folder === undefined ? activeWorkspace : folder,
    });
    setConversations((prev) => [conv, ...prev]);
    setActiveConvId(conv.id);
    setCustomArtifacts([]);
    setActiveSuperpower(null);
    scroll.stick.current = true;
  };

  const handleCompactChat = async () => {
    if (!activeConvId || compacting || streaming) return;
    setCompacting(true);
    try {
      const res = await api.compactConversation(activeConvId);
      setConversations((prev) =>
        prev.map((c) => (c.id === res.conversation.id ? res.conversation : c)),
      );
      if (res.compacted) {
        pushToast('Older messages are summarized for the model. Your chat is unchanged.', 'success');
      } else {
        pushToast('Not enough messages to compact yet (need 5+)', 'info');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to compact chat', 'error');
    } finally {
      setCompacting(false);
    }
  };

  const handleSelectModel = async (name: string) => {
    if (!usableModels.some(model=>model.name===name)) { pushToast('That model is unavailable in this chat. Choose another installed model.', 'error'); return; }
    try {
      if (activeConv) {
        const updated = await api.updateConversation(activeConv.id, { model: name });
        setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      }
      await applyUpdateSettings({ defaultModel: name });
      if (autoRouteEnabled) setAutoRouteEnabled(false);
      pushToast(`Switched to ${name}`, 'info');
    } catch(error) { pushToast(error instanceof Error?error.message:'Model selection could not be saved.','error'); }
  };

  const permission: Permission = activeMode === 'plan' ? 'plan' : activeConv?.autoRun ? 'auto' : activeConv?.autoEdits ? 'edits' : 'ask';
  const handlePermission = async (next: Permission) => {
    try {
      const mode = next === 'plan' ? 'plan' : 'agent';
      const conv =
        activeConv ?? (await api.createConversation({ model: activeModel, mode, workspacePath: activeWorkspace }));
      const updated = await api.updateConversation(conv.id, { mode, autoEdits: next === 'edits' || next === 'auto', autoRun: next === 'auto' });
      setConversations((prev) => [updated, ...prev].filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i));
      setActiveConvId(updated.id);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleAttachWorkspace = async (dirPath: string) => {
    const res = await api.attachWorkspace(dirPath, activeConv?.id);
    setSettings(res.settings);
    if (res.conversation) {
      setConversations((prev) => prev.map((c) => (c.id === res.conversation!.id ? res.conversation! : c)));
    }
    // Automatically enable agent mode when attaching a workspace
    const nextMode = activeMode === 'plan' ? 'plan' : 'agent';
    if(res.conversation){
      const updated=await api.updateConversation(res.conversation.id,{mode:nextMode});
      setConversations(prev=>prev.map(c=>c.id===updated.id?updated:c));
    }
    setStudioView('code');
    setHomeOpen(false);
    setDockOpen(false);
    pushToast(`Working in ${dirPath.split('/').pop()}`, 'success');
  };

  const handleDetachWorkspace = async () => {
    const res = await api.detachWorkspace(activeConv?.id);
    setSettings(res.settings);
    if (res.conversation) {
      setConversations((prev) => prev.map((c) => (c.id === res.conversation!.id ? res.conversation! : c)));
    }
    pushToast('This chat no longer works in a folder', 'info');
  };

  const handleSend = async (
    text: string,
    given: AttachmentItem[],
    { retry = false, image, research: report, askModel, approvedModel, grantChat, skipScreen }: SendOptions = {},
  ) => {
    const reminder = !retry && !image && !askModel && !given.length ? parseRelativeReminder(text) : undefined;
    if (reminder) {
      try {
        await studio<LocalTask>('tasks', reminder);
        await loadTasks();
        const confirmation = `Reminder scheduled for ${new Date(reminder.nextRun).toLocaleString()}.`;
        pushToast(confirmation, 'success', () => openDock('companion'));
        return confirmation;
      } catch (error) { pushToast(error instanceof Error ? error.message : 'Could not schedule reminder.', 'error'); window.dispatchEvent(new CustomEvent('u1:focus-composer', { detail: text })); return 'I could not schedule that reminder.'; }
      return;
    }
    if (pendingModel && !approvedModel) {
      pushToast('Decide on the model change before sending another message.', 'info');
      return;
    }
    if(streaming) {
      // Goes out by itself when this answer is done.
      if (retry || askModel || !activeConvId) pushToast('Wait for this answer, or stop it first.', 'info');
      else setQueue((all) => [...all, { key: crypto.randomUUID(), chat: activeConvId, text, attachments: given, image, research: report }]);
      return;
    }
    const chosen = approvedModel ?? askModel ?? activeModel;
    const goesOut = isOnline(chosen);
    const sees = autoRouteEnabled ? models.some((model) => !isOnline(model.name) && model.capabilities?.includes('vision')) : models.find((model) => model.name === chosen)?.capabilities?.includes('vision');
    let attachments = goesOut && !settings?.screenToCloud ? given.filter((item) => !item.screen) : given;
    if (screen.on && !skipScreen && !retry && !image && !askModel) {
      const picture = screen.take();
      if (goesOut && !settings?.screenToCloud) pushToast('Your screen was left out, because this model runs in the cloud. You can allow it in Settings, Permissions.', 'info');
      else if (!sees) pushToast('Your screen was left out, because no model that can see pictures is chosen.', 'info');
      else if (picture) attachments = [...attachments, picture].slice(-8);
    }
    // Auto picks the model on this computer that fits the message.
    let targetModel = approvedModel ?? askModel ?? activeModel;
    const approvedContext = { chat: activeConvId, project: approvalProject };
    const localBotRequest = !retry && !image && !askModel && !given.length && detectBotCreationIntent(text).isBotRequest;
    if (!localBotRequest && !approvedModel && !retry && !image && !askModel && autoRouteEnabled && chatModels.filter((model) => !isOnline(model.name)).length > 1) {
      const decision = pickSmartModel({
        prompt: text,
        attachments,
        mode: activeMode,
        installed: chatModels.filter((model) => !isOnline(model.name)),
        currentModel: activeModel,
        modelStats,
        memoryBytes: telemetry?.ramTotalBytes,
        cpuSpeedLimit: telemetry?.thermal?.cpuSpeedLimit,
        powerSource: telemetry?.thermal?.powerSource,
      });
      if (decision.model && decision.model !== activeModel) {
        if (!modelApprovals.allows(approvedContext, decision.model)) {
          setPendingModels((old) => ({ ...old, [pendingKey]: { before: activeModel, after: decision.model, reason: decision.reason, text, attachments, options: { retry, image, research: report, askModel }, project: approvedContext.project } }));
          return;
        }
        targetModel = decision.model;
      }
    }

    let convId = activeConvId;
    if (!convId) {
      const created = await api.createConversation({
        model: targetModel,
        mode: activeMode,
        workspacePath: activeWorkspace,
      });
      setConversations((prev) => [created, ...prev]);
      setActiveConvId(created.id);
      convId = created.id;
    }
    if (grantChat) modelApprovals.grant('chat', { chat: convId, project: approvedContext.project }, targetModel);

    const tempUserId = `u-${Date.now()}`;
    const tempAsstId = `a-${Date.now()}`;
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== convId) return c;
        if (retry) return c;
        return {
          ...c,
          title: c.messages.length === 0 ? text.slice(0, 48) : c.title,
          updatedAt: Date.now(),
          messages: [
            ...c.messages,
            {
              id: tempUserId,
              role: 'user',
              content: text,
              attachments,
              askedModel: askModel,
              createdAt: Date.now(),
            },
            {
              id: tempAsstId,
              role: 'assistant',
              content: '',
              thinking: '',
              createdAt: Date.now() + 1,
              streaming: true,
              image,
              research: report,
              askedModel: askModel,
            },
          ],
        };
      }),
    );

    scroll.stick.current = true;
    sounds.send();
    const powerDef = getSuperpower(activeSuperpower, ownSkills);
    const id = convId;
    try {
      await follow(id, targetModel, (onEvent) =>
        api.streamChat(
          {
            conversationId: id,
            content: text,
            retry,
            model: askModel ? activeModel : targetModel,
            mode: activeMode,
            workspacePath: activeWorkspace,
            superpowerPrompt: powerDef?.instruction,
            webResearch: activeMode!=='plan' && (settings?.webResearchEnabled ?? false),
            selfCritique: settings?.selfCritiqueEnabled ?? false,
            attachments: retry ? undefined : attachments,
            image,
            research: report,
            askModel,
          },
          onEvent,
        ),
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
      // The server refused the prompt, so drop the messages that were shown early.
      setConversations((prev) =>
        prev.map((c) =>
          c.id === id ? { ...c, messages: c.messages.filter((m) => m.id !== tempUserId && m.id !== tempAsstId) } : c,
        ),
      );
    }
  };

  const removePendingModel = () => setPendingModels((old) => { const next = { ...old }; delete next[pendingKey]; return next; });
  const cancelModelApproval = () => {
    if (!pendingModel) return;
    removePendingModel();
    window.dispatchEvent(new CustomEvent('u1:focus-composer', { detail: pendingModel.text }));
    if (pendingModel.attachments.length) setIncomingAttachments(pendingModel.attachments);
  };
  const decideModelApproval = (scope: ModelApprovalScope) => {
    if (!pendingModel) return;
    const context = { chat: activeConvId, project: approvalProject };
    if (pendingModel.before !== activeModel || pendingModel.project !== context.project || (scope !== 'keep' && !usableModels.some((model) => model.name === pendingModel.after && !isOnline(model.name)))) {
      cancelModelApproval();
      pushToast('The model or project changed. Review the message again.', 'info');
      return;
    }
    const target = scope === 'keep' ? pendingModel.before : pendingModel.after;
    if (scope === 'project') modelApprovals.grant(scope, context, target);
    removePendingModel();
    void handleSend(pendingModel.text, pendingModel.attachments, { ...pendingModel.options, approvedModel: target, grantChat: scope === 'chat', skipScreen: true });
  };

  // A task that was made elsewhere is sent once its new conversation is the open one.
  const last = activeConv?.messages.at(-1);
  const waits = queue.filter((item) => item.chat === activeConvId);
  const [first] = waits;
  // After Stop, a failure or a question to the person, the next message waits until the person sends it.
  const free = !pendingModel && !streaming && !last?.streaming && !last?.interrupted && !last?.error && last?.botProposal?.status !== 'pending' && !last?.toolCalls?.some((call) => call.status === 'pending_approval');
  const sendQueued = (item: Queued) => {
    setQueue((all) => all.filter((other) => other.key !== item.key));
    void handleSend(item.text, item.attachments, { image: item.image, research: item.research });
  };
  useEffect(() => {
    if (first && free) sendQueued(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first, free]);

  const [nextSend, setNextSend] = useState<{ id: string; text: string } | null>(null);
  useEffect(() => {
    if (!nextSend || nextSend.id !== activeConvId) return;
    setNextSend(null);
    void handleSend(nextSend.text, []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextSend, activeConvId]);

  // The desktop widget sends questions and asks to open chats.
  const fromWidget = useRef<(message: WidgetMessage) => void>(() => {});
  fromWidget.current = (message) => {
    if ('ask' in message) {
      setStudioView('chat');
      void handleSend(message.ask, []);
      return;
    }
    if ('new' in message) {
      setStudioView('chat');
      void handleNewChat('chat');
      return;
    }
    const chosen = conversations.find((item) => item.id === message.open);
    if (!chosen) return;
    setActiveConvId(chosen.id);
    setStudioView(viewOf(chosen));
  };
  useEffect(() => {
    const channel = widgetChannel();
    channel.onmessage = (event) => fromWidget.current(event.data);
    return () => channel.close();
  }, []);
  const ready = settings !== null;
  useEffect(() => {
    if (!ready) return;
    const read = () => {
      const message = messageInHash(location.hash);
      if (!message) return;
      history.replaceState(null, '', location.pathname);
      fromWidget.current(message);
    };
    if (!resumeChecked.current) {
      resumeChecked.current = true;
      if (messageInHash(location.hash)) read();
      else if (resumeOnLaunch) {
        const project = chooseResume(conversations, lastProjectId);
        if (project) {
          setActiveConvId(project.id);
          setStudioView(viewOf(project));
        }
      }
    } else read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, [ready]);

  const openChat = (id: string) => {
    setActiveConvId(id);
    const chosen = conversations.find((c) => c.id === id);
    if (chosen) setStudioView(viewOf(chosen));
    setDockOpen(false);
    setCustomArtifacts([]);
    if (narrow()) setSidebarOpen(false);
    scroll.stick.current = true;
  };
  openChatRef.current = openChat;

  const handleStop = () => {
    if (activeConvId) void api.stopStream(activeConvId);
  };

  const handleResolveApprovals = async (decisions: Decision[], reply?: string) => {
    if (!activeConvId || streaming || !decisions.length) return;
    const ids = decisions.map((decision) => decision.id);
    setResolvingIds((prev) => new Set([...prev, ...ids]));
    try {
      await follow(activeConvId, activeModel, (onEvent) => api.resolveApprovals(decisions, onEvent, reply));
      setAuditLog(await api.getAuditLog());
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setResolvingIds((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
    }
  };

  const handleRetry = (msgId: string) => {
    const messages = activeConv?.messages ?? [];
    const index = messages.findIndex((m) => m.id === msgId);
    const prompt = messages[index - 1];
    if (prompt?.role !== 'user') return;
    sounds.power();
    void handleSend(prompt.content, prompt.attachments ?? [], { retry: true, image: messages[index].image });
  };

  const transcriptActions: TranscriptActions = {
    botProposal: async (conversationId, messageId, decision, research = false) => {
      const result = await request<{conversation: Conversation; bot?: import('../shared/types').Bot}>(`/api/chat/${encodeURIComponent(conversationId)}/bot-proposals/${encodeURIComponent(messageId)}`, 'POST', {decision, research});
      setConversations(previous => previous.map(chat => chat.id === conversationId ? result.conversation : chat));
      if (result.bot) library.setExtras(previous => ({...previous, bots: [result.bot!, ...previous.bots.filter(bot => bot.id !== result.bot!.id)]}));
      void inbox.load();
    },
    openBots: () => openDock('bots'),
    openArtifact: (artifact) => handleOpenArtifact(artifact),
    feedback: async (msgId, feedback) => {
      if (!activeConvId) return;
      setConversations((prev) =>
        prev.map((c) =>
          c.id !== activeConvId
            ? c
            : {
                ...c,
                messages: c.messages.map((m) => (m.id === msgId ? { ...m, feedback: feedback ?? undefined } : m)),
              },
        ),
      );
      const res = await api.sendFeedback(activeConvId, msgId, feedback);
      if (res.modelStats) setModelStats(res.modelStats);
    },
    react: async (msgId, reaction) => {
      if (!activeConvId) return;
      const message = activeConv?.messages.find((m) => m.id === msgId);
      // A glad reaction on an answer with no rating yet also counts as a good answer.
      const glad = reaction && reaction !== '👀' && !message?.feedback ? 'up' : undefined;
      setConversations((prev) =>
        prev.map((c) =>
          c.id !== activeConvId ? c : { ...c, messages: c.messages.map((m) => (m.id === msgId ? { ...m, reaction: reaction ?? undefined, ...(glad && { feedback: glad }) } : m)) },
        ),
      );
      if (reaction) sounds.react();
      const res = await api.sendFeedback(activeConvId, msgId, glad, reaction);
      if (res.modelStats) setModelStats(res.modelStats);
    },
    saveMemory: async (text) => {
      const saved = await api.addMemory(text, 'preference');
      setMemories((prev) => (prev.some((m) => m.id === saved.id) ? prev : [saved, ...prev]));
      pushToast('Saved to memory', 'success');
    },
    savePlaybook: async (title, prompt) => {
      const saved = await api.addPlaybook({ title, prompt, source: 'manual' });
      setPlaybooks((prev) => (prev.some((p) => p.id === saved.id) ? prev : [saved, ...prev]));
      pushToast('Saved. Find it in Settings, under Saved prompts', 'success');
    },
    retry: handleRetry,
    chooseVersion: async (msgId, index) => {
      if (!activeConvId) return;
      try {
        const updated = await api.chooseVersion(activeConvId, msgId, index);
        setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      } catch (err) {
        pushToast(err instanceof Error ? err.message : String(err), 'error');
      }
    },
    speak: speakMessage,
    followUp: (prompt) => void handleSend(prompt, []),
    changePicture: imageMode.start,
    forget: async (id) => {
      try {
        await api.deleteMemory(id);
        setMemories((prev) => prev.filter((item) => item.id !== id));
        pushToast('Removed from memory.', 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : String(err), 'error');
      }
    },
    studyCards: (messageId) => {
      if (!activeConv) return;
      setStudySource({ chatId: activeConv.id, messageId, title: activeConv.title });
      openLibrary('study');
    },
    openModels: () => openModels(),
    askStronger: otherModels.length ? () => setAskingStronger(true) : undefined,
    edit: async (message, text) => {
      if (!activeConv) return;
      try {
        const { conversation, copy } = await api.rewind(activeConv.id, message.id);
        setConversations((prev) => [copy, ...prev.map((chat) => (chat.id === conversation.id ? conversation : chat))]);
        pushToast('The chat as it was is kept as a copy', 'info');
        await handleSend(text, message.attachments ?? []);
      } catch (failure) {
        pushToast(failure instanceof Error ? failure.message : String(failure), 'error');
      }
    },
    branch: async (message) => {
      if (!activeConv) return;
      try {
        const copy = await api.branch(activeConv.id, message.id);
        setConversations((prev) => [copy, ...prev]);
        setActiveConvId(copy.id);
        setCustomArtifacts([]);
        scroll.stick.current = true;
        pushToast('This is a new chat, with everything up to that answer', 'success');
      } catch {
        pushToast('The new chat could not be made. Try again.', 'error');
      }
    },
  };

  const handleOpenArtifact = (artifact: ArtifactItem) => {
    sounds.power();
    setCustomArtifacts((prev) => {
      if (prev.some((a) => a.id === artifact.id)) return prev;
      return [...prev, artifact];
    });
    setActiveArtifactId(artifact.id);
    // The Code screen has its own preview tab.
    if (studioView === 'code') return;
    setDockOpen(true);
    setDockTab('canvas');
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setSoundEnabledState(next);
    if (next) sounds.toggle(true);
  };

  const archiveChat = async (id: string, archived: boolean) => {
    try {
      const updated = await chatApi.archive(id, archived);
      setConversations((prev) => prev.map((c) => (c.id === id ? updated : c)));
      if (archived && activeConvId === id) setActiveConvId(null);
      pushToast(archived ? 'Archived. It is at the end of the sidebar.' : 'The chat is back', 'success', archived ? { label: 'Undo', run: () => void archiveChat(id, false) } : undefined);
    } catch (error) {
      pushToast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const handleExport = () => {
    if (!activeConv) return;
    const text = formatConversationMarkdown(activeConv);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    link.download = exportFilenameForTitle(activeConv.title);
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const lastSpeed = speedSamples[speedSamples.length - 1]?.tokPerSec;

  const lastMessage = activeConv?.messages.at(-1);
  const closeVoice = useCallback(() => {
    setVoiceModalOpen(false);
    setWokenWith('');
  }, []);

  const voiceNeedsApproval = Boolean(lastMessage?.botProposal?.status === 'pending' || lastMessage?.toolCalls?.some(call => call.status === 'pending_approval'));
  const voiceScope = useRef<string | null>(null);
  const beginVoice = () => {
    if (streaming || pendingModel || voiceNeedsApproval) { pushToast('Finish the current turn or review its approval first.', 'info'); return; }
    voiceScope.current = activeConvId;
    readAloud.current?.abort();readAloud.current=undefined;setSpeakingId(null);
    if (homeOpen) setActiveConvId(null);
    sounds.open();
    setVoiceModalOpen(true);
  };
  // A modal must never obscure approval controls or follow a different conversation.
  useEffect(() => {
    if (!voiceModalOpen) return;
    if (pendingModel || voiceNeedsApproval || homeOpen || (dockOpen && dockTab !== 'canvas') || (voiceScope.current && voiceScope.current !== activeConvId)) {
      closeVoice();
      if (pendingModel || voiceNeedsApproval) pushToast('Review the approval in your conversation. You can resume the voice call afterward.', 'info');
    } else if (activeConvId) voiceScope.current = activeConvId;
  }, [voiceModalOpen, pendingModel, voiceNeedsApproval, activeConvId, homeOpen, dockOpen, dockTab, closeVoice, pushToast]);

  const contextUsedTokens = useMemo(() => estimateContextTokens(activeConv), [activeConv]);

  const handleWindowDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setWindowDragging(false);
    if (!e.dataTransfer.files?.length) return;
    const items = await parseDroppedFiles(e.dataTransfer.files);
    setIncomingAttachments(items);
    pushToast(`Attached ${items.length} file${items.length > 1 ? 's' : ''}`, 'success');
  };

  const composer = settings && (
    <>
      {waits.length > 0 && (
        <ul className="queued" aria-label="Messages that go out next">
          {waits.map((item, index) => (
            <li key={item.key}>
              <span>{item.text || `${item.attachments.length} files`}</span>
              {streaming ? (
                <small>{index ? 'After that' : 'Sent after this answer'}</small>
              ) : (
                <button type="button" className="link" onClick={() => sendQueued(item)}>
                  Send now
                </button>
              )}
              <button type="button" aria-label="Don’t send this" title="Don’t send this" onClick={() => setQueue((all) => all.filter((other) => other.key !== item.key))}>
                <X />
              </button>
            </li>
          ))}
        </ul>
      )}
      {pendingModel && <ModelApprovalCard before={pendingModel.before} after={pendingModel.after} reason={pendingModel.reason} prompt={pendingModel.text} project={project?.name ?? (activeWorkspace ? activeWorkspace.split(/[\\/]/).filter(Boolean).pop() : undefined)} onDecision={decideModelApproval} onCancel={cancelModelApproval} />}
      <Composer
        offline={Boolean(settings?.blockOutside)}
        githubProjectBlocked={Boolean(localOnly || project?.isolated)}
        githubConversationId={activeConvId??undefined}
        onGithubAttach={handleAttachWorkspace}
        onGithubLocalFolder={() => setFolderModalOpen(true)}
        key={activeConvId??'home'}
        draftId={activeConvId??'home'}
        compact={studioView === 'code'}
        welcome={studioView === 'chat' && empty}
        filesIn={studioView === 'code' ? activeWorkspace : null}
        leading={
          <>
            {studioView === 'code' && (
              <PermissionPicker value={permission} disabled={streaming} onChange={(next) => void handlePermission(next)} />
            )}
            {studioView === 'code' && activeConv && activeWorkspace && permission !== 'plan' && (
              <GoalPicker
                goal={activeConv.goal}
                disabled={streaming}
                onChange={async (goal) => {
                  try {
                    const updated = await chatApi.goal(activeConv.id, goal);
                    setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
                    return true;
                  } catch (error) {
                    pushToast(error instanceof Error ? error.message : String(error), 'error');
                    return false;
                  }
                }}
              />
            )}
            {localOnly && (
              <span className="stays" title="Chats in this project use only models on this computer, and nothing in them goes online.">
                <ShieldCheck /> Stays on this Mac
              </span>
            )}
          </>
        }
        trailing={
  <ModelPicker
            models={usableModels}
            active={activeModel}
            auto={autoRouteEnabled}
            effort={settings.effort}
            fast={settings.fastMode}
            disabled={streaming || Boolean(pendingModel)}
            onClearApprovals={() => { modelApprovals.clear(); pushToast('Model approvals cleared. U1 will ask again.', 'info'); }}
            onSelect={(name) => void handleSelectModel(name)}
            onAuto={toggleAutoRoute}
            onEffort={(effort) => void applyUpdateSettings({ effort })}
            onFast={() => void applyUpdateSettings({ fastMode: !settings.fastMode })}
            onManage={() => openModels()}
            onPull={settings.provider === 'ollama' ? () => openModels('suggested') : undefined}
          />
        }
        onSend={(text, atts) => {
          void handleSend(text, atts, { image: studioView === 'chat' ? imageMode.request : undefined, research: (studioView === 'chat' && research) || undefined });
          setResearch(false);
          imageMode.forgetFrom();
        }}
        onStop={handleStop}
        streaming={streaming}
        disabled={Boolean(pendingModel)}
        modelUnavailable={!usableModels.some(model=>model.name===activeModel) || (!telemetry?.engineOnline && !cloudProviderOf(activeModel))}
        allowLocalActions={studioView === 'chat'}
        suggestion={suggestion}
        onDismissSuggestion={() => setSuggestionState(undefined)}
        options={{
          toggles: [
            {
              label: 'Search the web',
              short: 'Search',
              hint: settings.blockOutside ? 'Outside connections are blocked in Settings.' : 'Adds links to what it finds.',
              on: settings.webResearchEnabled,
              onToggle: () => void applyUpdateSettings({ webResearchEnabled: !settings.webResearchEnabled }),
            },
            // Only the app can open a browser or use the Mac, so a phone or another browser doesn't show these.
            ...(IN_APP
              ? [
                  {
                    label: 'Use a browser',
                    short: 'Browser',
                    hint: settings.blockOutside || localOnly ? 'Outside connections are blocked here.' : 'U1 opens sites, reads them and fills them in, in its own window.',
                    on: settings.browserUse !== 'off',
                    onToggle: () => void applyUpdateSettings({ browserUse: settings.browserUse === 'off' ? 'ask' : 'off' }),
                  },
                  ...(ON_MAC ? [{
                    label: 'Use this Mac',
                    short: 'Mac',
                    hint: 'U1 clicks and types in your apps while a sign with Stop stays on screen.',
                    on: settings.macUse !== 'off',
                    onToggle: () => void applyUpdateSettings({ macUse: settings.macUse === 'off' ? 'ask' : 'off' }),
                  }] : []),
                ]
              : []),
            ...(studioView === 'chat'
              ? [
                  ...(settings.screenLook
                    ? [
                        {
                          label: 'Show U1 my screen',
                          short: 'Screen',
                          hint: 'You choose the screen or window. U1 gets one picture with each message that you send.',
                          on: screen.on,
                          onToggle: screen.on ? screen.stop : () => void screen.start(),
                        },
                      ]
                    : []),
                  {
                    label: 'Deep research',
                    short: 'Research',
                    hint:
                      settings.blockOutside || localOnly
                        ? 'It needs the web, and outside connections are blocked here.'
                        : 'Searches in several rounds, then writes a report with its sources. For your next message only.',
                    on: research,
                    onToggle: () => {
                      if (!research && (settings.blockOutside || localOnly)) return pushToast('Deep research needs the web, and outside connections are blocked here.', 'info');
                      setResearch(!research);
                    },
                  },
                  {
                    label: 'Make a picture',
                    hint: 'Your next message becomes a picture instead of an answer.',
                    on: imageMode.on,
                    onToggle: imageMode.on ? imageMode.stop : () => imageMode.start(),
                  },
                  {
                    label: 'Check the answer twice',
                    short: 'Double check',
                    hint: 'Writes a draft, corrects it, then answers. Slower.',
                    on: settings.selfCritiqueEnabled,
                    onToggle: () => void applyUpdateSettings({ selfCritiqueEnabled: !settings.selfCritiqueEnabled }),
                  },
                ]
              : []),
            {
              label: 'Suggest the next step',
              hint: 'Offers a local-model next step after a finished answer. Tab to use, Escape to dismiss.',
              on: settings.suggestNext,
              onToggle: () => void applyUpdateSettings({ suggestNext: !settings.suggestNext }),
            },
            {
              label: 'Read answers aloud',
              hint: 'Uses the voice on this computer.',
              on: settings.voiceAutoSpeak,
              onToggle: () => void applyUpdateSettings({ voiceAutoSpeak: !settings.voiceAutoSpeak }),
            },
          ],
          skill: activeSuperpower,
          ownSkills,
          onSkill: (id) => {
            if (id) sounds.power();
            else sounds.tick();
            setActiveSuperpower(id);
          },
          contextLimit: settings.contextLimit,
          cloudLimit: cloudProviderOf(activeModel) ? (models.find((model) => model.name === activeModel)?.contextLength ?? null) : undefined,
          usedLimit: activeConv?.messages.findLast((message) => message.metrics?.contextLimit)?.metrics?.contextLimit,
          contextUsed: contextUsedTokens,
          onContextLimit: (contextLimit) => void applyUpdateSettings({ contextLimit }),
          onShorten: (activeConv?.messages.length ?? 0) > 4 && !streaming ? () => void handleCompactChat() : undefined,
          shortening: compacting,
        }}
        liveTokPerSec={lastSpeed}
        streamElapsedMs={streamElapsedMs}
        activeModel={activeModel}
        installedModels={models}
        autoRouteEnabled={autoRouteEnabled}
        onSwitchModel={(m) => void handleSelectModel(m)}
        onOpenVoiceChat={beginVoice}
        imageMode={studioView === 'chat' ? imageMode : undefined}
        onAddKey={() => openModels('cloud')}
        incomingAttachments={incomingAttachments}
        onConsumeIncomingAttachments={() => setIncomingAttachments([])}
        onToast={pushToast}
        cpuSpeedLimit={telemetry?.thermal?.cpuSpeedLimit}
        powerSource={telemetry?.thermal?.powerSource}
      />
    </>
  );

  const panels = settings && (
          <DockPanels
            catalogConversationId={activeConvId ?? undefined}
            catalogWebAllowed={Boolean(settings.webResearchEnabled && !settings.blockOutside && !localOnly)}
            inbox={{
              state: inbox,
              onOpen: (item) => {
                const task = item.taskId && tasks.find((entry) => entry.id === item.taskId);
                if (task) void openTask(task);
                else if (item.chatId) openChat(item.chatId);
                if (item.kind !== 'approval') inbox.finish([item.id]);
              },
              onOpenChat: openChat,
              onStop: stopAll,
              onTasks: () => setTasksOpen(true),
              onLimits: () => openModels('cloud'),
            }}
            tab={dockTab}
            tasks={tasks}
            onRefreshTasks={loadTasks}
            onOpenTask={(task) => void openTask(task)}
            onOpenInbox={() => openDock('inbox')}
            settings={settings}
            library={library}
            activeModel={activeModel}
            artifacts={artifacts}
            activeArtifactId={activeArtifactId}
            telemetry={telemetry}
            cpuHistory={cpuHistory}
            speedSamples={speedSamples}
            modelsTab={modelsTab}
            pluginsTab={pluginsTab}
            onOpenPacksSection={(tab)=>{openDock('plugins');setPluginsTab(tab);}}
            libraryTab={libraryTab}
            onLibraryTab={setLibraryTab}
            studySource={studySource}
            onStudySourceUsed={forgetSource}
            onSelectArtifact={setActiveArtifactId}
            onOpenArtifact={handleOpenArtifact}
            onSettings={(next) => setSettings(next)}
            onUpdateSettings={applyUpdateSettings}
            onSelectModel={(name) => void handleSelectModel(name)}
            onSend={async (prompt) => { await handleSend(prompt, []); }}
            onImported={(chats) => setConversations((prev) => [...prev, ...chats.filter((chat) => !prev.some((item) => item.id === chat.id))])}
            onOpenConversation={(conversation) => {
              setConversations((prev) => [conversation, ...prev.filter((c) => c.id !== conversation.id)]);
              setActiveConvId(conversation.id);
            }}
            onWriteTask={async ({ folder, title, prompt }) => {
              const created = await api.createConversation({ title, model: activeModel, mode: 'agent', workspacePath: folder });
              setConversations((prev) => [created, ...prev]);
              setActiveConvId(created.id);
              setStudioView('code');
              setDockOpen(false);
              setNextSend({ id: created.id, text: prompt });
            }}
            onOpenFolder={handleAttachWorkspace}
            onWrite={(text) => {
              if (narrow()) setDockOpen(false);
              window.dispatchEvent(new CustomEvent('u1:focus-composer', { detail: text }));
            }}
            onMakePicture={(from) => {
              if (narrow()) setDockOpen(false);
              setStudioView('chat');
              imageMode.start(from);
            }}
            onCompare={() => setCompareModalOpen(true)}
            onUseSkill={(id) => {
              sounds.power();
              setActiveSuperpower(id);
              window.dispatchEvent(new CustomEvent('u1:focus-composer'));
            }}
            onScheduleBot={(bot) => { setInitialTaskBot(bot); setTasksOpen(true); }}
            onStartBot={async (bot) => {
              const created = await api.createConversation({ botId: bot.id, title: bot.name, model: bot.model ?? activeModel, mode: 'chat', workspacePath: null });
              setConversations((prev) => [created, ...prev]);
              setActiveConvId(created.id);
              setStudioView('chat');
              if (bot.model) setAutoRouteEnabled(false);
              setDockOpen(false);
            }}
            sound={soundEnabled}
            onSound={toggleSound}
            onToast={pushToast}
          />
  );
  /** Models, plugins and the other screens fill the middle. Only Canvas opens beside a chat. */
  const page = dockOpen && dockTab !== 'canvas' ? dockTab : undefined;

  return (
    <DeviceFitProvider.Provider value={{hardware:library.hardware,settings:settings??undefined,models,observations:modelStats,engineOnline:telemetry?.engineOnline}}>
    <div
      data-live={voiceNeedsApproval ? 'waiting' : streaming ? 'answering' : hasActiveDownloads || tasks.some((task) => Boolean(task.running)) ? 'working' : 'idle'}
      className="studio"
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        dragDepthRef.current += 1;
        setWindowDragging(true);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setWindowDragging(false);
      }}
      onDrop={(e) => void handleWindowDrop(e)}
    >

      <DropOverlay visible={windowDragging} />
      <div className="u1-field" aria-hidden="true"><i /><i /><i /><i /></div>
      <ShortcutsSheet />

      {/* Left Sidebar */}
      <Sidebar
        open={sidebarOpen}
        narrow={narrowSidebar}
        onClose={() => setSidebarOpen(false)}
        conversations={conversations}
        onHome={goHome}
        activeId={activeConvId}
        turns={turns}
        downloads={downloads}
        unread={unread}
        onSelect={openChat}
        onNewChat={startNew}
        onSearch={() => setPaletteOpen(true)}
        theme={settings?.theme}
        onTheme={(theme) => void applyUpdateSettings({ theme })}
        models={models.length}
        workspaceReady={Boolean(settings)}
        projects={settings?.projects??[]}
        onProjects={projects=>applyUpdateSettings({projects})}
        onMove={async(id,projectId)=>{
          const updated=await api.updateConversation(id,{projectId});
          setConversations(prev=>prev.map(c=>c.id===id?updated:c));
        }}
        onTasks={()=>setTasksOpen(true)}
        inboxCount={inbox.count}
        working={Object.keys(turns).length || (inbox.inbox?.running.length ?? 0)}
        onStopAll={stopAll}
        view={studioView} onView={handleSelectStudioView}
        dock={dockOpen?dockTab:undefined}
        onDock={openDock}
        onRename={async (id, title) => {
          const updated = await api.updateConversation(id, { title });
          setConversations((prev) => prev.map((c) => (c.id === id ? updated : c)));
        }}
        onTogglePin={async (id, pinned) => {
          const updated = await api.updateConversation(id, { pinned });
          setConversations((prev) => prev.map((c) => (c.id === id ? updated : c)));
        }}
        onArchive={(id, archived) => void archiveChat(id, archived)}
        onDelete={async (id) => {
          await api.deleteConversation(id);
          setConversations((prev) => {
            const next = prev.filter((c) => c.id !== id);
            if (activeConvId === id) setActiveConvId(next.find((c) => viewOf(c) === studioView)?.id ?? null);
            return next;
          });
        }}
        alerts={<Alerts items={allAlerts} onSeen={() => { alertHistory.seen(new Set(durableAlerts.map(item => String(item.id)))); setAlerts(prev => prev.map(item => ({ ...item, seen: true }))); }} onClear={() => { alertHistory.clear(); setAlerts([]); }} />}
        engineOnline={Boolean(telemetry?.engineOnline)}
        blocked={Boolean(settings?.blockOutside)}
      />

      {/* Main Column */}
      <main inert={sidebarModal} data-view={page ? 'page' : homeOpen ? 'home' : studioView}>
        {buildNotice && <BuildNotice notice={buildNotice} ready={canReloadUI({
          turns: anyTurn, downloads: hasActiveDownloads, queued: queue.length > 0 || Boolean(nextSend),
          approvals: Object.keys(pendingModels).length > 0 || resolvingIds.size > 0 || voiceNeedsApproval, voice: voiceModalOpen || Boolean(speakingId),
          taskRunning: tasks.some(task => Boolean(task.running)), temporary, compacting,
        })} />}
        {studioView === 'chat' && !homeOpen && !page && (
          <ChatHeader
            title={empty || !activeConv ? 'New chat' : activeConv.title}
            project={project?.name}
            artifactCount={artifacts.length}
            onOpenSidebar={sidebarOpen ? undefined : () => setSidebarOpen(true)}
            onCanvas={() => openDock('canvas')}
            onOpenFolder={() => setFolderModalOpen(true)}
            actions={[
              { label: 'Search and commands  ⌘K', run: () => setPaletteOpen(true) },
              { label: 'Find in this chat  ⌘F', run: () => setFinding(true), disabled: empty },
              { label: 'Archive this chat', run: () => activeConv && void archiveChat(activeConv.id, true), disabled: empty || streaming },
              { label: 'Open the desktop widget', run: openWidget },
              { label: 'Start a temporary chat', run: () => setTemporary(true) },
              { label: 'Compare two models', run: () => setCompareModalOpen(true) },
              {
                label: 'Shorten what the model sees',
                run: () => void handleCompactChat(),
                disabled: compacting || streaming || (activeConv?.messages.length ?? 0) < 5,
              },
              { label: 'Export as Markdown', run: handleExport, disabled: empty },
            ]}
          />
        )}

        <Warnings telemetry={telemetry} onOpen={openDock} />
        {finding && !page && !homeOpen && <FindInChat version={activeConv?.messages} onClose={() => setFinding(false)} />}

        {/* Active Workspace Stage: U1 Chat OR U1 Code Workbench */}
        <AnimatePresence mode="wait" initial={false}>
          {page && panels ? (
            <Page key={'page-' + page} tab={page} onOpenSidebar={sidebarOpen ? undefined : () => setSidebarOpen(true)} onClose={() => setDockOpen(false)}>
              {panels}
            </Page>
          ) : homeOpen && settings ? (
            <motion.div key="view-home" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : 0.2 }} className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <Home
                library={library}
                conversations={conversations}
                turns={turns}
                tasks={tasks}
                telemetry={telemetry}
                cpuHistory={cpuHistory}
                analytics={settings.analytics}
                composer={composer}
                resumeProject={chooseResume(conversations, lastProjectId)}
                resumeOnLaunch={resumeOnLaunch}
                onResumeOnLaunchChange={setResumeOnLaunch}
                onOpenSidebar={sidebarOpen ? undefined : () => setSidebarOpen(true)}
                onOpenChat={openChat}
                onOpenTask={(task) => void openTask(task)}
                onTasks={() => setTasksOpen(true)}
                onReviewTask={(id) => { setReviewTaskId(id); setTasksOpen(true); }}
                onUseModel={(name) => {
                  void handleSelectModel(name);
                  window.dispatchEvent(new Event('u1:focus-composer'));
                }}
                onModels={openModels}
                onPlugins={() => {
                  openDock('plugins');
                  setPluginsTab('store');
                }}
                onAnalytics={() => openDock('analytics')}
                onCode={() => void handleNewChat('agent').then(() => setStudioView('code'))}
                onPull={async (model) => {
                  try {
                    library.setDownloads((await api.startDownload(model)).downloads ?? []);
                  } catch (error) {
                    pushToast(error instanceof Error ? error.message : String(error), 'error');
                  }
                }}
              />
            </motion.div>
          ) : studioView === 'code' && settings ? (
            <motion.div
              key="view-code"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: reduceMotion ? 0 : 0.18, ease: 'easeOut' }}
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <CodeScreen
                key={activeConvId ?? 'new'}
                onOpenSidebar={sidebarOpen ? undefined : () => setSidebarOpen(true)}
                conversation={activeConv}
                workspacePath={activeWorkspace}
                settings={settings}
                models={chatModels}
                auditLog={auditLog}
                artifacts={artifacts}
                activeArtifactId={activeArtifactId}
                onSelectArtifact={setActiveArtifactId}
                resolvingIds={resolvingIds}
                speakingId={speakingId}
                busy={streaming}
                composer={composer}
                transcriptActions={transcriptActions}
                onDecide={(decisions, reply) => void handleResolveApprovals(decisions, reply)}
                onSend={(prompt) => void handleSend(prompt, [])}
                onOpenFolder={() => setFolderModalOpen(true)}
                onAttach={handleAttachWorkspace}
                onDetach={handleDetachWorkspace}
                onToast={pushToast}
                openRace={openRace}
              />
            </motion.div>
          ) : (
            <motion.div
              key="view-chat"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: reduceMotion ? 0 : 0.18, ease: 'easeOut' }}
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
        <div className={empty?'chat-welcome':'thread'}>
          {empty ? <div className="intro">
            <NewChatOrbit bodies={bodiesOf({ ...library, models: usableModels, downloads: [] }, Object.values(turns), telemetry)}
              onUseModel={(name) => { void handleSelectModel(name); window.dispatchEvent(new Event('u1:focus-composer')); }}
              onModels={openModels} />
            <h1>What can I help with?</h1>
            {telemetry && !cloudProviderOf(activeModel)&&(!telemetry.engineOnline||!models.length)&&
              <button className="setup" onClick={()=>setSetupOpen(true)}>
                {telemetry.engineOnline?'Choose a model to start with':'Ollama is not running. See how to start it'}
              </button>}
          </div> : activeConv&&<div ref={scroll.ref} onScroll={scroll.onScroll} className="custom-scroll flex-1 overflow-y-auto px-4 py-4">
            <div className="mx-auto max-w-3xl space-y-6 pb-4">
              <Transcript
                conversation={activeConv}
                actions={transcriptActions}
                busy={streaming}
                speakingId={speakingId}
                resolvingIds={resolvingIds}
                onDecide={(decisions) => void handleResolveApprovals(decisions)}
              />
            </div>
          </div>}
        {composer}
        {empty&&<div className="privacy"><ShieldCheck size={14}/>Chats are stored on this device.<button onClick={()=>setTemporary(true)}>Start a chat that isn’t saved</button></div>}
        </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <SidePanel open={dockOpen && dockTab === 'canvas' && !(studioView === 'code' && !homeOpen)} title="Canvas" inert={sidebarModal} onClose={() => setDockOpen(false)}>
        {panels}
      </SidePanel>

      <AppModals
        settings={settings}
        models={chatModels}
        usableModels={usableModels}
        otherModels={otherModels}
        activeModel={activeModel}
        activeConv={activeConv}
        conversations={conversations}
        connections={library.mcpServers}
        activeWorkspace={activeWorkspace}
        studioView={studioView}
        sidebarOpen={sidebarOpen}
        homeOpen={homeOpen}
        streaming={streaming}
        lastAssistantReply={lastMessage?.role === 'assistant' ? lastMessage.content : ''}
        lastAssistantReplyId={lastMessage?.role === 'assistant' ? lastMessage.id : ''}
        downloads={downloads}
        toasts={toasts}
        folderModalOpen={folderModalOpen}
        temporary={temporary}
        tasksOpen={tasksOpen}
        reviewTaskId={reviewTaskId}
        initialTaskBot={initialTaskBot}
        askingStronger={askingStronger}
        paletteOpen={paletteOpen}
        compareModalOpen={compareModalOpen}
        voiceModalOpen={voiceModalOpen && !pendingModel && !voiceNeedsApproval}
        voiceContext={project?.name ? `${project.name} · ${activeConv?.title ?? 'New conversation'}` : activeConv?.title ?? (studioView === 'code' ? 'New Code conversation' : 'New chat')}
        wokenWith={wokenWith}
        setupOpen={setupOpen}
        screenOn={screen.on}
        onCloseFolderModal={() => setFolderModalOpen(false)}
        onAttachWorkspace={handleAttachWorkspace}
        onDetachWorkspace={handleDetachWorkspace}
        onCloseTemporary={() => setTemporary(false)}
        onCloseTasks={() => {
          setTasksOpen(false);
          setReviewTaskId(undefined);
          setInitialTaskBot(undefined);
          void loadTasks();
        }}
        onOpenTask={openTask}
        onCloseAskStronger={() => setAskingStronger(false)}
        onAskStrongerSend={(model, text) => {
          setAskingStronger(false);
          void handleSend(text, [], { askModel: model });
        }}
        onClosePalette={() => setPaletteOpen(false)}
        onSelectModel={(name) => void handleSelectModel(name)}
        onNewChat={startNew}
        onOpenChat={openChat}
        onHome={goHome}
        onStopAll={stopAll}
        onOpenModels={openModels}
        onOpenPluginsStore={() => {
          openDock('plugins');
          setPluginsTab('store');
        }}
        onOpenTasks={() => setTasksOpen(true)}
        onStartPicture={() => {
          handleSelectStudioView('chat');
          imageMode.start();
        }}
        onToggleThinking={() => void applyUpdateSettings({ enableThinking: !(settings?.enableThinking ?? true) })}
        onOpenTemporary={() => setTemporary(true)}
        onSelectView={handleSelectStudioView}
        onOpenDock={openDock}
        onOpenLibrary={openLibrary}
        onOpenCompare={() => {
          sounds.power();
          setCompareModalOpen(true);
        }}
        onCompactChat={() => void handleCompactChat()}
        onToggleSound={toggleSound}
        onOpenFolder={() => setFolderModalOpen(true)}
        onSelectTheme={(theme) => void applyUpdateSettings({ theme })}
        onCloseCompare={() => setCompareModalOpen(false)}
        onKeepCompared={async (prompt, answer, model) => {
          const saved = await api.keepCompared({
            prompt,
            answer,
            model,
            conversationId: studioView === 'chat' ? activeConv?.id : undefined,
          });
          setConversations((all) => [saved, ...all.filter((item) => item.id !== saved.id)]);
          setActiveConvId(saved.id);
          setStudioView('chat');
          setCompareModalOpen(false);
          scroll.stick.current = true;
        }}
        onWakeVoice={(words) => {
          if (homeOpen || page || streaming || pendingModel || voiceNeedsApproval) { pushToast('Open an idle chat or Code project to start a voice call.', 'info'); return; }
          setWokenWith(words);
          beginVoice();
        }}
        onStopListening={() => void applyUpdateSettings({ wakeWord: false })}
        onStopScreen={screen.stop}
        onVoiceSend={(text) => handleSend(text, [], { skipScreen: true })}
        onVoiceStop={handleStop}
        onCloseVoice={closeVoice}
        onCancelDownload={async (id) => library.setDownloads((await api.cancelDownload(id)).downloads ?? [])}
        onFinishSetup={async ({ settings: patch, download, cloud, starter }) => {
          if (download) library.setDownloads((await api.startDownload(download)).downloads ?? []);
          await applyUpdateSettings(patch);
          setSetupOpen(false);
          if (starter) {
            await Promise.all([refreshModels(),syncDownloads()]);
            pushToast('Everyday starter is ready. It is now your local default model.', 'success');
          }
          if (cloud) openModels('openrouter');
          if (download) pushToast(`Downloading ${download}. Choose it in setup when it is ready.`, 'info');
        }}
        onDismissToast={(id) => setToasts((prev) => prev.filter((toast) => toast.id !== id))}
        onToast={pushToast}
      />
    </div>
    </DeviceFitProvider.Provider>
  );
}
