import type { FoundSkill, SuggestedConnector } from '../shared/connectors.js';

/** Finds connectors in the public directory of the Model Context Protocol, and skills on GitHub. Nothing is added from here. */

const REGISTRY = 'https://registry.modelcontextprotocol.io/v0.1/servers';

interface Input {
  name?: string;
  value?: string;
  default?: string;
  description?: string;
  isRequired?: boolean;
}
interface Argument extends Input {
  type?: string;
}
export interface RegistryServer {
  name: string;
  title?: string;
  description?: string;
  version: string;
  websiteUrl?: string;
  repository?: { url?: string };
  remotes?: Array<{ type: string; url: string; headers?: Input[] }>;
  packages?: Array<{
    registryType: string;
    identifier: string;
    version?: string;
    transport?: { type?: string };
    environmentVariables?: Input[];
    packageArguments?: Argument[];
    runtimeArguments?: Argument[];
  }>;
}

const quoted = (part: string) => (/^[\w@%+=:,./-]+$/.test(part) ? part : `'${part.replace(/'/g, `'\\''`)}'`);

/** The parts of a command, or undefined when the person would have to fill something in. */
function fixedArguments(list: Argument[] = []): string[] | undefined {
  const parts: string[] = [];
  for (const { type, name, value = undefined, default: usual, isRequired } of list) {
    const given = value ?? usual;
    if (given?.includes('{') || (given === undefined && isRequired)) return undefined;
    if (type === 'named' && name) {
      if (given === undefined) continue;
      parts.push(name, ...(given ? [given] : []));
    } else if (given) parts.push(given);
  }
  return parts;
}

const keysOf = (inputs: Input[] = []) =>
  inputs
    .filter((input) => input.isRequired && input.name && !(input.value && !input.value.includes('{')))
    .map((input) => ({
      name: input.name!,
      label: (input.description || input.name!).split(/[.\n]/)[0].slice(0, 90),
      // "Bearer {token}" means that the person only pastes the token.
      ...(input.value && { prefix: input.value.slice(0, input.value.indexOf('{')) }),
    }));

/** One entry of the directory as something to add, or undefined when U1 can't start it. */
export function fromRegistry(server: RegistryServer): SuggestedConnector | undefined {
  const [maker, short = ''] = server.name.split('/');
  // Many call themselves just "mcp". Then the publisher says more.
  const plain = /^(mcp|server|mcp-server)$/i.test(server.title || short) ? maker.split('.').at(maker.startsWith('io.github.') ? 2 : 1) : undefined;
  const base = {
    name: (plain || server.title || short || server.name).slice(0, 60),
    about: (server.description ?? '').slice(0, 200),
    // The directory checks that a publisher owns this address or GitHub account.
    maker: maker.startsWith('io.github.') ? `github.com/${maker.slice(10)}` : maker.split('.').reverse().join('.'),
    page: [server.websiteUrl, server.repository?.url].find((link) => link?.startsWith('https://')),
  };
  const remote = server.remotes?.find((item) => item.type === 'streamable-http' && item.url.startsWith('https://') && !item.url.includes('{'));
  if (remote) return { ...base, target: remote.url, keys: keysOf(remote.headers) };
  for (const item of server.packages ?? []) {
    const npm = item.registryType === 'npm' && /^(@[\w.-]+\/)?[\w.-]+$/.test(item.identifier);
    const python = item.registryType === 'pypi' && /^[\w.-]+$/.test(item.identifier);
    if ((!npm && !python) || (item.transport?.type ?? 'stdio') !== 'stdio') continue;
    const before = fixedArguments(item.runtimeArguments);
    const after = fixedArguments(item.packageArguments);
    if (!before || !after) continue;
    const version = /^\d[\w.+-]*$/.test(item.version ?? '') ? `@${item.version}` : '';
    const runner = npm ? ['npx', '-y'] : ['uvx'];
    const target = [...runner, ...before.filter((part) => !runner.includes(part)), `${item.identifier}${version}`, ...after].map(quoted).join(' ');
    return { ...base, target, keys: keysOf(item.environmentVariables) };
  }
  return undefined;
}

/** Entries whose name is what was typed come first, then the ones from a maker with that name. */
export function rank(query: string, item: SuggestedConnector): number {
  const wanted = query.toLowerCase().replace(/\s+/g, '');
  const maker = (item.maker ?? '').replace(/^github\.com\//, '').toLowerCase();
  const name = item.name.toLowerCase().replace(/[\s_-]|mcp|server/g, '');
  return (maker.split('.').at(-2) === wanted || maker === wanted ? 0 : 4) + (name === wanted ? 0 : name.startsWith(wanted) ? 1 : 2);
}

const recent = new Map<string, { at: number; found: SuggestedConnector[] }>();

export async function searchRegistry(query: string): Promise<SuggestedConnector[]> {
  const key = query.trim().toLowerCase();
  const saved = recent.get(key);
  if (saved && Date.now() - saved.at < 15 * 60_000) return saved.found;
  const servers: RegistryServer[] = [];
  let cursor = '';
  // The directory sorts by address, so the best match can be on a later page.
  for (let page = 0; page < 3; page += 1) {
    const params = new URLSearchParams({ version: 'latest', limit: '100', search: key, ...(cursor && { cursor }) });
    const response = await fetch(`${REGISTRY}?${params}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error(`The connector directory answered with an error (${response.status}). Try again in a minute.`);
    const data = (await response.json()) as { servers?: Array<{ server: RegistryServer }>; metadata?: { nextCursor?: string } };
    servers.push(...(data.servers ?? []).map((item) => item.server));
    cursor = data.metadata?.nextCursor ?? '';
    if (!cursor) break;
  }
  const found = servers
    .flatMap((server) => fromRegistry(server) ?? [])
    .filter((item, index, all) => all.findIndex((other) => other.target === item.target) === index)
    .sort((a, b) => rank(key, a) - rank(key, b))
    .slice(0, 40);
  if (recent.size > 50) recent.clear();
  recent.set(key, { at: Date.now(), found });
  return found;
}

