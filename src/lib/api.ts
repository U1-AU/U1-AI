import type { StarterAction } from '../../shared/starterModel';
import type { SuggestionIdentity } from '../../shared/suggestionPolicy';
import type { FoundSkill, SuggestedConnector } from '../../shared/connectors';
import type {
  Reaction,
  CompareEvent,
  AnalyticsRange,
  AnalyticsReport,
    CloudProvider,
    CloudProviderId,
    Extras,
    AppSettings,
    AttachmentItem,
    AssistantMode,
    AuditEntry,
    BrowseDirResponse,
    BuildInfo,
    CatalogModel,
    UpkeepReport,
    SetupReport,
    Conversation,
    DiscoveryItem,
    DownloadJob,
    FileCheckpointMeta,
    GitStatusInfo,
    HardwareProfile,
    HuggingFaceModel,
    HuggingFaceDetails,
    HuggingFaceSort,
    ImageMaker,
    ImageRequest,
    InstalledModel,
    MadeImage,
    KnowledgeDoc,
    FoundConnector,
    McpServerConfig,
    MemoryItem,
    ModelDetailsInfo,
    ModelPerformanceStat,
    ModelUpdateInfo,
    PlaybookItem,
    PluginItem,
    ProjectChanges,
    SpeedSample,
    StreamEvent,
    TurnInfo,
    SystemTelemetry,
    ToolCallRecord,
    WebSource,
    WorkspaceNode,
} from '../../shared/types';
import type { HubFilter } from '../../shared/modelTags';

export const imageUrl = (id: string) => `/api/images/${id}`;

export interface InitialState {
  settings: AppSettings;
  conversations: Conversation[];
  auditLog: AuditEntry[];
  pendingApprovals: ToolCallRecord[];
  speedSamples: SpeedSample[];
  memories: MemoryItem[];
  modelStats: ModelPerformanceStat[];
  discoveries?: DiscoveryItem[];
  playbooks?: PlaybookItem[];
  knowledgeDocs?: KnowledgeDoc[];
  plugins?: PluginItem[];
  mcpServers?: McpServerConfig[];
  lastDiscoveryAt?: number;
  /** Set when saved data was damaged and set aside */
  notice?: string;
  extras: Extras;
  hardware: HardwareProfile;
}

