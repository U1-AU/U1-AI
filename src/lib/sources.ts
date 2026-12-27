import { request } from './local';

export interface OllamaLibraryEntry {
  name: string;
  description: string;
  pulls: string;
  tagsCount: string;
  sizes: string[];
  url: string;
  pullRef: string;
  capabilities: string[];
}

export interface HfMediaModelEntry {
  id: string;
  author: string;
  task: string;
  library: string;
  downloads: number;
  likes: number;
  url: string;
  tags: string[];
}

export interface HfDatasetEntry {
  id: string;
  author: string;
  description: string;
  downloads: number;
  likes: number;
  url: string;
  tags: string[];
}

export interface DetectedLocalServer {
  id: string;
  name: string;
  url: string;
  provider: 'ollama' | 'local_api';
  online: boolean;
  modelCount: number;
  sampleModels: string[];
  note: string;
}

export interface CompanionAppInfo {
  id: string;
  name: string;
  category: string;
  description: string;
  installed: boolean;
  appPath?: string;
  downloadUrl: string;
  brewCmd?: string;
  intelNote: string;
}

export const sourcesApi = {
  ollamaLibrary: (q = '', category = '') => {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (category && category !== 'all') qs.set('c', category);
    return request<{ models: OllamaLibraryEntry[]; live: boolean; error?: string }>(`/api/discover/ollama-library?${qs.toString()}`);
  },
  hfMedia: (q = '', task = 'text-to-image') => {
    const qs = new URLSearchParams({ task });
    if (q) qs.set('q', q);
    return request<{ models: HfMediaModelEntry[]; live: boolean; task: string; error?: string }>(`/api/discover/hf-media?${qs.toString()}`);
  },
  hfDatasets: (q = '', sort: 'downloads' | 'likes' | 'trendingScore' = 'downloads') => {
    const qs = new URLSearchParams({ sort });
    if (q) qs.set('q', q);
    return request<{ datasets: HfDatasetEntry[]; live: boolean; error?: string }>(`/api/discover/hf-datasets?${qs.toString()}`);
  },
  detectServers: () =>
    request<{ servers: DetectedLocalServer[] }>('/api/providers/detect').then((data) => data.servers),
  importGguf: (body: { filePath: string; name: string; system?: string }) =>
    request<{ model: string; sizeBytes: number }>('/api/models/import-gguf', 'POST', body),
  companionApps: () =>
    request<{ apps: CompanionAppInfo[] }>('/api/discover/companion-apps').then((data) => data.apps),
  openCompanionApp: (id: string) =>
    request<{ name: string; appPath: string }>('/api/discover/companion-apps/open', 'POST', { id }),
  cloneGithubRepo: (url: string) =>
    request<{ path: string; repo: string; alreadyExists: boolean }>('/api/apps/git-clone', 'POST', { url }),
};
