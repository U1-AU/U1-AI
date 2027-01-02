import { every } from './every';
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
  _onSettings: (update: (previous: AppSettings | null) => AppSettings | null) => void,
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
  const storagePollSequence=useRef(0);
  const latestStoragePoll=useRef(0);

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
    // Inventory refresh never changes the selected provider or model.
    // Setup and the explicit model picker own that decision.
    setModels(data.models);
  }, []);

  const hasActiveDownloads = useMemo(
    () => downloads.some((d) => d.state === 'downloading'),
    [downloads],
  );

  const syncDownloads = useCallback(async () => {
    const sequence=++storagePollSequence.current;
    const updateStorage=(value:number|null|undefined)=>{
      if(sequence<latestStoragePoll.current)return;
      latestStoragePoll.current=sequence;
      const free=typeof value==='number'&&Number.isFinite(value)&&value>=0?value:undefined;
      setHardware(previous=>previous&&previous.modelStorageFreeBytes!==free?{...previous,modelStorageFreeBytes:free}:previous);
    };
    try {
      const res = await api.getDownloads();
      updateStorage(res.modelStorageFreeBytes);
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
      // An unavailable measurement must not look like known remaining capacity.
      updateStorage(undefined);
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
