import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client, StreamableHTTPClientTransport, type CallToolResult, type Tool } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { parse as parseToml } from 'smol-toml';
import type { ConnectorTool, FoundConnector, McpServerConfig } from '../shared/types.js';
import { isSignedIn, loginFetch, loginProvider, signOut } from './connector-login.js';
import { recordConnection } from './connections.js';
import { assertCommandPlatform } from './sandbox.js';
import type { ProviderToolSpec } from './providers.js';
import { assertSafeMcpUrl, isSafeMcpUrl } from './security.js';
import { guardedOutboundFetch } from './outboundFetch.js';
import { SecretFile } from './secrets.js';
import { DATA_DIR, store } from './store.js';

/**
 * Connectors give models the tools of other apps, through the Model Context Protocol (MCP).
 * One runs as a program on this computer, or answers at a web address.
 */

const IDLE_MS = 10 * 60_000;
const TOOLS_MS = 5 * 60_000;
const START_MS = 120_000;
const CALL_MS = 120_000;
const MAX_RESULT = 40_000;

// ---------------------------------------------------------------- keys

type Keys = Record<string, string>;
/** Keys stay in their own file, which only this user can read. The window sees only their names. */
const keyFile = new SecretFile<Record<string, Keys>>(path.join(DATA_DIR, 'connector-keys.json'));
const readKeys = () => keyFile.read();

export function saveConnectorKeys(id: string, keys: Keys | undefined): void {
  const all = { ...readKeys() };
  if (keys && Object.keys(keys).length) all[id] = keys;
  else delete all[id];
  keyFile.write(all);
}

// ---------------------------------------------------------------- what the person types

/** Splits a command into its parts, the way a terminal does, without running a shell. */
export function splitCommand(line: string): string[] {
  const parts: string[] = [];
  let part: string | undefined;
  let quote = '';
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quote) {
      if (char === quote) quote = '';
      else if (char === '\\' && quote === '"' && /["\\]/.test(line[i + 1] ?? '')) part += line[(i += 1)];
      else part += char;
    } else if (char === '"' || char === "'") {
      quote = char;
      part ??= '';
    } else if (/\s/.test(char)) {
      if (part !== undefined) parts.push(part);
      part = undefined;
    } else {
      part = (part ?? '') + (char === '\\' && i + 1 < line.length ? line[(i += 1)] : char);
    }
  }
  if (quote) throw new Error('A quote in this command is never closed.');
  if (part !== undefined) parts.push(part);
  return parts;
}

