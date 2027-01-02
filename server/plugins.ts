import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { parse as parseToml } from 'smol-toml';
import type { InstalledPlugin, PluginConnector, PluginHook, PluginOnDisk, PluginSourcePreview } from '../shared/plugins.js';
import type { Extras } from '../shared/types.js';
import { readSkillLink } from './directory.js';
import { writePrivate } from './secrets.js';
import { commandsBelow, filesBelow, inside, readFrontmatter, readSkillFile, skillsBelow, type SkillFile } from './skillFiles.js';
import { DATA_DIR, store } from './store.js';

/**
 * Plugins made for Claude Code and Codex, kept with all their files so that their scripts and
 * connectors work. They are kept outside the data folder, because commands may read them but never
 * U1's own data.
 */
export const PLUGINS_DIR = `${DATA_DIR.replace(/[/\\]+$/, '')}-plugins`;
const LIST = path.join(DATA_DIR, 'plugins.json');
const MAX_FILES = 4000;
const MAX_BYTES = 60_000_000;
const MAX_DOWNLOAD = 120_000_000;

interface Saved {
  id: string;
  from: string;
  parts?: string[];
  enabled: boolean;
  /** The files that the person agreed to when switching the hooks on */
  hooksFor?: string;
  installedAt: number;
  reviewedSource?: {repository:string;commit:string;license:string};
}

let list: Saved[] | undefined;
const saved = (): Saved[] => {
  if (!list) {
    try {
      list = JSON.parse(fs.readFileSync(LIST, 'utf8')) as Saved[];
    } catch {
      list = [];
    }
  }
  return list;
};
const save = (next: Saved[]) => {
  list = next;
  read.clear();
  writePrivate(LIST, JSON.stringify(next));
};

export const folderOf = (id: string) => path.join(PLUGINS_DIR, id);
/** A place for what a plugin wants to keep. It stays when the plugin is updated. */
export const dataOf = (id: string) => path.join(PLUGINS_DIR, 'data', id);

// ---------------------------------------------------------------- what a plugin holds

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const words = (value: unknown, limit: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '');
const many = (value: unknown): unknown[] => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);

function readJson(root: string, file: string): Json | undefined {
  const found = inside(root, file);
  if (!found) return undefined;
  try {
    const data: unknown = JSON.parse(fs.readFileSync(found, 'utf8'));
    return isObject(data) ? data : undefined;
  } catch {
    return undefined;
  }
}

export interface Hook extends PluginHook {
  args?: string[];
  seconds: number;
}

interface Server {
  name: string;
  command?: string;
  args: string[];
  url?: string;
  /** Values that the plugin gives itself */
  fixed: Record<string, string>;
  needs: Array<{ name: string; label: string }>;
  problem?: string;
}

interface Contents {
  name: string;
  title: string;
  version?: string;
  about: string;
  madeFor: InstalledPlugin['madeFor'];
  skills: SkillFile[];
  commands: SkillFile[];
  agents: SkillFile[];
  hooks: Hook[];
  servers: Server[];
  unused: string[];
}

/** The moments that U1 has too. */
export const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop'];

function readHooks(value: unknown): Hook[] {
  if (!isObject(value)) return [];
  return Object.entries(value).flatMap(([event, groups]) =>
    many(groups).flatMap((group) => {
      if (!isObject(group)) return [];
      const matcher = typeof group.matcher === 'string' && group.matcher && group.matcher !== '*' ? group.matcher : undefined;
      return many(group.hooks).flatMap((item): Hook[] => {
        if (!isObject(item)) return [];
        const runs = (item.type ?? 'command') === 'command' && typeof item.command === 'string' && !item.if;
        const args = Array.isArray(item.args) ? item.args.map(String) : undefined;
        return [
          {
            event,
            matcher,
            command: runs ? String(item.command) : words(item.command ?? item.prompt ?? item.url ?? item.type, 300),
            args,
            seconds: Math.min(60, Math.max(5, Number(item.timeout) || 60)),
            unused: !runs || !EVENTS.includes(event) || undefined,
          },
        ];
      });
    }),
  );
}

