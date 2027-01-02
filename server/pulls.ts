import type { SuggestedConnector } from '../shared/connectors.js';
import type { ModelOption, Pack, PackItem, StorePlugin } from '../shared/pulls.js';
import { linkTo, rawUrl, readSkillLink, readText, readTree } from './directory.js';
import { store } from './store.js';

/** Finds what can be pulled: the versions of a model on ollama.com, and plugins on GitHub. Nothing is added from here. */

// ---------------------------------------------------------------- versions of a model

const UNITS: Record<string, number> = { KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 };
/** Formats that only Macs with Apple's own chips can run */
const APPLE_ONLY = /(^|-)(mlx|nvfp\d|mxfp\d)/;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Reads the list of versions on a page of ollama.com. Versions without a size run online, so they are left out. */
export function readVersions(html: string, page: string, appleChip: boolean): ModelOption[] {
  const link = new RegExp(`href="/${escaped(page)}:([\\w.-]+)"`, 'g');
  const found = [...html.matchAll(link)];
  const options = new Map<string, ModelOption & { digest?: string }>();
  const ranges = new Map<string, [number, number]>();
  found.forEach((match, index) => {
    const tag = match[1];
    if (options.has(tag) || (!appleChip && APPLE_ONLY.test(tag))) return;
    // The same version is linked twice in a row, for wide and narrow screens.
    const end = found.slice(index + 1).find((next) => next[1] !== tag)?.index ?? match.index + 4000;
    const text = html.slice(match.index + match[0].length, end).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    const size = text.match(/([\d.]+)\s?(KB|MB|GB|TB)\b/);
    if (!size) return;
    const range = text.match(/([\d.]+)\s?([KMGT]B)\s*[-–]\s*([\d.]+)\s?([KMGT]B)\b/);
    if (range) ranges.set(tag, [Number(range[1]) * UNITS[range[2]], Number(range[3]) * UNITS[range[4]]].map(Math.round) as [number, number]);
    options.set(tag, {
      name: `${page.replace(/^library\//, '')}:${tag}`,
      sizeBytes: Math.round(Number(size[1]) * UNITS[size[2]]),
      quant: tag.match(/(?:^|-)(i?q\d\w*|b?f16|fp16)$/i)?.[1].toUpperCase(),
      context: text.match(/([\d.]+[KM]) context/)?.[1],
      digest: text.match(/\b[0-9a-f]{12}\b/)?.[0],
    });
  });
  // A size such as "6.6GB - 7.6GB" depends on the computer. A Mac with an Apple chip gets the larger one,
  // and every other computer gets the usual 4-bit version, which is listed by itself as well.
  for (const [tag, range] of ranges) {
    const option = options.get(tag)!;
    const usual = appleChip ? undefined : options.get(`${tag}-q4_K_M`)?.sizeBytes;
    option.sizeBytes = usual && usual >= range[0] * 0.98 && usual <= range[1] * 1.02 ? usual : range[1];
  }
  const latest = options.get('latest');
  // "latest" is another name for one of the others.
  if (latest?.digest && [...options.values()].some((item) => item !== latest && item.digest === latest.digest)) options.delete('latest');
  return [...options.values()].map(({ digest: _digest, ...option }) => option);
}

const seen = new Map<string, { at: number; value: unknown }>();
async function remember<T>(key: string, minutes: number, load: () => Promise<T>): Promise<T> {
  const saved = seen.get(key);
  if (saved && Date.now() - saved.at < minutes * 60_000) return saved.value as T;
  const value = await load();
  if (seen.size > 100) seen.clear();
  seen.set(key, { at: Date.now(), value });
  return value;
}

export async function modelOptions(name: string): Promise<ModelOption[]> {
  const base = name.trim().toLowerCase().replace(/^(https?:\/\/)?(www\.)?ollama\.com\//, '').replace(/^library\//, '').replace(/[:/?#]*(tags)?$/, '').split(':')[0];
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(base) || base.includes('..')) throw new Error('Type the name of a model on ollama.com, such as qwen3.5.');
  const page = base.includes('/') ? base : `library/${base}`;
  return remember(`model:${page}`, 60, async () => {
    const response = await fetch(`https://ollama.com/${page}/tags`, { signal: AbortSignal.timeout(12_000) });
    if (response.status === 404) throw new Error(`ollama.com has no model named ${base}.`);
    if (!response.ok) throw new Error(`ollama.com answered with an error (${response.status}). Try again in a minute.`);
    const options = readVersions(await response.text(), page, process.platform === 'darwin' && process.arch === 'arm64');
    if (!options.length) throw new Error('ollama.com shows no versions that this computer can run.');
    return options;
  });
}