/** A web address, or a command that starts a program. */
export function readTarget(target: string): Pick<McpServerConfig, 'url' | 'command' | 'args'> {
  const text = target.trim();
  if (/^https?:\/\//i.test(text)) {
    if (!isSafeMcpUrl(text)) throw new Error('U1 does not connect to addresses on your local network.');
    const { protocol, hostname } = new URL(text);
    if (protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
      throw new Error('Use https://, because http:// sends everything unprotected.');
    }
    return { url: text };
  }
  if (/^\w+:\/\//.test(text)) throw new Error('Use an address that starts with https://, or a command.');
  const [command, ...args] = splitCommand(text);
  if (!command) throw new Error('Type a command or a web address.');
  return { command, args };
}

// ---------------------------------------------------------------- connections

interface Connection {
  /** What it was made from. A change needs a new connection. */
  made: string;
  client: Promise<Client>;
  tools?: { at: number; list: Promise<Tool[]> };
  pid?: () => number | null;
  idle?: NodeJS.Timeout;
}

const connections = new Map<string, Connection>();

const HOME = os.homedir();
/** An app that is opened from the Dock does not get the PATH of a terminal. */
const PATH = [
  ...['.local/bin', '.volta/bin', '.bun/bin', '.cargo/bin', '.deno/bin'].map((dir) => path.join(HOME, dir)),
  '/opt/homebrew/bin',
  '/usr/local/bin',
  process.env.PATH ?? '/usr/bin:/bin',
].join(':');

/** No shell reads the command, so `~/Documents` is written out here. */
const atHome = (part: string) => part.replace(/^~(?=$|\/)/, HOME);

async function open(server: McpServerConfig, keys: Keys, connection: Connection): Promise<Client> {
  const info = { name: 'U1 AI', version: '3.0.0' };
  if (server.url) {
    await assertSafeMcpUrl(server.url);
    const client = new Client(info, { versionNegotiation: { mode: 'auto' } });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(server.url), {
        requestInit: { headers: keys },
        // A pass from signing in is sent, and renewed when it runs out.
        ...(isSignedIn(server.id) && { authProvider: loginProvider(server.id) }),
        // Looked up for each request, so that the switch for outside connections applies.
        // A redirect could lead back to this computer, and would take the key along.
        fetch: async (input, init) => {
          const targetUrl = input instanceof Request ? input.url : String(input);
          // Everything but the connector itself is a request to renew the pass.
          if (new URL(targetUrl).href !== new URL(server.url!).href) return loginFetch(server.url!)(input, init);
          await assertSafeMcpUrl(targetUrl);
          const response = await guardedOutboundFetch(input, { ...init, redirect: 'manual' }, true);
          const next = response.status >= 300 && response.status < 400 && response.headers.get('location');
          if (next) { void response.body?.cancel().catch(() => {}); throw new Error(`This connector moved to ${new URL(next, server.url).origin}. Add it again with its new address.`); }
          return response;
        },
      }),
      { timeout: 20_000 },
    );
    return client;
  }
  if (!server.command) throw new Error('This connector has no command or address.');
  // Remote HTTP connectors remain available; local executable MCP requires safe process isolation.
  assertCommandPlatform();
  recordConnection({ host: 'Connector', purpose: `${server.name}: ${server.command} ${(server.args ?? []).join(' ')}`.slice(0, 200), result: 'possible' });
  // Nearly every program still answers the older handshake. A newer one gets a second try.
  let failure: unknown;
  for (const mode of ['legacy', 'auto'] as const) {
    let output = '';
    const transport = new StdioClientTransport({
      command: atHome(server.command),
      args: server.args?.map(atHome),
      env: { PATH, ...keys },
      cwd: HOME,
      stderr: 'pipe',
    });
    transport.stderr?.on('data', (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-2000);
    });
    connection.pid = () => transport.pid;
    const client = new Client(info, { versionNegotiation: { mode } });
    try {
      await client.connect(transport, { timeout: START_MS });
      return client;
    } catch (error) {
      await client.close().catch(() => {});
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new Error(
          /^npx?$/.test(server.command)
            ? 'Node.js is needed for this connector. Get it from nodejs.org, then try again.'
            : /^uvx?$/.test(server.command)
              ? 'uv is needed for this connector. Get it from docs.astral.sh/uv, then try again.'
              : `“${server.command}” is not installed on this computer.`,
        );
      }
      const said = output.trim().split('\n').filter((line) => !/^npm (warn|notice)/i.test(line)).slice(-3).join(' ').slice(0, 400);
      failure ??= said ? new Error(`It stopped: ${said}`) : error;
    }
  }
  throw failure;
}

function connectionTo(server: McpServerConfig): Connection {
  if (!server.enabled) throw new Error(`${server.name} is switched off.`);
  if (server.command && store.getSettings().blockOutside) {
    throw new Error('This connector could go online by itself, so it stays off while outside connections are blocked.');
  }
  const keys = readKeys()[server.id] ?? {};
  const made = JSON.stringify([server.url, server.command, server.args, keys, isSignedIn(server.id)]);
  let connection = connections.get(server.id);
  if (connection && connection.made !== made) {
    closeConnector(server.id);
    connection = undefined;
  }
  if (!connection) {
    const next = { made } as Connection;
    next.client = open(server, keys, next).then((client) => {
      client.onclose = () => {
        if (connections.get(server.id) === next) connections.delete(server.id);
      };
      return client;
    });
    next.client.catch(() => {
      if (connections.get(server.id) === next) connections.delete(server.id);
    });
    connections.set(server.id, next);
    connection = next;
  }
  clearTimeout(connection.idle);
  connection.idle = setTimeout(() => closeConnector(server.id), IDLE_MS);
  connection.idle.unref();
  return connection;
}

export function closeConnector(id: string): void {
  const connection = connections.get(id);
  if (!connection) return;
  connections.delete(id);
  clearTimeout(connection.idle);
  void connection.client.then((client) => client.close()).catch(() => {});
}

/** Forgets everything that opens this connector: its keys and its sign-in. */
export function forgetConnector(id: string): void {
  closeConnector(id);
  saveConnectorKeys(id, undefined);
  signOut(id);
}