const ROOT_NAMES = /\$\{?(?:CLAUDE_PLUGIN_ROOT|PLUGIN_ROOT)\b\}?/g;
const DATA_NAMES = /\$\{?(?:CLAUDE_PLUGIN_DATA|PLUGIN_DATA)\b\}?/g;
/** Puts the real places in for the names that plugins use. */
export const placed = (text: string, id: string, folder?: string) =>
  text
    .replace(ROOT_NAMES, () => folderOf(id))
    .replace(DATA_NAMES, () => dataOf(id))
    .replace(/\$\{?CLAUDE_SKILL_DIR\b\}?/g, () => folder ?? folderOf(id));

function readServers(maps: unknown[], id: string, options: Json): Server[] {
  const found = new Map<string, Server>();
  for (const map of maps) {
    if (!isObject(map)) continue;
    for (const [name, value] of Object.entries(isObject(map.mcpServers) ? map.mcpServers : map)) {
      if (!isObject(value) || (typeof value.command !== 'string' && typeof value.url !== 'string')) continue;
      const server: Server = { name: name.slice(0, 60), args: [], fixed: {}, needs: [] };
      const needs = (key: string, label: string) => {
        if (!server.needs.some((item) => item.name === key)) server.needs.push({ name: key, label });
      };
      for (const [key, given] of Object.entries({ ...(isObject(value.env) && value.env), ...(isObject(value.headers) && value.headers) })) {
        const text = placed(String(given), id);
        const option = text.match(/\$\{(?:user_config\.)?(\w+)(?::-([^}]*))?\}/);
        const about = option && isObject(options[option[1]]) ? words((options[option[1]] as Json).title, 80) : '';
        if (!option) server.fixed[key] = text;
        else if (option[2] !== undefined) server.fixed[key] = text.replace(option[0], option[2]);
        // "Bearer ${TOKEN}" still needs the whole value from the person.
        else needs(key, about || (text === option[0] ? key : `${key}, as ${text.replace(option[0], 'your key').slice(0, 60)}`));
      }
      for (const key of [...many(value.env_vars), value.bearer_token_env_var]) if (typeof key === 'string') needs(key === value.bearer_token_env_var ? 'Authorization' : key, key === value.bearer_token_env_var ? 'Authorization, as Bearer and your key' : key);
      const plain = (text: unknown) => placed(String(text), id).replace(/\$\{CLAUDE_PROJECT_DIR\}/g, os.homedir()).replace(/\$\{\w+:-([^}]*)\}/g, '$1');
      if (typeof value.url === 'string') server.url = plain(value.url);
      else {
        server.command = plain(value.command);
        server.args = many(value.args).map(plain);
      }
      if ([server.url ?? '', server.command ?? '', ...server.args].some((part) => /\$\{/.test(part))) server.problem = 'It wants a setting in its command, which U1 can’t fill in.';
      else if (server.url && !server.url.startsWith('https://')) server.problem = 'Its address is not protected with https.';
      else if (value.type === 'sse' || value.type === 'ws') server.problem = 'It uses an older kind of connection that U1 doesn’t have.';
      found.set(name, server);
    }
  }
  return [...found.values()];
}

function agentsOf(root: string, given: unknown): SkillFile[] {
  const folder = inside(root, 'agents');
  const files = given === undefined ? (folder ? filesBelow(folder, (name) => /\.(md|toml)$/.test(name) && name !== 'README.md') : []) : many(given).flatMap((item) => (typeof item === 'string' && inside(root, item)) || []);
  return files.flatMap((file): SkillFile[] => {
    const name = path.basename(file).replace(/\.\w+$/, '');
    if (!file.endsWith('.toml')) {
      const agent = file.endsWith('.md') && readSkillFile(file, name);
      return agent ? [{ ...agent, name: readFrontmatter(fs.readFileSync(file, 'utf8')).field('name') || agent.name }] : [];
    }
    try {
      const data = parseToml(fs.readFileSync(file, 'utf8')) as Json;
      const text = String(data.developer_instructions ?? data.instructions ?? '').trim();
      return text ? [{ name: words(data.name, 60) || name, about: words(data.description, 1000), text: text.slice(0, 60_000) }] : [];
    } catch {
      return [];
    }
  });
}

