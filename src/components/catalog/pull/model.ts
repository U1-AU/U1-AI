import { asNumber, asRecord, asString, readBasics, type Basics } from '../discover';

export type DiscoverSource = 'all' | 'ollama' | 'huggingface' | 'x' | 'open';
export type DiscoverRole = 'all' | 'chatbot' | 'coding' | 'reasoning' | 'vision';
export type TrendingWindow = '1d' | '7d' | '30d';
export type DiscoverSort = 'trending' | 'score' | 'downloads' | 'likes';

export const SOURCES: Array<{ id: DiscoverSource; label: string; logo?: string }> = [
  { id: 'all', label: 'All' },
  { id: 'ollama', label: 'Ollama', logo: 'ollama' },
  { id: 'huggingface', label: 'Hugging Face', logo: 'huggingface' },
  { id: 'x', label: 'xAI', logo: 'xai' },
  { id: 'open', label: 'Other catalog' },
];

export const ROLES: Array<{ id: DiscoverRole; label: string }> = [
  { id: 'all', label: 'Any use' },
  { id: 'chatbot', label: 'Chat' },
  { id: 'coding', label: 'Code' },
  { id: 'reasoning', label: 'Reasoning' },
  { id: 'vision', label: 'Pictures' },
];

export const WINDOWS: Array<{ id: TrendingWindow; label: string }> = [
  { id: '1d', label: 'Today' },
  { id: '7d', label: 'This week' },
  { id: '30d', label: 'This month' },
];

export const SORTS: Array<{ id: DiscoverSort; label: string }> = [
  { id: 'trending', label: 'Trending' },
  { id: 'score', label: 'Top score' },
  { id: 'downloads', label: 'Most downloaded' },
  { id: 'likes', label: 'Most liked' },
];

export interface CatalogModel extends Basics {
  description: string;
  url: string;
  downloads: number;
  likes: number;
  trending: Record<TrendingWindow, number>;
  tags: string[];
  similarIds: string[];
}

/** One entry of /api/models/discover, whatever names its fields come under. */
export function readCatalogModel(raw: unknown): CatalogModel {
  const item = asRecord(raw);
  const windows = asRecord(item.trending ?? item.trendingScores ?? item.trendingWindows);
  const base = asNumber(typeof item.trending === 'number' ? item.trending : (item.trendingScore ?? item.trendScore), 0);
  const rawTags = Array.isArray(item.tags) ? item.tags : Array.isArray(item.capabilities) ? item.capabilities : [];
  const rawSimilar = Array.isArray(item.similarIds) ? item.similarIds : Array.isArray(item.similar) ? item.similar : [];
  return {
    ...readBasics(item),
    description: asString(item.description ?? item.summary),
    url: asString(item.url ?? item.homepage),
    downloads: asNumber(item.downloads, 0),
    likes: asNumber(item.likes, 0),
    trending: {
      '1d': Math.round(asNumber(windows.d1 ?? windows['1d'] ?? item.trending1d ?? item.trend1d, base)),
      '7d': Math.round(asNumber(windows.d7 ?? windows['7d'] ?? item.trending7d ?? item.trend7d, base)),
      '30d': Math.round(asNumber(windows.d30 ?? windows['30d'] ?? item.trending30d ?? item.trend30d, base)),
    },
    tags: rawTags.filter((tag): tag is string => typeof tag === 'string').slice(0, 4),
    similarIds: rawSimilar.map((entry) => (typeof entry === 'string' ? entry : asString(asRecord(entry).id))).filter(Boolean),
  };
}
