import type { McpServerConfig, Project } from '../../shared/types';

export type PaletteMetadata = {
  kind: 'project' | 'source' | 'connector';
  id: string;
  title: string;
  subtitle: string;
  projectId?: string;
  sourceName?: string;
  localOnly?: boolean;
};

/** Match local names, never private source text, instructions, endpoints, tool arguments or credentials. */
export function paletteMetadata(raw: string, projects: Project[], connectors: McpServerConfig[]): PaletteMetadata[] {
  const needle = raw.trim().toLowerCase().slice(0, 160);
  const words = needle.split(/\s+/).filter(Boolean).slice(0, 8);
  if (needle.length < 2 || !words.length) return [];
  const matches = (s: string) => words.every(word => s.toLowerCase().includes(word));
  const duplicates = new Set<string>();
  const seen = new Set<string>();
  for (const p of projects) { if (seen.has(p.id)) duplicates.add(p.id); seen.add(p.id); }
  const projectHits: PaletteMetadata[] = [];
  const sources: PaletteMetadata[] = [];
  const connectionHits: PaletteMetadata[] = [];
  for (const p of projects) {
    if (duplicates.has(p.id)) continue;
    const localOnly = Boolean(p.localOnly || p.isolated);
    const privacy = p.localOnly ? 'Local-only project' : p.isolated ? 'Project-only context' : 'Project';
    if (matches(p.name) && projectHits.length < 8) projectHits.push({ kind: 'project', id: p.id, title: p.name, subtitle: privacy, projectId: p.id, localOnly });
    for (const source of p.sources ?? []) {
      if (sources.length >= 8) break;
      if ((p.sources ?? []).filter(s => s.name === source.name).length !== 1) continue;
      if (matches(p.name + ' ' + source.name)) sources.push({ kind: 'source', id: JSON.stringify([p.id, source.name]), title: source.name, subtitle: p.name + ' · ' + privacy, projectId: p.id, sourceName: source.name, localOnly });
    }
  }
  for (const c of connectors) {
    if (connectionHits.length >= 8) break;
    if (!c.enabled || connectors.filter(item => item.id === c.id).length !== 1 || !matches(c.name)) continue;
    connectionHits.push({ kind: 'connector', id: c.id, title: c.name, subtitle: 'Enabled connection · local metadata only' });
  }
  return [...projectHits, ...sources, ...connectionHits];
}

/** Never render a previous result after the query, folder or conversation changes. */
export function visiblePaletteResults<T>(key: string, result: { key: string; hits: T[] } | null): T[] {
  return result?.key === key ? result.hits : [];
}

export type PalettePreview =
  | { kind: 'doc'; id: string; title: string }
  | { kind: 'file'; title: string; root: string; conversationId?: string; path: string }
  | PaletteMetadata;
export type PaletteText = { text: string; truncated: boolean };
export type PaletteFiles = { paths: string[]; incomplete: boolean };

async function localJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Search did not work.');
  return data as T;
}

export function listPaletteFiles(q: string, root: string, conversationId: string | undefined, signal: AbortSignal): Promise<PaletteFiles> {
  const params = new URLSearchParams({ q, root });
  if (conversationId) params.set('conversationId', conversationId);
  return localJson('/api/workspace/palette-files?' + params, signal);
}

export function readPaletteText(item: Extract<PalettePreview, {kind: 'doc' | 'file'}>, signal: AbortSignal): Promise<PaletteText> {
  if (item.kind === 'doc') return localJson('/api/knowledge/' + encodeURIComponent(item.id), signal);
  const params = new URLSearchParams({ root: item.root, path: item.path });
  if (item.conversationId) params.set('conversationId', item.conversationId);
  return localJson('/api/workspace/palette-preview?' + params, signal);
}