/** Reads a plugin the way Claude Code and Codex do: the usual folders, and the places that its own file names. */
export function readContents(root: string, id: string, parts?: string[]): Contents {
  const claude = readJson(root, '.claude-plugin/plugin.json');
  const codex = readJson(root, '.codex-plugin/plugin.json') ?? readJson(root, 'plugin.json');
  const about = claude ?? codex ?? {};
  const shown = isObject(codex?.interface) ? codex.interface : {};

  const folders = [...new Set(['skills', ...many(about.skills).filter((item): item is string => typeof item === 'string')].flatMap((item) => inside(root, item) ?? []))];
  let skills = folders.flatMap((folder) => {
    // A folder can be one skill itself. The root is only that, or it would hold every other skill too.
    const own = fs.existsSync(path.join(folder, 'SKILL.md')) && readSkillFile(path.join(folder, 'SKILL.md'), path.basename(folder));
    return own ? [own] : folder === fs.realpathSync(root) ? [] : skillsBelow(folder);
  });
  if (!folders.length) skills = [readSkillFile(path.join(root, 'SKILL.md'), id)].filter((item): item is SkillFile => Boolean(item));
  if (parts) {
    const wanted = parts.flatMap((part) => inside(root, part) ?? []);
    skills = wanted.flatMap((folder) => readSkillFile(path.join(folder, 'SKILL.md'), path.basename(folder)) ?? skillsBelow(folder));
  }

  const commands: SkillFile[] = [];
  if (isObject(about.commands)) {
    for (const [name, value] of Object.entries(about.commands)) {
      const file = isObject(value) && typeof value.source === 'string' && inside(root, value.source);
      const command = file ? readSkillFile(file, name) : isObject(value) && typeof value.content === 'string' ? { name, about: '', text: value.content.slice(0, 60_000) } : undefined;
      if (command) commands.push({ ...command, name, about: words((value as Json).description, 1000) || command.about });
    }
  } else {
    for (const place of about.commands === undefined ? ['commands', 'prompts'] : many(about.commands)) {
      const found = typeof place === 'string' && inside(root, place);
      if (!found) continue;
      if (fs.statSync(found).isDirectory()) commands.push(...commandsBelow(found));
      else commands.push(...[readSkillFile(found, path.basename(found, '.md'))].flatMap((item) => item ?? []));
    }
  }

  const hookSources = [readJson(root, 'hooks/hooks.json')?.hooks, ...many(about.hooks).map((item) => (typeof item === 'string' ? (inside(root, item) === inside(root, 'hooks/hooks.json') ? undefined : readJson(root, item)?.hooks) : isObject(item) && isObject(item.hooks) ? item.hooks : item))];
  const serverSources = [readJson(root, '.mcp.json'), readJson(root, 'mcp.json'), ...many(about.mcpServers).map((item) => (typeof item === 'string' ? readJson(root, item) : item))];
  const unique = (items: SkillFile[]) => items.filter((item, index) => items.findIndex((other) => other.name === item.name) === index);
  const has = (...names: string[]) => names.some((name) => inside(root, name));
  return {
    name: words(about.name, 80) || id,
    title: words(claude?.displayName ?? shown.displayName ?? about.displayName, 80) || tidyName(words(about.name, 80) || id),
    version: words(about.version, 40) || undefined,
    about: words(about.description ?? shown.shortDescription, 400),
    madeFor: claude && codex ? 'both' : codex ? 'Codex' : 'Claude',
    skills: unique(skills),
    // Of a skill and a command with the same name, the skill is the newer form.
    commands: parts ? [] : unique(commands).filter((item) => !skills.some((skill) => skill.name === item.name)),
    agents: parts ? [] : unique(agentsOf(root, about.agents)),
    hooks: parts ? [] : hookSources.flatMap(readHooks),
    servers: parts ? [] : readServers(serverSources, id, isObject(about.userConfig) ? about.userConfig : {}),
    unused: parts
      ? []
      : [
          has('.lsp.json') || about.lspServers ? 'help with a programming language' : '',
          has('output-styles') || about.outputStyles ? 'writing styles' : '',
          has('themes') ? 'colour themes' : '',
          has('workflows') || about.workflows ? 'workflows' : '',
          has('monitors') ? 'programs that keep watch' : '',
          has('.app.json') || codex?.apps ? 'apps of ChatGPT' : '',
          has('bin') ? 'command-line tools' : '',
        ].filter(Boolean),
  };
}

