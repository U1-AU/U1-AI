import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { runsOnline } from '../shared/models.js';
import type { AppSettings, OutsideConnection } from '../shared/types.js';
import { sendPatiently, type PatientInit } from './patient.js';
import { assertCommandPlatform, sandboxAvailable } from './sandbox.js';
import { DATA_DIR, store } from './store.js';

const FILE = path.join(DATA_DIR, 'connections.jsonl');
const KEEP = 500;

export const BLOCKED_MESSAGE = 'Outside connections are blocked. You can allow them in Settings.';

let entries: OutsideConnection[] | undefined;

function load(): OutsideConnection[] {
  if (entries) return entries;
  entries = [];
  try {
    for (const line of fs.readFileSync(FILE, 'utf8').split('\n').filter(Boolean).slice(-KEEP)) {
      try {
        entries.push(JSON.parse(line) as OutsideConnection);
      } catch {
        // A crash can leave the last line incomplete.
      }
    }
    // Rewrite once per start so that the file does not grow forever.
    fs.writeFileSync(FILE, entries.map((entry) => JSON.stringify(entry) + '\n').join(''), { mode: 0o600 });
  } catch {
    // Nothing has been recorded yet.
  }
  return entries;
}

export function recordConnection(entry: Omit<OutsideConnection, 'id' | 'at'>): void {
  const saved = { id: crypto.randomUUID(), at: Date.now(), ...entry };
  const list = load();
  list.push(saved);
  if (list.length > KEEP) list.splice(0, list.length - KEEP);
  try {
    fs.appendFileSync(FILE, JSON.stringify(saved) + '\n', { mode: 0o600 });
  } catch (error) {
    console.error('Could not save the connection record:', error);
  }
}

export function listConnections(): OutsideConnection[] {
  return [...load()].reverse();
}

export function clearConnections(): void {
  entries = [];
  fs.rmSync(FILE, { force: true });
}

export function isThisComputer(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host);
}

const PURPOSES: Array<[RegExp, string]> = [
  [/(^|\.)duckduckgo\.com$|(^|\.)bing\.com$|(^|\.)wikipedia\.org$/, 'Web search'],
  [/^api\.search\.brave\.com$|^api\.tavily\.com$/, 'Web search'],
  [/(^|\.)huggingface\.co$/, 'Model and app search'],
  [/(^|\.)github\.com$/, 'GitHub'],
  [/(^|\.)githubusercontent\.com$/, 'Skill from GitHub'],
  [/^registry\.modelcontextprotocol\.io$/, 'Connector search'],
  [/^api\.anthropic\.com$/, 'Claude model'],
  [/^api\.openai\.com$/, 'OpenAI model'],
  [/^generativelanguage\.googleapis\.com$/, 'Gemini model'],
  [/^openrouter\.ai$/, 'OpenRouter model'],
  [/(^|\.)ollama\.(ai|com)$/, 'Model updates'],
];

function purposeOf(url: URL): string {
  const isConnector = store.getMcpServers().some((server) => {
    try {
      return new URL(server.url ?? '').host === url.host;
    } catch {
      return false;
    }
  });
  if (isConnector) return 'Connector';
  return PURPOSES.find(([pattern]) => pattern.test(url.hostname))?.[1] ?? 'Web page';
}

/**
 * Some requests to the local engine make the engine itself go online: downloads, and models that
 * run on Ollama's servers. Without this they would look local.
 */
