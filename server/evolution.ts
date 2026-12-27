import type { AppSettings, DiscoveryItem } from '../shared/types.js';
import { tagsOfHub } from '../shared/modelTags.js';
import { searchHub } from './huggingface.js';
import { listInstalledModels } from './providers.js';
import { store } from './store.js';

export async function runDiscoveryScan(settings: AppSettings): Promise<{
  discoveries: DiscoveryItem[];
  lastDiscoveryAt: number;
  addedModels: number;
}> {
  const now = Date.now();
  const [installed, hfTrending] = await Promise.all([
    listInstalledModels(settings).catch(() => []),
    searchHub({ limit: 8 }).catch(() => []),
  ]);

  const installedSet = new Set(installed.map((m) => m.name.toLowerCase()));
  const modelItems: DiscoveryItem[] = hfTrending
    .filter((repo) => !installedSet.has(repo.pullRef.toLowerCase()) && ![...installedSet].some((n) => n.startsWith(`hf.co/${repo.id.toLowerCase()}`)))
    .slice(0, 6)
    .map((repo) => ({
      id: `hf-${repo.id}`,
      kind: 'model' as const,
      title: repo.name,
      summary: [repo.author, ...tagsOfHub(repo).slice(0, 3).map((tag) => tag.label), `${repo.downloads.toLocaleString('en')} downloads`].join(' · '),
      url: `https://huggingface.co/${repo.id}`,
      pullRef: `hf.co/${repo.id}`,
      score: repo.trendingScore ?? repo.likes,
      source: 'Hugging Face Trending',
      discoveredAt: now,
    }));

  const discoveries = modelItems;
  store.setDiscoveries(discoveries, now);

  return {
    discoveries,
    lastDiscoveryAt: now,
    addedModels: modelItems.length,
  };
}