async function readSse(
  res: Response,
  onEvent: (event: unknown) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    let message = text;
    try {
      message = JSON.parse(text).error || text;
    } catch {
      // Not JSON: show the text itself.
    }
    throw new Error(message || `HTTP ${res.status}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';

  const onAbort = () => {
    reader.cancel().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const blocks = buf.split('\n\n');
      buf = blocks.pop() ?? '';
      for (const block of blocks) {
        const line = block
          .split('\n')
          .find((l) => l.startsWith('data:'));
        if (!line) continue;
        const jsonText = line.slice(5).trim();
        if (!jsonText) continue;
        try {
          onEvent(JSON.parse(jsonText));
        } catch {
          // ignore malformed chunk
        }
      }
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

async function providersFrom(res: Response): Promise<CloudProvider[]> {
  const data = (await res.json()) as { providers?: CloudProvider[]; error?: string };
  if (!res.ok) throw new Error(data.error ?? 'The key could not be changed.');
  return data.providers ?? [];
}

export type UpkeepRequest =
  | { action: 'look' }
  | { action: 'prepare'; kind: 'update' | 'patch' | 'check' }
  | { action: 'improve'; goal: string }
  | { action: 'test' | 'stop' | 'install' | 'discard'; id: string };

export const api = {
  async getState(): Promise<InitialState> {
    const res = await fetch('/api/state');
    if (res.status === 401) {
      // A browser window from before U1 started again, or one that was opened by hand.
      document.getElementById('root')!.textContent = 'This window has no key. Open the U1 AI app, or run “node u1.mjs open” in its folder.';
      document.getElementById('root')!.className = 'no-key';
    }
    if (!res.ok) throw new Error('U1 AI didn’t answer. Close it and open it again.');
    return res.json();
  },

  async getConversation(id: string): Promise<Conversation> {
    const res = await fetch(`/api/conversations/${id}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'This chat could not be read.');
    return data;
  },

  async getAuditLog(): Promise<InitialState['auditLog']> {
    return (await (await fetch('/api/audit')).json()).auditLog;
  },

  async getTelemetry(): Promise<SystemTelemetry> {
    const res = await fetch('/api/telemetry');
    if (!res.ok) throw new Error('Failed to fetch telemetry');
    return res.json();
  },

  async saveExtra(kind: keyof Extras, body: object, id?: string): Promise<Extras> {
    const res = await fetch(`/api/library/${kind}${id ? `/${id}` : ''}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'It could not be saved.');
    return data;
  },

  async deleteExtra(kind: keyof Extras, id: string): Promise<Extras> {
    const res = await fetch(`/api/library/${kind}/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('It could not be deleted.');
    return res.json();
  },

  async getSetup(): Promise<SetupReport> {
    const res = await fetch('/api/setup');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'U1 could not look at this computer.');
    return data;
  },

  async starterSetup(action: StarterAction, dailyChecks?: boolean): Promise<{ job?: DownloadJob; settings?: AppSettings; ok?: boolean }> {
    const res = await fetch('/api/setup/starter', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, dailyChecks }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Automatic model setup could not continue.');
    return data;
  },

  async probeSetupModel(model: string): Promise<{ ok: true; elapsedMs: number }> {
    const res = await fetch('/api/setup/probe-model', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'The local model check failed.');
    return data;
  },

  async getUpkeep(): Promise<UpkeepReport> {
    const res = await fetch('/api/upkeep');
    if (!res.ok) throw new Error('U1 could not look at itself.');
    return res.json();
  },

  async actUpkeep(request: UpkeepRequest): Promise<UpkeepReport> {
    const res = await fetch('/api/upkeep', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'That did not work. Try again.');
    return data;
  },

  async getUpkeepPatch(id: string): Promise<string> {
    const res = await fetch(`/api/upkeep/${id}/patch`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The changes could not be read.');
    return data.patch;
  },

  async openOllama(): Promise<void> {
    const res = await fetch('/api/setup/open-ollama', { method: 'POST' });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Ollama did not open.');
  },

  async getProviders(): Promise<CloudProvider[]> {
    return providersFrom(await fetch('/api/providers'));
  },

  async startOpenRouterAuthorization(): Promise<{id:string;url:string}> {
    const res = await fetch('/api/providers/openrouter/authorize',{method:'POST'});
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Authorization could not start.');
    return data;
  },

  async openRouterAuthorizationStatus(id:string): Promise<'pending'|'connecting'|'connected'|'failed'|'cancelled'> {
    const res = await fetch('/api/providers/openrouter/authorize/'+encodeURIComponent(id));
    if (!res.ok) throw new Error('Authorization status is unavailable.');
    return (await res.json()).status;
  },

  async cancelOpenRouterAuthorization(id:string): Promise<void> {
    await fetch('/api/providers/openrouter/authorize/'+encodeURIComponent(id),{method:'DELETE'});
  },

  async setProviderKey(id: CloudProviderId, key: string): Promise<CloudProvider[]> {
    return providersFrom(
      await fetch(`/api/providers/${id}/key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) }),
    );
  },

  async removeProviderKey(id: CloudProviderId): Promise<CloudProvider[]> {
    return providersFrom(await fetch(`/api/providers/${id}/key`, { method: 'DELETE' }));
  },

  /** A likely next message, or nothing */
  async suggestNext(identity: SuggestionIdentity, signal: AbortSignal): Promise<string> {
    const res = await fetch(`/api/conversations/${identity.conversationId}/suggest`, { method: 'POST', signal, headers: {'Content-Type':'application/json'}, body: JSON.stringify({messageId:identity.messageId,updatedAt:identity.updatedAt}) });
    return res.ok ? ((await res.json()) as { suggestion: string }).suggestion : '';
  },

  /** What U1 learned about the person from the last message, if anything */
  async learnFrom(conversationId: string): Promise<{ learned: MemoryItem[]; memories: MemoryItem[] }> {
    const res = await fetch(`/api/conversations/${conversationId}/learn`, { method: 'POST' });
    return res.ok ? res.json() : { learned: [], memories: [] };
  },

  async changeMemory(id: string, text: string): Promise<MemoryItem> {
    const res = await fetch(`/api/memories/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error);
    return body;
  },

  /** Takes back the last change to a memory, or forgets a new one. */
  async undoMemory(id: string): Promise<MemoryItem[]> {
    const res = await fetch(`/api/memories/${id}/undo`, { method: 'POST' });
    if (!res.ok) throw new Error('That could not be undone');
    return ((await res.json()) as { memories: MemoryItem[] }).memories;
  },

  async getBuildInfo(): Promise<BuildInfo> {
    const res = await fetch('/api/build-info');
    return res.json();
  },

  async checkModelUpdates(force = false): Promise<{ updates: ModelUpdateInfo[]; checkedAt: number }> {
    const res = await fetch(`/api/models/updates${force ? '?force=1' : ''}`);
    return res.json();
  },

  async runAutoUpdate(): Promise<{ updated: string[]; updates: ModelUpdateInfo[]; checkedAt: number }> {
    const res = await fetch('/api/models/auto-update', { method: 'POST' });
    return res.json();
  },

  async addMemory(text: string, category: MemoryItem['category'] = 'preference'): Promise<MemoryItem> {
    const res = await fetch('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, category }),
    });
    if (!res.ok) throw new Error('Failed to save memory');
    return res.json();
  },

  async deleteMemory(id: string): Promise<void> {
    await fetch(`/api/memories/${id}`, { method: 'DELETE' });
  },

  async distillMemories(): Promise<{ added: MemoryItem[]; memories: MemoryItem[] }> {
    const res = await fetch('/api/memories/distill', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not distill memories');
    return data;
  },

  async webSearch(query: string, limit = 6): Promise<{ sources: WebSource[]; provider: string; warning?: string }> {
    const res = await fetch('/api/web/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, limit }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Web search failed');
    return data;
  },

  async runDiscoveryScan(): Promise<{
    discoveries: DiscoveryItem[];
    lastDiscoveryAt: number;
    addedModels: number;
    addedWeb: number;
  }> {
    const res = await fetch('/api/evolution/discover', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Discovery scan failed');
    return data;
  },

  async addPlaybook(payload: {
    title: string;
    prompt: string;
    tags?: string[];
    source?: 'manual' | 'upvoted';
  }): Promise<PlaybookItem> {
    const res = await fetch('/api/playbooks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save playbook');
    return data;
  },

  async deletePlaybook(id: string): Promise<void> {
    await fetch(`/api/playbooks/${id}`, { method: 'DELETE' });
  },

  async usePlaybook(id: string): Promise<PlaybookItem> {
    const res = await fetch(`/api/playbooks/${id}/use`, { method: 'POST' });
    return res.json();
  },

  async addKnowledgeDoc(title: string, content: string): Promise<{ doc: KnowledgeDoc; docs: KnowledgeDoc[] }> {
    const res = await fetch('/api/knowledge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, content }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to add document');
    return data;
  },

  async deleteKnowledgeDoc(id: string): Promise<{ ok: boolean; docs: KnowledgeDoc[] }> {
    const res = await fetch(`/api/knowledge/${id}`, { method: 'DELETE' });
    return res.json();
  },

  async uploadKnowledgeFile(filename: string, base64: string): Promise<{ doc: KnowledgeDoc; docs: KnowledgeDoc[] }> {
    const res = await fetch('/api/knowledge/upload-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, base64 }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to extract document text');
    return data;
  },

  /** Asks two models the same question, or combines two answers, live. */
  async compare(
    route: 'compare' | 'compare/merge',
    body: Record<string, string>,
    onEvent: (event: CompareEvent) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const res = await fetch('/api/' + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    await readSse(res, (event) => onEvent(event as CompareEvent), signal);
  },

  /** Puts a compared answer in a chat. Without an id it starts a new one. */
  async keepCompared(body: { prompt: string; model: string; answer: string; conversationId?: string }): Promise<Conversation> {
    const res = await fetch('/api/compare/keep', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'This answer could not be kept.');
    return data;
  },

  async getGitStatus(root?: string): Promise<GitStatusInfo> {
    const qs = root ? `?root=${encodeURIComponent(root)}` : '';
    const res = await fetch(`/api/workspace/git/status${qs}`);
    return res.json();
  },

  async getGitDiff(relPath?: string, root?: string): Promise<{ diff: string }> {
    const qs = new URLSearchParams();
    if (relPath) qs.set('path', relPath);
    if (root) qs.set('root', root);
    const res = await fetch(`/api/workspace/git/diff?${qs.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to load diff');
    return data;
  },

  async getChanges(root: string): Promise<ProjectChanges> {
    const res = await fetch(`/api/workspace/changes?root=${encodeURIComponent(root)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not load changes');
    return data;
  },

  async revertFile(root: string, path: string): Promise<ProjectChanges> {
    const res = await fetch('/api/workspace/revert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root, path }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not revert this file');
    return data;
  },

  async commitFiles(root: string, message: string, paths: string[]): Promise<{ hash: string; changes: ProjectChanges }> {
    const res = await fetch('/api/workspace/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root, message, paths }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not commit');
    return data;
  },

  async publish(root: string, input: { branch: string; title: string; text: string }): Promise<{ url: string; changes: ProjectChanges }> {
    const res = await fetch('/api/workspace/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root, ...input }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not send the commits');
    return data;
  },

  async getCheckpoints(): Promise<FileCheckpointMeta[]> {
    const res = await fetch('/api/checkpoints');
    if (!res.ok) throw new Error('Could not load history');
    return (await res.json()).checkpoints ?? [];
  },

  async restoreCheckpoint(id: string): Promise<void> {
    const res = await fetch(`/api/checkpoints/${encodeURIComponent(id)}/restore`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Could not restore this version');
  },

  async draftCommitMessage(root?: string): Promise<{ message: string }> {
    const res = await fetch('/api/workspace/git/commit-message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to draft commit message');
    return data;
  },

  async addPlugin(payload: {
    name: string;
    description: string;
    category: PluginItem['category'];
    instruction: string;
  }): Promise<{ plugin: PluginItem; plugins: PluginItem[] }> {
    const res = await fetch('/api/extensions/plugins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to add plugin');
    return data;
  },

  async togglePlugin(
    id: string,
    enabled: boolean,
  ): Promise<{ plugin: PluginItem; plugins: PluginItem[]; settings: AppSettings }> {
    const res = await fetch(`/api/extensions/plugins/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update plugin');
    return data;
  },

  async deletePlugin(id: string): Promise<{ ok: boolean; plugins: PluginItem[] }> {
    const res = await fetch(`/api/extensions/plugins/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to delete plugin');
    return data;
  },

  /** Every change answers with the new list of connectors. */
  async connectors(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<McpServerConfig[]> {
    const res = await fetch(`/api/extensions/mcp${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The connector could not be changed.');
    return data.mcpServers;
  },

  async findConnectors(): Promise<FoundConnector[]> {
    const res = await fetch('/api/extensions/mcp/found');
    if (!res.ok) throw new Error('U1 could not look for connectors.');
    return (await res.json()).found;
  },

  async searchConnectors(query: string): Promise<SuggestedConnector[]> {
    const res = await fetch(`/api/extensions/mcp/directory?q=${encodeURIComponent(query)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The directory could not be searched.');
    return data.found;
  },

  async signIn(id: string): Promise<string> {
    const res = await fetch(`/api/extensions/mcp/${id}/sign-in`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The sign-in could not start.');
    return data.page;
  },

  async readConnectors(): Promise<McpServerConfig[]> {
    const res = await fetch('/api/extensions');
    if (!res.ok) throw new Error('U1 could not read your connectors.');
    return (await res.json()).mcpServers;
  },

  async downloadSkill(link: string): Promise<{ text: string; link: string } | { skills: FoundSkill[] }> {
    const res = await fetch(`/api/extensions/skill?link=${encodeURIComponent(link)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'The skill could not be downloaded.');
    return data;
  },

  async getAnalytics(range: AnalyticsRange): Promise<AnalyticsReport> {
    const res = await fetch(`/api/analytics?range=${range}`);
    if (!res.ok) throw new Error('Analytics could not be read.');
    return res.json();
  },

  async clearAnalytics(): Promise<void> {
    const res = await fetch('/api/analytics', { method: 'DELETE' });
    if (!res.ok) throw new Error('Analytics could not be deleted.');
  },

  async getHfSpaces(
    q = '',
    sort: 'trendingScore' | 'likes' = 'trendingScore',
  ): Promise<{
    spaces: Array<{
      id: string;
      title: string;
      author: string;
      description: string;
      sdk: string;
      likes: number;
      trendingScore: number;
      url: string;
      lastModified?: string;
    }>;
    live: boolean;
    error?: string;
  }> {
    const qs = new URLSearchParams({ sort });
    if (q.trim()) qs.set('q', q.trim());
    const res = await fetch(`/api/discover/hf-spaces?${qs.toString()}`);
    return res.json();
  },

  async getGitHubTrending(
    q = '',
    filter: 'trending-ai' | 'local-ai' | 'agents' | 'web-ui' | 'all-time' = 'trending-ai',
  ): Promise<{
    repos: Array<{
      id: number;
      fullName: string;
      description: string;
      stars: number;
      forks: number;
      language: string;
      url: string;
      updatedAt: string;
    }>;
    live: boolean;
    error?: string;
  }> {
    const qs = new URLSearchParams({ filter });
    if (q.trim()) qs.set('q', q.trim());
    const res = await fetch(`/api/discover/github-trending?${qs.toString()}`);
    return res.json();
  },

  async sendFeedback(
    convId: string,
    msgId: string,
    feedback: 'up' | 'down' | null | undefined,
    reaction?: Reaction | null,
  ): Promise<{ modelStats: ModelPerformanceStat[] }> {
    const res = await fetch(`/api/messages/${convId}/${msgId}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feedback, reaction }),
    });
    return res.json();
  },

  async getModels(): Promise<{ models: InstalledModel[]; online: boolean; error?: string }> {
    const res = await fetch('/api/models');
    return res.json();
  },

  async searchHuggingFace(
    query: string,
    options: { fitsOnly: boolean; sort: HuggingFaceSort; tags: HubFilter[] },
  ): Promise<{ models: HuggingFaceModel[]; error?: string }> {
    const params = new URLSearchParams({ q: query, fit: options.fitsOnly ? '1' : '0', sort: options.sort, tags: options.tags.join(',') });
    const res = await fetch(`/api/hf/search?${params}`);
    return res.json();
  },

  async getHuggingFaceModel(repo: string): Promise<Partial<HuggingFaceDetails> & { error?: string }> {
    const res = await fetch(`/api/hf/model?repo=${encodeURIComponent(repo)}`);
    return res.json();
  },

  async getDownloads(): Promise<{ downloads: DownloadJob[]; modelStorageFreeBytes?: number | null }> {
    const res = await fetch('/api/models/downloads');
    return res.json();
  },

  async startDownload(
    model: string,
    quant?: string,
  ): Promise<{ job: DownloadJob; downloads: DownloadJob[] }> {
    const res = await fetch('/api/models/pull/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, quant }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to start download');
    return data;
  },

  async cancelDownload(id: string): Promise<{ ok: boolean; downloads: DownloadJob[] }> {
    const res = await fetch('/api/models/downloads/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.downloads)) throw new Error(data.error || 'Could not update downloads.');
    return data;
  },

  async dismissDownload(id: string): Promise<{ ok: boolean; downloads: DownloadJob[] }> {
    const res = await fetch('/api/models/downloads/dismiss', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.downloads)) throw new Error(data.error || 'Could not update downloads.');
    return data;
  },

  async pullModel(
    model: string,
    onProgress: (ev: { status: string; model?: string; completed?: number; total?: number; percent?: number; error?: string }) => void,
    options?: { quant?: string; signal?: AbortSignal },
  ): Promise<void> {
    const res = await fetch('/api/models/pull', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, quant: options?.quant }),
      signal: options?.signal,
    });
    await readSse(res, (ev) => onProgress(ev as never), options?.signal);
  },

  async loadModel(model: string): Promise<void> {
    const res = await fetch('/api/models/load', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to load model');
    }
  },

  async unloadModel(model: string): Promise<void> {
    const res = await fetch('/api/models/unload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to unload model');
    }
  },

  async inspectModel(model: string): Promise<ModelDetailsInfo> {
    const res = await fetch('/api/models/inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to inspect model');
    return data;
  },

  async deleteLocalModel(model:string):Promise<void>{
    const res=await fetch('/api/models/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,confirm:model})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(data.error||'Model deletion failed.');
  },

  async copyModel(source: string, destination: string): Promise<{ ok: boolean; destination: string }> {
    const res = await fetch('/api/models/copy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source, destination }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to duplicate model');
    return data;
  },

  async saveCustomModel(payload: {
    model: string;
    from: string;
    system?: string;
    temperature?: number;
    topP?: number;
    numCtx?: number;
  }): Promise<{ ok: boolean; model: string }> {
    const res = await fetch('/api/models/save-custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save custom model');
    return data;
  },

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error('Failed to save settings');
    return res.json();
  },

  /** Goes back to just before a message. The chat as it was stays as a copy. */
  async rewind(id: string, messageId: string): Promise<{ conversation: Conversation; copy: Conversation }> {
    const res = await fetch(`/api/conversations/${encodeURIComponent(id)}/rewind`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'The message could not be changed.');
    return data;
  },

  async branch(id: string, messageId: string): Promise<Conversation> {
    const res = await fetch('/api/conversations/' + encodeURIComponent(id) + '/branch', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId }),
    });
    if (!res.ok) throw new Error('Could not branch this conversation');
    return res.json();
  },

  async createConversation(body?: {
    botId?: string;
    title?: string;
    projectId?: string | null;
    model?: string;
    mode?: AssistantMode;
    workspacePath?: string | null;
  }): Promise<Conversation> {
    const res = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
    if (!res.ok) throw new Error('Failed to create conversation');
    return res.json();
  },

  async updateConversation(
    id: string,
    patch: Partial<Pick<Conversation, 'projectId' | 'title' | 'pinned' | 'model' | 'mode' | 'workspacePath' | 'autoEdits' | 'autoRun'>>,
  ): Promise<Conversation> {
    const res = await fetch(`/api/conversations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to update conversation');
    }
    return res.json();
  },

  async deleteConversation(id: string): Promise<void> {
    await fetch(`/api/conversations/${id}`, { method: 'DELETE' });
  },

  async compactConversation(id: string): Promise<{
    compacted: boolean;
    conversation: Conversation;
    beforeCount: number;
    afterCount: number;
  }> {
    const res = await fetch(`/api/conversations/${id}/compact`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to compact chat');
    return data;
  },

  async stopStream(conversationId: string): Promise<void> {
    await fetch('/api/chat/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId }),
    });
  },

  async temporary(model:string,messages:{role:string;content:string}[],signal:AbortSignal,onToken:(delta:string)=>void){
    const res=await fetch('/api/studio/temporary',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,messages}),signal});
    let error='';
    await readSse(res,value=>{
      const event=value as {delta?:string;error?:string};
      if(event.delta)onToken(event.delta);
      if(event.error)error=event.error;
    },signal);
    if(error)throw new Error(error);
  },

  async streamChat(
    body: {
      conversationId?: string;
      content: string;
      retry?: boolean;
      model?: string;
      mode?: AssistantMode;
      workspacePath?: string | null;
      superpowerPrompt?: string;
      webResearch?: boolean;
      selfCritique?: boolean;
      attachments?: AttachmentItem[];
      image?: ImageRequest;
      /** Search the web in rounds and write a report */
      research?: boolean;
      /** Sends only the content to this model */
      askModel?: string;
    },
    onEvent: (event: StreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
    await readSse(res, (ev) => onEvent(ev as StreamEvent), signal);
  },

  async imageMakers(): Promise<ImageMaker[]> {
    const res = await fetch('/api/images/makers');
    if (!res.ok) throw new Error('U1 could not look for image makers.');
    return (await res.json()).makers;
  },

  async images(): Promise<MadeImage[]> {
    const res = await fetch('/api/images');
    if (!res.ok) throw new Error('The pictures could not be read.');
    return (await res.json()).images;
  },

  async deleteImage(id: string): Promise<void> {
    const res = await fetch(imageUrl(id), { method: 'DELETE' });
    if (!res.ok) throw new Error('The picture could not be deleted.');
  },

  async getTurns(): Promise<TurnInfo[]> {
    const res = await fetch('/api/turns');
    if (!res.ok) throw new Error('Could not load running answers');
    return (await res.json()).turns;
  },

  async followTurn(conversationId: string, onEvent: (event: StreamEvent) => void): Promise<void> {
    const res = await fetch(`/api/turns/${encodeURIComponent(conversationId)}/events`);
    await readSse(res, (ev) => onEvent(ev as StreamEvent));
  },

  /** Applies decisions in order. When others are still open, the answer waits for them. */
  async resolveApprovals(
    decisions: Array<{ id: string; approved: boolean; always?: boolean }>,
    onEvent: (event: StreamEvent) => void,
    reply?: string,
  ): Promise<void> {
    const res = await fetch('/api/approvals/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decisions, reply }),
    });
    if ((res.headers.get('content-type') || '').includes('text/event-stream')) {
      await readSse(res, (ev) => onEvent(ev as StreamEvent));
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Approval failed');
    onEvent({ type: 'snapshot', conversation: data.conversation });
  },

  async chooseVersion(conversationId: string, messageId: string, index: number): Promise<Conversation> {
    const res = await fetch(`/api/messages/${conversationId}/${messageId}/version`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ index }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not switch answers');
    return data;
  },

  async browseDirectories(dirPath?: string): Promise<BrowseDirResponse> {
    const qs = dirPath ? `?path=${encodeURIComponent(dirPath)}` : '';
    const res = await fetch(`/api/workspace/browse${qs}`);
    if (!res.ok) throw new Error('Failed to browse folders');
    return res.json();
  },

  async attachWorkspace(
    dirPath: string,
    conversationId?: string,
  ): Promise<{ workspacePath: string; settings: AppSettings; conversation?: Conversation }> {
    const res = await fetch('/api/workspace/attach', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: dirPath, conversationId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to attach workspace');
    return data;
  },

  async detachWorkspace(
    conversationId?: string,
  ): Promise<{ settings: AppSettings; conversation?: Conversation }> {
    const res = await fetch('/api/workspace/detach', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId }),
    });
    return res.json();
  },

  async getWorkspaceTree(root?: string): Promise<{ root: string | null; nodes: WorkspaceNode[] }> {
    const qs = root ? `?root=${encodeURIComponent(root)}` : '';
    const res = await fetch(`/api/workspace/tree${qs}`);
    if (!res.ok) throw new Error('Failed to load workspace tree');
    return res.json();
  },

  async readWorkspaceFile(
    relPath: string,
    root?: string,
  ): Promise<{ path: string; content: string; truncated: boolean; size: number }> {
    const qs = new URLSearchParams({ path: relPath });
    if (root) qs.set('root', root);
    const res = await fetch(`/api/workspace/file?${qs.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to read file');
    return data;
  },

  async searchWorkspace(
    q: string,
    root?: string,
  ): Promise<{ matches: Array<{ path: string; line: number; snippet: string }> }> {
    const qs = new URLSearchParams({ q });
    if (root) qs.set('root', root);
    const res = await fetch(`/api/workspace/search?${qs.toString()}`);
    return res.json();
  },

  /** Finds chats and documents by what they say. */
  async search(q: string, signal?: AbortSignal): Promise<Array<{ kind: 'chat' | 'doc'; id: string; title: string; snippet: string }>> {
    const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Search did not work.');
    return data.hits;
  },

  async clearAuditLog(): Promise<void> {
    await fetch('/api/workspace/audit/clear', { method: 'POST' });
  },
};