const tidyName = (name: string) => (name ? name[0].toUpperCase() + name.slice(1) : '').replace(/[-_]+/g, ' ');

/** One look at the files of a plugin serves until something is installed, changed or removed. */
const read = new Map<string, Contents>();
function contentsOf(item: Saved): Contents {
  let found = read.get(item.id);
  if (!found) read.set(item.id, (found = readContents(folderOf(item.id), item.id, item.parts)));
  return found;
}

/** A mark of every file, so that a hook that was agreed to can't be swapped for another one. */
export function markOf(id: string): string {
  const root = folderOf(id);
  const hash = crypto.createHash('sha256');
  for (const file of filesBelowAll(root)) {
    hash.update(path.relative(root, file)).update('\0').update(fs.readFileSync(file)).update('\0');
  }
  return hash.digest('hex');
}
function filesBelowAll(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name));
      else if (entry.isFile()) found.push(path.join(dir, entry.name));
    }
  };
  walk(root);
  return found;
}

export function installedPlugins(): InstalledPlugin[] {
  return saved().flatMap((item): InstalledPlugin[] => {
    if (!fs.existsSync(folderOf(item.id))) return [];
    const contents = contentsOf(item);
    const part = ({ name, about }: SkillFile) => ({ name, about: about.slice(0, 240) });
    const added = store.getMcpServers().filter((server) => server.pluginId === item.id);
    return [
      {
        id: item.id,
        name: contents.name,
        title: contents.title,
        version: contents.version,
        about: contents.about,
        from: item.from,
        parts: item.parts,
        madeFor: contents.madeFor,
        enabled: item.enabled,
        hooksOn: Boolean(item.hooksFor),
        installedAt: item.installedAt,
        reviewedSource:item.reviewedSource,
        skills: contents.skills.map(part),
        commands: contents.commands.map(part),
        agents: contents.agents.map(part),
        hooks: contents.hooks.map(({ event, matcher, command, args, unused }) => ({ event, matcher, command: [command, ...(args ?? [])].join(' '), unused })),
        connectors: contents.servers.map((server): PluginConnector => ({
          name: server.name,
          about: '',
          target: server.url ?? quotedLine([server.command!, ...server.args]),
          keys: server.needs,
          signIn: Boolean(server.url) && !server.needs.length,
          problem: server.problem,
          added: added.some((own) => own.name === server.name),
        })),
        unused: contents.unused,
      },
    ];
  });
}