/** Ends the programs of connectors, or every connection. */
export function closeConnectors(which: 'programs' | 'all' = 'all'): void {
  for (const [id, connection] of connections) if (which === 'all' || connection.pid) closeConnector(id);
}

/** For when U1 itself ends and nothing can be awaited. */
export function killConnectors(): void {
  for (const connection of connections.values()) {
    const pid = connection.pid?.();
    if (!pid) continue;
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // It has already ended.
    }
  }
}

async function readTools(server: McpServerConfig): Promise<Tool[]> {
  const connection = connectionTo(server);
  if (!connection.tools || Date.now() - connection.tools.at > TOOLS_MS) {
    const list = connection.client.then(async (client) => (await client.listTools(undefined, { timeout: 20_000 })).tools);
    connection.tools = { at: Date.now(), list };
    list.catch(() => (connection.tools = undefined));
  }
  return connection.tools.list;
}

/** Connects, lists the tools, and saves how that went. */
export async function testConnector(server: McpServerConfig): Promise<McpServerConfig | undefined> {
  const at = Date.now();
  try {
    const tools = await readTools(server);
    return store.updateMcpServer(server.id, {
      status: 'online',
      toolCount: tools.length,
      tools: tools.slice(0, 100).map((tool): ConnectorTool => ({
        name: tool.name,
        title: tool.title ?? tool.annotations?.title,
        description: tool.description?.trim().split('\n')[0].slice(0, 240),
        readOnly: tool.annotations?.readOnlyHint === true || undefined,
      })),
      lastError: undefined,
      needsSignIn: undefined,
      signedIn: isSignedIn(server.id),
      lastCheckedAt: at,
    });
  } catch (error) {
    const lastError = plainError(error);
    return store.updateMcpServer(server.id, { status: 'error', lastError, needsSignIn: Boolean(server.url) && lastError === NEEDS_SIGN_IN, lastCheckedAt: at });
  }
}

const NEEDS_SIGN_IN = 'It needs you to sign in or add a key.';

function plainError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/\b401\b|unauthori[sz]ed|sign in to this connector again/i.test(text)) return NEEDS_SIGN_IN;
  if (/fetch failed|ECONNREFUSED/.test(text)) return 'Nothing answers at this address.';
  return text.slice(0, 400);
}

// ---------------------------------------------------------------- tools for a model