export function engineDestination(url: URL, body: unknown): { host: string; purpose: string } | undefined {
  if (typeof body !== 'string') return undefined;
  const pull = url.pathname.endsWith('/api/pull');
  if (!pull && !/\/(api\/(chat|generate|embeddings|create)|v1\/chat\/completions)$/.test(url.pathname)) return undefined;
  let model = '';
  try {
    const parsed = JSON.parse(body) as { model?: unknown; name?: unknown; from?: unknown };
    model = String((url.pathname.endsWith('/api/create') ? parsed.from : undefined) ?? parsed.model ?? parsed.name ?? '');
  } catch {
    return undefined;
  }
  if (pull) return { host: /^(hf\.co|huggingface\.co)\//.test(model) ? 'huggingface.co' : 'registry.ollama.ai', purpose: `Download ${model}` };
  if (runsOnline(model)) return { host: 'ollama.com', purpose: `Cloud model ${model}` };
  return undefined;
}

let online = new AbortController();

/** Ends every request and command that can reach another computer, such as a running download. */
export function cutConnections(): void {
  online.abort(new Error(BLOCKED_MESSAGE));
  online = new AbortController();
}

/** Adds the switch to a caller's own way to stop. */
function untilBlocked(signal?: AbortSignal | null): AbortSignal {
  return signal ? AbortSignal.any([signal, online.signal]) : online.signal;
}

/** Records every request the server makes to another computer, and refuses it while the switch is on. */
export function installConnectionGuard(): void {
  const direct = globalThis.fetch;
  const send: typeof fetch = (input, init) => ((init as PatientInit | undefined)?.patient ? sendPatiently(new URL(String(input)), init!) : direct(input, init));
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request?.url ?? String(input));
    const local = isThisComputer(url.hostname);
    const relayed = local ? engineDestination(url, init?.body) : undefined;
    const blocked = store.getSettings().blockOutside;
    if (local && !relayed) {
      // A local service must not forward the request elsewhere while connections are blocked.
      return send(input, blocked ? { ...init, redirect: 'error' } : init);
    }
    const entry = {
      host: relayed?.host ?? url.host,
      purpose: relayed?.purpose ?? purposeOf(url),
      method: init?.method ?? request?.method ?? 'GET',
      path: relayed ? undefined : url.pathname.slice(0, 200),
    };
    if (blocked) {
      recordConnection({ ...entry, result: 'blocked' });
      throw new Error(BLOCKED_MESSAGE);
    }
    try {
      const response = await send(input, { ...init, signal: untilBlocked(init?.signal ?? request?.signal) });
      recordConnection({ ...entry, result: response.ok ? 'ok' : 'failed', status: response.status });
      const final = response.url ? new URL(response.url) : url;
      if (!relayed && final.host !== url.host) {
        recordConnection({ ...entry, host: final.host, path: final.pathname.slice(0, 200), result: 'ok', status: response.status });
      }
      return response;
    } catch (error) {
      recordConnection({ ...entry, result: 'failed' });
      throw error;
    }
  };
}

export interface CommandSandbox {
  dataDir: string;
  network: boolean;
  ownPort: number;
}

/**
 * Decides how a command may run. While connections are blocked, every command runs in the sandbox
 * without a network, whatever the other settings say.
 */
export function commandAccess(
  settings: Pick<AppSettings, 'commandSandbox' | 'blockOutside'>,
  request: { command: string; network: boolean; by: string; always?: boolean; signal?: AbortSignal },
): { sandbox?: CommandSandbox; signal?: AbortSignal } {
  assertCommandPlatform();
  const blocked = settings.blockOutside;
  const available = sandboxAvailable();
  if (blocked && !available) {
    throw new Error('Outside connections are blocked, and U1 can only keep commands offline on a Mac.');
  }
  const sandboxed = available && (blocked || settings.commandSandbox || request.always === true);
  const network = request.network && !blocked;
  if (network || !sandboxed || (blocked && request.network)) {
    recordConnection({
      host: 'Command',
      purpose: `${request.by}: ${request.command.slice(0, 160)}`,
      result: blocked ? 'blocked' : 'possible',
    });
  }
  return {
    sandbox: sandboxed ? { dataDir: DATA_DIR, network, ownPort: Number(process.env.PORT || 4321) } : undefined,
    signal: sandboxed && !network ? request.signal : untilBlocked(request.signal),
  };
}