const quotedLine = (parts: string[]) => parts.map((part) => (/^[\w@%+=:,./-]+$/.test(part) ? part : `'${part.replace(/'/g, `'\\''`)}'`)).join(' ');

/** Everything needed to add one connector of a plugin, or undefined when it isn't there. */
export function connectorOf(id: string, name: string): { target: string; fixed: Record<string, string> } | undefined {
  const item = saved().find((plugin) => plugin.id === id);
  const server = item && contentsOf(item).servers.find((one) => one.name === name);
  if (!server || server.problem) return undefined;
  const places: Record<string, string> = server.command ? { CLAUDE_PLUGIN_ROOT: folderOf(id), CLAUDE_PLUGIN_DATA: dataOf(id), PLUGIN_ROOT: folderOf(id), PLUGIN_DATA: dataOf(id) } : {};
  fs.mkdirSync(dataOf(id), { recursive: true });
  return { target: server.url ?? quotedLine([server.command!, ...server.args]), fixed: { ...places, ...server.fixed } };
}

// ---------------------------------------------------------------- used by the rest of U1

const active = () => saved().filter((item) => item.enabled && fs.existsSync(folderOf(item.id)));

/** The skills and commands of plugins that are on, as "plugin:skill". */
export function pluginSkills(): Array<SkillFile & { plugin: string }> {
  return active().flatMap((item) => {
    const contents = contentsOf(item);
    return [...contents.skills, ...contents.commands].map((skill) => ({
      ...skill,
      name: `${contents.name}:${skill.name}`,
      text: placed(skill.text, item.id, skill.folder),
      plugin: contents.title,
    }));
  });
}

const hueOf = (name: string) => [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 360, 7);
export const forPerson = (skill: SkillFile) =>
  `${skill.text.replace(/\$ARGUMENTS\b|\$\{?ARGUMENTS\}?/g, 'the message of the user')}${skill.folder ? `\n\nThe files that belong to this skill are in ${skill.folder}. Read them there when the text above mentions them.` : ''}`;

/** Skills and bots from plugins, in the same form as the person's own, so that they are in every menu. */
export function pluginExtras(): Extras {
  return {
    skills: pluginSkills()
      .filter((skill) => !skill.hidden)
      .map((skill) => ({ id: `plugin/${skill.name}`, name: skill.name, description: skill.about.slice(0, 200), instructions: forPerson(skill), plugin: skill.plugin })),
    bots: active().flatMap((item) => {
      const contents = contentsOf(item);
      return contents.agents.map((agent) => ({
        id: `plugin/${contents.name}:${agent.name}`,
        name: tidyName(agent.name),
        description: agent.about.slice(0, 200),
        instructions: placed(agent.text, item.id),
        hue: hueOf(agent.name),
        plugin: contents.title,
      }));
    }),
  };
}

store.moreExtras = pluginExtras;

/** Hooks that the person switched on, of plugins that are on and unchanged since. */
export function activeHooks(event: string): Array<Hook & { plugin: string; id: string }> {
  return active().flatMap((item) => {
    if (!item.hooksFor) return [];
    const contents = contentsOf(item);
    return contents.hooks.filter((hook) => hook.event === event && !hook.unused).map((hook) => ({ ...hook, plugin: contents.title, id: item.id }));
  });
}

/** Whether the files are still the ones that the person agreed to. */
export const hooksUnchanged = (id: string) => saved().find((item) => item.id === id)?.hooksFor === markOf(id);

// ---------------------------------------------------------------- install, change and remove

async function download(link: string, folder: string, parts?: string[]): Promise<Map<string, Uint8Array>> {
  const place = readSkillLink(link);
  const response = await fetch(`https://codeload.github.com/${place.owner}/${place.repo}/zip/${encodeURIComponent(place.ref)}`, { signal: AbortSignal.timeout(120_000) });
  if (response.status === 404) throw new Error('GitHub has no public repository at this link.');
  if (!response.ok || !response.body) throw new Error(`GitHub answered with an error (${response.status}). Try again in a minute.`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_DOWNLOAD) throw new Error('This repository is too large to install from.');
    chunks.push(chunk);
  }
  return unpack(Buffer.concat(chunks), folder, parts);
}

