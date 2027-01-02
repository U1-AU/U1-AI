import type { InstalledPlugin, PluginOnDisk, PluginSourcePreview } from '../../shared/plugins';
import type { ChatGoal, CommandRule, Conversation, Extras, HandsStatus, McpServerConfig, SearchService, SearchServiceState, Skill } from '../../shared/types';
import { request } from './local';

export interface PluginState {
  installed: InstalledPlugin[];
  extras: Extras;
  mcpServers: McpServerConfig[];
  /** The plugin that was just added or changed */
  plugin?: InstalledPlugin;
}

const one = (id: string) => `/api/plugins/${encodeURIComponent(id)}`;

export const pluginsApi = {
  list: () => request<PluginState & { onDisk: PluginOnDisk[] }>('/api/plugins'),
  previewSource: (link:string,conversationId?:string) => request<PluginSourcePreview>('/api/plugins/source/preview','POST',{link,conversationId}),
  installSource: (token:string,conversationId?:string) => request<PluginState>('/api/plugins/source/install','POST',{token,conversationId,approved:true}),
  install: (link: string, name: string, parts?: string[],conversationId?:string) => request<PluginState>('/api/plugins', 'POST', { link, name, parts, approved:true, conversationId }),
  copy: (path: string,conversationId?:string) => request<PluginState>('/api/plugins', 'POST', { path, approved:true, conversationId }),
  update: (id: string,conversationId?:string) => request<PluginState>(`${one(id)}/update`, 'POST', {approved:true,conversationId}),
  change: (id: string, change: { enabled?: boolean; hooksOn?: boolean }) => request<PluginState>(one(id), 'PATCH', change),
  remove: (id: string) => request<PluginState>(one(id), 'DELETE'),
  connect: (id: string, name: string, keys: Record<string, string>) => request<PluginState>(`${one(id)}/connectors`, 'POST', { name, keys, trusted: true }),
};

export const chatApi = {
  /** Skills and commands of this project, and those that the person keeps for Claude Code or Codex */
  skills: (root: string | null) => request<{ skills: Skill[] }>(`/api/skills${root ? `?root=${encodeURIComponent(root)}` : ''}`).then((data) => data.skills),
  goal: (id: string, goal: Pick<ChatGoal, 'command' | 'limit'> | null) => request<Conversation>(`/api/conversations/${encodeURIComponent(id)}`, 'PATCH', { goal }),
  archive: (id: string, archived: boolean) => request<Conversation>(`/api/conversations/${encodeURIComponent(id)}`, 'PATCH', { archived }),
};

export const rulesApi = {
  list: () => request<{ rules: CommandRule[] }>('/api/command-rules').then((data) => data.rules),
  forget: ({ root, command }: CommandRule) => request<{ rules: CommandRule[] }>('/api/command-rules/forget', 'POST', { root, command }).then((data) => data.rules),
};

export const searchApi = {
  state: () => request<SearchServiceState>('/api/search-service'),
  save: (service: SearchService, change: { address?: string; key?: string }) => request<SearchServiceState & { problem?: string }>('/api/search-service', 'PUT', { service, ...change }),
  forgetKey: (service: 'brave' | 'tavily') => request<SearchServiceState>(`/api/search-service/${service}`, 'DELETE'),
};

export const handsApi = {
  status: () => request<HandsStatus>('/api/hands'),
  /** Opens the settings page of macOS, or the browser that U1 uses. "forget" signs that browser out of everything. */
  open: (what: 'accessibility' | 'screen' | 'browser' | 'forget' | 'stop') => request<HandsStatus>(`/api/hands/${what}`, 'POST', {}),
};