// ---------------------------------------------------------------- plugins

/** Public lists of plugins, each kept by the owner of the repository. */
const LISTS: Array<{ repo: string; by: string; file?: string }> = [
  { repo: 'anthropics/claude-plugins-official', by: 'Anthropic’s list' },
  { repo: 'openai/plugins', by: 'OpenAI’s list for Codex', file: '.agents/plugins/marketplace.json' },
  { repo: 'anthropics/knowledge-work-plugins', by: 'Anthropic, for office work' },
  { repo: 'anthropics/skills', by: 'Anthropic’s skills' },
  { repo: 'obra/superpowers', by: 'Superpowers' },
  { repo: 'wshobson/agents', by: 'Seth Hobson' },
];

interface ListedPlugin {
  name?: unknown;
  displayName?: unknown;
  description?: unknown;
  category?: unknown;
  author?: { name?: unknown };
  skills?: unknown;
  source?: string | { source?: string; url?: string; repo?: string; path?: string; ref?: string; sha?: string };
}

const tidy = (path = '') => path.replace(/^\.?\/+|\/+$/g, '').replace(/^\.$/, '');
const text = (value: unknown, limit: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '');

const GROUPS: Array<[RegExp, string]> = [
  [/design|creativ|media|video|ui/, 'Design'],
  [/secur|complian/, 'Security'],
  [/data|database|analytic|ai-ml|research|science|bio/, 'Data and research'],
  [/develop|code|coding|test|language|infra|deploy|devops|monitor|quality|workflow|api|debug|refactor|document|migrat|operation/, 'Code'],
  [/product|business|market|sales|finance|legal|support|hr|payment|learning|location|content/, 'Work'],
];

/** One entry of a list, or undefined when its files are not on GitHub. */
export function fromList(plugin: ListedPlugin, list: { repo: string; by: string }): StorePlugin | undefined {
  const { source } = plugin;
  const id = text(plugin.name, 80);
  if (!id || !source) return undefined;
  let repo = list.repo;
  let folder = '';
  let ref = 'HEAD';
  if (typeof source === 'string') folder = tidy(source);
  else if (source.source === 'local') folder = tidy(source.path);
  else {
    const address = source.repo ?? source.url?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];
    if (!address || !/^[\w.-]+\/[\w.-]+$/.test(address)) return undefined;
    repo = address;
    folder = tidy(source.path);
    ref = source.sha ?? source.ref ?? 'HEAD';
  }
  if (`${folder}/${ref}`.split('/').includes('..')) return undefined;
  const words = `${text(plugin.category, 60)} ${id}`.toLowerCase();
  return {
    id: `${list.repo}:${id}`,
    name: text(plugin.displayName, 60) || (id[0].toUpperCase() + id.slice(1)).replace(/[-_]+/g, ' '),
    about: text(plugin.description, 260) || `From ${list.by}.`,
    by: text(plugin.author?.name, 60) || list.by,
    group: GROUPS.find(([pattern]) => pattern.test(words))?.[1] ?? 'Other',
    link: `https://github.com/${repo}/tree/${ref}${folder && `/${folder}`}`,
    ...(Array.isArray(plugin.skills) && { parts: plugin.skills.filter((part) => typeof part === 'string').map((part) => [folder, tidy(part)].filter(Boolean).join('/')) }),
  };
}