/** The files of one folder of a repository, by their path in it. With parts, only those folders. */
export function unpack(zip: Uint8Array, folder: string, parts?: string[]): Map<string, Uint8Array> {
  let bytes = 0;
  let count = 0;
  const relative = (name: string) => {
    // Everything sits in one folder that is named after the repository.
    const inRepo = name.slice(name.indexOf('/') + 1);
    if (!inRepo || name.endsWith('/')) return undefined;
    if (folder && !inRepo.startsWith(`${folder}/`)) return undefined;
    const rest = folder ? inRepo.slice(folder.length + 1) : inRepo;
    if (parts && !parts.some((part) => rest.startsWith(`${part}/`))) return undefined;
    return rest.split('/').some((part) => part === '..' || part === '' || part === '.git') || /[\\\0]/.test(rest) ? undefined : rest;
  };
  const found = unzipSync(zip, {
    filter: ({ name, originalSize }) => {
      if (!relative(name)) return false;
      bytes += originalSize;
      count += 1;
      if (bytes > MAX_BYTES || count > MAX_FILES) throw new Error('This plugin has too many files. Link to its own folder in the repository.');
      return true;
    },
  });
  return new Map(Object.entries(found).map(([name, data]) => [relative(name)!, data]));
}

function put(id: string, files: Map<string, Uint8Array>, allowPrograms=true): void {
  const target = folderOf(id);
  const temporary = `${target}.new`;
  fs.rmSync(temporary, { recursive: true, force: true });
  for (const [name, data] of files) {
    const file = path.join(temporary, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // A zip from GitHub does not say which files are programs, but their first line does.
    const program = (data[0] === 0x23 && data[1] === 0x21) || /\.(sh|cmd|command)$/.test(name) || /^bin\//.test(name);
    fs.writeFileSync(file, data, { mode: program && allowPrograms ? 0o755 : 0o644 });
  }
  const contents = readContents(temporary, id);
  if (![contents.skills, contents.commands, contents.agents, contents.hooks, contents.servers].some((items) => items.length)) {
    fs.rmSync(temporary, { recursive: true, force: true });
    throw new Error('There is no plugin here. U1 looks for skills, commands, bots, hooks and connectors.');
  }
  fs.rmSync(target, { recursive: true, force: true });
  fs.renameSync(temporary, target);
}

const idFrom = (name: string) => name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'plugin';

function add(files: Map<string, Uint8Array>, from: string, name: string, parts?: string[], reviewedSource?: Saved['reviewedSource']): InstalledPlugin {
  const old = saved().find((item) => reviewedSource ? item.reviewedSource?.repository.toLowerCase() === reviewedSource.repository.toLowerCase() : !item.reviewedSource && item.from === from && String(item.parts) === String(parts));
  let id = old?.id ?? idFrom(name);
  for (let count = 2; !old && (id === 'data' || saved().some((item) => item.id === id)); count += 1) id = `${idFrom(name)}-${count}`;
  put(id, files, !reviewedSource);
  // New files were not read by the person, so hooks go off until they are switched on again.
  save([...saved().filter((item) => item.id !== id), { id, from, parts, enabled: false, reviewedSource, hooksFor: undefined, installedAt: Date.now() }]);
  return installedPlugins().find((item) => item.id === id)!;
}

/** Install only the exact reviewed instructions and a synthesized inert manifest. No remote code. */
export function installReviewedSkills(preview: Omit<PluginSourcePreview,'token'>): InstalledPlugin {
  const files=new Map<string,Uint8Array>();
  const manifest=preview.madeFor==='Claude'?'.claude-plugin/plugin.json':'.codex-plugin/plugin.json';
  files.set(manifest,Buffer.from(JSON.stringify({name:preview.name,description:preview.description})));
  for(const skill of preview.skills){
    if(!/^skills\/[A-Za-z0-9][A-Za-z0-9_-]{0,79}\/SKILL\.md$/.test(skill.path))throw new Error('Invalid reviewed skill path.');
    files.set(skill.path,Buffer.from(skill.text));
  }
  return add(files,'https://github.com/'+preview.repository+'/tree/'+preview.commit,preview.name,undefined,{repository:preview.repository,commit:preview.commit,license:preview.license});
}

export async function installPlugin(link: string, name: string, parts?: string[]): Promise<InstalledPlugin> {
  if(store.getSettings().blockOutside)throw new Error('Outside connections are blocked.');
  const place = readSkillLink(link);
  if (place.file) throw new Error('This link is to one file. Link to the folder of the plugin.');
  const folder = (place.folder ?? '').replace(/^\/+|\/+$/g, '');
  // Skills that are picked out of a larger repository keep their paths in it.
  const files = await download(link, parts ? '' : folder, parts);
  if(store.getSettings().blockOutside)throw new Error('Outside connections are blocked.');
  if (!files.size) throw new Error('This folder is not in the repository.');
  return add(files, link, name, parts);
}

export function removePlugin(id: string): boolean {
  const item = saved().find((one) => one.id === id);
  if (!item) return false;
  save(saved().filter((one) => one !== item));
  fs.rmSync(folderOf(id), { recursive: true, force: true });
  fs.rmSync(dataOf(id), { recursive: true, force: true });
  return true;
}

export function changePlugin(id: string, change: { enabled?: boolean; hooksOn?: boolean }): InstalledPlugin | undefined {
  if (!saved().some((item) => item.id === id)) return undefined;
  save(
    saved().map((item) =>
      item.id === id
        ? { ...item, ...(change.enabled !== undefined && { enabled: change.enabled }), ...(change.hooksOn !== undefined && { hooksFor: change.hooksOn ? markOf(id) : undefined }) }
        : item,
    ),
  );
  return installedPlugins().find((item) => item.id === id);
}

export const sourceOf = (id: string) => saved().find((item) => item.id === id);

// ---------------------------------------------------------------- plugins that other apps keep here

export function pluginsOnDisk(home = os.homedir()): PluginOnDisk[] {
  const found: PluginOnDisk[] = [];
  const look = (dir: string, app: PluginOnDisk['app'], left: number) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((entry) => entry.isDirectory() && /^\.(claude|codex)-plugin$/.test(entry.name))) {
      const claude = readJson(dir, '.claude-plugin/plugin.json');
      const codex = readJson(dir, '.codex-plugin/plugin.json');
      const about = claude ?? codex;
      if (!about) return;
      const title = words(claude?.displayName ?? (isObject(codex?.interface) ? codex.interface.displayName : undefined) ?? about.displayName, 80) || tidyName(words(about.name, 80) || path.basename(dir));
      // ChatGPT keeps its own apps here under a code. Without a real name, nobody can tell what one is.
      if (!/^\W*(?:\w+[\s_-]+)?[0-9a-f]{16,}\W*$/i.test(title)) found.push({ path: dir, name: title, app });
      return;
    }
    if (left > 0) for (const entry of entries) if (entry.isDirectory() && !['node_modules', '.git', 'data'].includes(entry.name)) look(path.join(dir, entry.name), app, left - 1);
  };
  // Only what was installed. The folder next to it holds whole lists of plugins.
  look(path.join(home, '.claude', 'plugins', 'cache'), 'Claude', 3);
  look(path.join(home, '.codex', 'plugins', 'cache'), 'Codex', 3);
  const newest = new Map<string, PluginOnDisk>();
  const age = (item: PluginOnDisk) => fs.statSync(item.path).mtimeMs;
  for (const item of found) {
    const other = newest.get(item.app + item.name);
    if (!other || age(item) > age(other)) newest.set(item.app + item.name, item);
  }
  return [...newest.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function copyPlugin(folder: string, home = os.homedir()): InstalledPlugin {
  const found = pluginsOnDisk(home).find((item) => item.path === folder);
  if (!found) throw new Error('This plugin is no longer there. Look again.');
  const files = new Map<string, Uint8Array>();
  let bytes = 0;
  for (const file of filesBelowAll(found.path)) {
    const name = path.relative(found.path, file).split(path.sep).join('/');
    if (name.startsWith('.git/')) continue;
    const data = fs.readFileSync(file);
    bytes += data.length;
    if (bytes > MAX_BYTES || files.size > MAX_FILES) throw new Error('This plugin has too many files.');
    files.set(name, data);
  }
  return add(files, found.path, found.name);
}