const MAX_SKILL = 200_000;

export interface SkillPlace {
  owner: string;
  repo: string;
  ref: string;
  /** The file, or undefined when the link is to a repository or a folder of skills */
  file?: string;
  folder?: string;
}

/** Reads a link to a skill, a folder or a repository on GitHub. */
export function readSkillLink(link: string): SkillPlace {
  const wrong = new Error('Paste a link to a skill or a repository on github.com.');
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(link.trim()) ? link.trim() : `https://${link.trim()}`);
  } catch {
    throw wrong;
  }
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const raw = url.hostname === 'raw.githubusercontent.com';
  if (!raw && !['github.com', 'www.github.com'].includes(url.hostname)) throw wrong;
  const [owner, repoName = ''] = parts;
  const repo = repoName.replace(/\.git$/, '');
  if (parts.some((part) => part === '..' || part === '.') || ![owner, repo].every((part) => /^[\w.-]+$/.test(part ?? ''))) throw wrong;
  const kind = raw ? 'blob' : parts[2];
  const [ref = 'HEAD', ...rest] = parts.slice(raw ? 2 : 3);
  const where = rest.join('/');
  if (kind === 'blob' && /\.(md|txt)$/i.test(where)) return { owner, repo, ref, file: where };
  if (kind === 'blob') throw new Error('A skill is a text file. Link to its SKILL.md.');
  return { owner, repo, ref, folder: where };
}

export const rawUrl = ({ owner, repo, ref }: SkillPlace, file: string) =>
  `https://raw.githubusercontent.com/${owner}/${repo}/${[ref, ...file.split('/')].map(encodeURIComponent).join('/')}`;

export async function readText(url: string, limit = MAX_SKILL): Promise<string | undefined> {
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`GitHub answered with an error (${response.status}). Try again in a minute.`);
  const text = await response.text();
  if (text.length > limit || text.includes('\0')) throw new Error('This file is too large to be a skill.');
  return text;
}

export const linkTo = (place: SkillPlace, file: string) => `https://github.com/${place.owner}/${place.repo}/blob/${place.ref}/${file}`;

/** The path of every file in a repository. */
export async function readTree(place: SkillPlace): Promise<string[]> {
  const response = await fetch(`https://api.github.com/repos/${place.owner}/${place.repo}/git/trees/${encodeURIComponent(place.ref)}?recursive=1`, {
    headers: { Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(12_000),
  });
  if (response.status === 404) throw new Error('GitHub has no public repository at this link.');
  if (response.status === 403 || response.status === 429) throw new Error('GitHub allows only so many look-ups an hour. Try later, or link to one SKILL.md.');
  if (!response.ok) throw new Error(`GitHub answered with an error (${response.status}). Try again in a minute.`);
  const { tree = [] } = (await response.json()) as { tree?: Array<{ path: string; type: string }> };
  return tree.filter((item) => item.type === 'blob').map((item) => item.path);
}

/** The text of one skill, or the skills to pick from. */
export async function downloadSkill(link: string): Promise<{ text: string; link: string } | { skills: FoundSkill[] }> {
  const place = readSkillLink(link);
  const file = place.file ?? (place.folder ? `${place.folder}/SKILL.md` : 'SKILL.md');
  const text = await readText(rawUrl(place, file));
  if (text !== undefined) return { text, link: linkTo(place, file) };
  if (place.file) throw new Error('GitHub has no file at this link.');
  const skills = (await readTree(place))
    .filter((item) => /(^|\/)SKILL\.md$/.test(item) && (!place.folder || item.startsWith(`${place.folder}/`)))
    .slice(0, 200)
    .map((item) => ({ name: (item.split('/').at(-2) ?? place.repo).replace(/[-_]+/g, ' '), link: linkTo(place, item) }));
  if (!skills.length) throw new Error('There are no skills at this link. A skill is a file named SKILL.md.');
  return { skills };
}