export async function pluginStore(): Promise<StorePlugin[]> {
  if (store.getSettings().blockOutside) throw new Error('Outside connections are blocked. U1’s built-in packs remain available.');
  return remember('plugins', 180, async () => {
    const lists = await Promise.allSettled(
      LISTS.map(async (list) => {
        const file = await readText(`https://raw.githubusercontent.com/${list.repo}/HEAD/${list.file ?? '.claude-plugin/marketplace.json'}`, 3_000_000);
        const { plugins } = JSON.parse(file ?? '{}') as { plugins?: ListedPlugin[] };
        return (plugins ?? []).flatMap((plugin) => fromList(plugin, list) ?? []);
      }),
    );
    const all = lists.flatMap((list) => (list.status === 'fulfilled' ? list.value : []));
    if (!all.length) throw new Error('The plugin lists on GitHub could not be read. Check your internet connection.');
    return all.filter((plugin, index) => all.findIndex((other) => other.link === plugin.link && other.name === plugin.name) === index);
  });
}

const nameOf = (file: string) => {
  const parts = file.split('/');
  const last = /^SKILL\.md$/.test(parts.at(-1)!) ? (parts.at(-2) ?? 'Skill') : parts.at(-1)!.replace(/\.md$/, '');
  return (last[0].toUpperCase() + last.slice(1)).replace(/[-_]+/g, ' ');
};

/** Picks out the files of a plugin that U1 can use. */
export function packItems(files: string[], folder: string, parts: string[] | undefined, link: (file: string) => string): PackItem[] {
  const inside = files.filter((file) => !folder || file.startsWith(`${folder}/`));
  const from = (name: string) => (folder ? `${folder}/${name}/` : `${name}/`);
  return inside.flatMap((file): PackItem[] => {
    const item = (kind: PackItem['kind']) => [{ kind, name: nameOf(file), link: link(file) }];
    if (/(^|\/)SKILL\.md$/.test(file)) return !parts || parts.some((part) => file.startsWith(`${part}/`)) ? item('skill') : [];
    if (parts || !file.endsWith('.md') || /(^|\/)README\.md$/i.test(file)) return [];
    if (file.startsWith(from('agents'))) return item('bot');
    if (file.startsWith(from('commands'))) return item('command');
    return [];
  });
}

/** Reads the connectors of a plugin. One that needs files of the plugin itself can't work here. */
export function packConnectors(json: string, about: string): SuggestedConnector[] {
  let data: { mcpServers?: Record<string, unknown> };
  try {
    data = JSON.parse(json) as typeof data;
  } catch {
    return [];
  }
  const servers = data.mcpServers ?? (data as Record<string, unknown>);
  if (!servers || typeof servers !== 'object') return [];
  return Object.entries(servers).flatMap(([name, value]): SuggestedConnector[] => {
    const { url, command, args = [], env, headers } = (value ?? {}) as { url?: string; command?: string; args?: string[]; env?: object; headers?: object };
    const needs = Object.keys({ ...env, ...headers });
    const parts = command ? [command, ...(Array.isArray(args) ? args : [])].map(String) : [];
    if ([url ?? '', ...parts].some((part) => /[${}\n]/.test(part))) return [];
    const target = url?.startsWith('https://') ? url : parts.map((part) => (/^[\w@%+=:,./-]+$/.test(part) ? part : `'${part.replace(/'/g, `'\\''`)}'`)).join(' ');
    return target ? [{ name: name.slice(0, 60), about, target, keys: needs.map((key) => ({ name: key, label: key })), signIn: Boolean(url) && !needs.length }] : [];
  });
}

export async function readPack(address: string, parts?: string[]): Promise<Pack> {
  const place = readSkillLink(address);
  if (place.file) return { items: [{ kind: 'skill', name: nameOf(place.file), link: linkTo(place, place.file) }], connectors: [], leftOut: false };
  const folder = tidy(place.folder);
  const files = await remember(`tree:${place.owner}/${place.repo}@${place.ref}`, 30, () => readTree(place));
  const items = packItems(files, folder, parts, (file) => linkTo(place, file)).slice(0, 300);
  const settings = folder ? `${folder}/.mcp.json` : '.mcp.json';
  const connectors = !parts && files.includes(settings) ? packConnectors((await readText(rawUrl(place, settings))) ?? '', `Comes with ${place.repo}.`) : [];
  if (!items.length && !connectors.length) throw new Error('There is nothing here that U1 can use. It looks for skills, bots, commands and connectors.');
  const leftOut = files.some((file) => file.startsWith(`${folder && `${folder}/`}hooks/`));
  return { items, connectors, leftOut };
}