export interface ConnectorSpec {
  spec: ProviderToolSpec;
  serverId: string;
  toolName: string;
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'connector';

/**
 * The tools of every connector that is on, as many as fit in `budget` characters. A connector that
 * does not answer in time is left out, so that it never holds up a chat.
 */
export async function connectorTools(budget: number, waitMs = 10_000): Promise<{ specs: ConnectorSpec[]; notes: string[] }> {
  const servers = store.getMcpServers().filter((server) => server.enabled);
  const notes: string[] = [];
  const lists = await Promise.all(
    servers.map(async (server) => {
      let timer: NodeJS.Timeout | undefined;
      try {
        const late = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('It is still starting.')), waitMs);
        });
        return { server, tools: await Promise.race([readTools(server), late]) };
      } catch (error) {
        notes.push(`${server.name} is not available. ${plainError(error)}`);
        return { server, tools: [] };
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  const specs: ConnectorSpec[] = [];
  const names = new Set<string>();
  let left = budget;
  let dropped = 0;
  // One tool of each connector at a time, so that a large one does not push out the rest.
  const longest = Math.max(0, ...lists.map((list) => list.tools.length));
  for (let index = 0; index < longest; index += 1) {
    for (const { server, tools } of lists) {
      const tool = tools[index];
      if (!tool) continue;
      const base = `${slug(server.name).slice(0, 20)}__${tool.name.replace(/[^\w-]/g, '_')}`.slice(0, 60);
      let name = base;
      for (let copy = 2; names.has(name); copy += 1) name = `${base}_${copy}`;
      const spec: ProviderToolSpec = {
        type: 'function',
        function: {
          name,
          description: `${server.name}: ${(tool.description ?? tool.title ?? tool.name).trim()}`.slice(0, 1000),
          parameters: tool.inputSchema as Record<string, unknown>,
        },
      };
      const size = JSON.stringify(spec).length;
      if (size > left) {
        dropped += 1;
        continue;
      }
      left -= size;
      names.add(name);
      specs.push({ spec, serverId: server.id, toolName: tool.name });
    }
  }
  if (dropped) notes.push(`${dropped} connector tools were left out, because this model has little room for them.`);
  return { specs, notes };
}

function asText(result: CallToolResult): string {
  const parts = result.content.map((item) => {
    if (item.type === 'text') return item.text;
    if (item.type === 'resource') return 'text' in item.resource ? item.resource.text : `[File: ${item.resource.uri}]`;
    if (item.type === 'resource_link') return `[File: ${item.uri}]`;
    return `[${item.type === 'image' ? 'A picture' : 'A sound'} that U1 can't show yet]`;
  });
  const text = parts.join('\n').trim() || (result.structuredContent ? JSON.stringify(result.structuredContent) : 'Done. It sent nothing back.');
  return text.length > MAX_RESULT ? `${text.slice(0, MAX_RESULT)}\n[${text.length - MAX_RESULT} more characters are not shown.]` : text;
}

export async function callConnector(serverId: string, toolName: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
  const server = store.getMcpServers().find((item) => item.id === serverId);
  if (!server?.enabled) throw new Error('This connector was removed or switched off.');
  try {
    const client = await connectionTo(server).client;
    const result = await client.callTool({ name: toolName, arguments: args }, { signal, timeout: CALL_MS });
    const text = asText(result);
    if (result.isError) throw new Error(text);
    return text;
  } catch (error) {
    throw new Error(plainError(error));
  }
}

// ---------------------------------------------------------------- connectors that other apps already have

interface Entry {
  command?: unknown;
  args?: unknown;
  env?: unknown;
  url?: unknown;
  headers?: unknown;
  http_headers?: unknown;
  bearer_token_env_var?: unknown;
}

const support = process.platform === 'darwin' ? 'Library/Application Support' : '.config';
const SOURCES: Array<{ app: string; file: string; field: string }> = [
  { app: 'Claude', file: `${support}/Claude/claude_desktop_config.json`, field: 'mcpServers' },
  { app: 'Claude Code', file: '.claude.json', field: 'mcpServers' },
  { app: 'Codex', file: '.codex/config.toml', field: 'mcp_servers' },
  { app: 'Cursor', file: '.cursor/mcp.json', field: 'mcpServers' },
  { app: 'VS Code', file: `${support}/Code/User/mcp.json`, field: 'servers' },
];

const words = (value: unknown): Keys =>
  value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
    : {};
const fill = (text: string) => text.replace(/\$\{(?:env:)?(\w+)(?::-([^}]*))?\}/g, (_, name: string, other = '') => process.env[name] ?? other);
const quoted = (part: string) => (/^[\w@%+=:,./-]+$/.test(part) ? part : `'${part.replace(/'/g, `'\\''`)}'`);

export interface FoundWithKeys extends FoundConnector {
  keys: Keys;
}

/** Looks in the settings of other AI apps. Read only when the person asks for it. */
export function findConnectors(home = HOME): FoundWithKeys[] {
  const known = new Set(store.getMcpServers().map((server) => server.url ?? [server.command!, ...(server.args ?? [])].map(quoted).join(' ')));
  return SOURCES.flatMap(({ app, file, field }) => {
    let entries: Record<string, Entry>;
    try {
      const text = fs.readFileSync(path.join(home, file), 'utf8');
      entries = ((file.endsWith('.toml') ? parseToml(text) : JSON.parse(text)) as Record<string, Record<string, Entry>>)[field] ?? {};
    } catch {
      return [];
    }
    return Object.entries(entries).flatMap(([name, entry]): FoundWithKeys[] => {
      if (typeof entry?.url === 'string') {
        const token = typeof entry.bearer_token_env_var === 'string' ? process.env[entry.bearer_token_env_var] : undefined;
        const keys = { ...words(entry.headers), ...words(entry.http_headers), ...(token && { Authorization: `Bearer ${token}` }) };
        return [{ app, name, target: fill(entry.url), keyNames: Object.keys(keys), keys }];
      }
      if (typeof entry?.command !== 'string') return [];
      const args = Array.isArray(entry.args) ? entry.args.map(String) : [];
      const keys = words(entry.env);
      return [{ app, name, target: [entry.command, ...args].map(fill).map(quoted).join(' '), keyNames: Object.keys(keys), keys }];
    });
  })
    .map((item) => ({ ...item, keys: Object.fromEntries(Object.entries(item.keys).map(([name, value]) => [name, fill(value)])) }))
    .filter((item, index, all) => !known.has(item.target) && all.findIndex((other) => other.target === item.target) === index);
}
