import type { ModelOption, Pack, PackItem, StorePlugin } from '../../shared/pulls';
import type { Extras, ModelPerformanceStat, ModelTrial, Spending } from '../../shared/types';
import { api } from './api';
import { request } from './local';
import { parseSkill } from './starters';

export const pullsApi = {
  modelOptions: (model: string) => request<{ options: ModelOption[] }>(`/api/models/options?model=${encodeURIComponent(model)}`).then((data) => data.options),
  store: () => request<{ plugins: StorePlugin[] }>('/api/extensions/store').then((data) => data.plugins),
  pack: (link: string, parts?: string[]) => request<Pack>('/api/extensions/pack', 'POST', { link, parts }),
  trial: (model: string) => request<{ trial: ModelTrial; modelStats: ModelPerformanceStat[] }>('/api/models/trial', 'POST', { model }),
  stopTrial: (model: string) => request('/api/models/trial/stop', 'POST', { model }),
  spending: () => request<Spending>('/api/spending'),
  files: (root: string) => request<{ files: string[] }>(`/api/workspace/files?root=${encodeURIComponent(root)}`).then((data) => data.files),
};

export async function readItem(item: PackItem) {
  const file = await api.downloadSkill(item.link);
  if (!('text' in file)) throw new Error(`${item.name} is a folder, not one skill.`);
  const parsed = parseSkill(file.text, item.name);
  // The file name reads better than the short code that many files have as their name.
  return { ...parsed, name: item.name.slice(0, 60) };
}

const hueOf = (name: string) => [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 360, 7);

/**
 * Saves the chosen parts of a plugin as the person's own skills and bots. A part that was pulled
 * before is replaced. Returns what could not be pulled.
 */
export async function pullItems(
  items: PackItem[],
  pack: string,
  extras: Extras,
  onProgress: (done: number) => void,
): Promise<{ extras: Extras; changed: number; failed: string[] }> {
  let current = extras;
  let changed = 0;
  const failed: string[] = [];
  for (const [index, item] of items.entries()) {
    try {
      const { note: _note, ...parsed } = await readItem(item);
      if (!parsed.instructions) throw new Error('It is empty.');
      const kind = item.kind === 'bot' ? 'bots' : 'skills';
      const old = current[kind].find((own) => own.from?.pack === pack && own.name === parsed.name);
      if (old?.instructions !== parsed.instructions) {
        current = await api.saveExtra(kind, { ...old, ...parsed, ...(kind === 'bots' && !old && { hue: hueOf(item.name) }), from: { link: item.link, pack } }, old?.id);
        changed += 1;
      }
    } catch {
      failed.push(item.name);
    }
    onProgress(index + 1);
  }
  return { extras: current, changed, failed };
}
