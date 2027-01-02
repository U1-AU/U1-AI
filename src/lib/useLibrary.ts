import { supportsChat } from '../../shared/modelTags';
import { every } from './every';
import { cloudProviderOf } from '../../shared/models';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
    AppSettings,
    BuildInfo,
      DiscoveryItem,
    DownloadJob,
    Extras,
    HardwareProfile,
    InstalledModel,
    KnowledgeDoc,
    McpServerConfig,
    MemoryItem,
    ModelPerformanceStat,
    ModelUpdateInfo,
    PlaybookItem,
    PluginItem,
} from '../../shared/types';
import { api, type InitialState } from './api';

export type Library = ReturnType<typeof useLibrary>;

/** Models, downloads, memories, documents and extensions: what the app holds besides chats. */
export function useLibrary(
  onSettings: (update: (previous: AppSettings | null) => AppSettings | null) => void,
  pushToast: (message: string, kind?: 'info' | 'success' | 'error') => void,
) {
  const [hardware, setHardware] = useState<HardwareProfile | null>(null);
  const [models, setModels] = useState<InstalledModel[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [modelStats, setModelStats] = useState<ModelPerformanceStat[]>([]);
  const [discoveries, setDiscoveries] = useState<DiscoveryItem[]>([]);
  const [playbooks, setPlaybooks] = useState<PlaybookItem[]>([]);
  const [knowledgeDocs, setKnowledgeDocs] = useState<KnowledgeDoc[]>([]);
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>([]);
  const [extras, setExtras] = useState<Extras>({ bots: [], skills: [] });
  const [lastDiscoveryAt, setLastDiscoveryAt] = useState<number | undefined>(undefined);
  const [modelUpdates, setModelUpdates] = useState<ModelUpdateInfo[]>([]);
  const [downloads, setDownloads] = useState<DownloadJob[]>([]);
  const [buildInfo, setBuildInfo] = useState<BuildInfo | null>(null);
  const prevDownloadStatesRef = useRef<Record<string, DownloadJob['state']>>({});

  const load = useCallback((data: InitialState) => {
    setHardware(data.hardware);
    setMemories(data.memories ?? []);
    setModelStats(data.modelStats ?? []);
    setDiscoveries(data.discoveries ?? []);
    setPlaybooks(data.playbooks ?? []);
    setKnowledgeDocs(data.knowledgeDocs ?? []);
    setPlugins(data.plugins ?? []);
    setMcpServers(data.mcpServers ?? []);
    setExtras(data.extras);
    setLastDiscoveryAt(data.lastDiscoveryAt);
  }, []);

  const refreshModels = useCallback(async () => {
    const data = await api.getModels();
    const chatModels = data.models.filter(supportsChat);
    setModels(data.models);
    if (chatModels.length > 0) {
      onSettings((prev) => {
        if (!prev) return prev;
        // A cloud model can be missing only because the internet is.
        if (!cloudProviderOf(prev.defaultModel) && !chatModels.some((m) => m.name === prev.defaultModel)) {
          const preferred =
            chatModels.find((m) => m.name === 'qwen3.5:9b')?.name ||
            chatModels.find((m) => m.name.includes('coder'))?.name ||
            chatModels[0].name;
          void api.updateSettings({ defaultModel: preferred });
          return { ...prev, defaultModel: preferred };
        }
        return prev;
      });
    }
  }, [onSettings]);

  const hasActiveDownloads = useMemo(
    () => downloads.some((d) => d.state === 'downloading'),
    [downloads],
  );

  const syncDownloads = useCallback(async () => {
    try {
      const res = await api.getDownloads();
      const list = res.downloads ?? [];
      setDownloads(list);
      const prevMap = prevDownloadStatesRef.current;
      let anyJustCompleted = false;
      for (const job of list) {
        const prev = prevMap[job.id];
        if (prev === 'downloading' && job.state === 'completed') {
          anyJustCompleted = true;
          pushToast(`Downloaded ${job.model}`, 'success');
        } else if (prev === 'downloading' && job.state === 'failed') {
          pushToast(`Download failed: ${job.error || job.model}`, 'error');
        }
        prevMap[job.id] = job.state;
      }
      if (anyJustCompleted) {
        void refreshModels();
      }
    } catch {
      // ignore transient poll
    }
  }, [pushToast, refreshModels]);

  // Poll server-managed background downloads (fast while active, zero overhead when idle)
  useEffect(() => {
    if (!hasActiveDownloads) return every(syncDownloads, 8000);
    // Keep active downloads observable when the desktop window is in the background.
    const timer = window.setInterval(() => void syncDownloads(), 750);
    return () => window.clearInterval(timer);
  }, [hasActiveDownloads, syncDownloads]);

  return {
    hardware,
    setHardware,
    models,
    setModels,
    memories,
    setMemories,
    modelStats,
    setModelStats,
    discoveries,
    setDiscoveries,
    playbooks,
    setPlaybooks,
    knowledgeDocs,
    setKnowledgeDocs,
    plugins,
    setPlugins,
    mcpServers,
    setMcpServers,
    extras,
    setExtras,
    lastDiscoveryAt,
    setLastDiscoveryAt,
    modelUpdates,
    setModelUpdates,
    downloads,
    setDownloads,
    buildInfo,
    setBuildInfo,
    load,
    refreshModels,
    syncDownloads,
    hasActiveDownloads,
  };
}
