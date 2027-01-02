import { effectiveWorkload } from '../shared/workload.js';
import { recordRequest } from './analytics.js';
import type {
  AppSettings,
  ChatMessage,
  CloudProviderId,
  CompactedContext,
  InstalledModel,
  ModelDetailsInfo,
  SystemTelemetry,
  SpeedBasis,
} from '../shared/types.js';

import { addSpending, assertWithinLimit, modelTransportLeavesComputer } from './limits.js';
import { resultForModel } from './outside.js';
import { BLOCKED_MESSAGE, recordConnection } from './connections.js';
import { costOf } from '../shared/prices.js';
import { contextFor } from './contextSize.js';
import { cloudProviderOf, localEfforts, MISSING_MODEL, runsOnline } from '../shared/models.js';
import { redactForCloud } from './cloudGuard.js';
import { streamCloudChat } from './cloud.js';
import { patientPost } from './patient.js';
import { deviceLoad, getHardwareProfile } from './system.js';
import { needsThought } from './thinking.js';

export interface ProviderToolSpec {
  type: 'function';
  function: {
    /** A tool of U1, or the name that U1 gave to a tool of a connector */
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ProviderMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  images?: string[];
  /** The picture shows the browser or the screen, and a newer one takes its place */
  look?: boolean;
  tool_calls?: Array<{
    id?: string;
    function: {
      name: string;
      arguments: Record<string, unknown>;
    };
  }>;
  tool_name?: string;
  /** The provider's own record of its turn, sent back unchanged with the results of its tools */
  cloud?: CloudTurn;
  results?: Array<{ id: string; text: string; failed: boolean }>;
}

export interface CloudTurn {
  provider: CloudProviderId;
  items: unknown[];
}

export interface StreamTurnResult {
  content: string;
  thinking: string;
  thinkingDurationMs?: number;
  toolCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }>;
  cloud?: CloudTurn;
  promptTokens?: number;
  completionTokens?: number;
  evalDurationMs?: number;
  promptDurationMs?: number;
  totalDurationMs?: number;
  tokensPerSecond?: number;
  speedBasis?: SpeedBasis;
  /** Parts of promptTokens that cloud models charge at another price */
  cachedTokens?: number;
  cacheWriteTokens?: number;
  fast?: boolean;
  /** In US dollars, when the price is known. OpenRouter sends it with the answer */
  cost?: number;
  toolsUnsupported?: boolean;
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/** Parses inline <think>...</think> blocks cleanly even when split across chunks */
export class ThinkTagSplitter {
  private buffer = '';
  private insideThink = false;

  push(chunk: string): { thinking: string; content: string } {
    this.buffer += chunk;
    let thinking = '';
    let content = '';

    while (this.buffer.length > 0) {
      if (!this.insideThink) {
        const startIdx = this.buffer.indexOf('<think>');
        if (startIdx >= 0) {
          content += this.buffer.slice(0, startIdx);
          this.buffer = this.buffer.slice(startIdx + 7);
          this.insideThink = true;
          continue;
        }
        // Keep potential partial "<think>" prefix
        const partial = partialPrefixLen(this.buffer, '<think>');
        content += this.buffer.slice(0, this.buffer.length - partial);
        this.buffer = this.buffer.slice(this.buffer.length - partial);
        break;
      } else {
        const endIdx = this.buffer.indexOf('</think>');
        if (endIdx >= 0) {
          thinking += this.buffer.slice(0, endIdx);
          this.buffer = this.buffer.slice(endIdx + 8);
          this.insideThink = false;
          continue;
        }
        const partial = partialPrefixLen(this.buffer, '</think>');
        thinking += this.buffer.slice(0, this.buffer.length - partial);
        this.buffer = this.buffer.slice(this.buffer.length - partial);
        break;
      }
    }

    return { thinking, content };
  }

  flush(): { thinking: string; content: string } {
    const out = this.insideThink
      ? { thinking: this.buffer, content: '' }
      : { thinking: '', content: this.buffer };
    this.buffer = '';
    this.insideThink = false;
    return out;
  }
}

function partialPrefixLen(text: string, tag: string): number {
  const maxCheck = Math.min(text.length, tag.length - 1);
  for (let len = maxCheck; len > 0; len -= 1) {
    if (text.endsWith(tag.slice(0, len))) return len;
  }
  return 0;
}

const PAST_RESULT_CHARS = 6000;

function clipResult(text: string): string {
  if (text.length <= PAST_RESULT_CHARS) return text;
  return `${text.slice(0, PAST_RESULT_CHARS)}\n[Output cut: ${text.length - PAST_RESULT_CHARS} more characters are not shown. Run the tool again if you need them.]`;
}

/** Says why no answer came. Node only says "fetch failed" when nothing answers. */
export function plainFailure(error: unknown, model: string): string {
  const text = error instanceof Error ? error.message : String(error);
  const cloud = cloudProviderOf(model);
  // The connection broke while the answer was being written.
  if (/^terminated$|ECONNRESET|socket hang up|other side closed|UND_ERR_SOCKET|premature close/i.test(text)) {
    return cloud ? 'The connection to this model broke off. Try again.' : 'The app that runs your models closed in the middle of this. Open Ollama, then try again.';
  }
  if (!/^fetch failed$|ECONNREFUSED/.test(text)) return text;
  return cloud ? 'The company behind this model can’t be reached. Check your internet connection.' : 'The app that runs your models is not answering. Open Ollama, then try again.';
}

export function buildProviderMessages(
  systemPrompt: string,
  history: ChatMessage[],
  compacted?: CompactedContext,
  /** Leaves pictures of the screen out, for a model that runs on someone else's computer */
  hideScreen = false,
): ProviderMessage[] {
  const out: ProviderMessage[] = [];
  if (systemPrompt.trim()) {
    out.push({ role: 'system', content: systemPrompt.trim() });
  }
  const through = compacted ? history.findIndex((msg) => msg.id === compacted.throughId) : -1;
  if (compacted && through >= 0) {
    out.push({ role: 'user', content: `Summary of the earlier conversation:\n${compacted.summary}` });
    out.push({ role: 'assistant', content: 'Understood. I will continue from there.' });
  }
  for (const msg of history.slice(through + 1)) {
    if (msg.role === 'system') continue;
    let text = msg.content || (msg.images?.length ? `[You made a picture for the user: ${msg.images[0].prompt.slice(0, 1000)}]` : '');
    const images: string[] = [];
    if (msg.attachments?.length) {
      const textParts: string[] = [];
      for (const att of msg.attachments) {
        if (att.screen && hideScreen) {
          textParts.push('\n\n[A picture of the screen was left out, because it stays on this computer. Say so if you need it.]');
        } else if (att.kind === 'image') {
          images.push(att.data);
        } else {
          textParts.push(`\n\n--- Attached file: ${att.name} ---\n${att.data}\n--- End ${att.name} ---`);
        }
      }
      if (textParts.length > 0) text += textParts.join('');
    }
    const pm: ProviderMessage = {
      role: msg.role,
      content: text,
    };
    if (images.length > 0 && msg.role === 'user') {
      pm.images = images;
    }
    out.push(pm);
    // Include completed tool summaries for historical context when continuing conversations
    if (msg.role === 'assistant' && msg.toolCalls?.length) {
      const toolNotes = msg.toolCalls
        .filter((tc) => tc.status === 'completed' || tc.status === 'rejected' || tc.status === 'failed')
        .map((tc) => {
          const outcome =
            tc.status === 'rejected'
              ? 'USER REJECTED this action.'
              : tc.status === 'failed'
                ? `FAILED: ${tc.error || 'unknown error'}`
                : resultForModel(tc, clipResult(tc.result || 'OK'));
          return `[Tool ${tc.name} (${tc.summary}) -> ${tc.status}]\n${outcome}`;
        });
      if (toolNotes.length > 0) {
        out.push({
          role: 'user',
          content: `Tool execution results:\n${toolNotes.join('\n\n')}`,
        });
      }
    }
  }
  return out;
}

export async function checkEngineHealth(settings: AppSettings): Promise<{
  online: boolean;
  version?: string;
  runningModels: SystemTelemetry['runningModels'];
}> {
  if (settings.provider === 'ollama') {
    const base = normalizeUrl(settings.ollamaUrl);
    try {
      const [verRes, psRes] = await Promise.all([
        fetch(`${base}/api/version`, { signal: AbortSignal.timeout(2500) }),
        fetch(`${base}/api/ps`, { signal: AbortSignal.timeout(2500) }).catch(() => null),
      ]);
      if (!verRes.ok) return { online: false, runningModels: [] };
      const ver = (await verRes.json()) as { version?: string };
      let runningModels: SystemTelemetry['runningModels'] = [];
      if (psRes?.ok) {
        const ps = (await psRes.json()) as {
          models?: Array<{
            name: string;
            size?: number;
            size_vram?: number;
            context_length?: number;
            expires_at?: string;
          }>;
        };
        runningModels = (ps.models ?? []).map((m) => ({
          name: m.name,
          sizeBytes: m.size ?? 0,
          sizeVramBytes: m.size_vram ?? 0,
          contextLength: m.context_length,
          expiresAt: m.expires_at,
        }));
      }
      return { online: true, version: ver.version, runningModels };
    } catch {
      return { online: false, runningModels: [] };
    }
  }

  // Compatible local /v1 server (e.g. llama.cpp server)
  const base = normalizeUrl(settings.localApiUrl);
  try {
    const headers: Record<string, string> = {};
    if (settings.localApiKey) headers.Authorization = `Bearer ${settings.localApiKey}`;
    const res = await fetch(`${base}/v1/models`, {
      headers,
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return { online: false, runningModels: [] };
    return { online: true, version: 'Local /v1', runningModels: [] };
  } catch {
    return { online: false, runningModels: [] };
  }
}

interface Abilities {
  capabilities: string[];
  licence?: string;
  maxContext?: number;
}
/** By digest, because a model's abilities only change when its files do */
const abilitiesSeen = new Map<string, Abilities>();

/** Older versions of Ollama leave what a model can do out of the list, so ask for each one. */
async function askAbilities(base: string, model: string, digest = model): Promise<Abilities> {
  const seen = abilitiesSeen.get(digest);
  if (seen) return seen;
  try {
    const res = await fetch(`${base}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
      signal: AbortSignal.timeout(4000),
    });
    const data = (await res.json()) as { capabilities?: string[]; model_info?: Record<string, unknown> };
    if (!res.ok) return { capabilities: [] };
    const licence=data.model_info?.['general.license'];
    const abilities = { capabilities: data.capabilities ?? [], maxContext: contextIn(data.model_info), licence: typeof licence==='string'&&licence.length<=80?licence:undefined };
    abilitiesSeen.set(digest, abilities);
    return abilities;
  } catch {
    return { capabilities: [] };
  }
}

function contextIn(info: Record<string, unknown> = {}): number | undefined {
  const value = Object.entries(info).find(([key]) => key.endsWith('.context_length'))?.[1];
  return typeof value === 'number' && value > 0 ? value : undefined;
}

// The inventory already checks Ollama's remote_host metadata; retain it for the request guard
// without adding an expensive model discovery call to each message.
const remoteModelsByEngine=new Map<string,Set<string>>();
export async function listInstalledModels(settings: AppSettings): Promise<InstalledModel[]> {
  if (settings.provider === 'ollama') {
    const base = normalizeUrl(settings.ollamaUrl);
    const [tagsRes, psRes] = await Promise.all([
      fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(4000) }),
      fetch(`${base}/api/ps`, { signal: AbortSignal.timeout(3000) }).catch(() => null),
    ]);
    if (!tagsRes.ok) {
      throw new Error(`Ollama /api/tags failed with HTTP ${tagsRes.status}`);
    }
    const tags = (await tagsRes.json()) as {
      models?: Array<{
        name: string;
        size?: number;
        modified_at?: string;
        digest?: string;
        remote_host?: string;
        capabilities?: string[];
        details?: {
          family?: string;
          parameter_size?: string;
          quantization_level?: string;
          context_length?: number;
        };
      }>;
    };
    remoteModelsByEngine.set(base,new Set((tags.models??[]).filter(m=>m.remote_host).map(m=>m.name)));
    if(remoteModelsByEngine.size>16)remoteModelsByEngine.delete(remoteModelsByEngine.keys().next().value!);
    const runningMap = new Map<
      string,
      { sizeVram?: number; contextLength?: number; expiresAt?: string }
    >();
    if (psRes?.ok) {
      const ps = (await psRes.json()) as {
        models?: Array<{
          name: string;
          size_vram?: number;
          context_length?: number;
          expires_at?: string;
        }>;
      };
      for (const rm of ps.models ?? []) {
        runningMap.set(rm.name, {
          sizeVram: rm.size_vram,
          contextLength: rm.context_length,
          expiresAt: rm.expires_at,
        });
      }
    }

    return Promise.all(
      (tags.models ?? []).map(async (m) => {
        const run = runningMap.get(m.name);
        const abilities:Abilities = m.capabilities ? { capabilities: m.capabilities, maxContext: m.details?.context_length } : await askAbilities(base, m.name, m.digest);
        return {
          name: m.name,
          sizeBytes: m.size ?? 0,
          modifiedAt: m.modified_at ?? '',
          digest: m.digest,
          family: m.details?.family,
          parameterSize: m.details?.parameter_size,
          quantization: m.details?.quantization_level,
          capabilities: abilities.capabilities,
          licence: abilities.licence,
          maxContext: abilities.maxContext,
          remote: Boolean(m.remote_host) || undefined,
          efforts: localEfforts(m.name, abilities.capabilities),
          loaded: Boolean(run),
          sizeVramBytes: run?.sizeVram,
          contextLength: run?.contextLength,
          expiresAt: run?.expiresAt,
        };
      }),
    );
  }

  // Compatible local /v1 server
  const base = normalizeUrl(settings.localApiUrl);
  const headers: Record<string, string> = {};
  if (settings.localApiKey) headers.Authorization = `Bearer ${settings.localApiKey}`;
  const res = await fetch(`${base}/v1/models`, {
    headers,
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`Local API /v1/models failed: HTTP ${res.status}`);
  const data = (await res.json()) as { data?: Array<{ id: string; created?: number }> };
  return (data.data ?? []).map((m) => ({
    name: m.id,
    sizeBytes: 0,
    modifiedAt: m.created ? new Date(m.created * 1000).toISOString() : '',
    capabilities: ['chat', 'tools'],
  }));
}

export function normalizeModelPullRef(rawInput: string, quant?: string): string {
  let clean = rawInput.trim();
  if (!clean) throw new Error('Model name, Ollama URL, or Hugging Face repo is required.');

  // Strip pasted CLI commands like "ollama run qwen3.5:9b" or "ollama pull gemma3:4b"
  clean = clean.replace(/^ollama\s+(?:run|pull)\s+/i, '').trim();

  // Convert full Ollama library URL to model[:tag]
  const ollamaUrlMatch = clean.match(/^https?:\/\/(?:www\.)?ollama\.com\/(?:library\/)?([A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)?(?::[A-Za-z0-9._-]+)?)(?:[/?#].*)?$/i);
  if (ollamaUrlMatch) {
    clean = ollamaUrlMatch[1];
  }

  // Convert full Hugging Face URL to hf.co/<owner>/<repo>
  const urlMatch = clean.match(/^https?:\/\/(?:www\.)?(?:huggingface\.co|hf\.co)\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+(?::[A-Za-z0-9._-]+)?)(?:[/?#].*)?$/i);
  if (urlMatch) {
    clean = `hf.co/${urlMatch[1]}/${urlMatch[2]}`;
  } else if (/^huggingface\.co\//i.test(clean)) {
    clean = clean.replace(/^huggingface\.co\//i, 'hf.co/');
  } else if (!clean.startsWith('hf.co/') && /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+(:[A-Za-z0-9._-]+)?$/.test(clean) && quant !== undefined) {
    clean = `hf.co/${clean}`;
  }

  // Append quant tag for Hugging Face repos when not already tagged
  if (clean.startsWith('hf.co/') && quant && quant !== 'auto') {
    const afterPrefix = clean.slice('hf.co/'.length);
    if (!afterPrefix.includes(':')) {
      clean = `${clean}:${quant.trim()}`;
    }
  }
  return clean;
}

export async function pullOllamaModel(
  settings: AppSettings,
  modelName: string,
  onProgress: (ev: { status: string; completed?: number; total?: number; percent?: number; error?: string }) => void,
  signal: AbortSignal,
  refuseRedirects = false,
): Promise<void> {
  const base = normalizeUrl(settings.ollamaUrl);
  const res = await fetch(`${base}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelName, stream: true }),
    ...(refuseRedirects && { redirect: 'error' as const }),
    signal,
  });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    throw new Error(`Pull failed (HTTP ${res.status}): ${text || res.statusText}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let success = false;
  while (true) {
    const { value, done } = await reader.read();
    signal.throwIfAborted();
    buf += decoder.decode(value, { stream: !done });
    const lines = buf.split('\n');
    buf = done ? '' : lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const parsed = JSON.parse(line) as {
        status?: string;
        completed?: number;
        total?: number;
        error?: string;
      };
      if (parsed.error) {
        onProgress({ status: 'error', error: parsed.error });
        throw new Error(parsed.error);
      }
      success = parsed.status === 'success';
      const percent =
        parsed.total && parsed.total > 0 && typeof parsed.completed === 'number'
          ? Math.min(100, Math.round((parsed.completed / parsed.total) * 100))
          : undefined;
      onProgress({
        status: parsed.status ?? 'downloading',
        completed: parsed.completed,
        total: parsed.total,
        percent,
      });
    }
    if (done) break;
  }
  if (!success) throw new Error('Download ended before Ollama confirmed success. Retry to continue.');
}

export async function showOllamaModel(
  settings: AppSettings,
  modelName: string,
): Promise<ModelDetailsInfo> {
  const base = normalizeUrl(settings.ollamaUrl);
  const res = await fetch(`${base}/api/show`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: modelName }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Inspect failed (HTTP ${res.status}): ${text || res.statusText}`);
  }
  const d = (await res.json()) as {
    details?: {
      family?: string;
      parameter_size?: string;
      quantization_level?: string;
      format?: string;
    };
    capabilities?: string[];
    system?: string | null;
    parameters?: string;
    license?: string;
    template?: string;
    modified_at?: string;
    model_info?: Record<string, unknown>;
  };
  const known = (key: string) => {
    const value = d.model_info?.[key];
    return typeof value === 'string' && value.length < 80 ? value : undefined;
  };
  const paramsRaw = d.parameters || '';
  const extractNum = (key: string): number | undefined => {
    const m = paramsRaw.match(new RegExp(`^${key}\\s+([\\d.]+)`, 'm'));
    if (!m) return undefined;
    const v = Number(m[1]);
    return Number.isFinite(v) ? v : undefined;
  };
  return {
    name: modelName,
    family: d.details?.family,
    parameterSize: d.details?.parameter_size,
    quantization: d.details?.quantization_level,
    format: d.details?.format,
    capabilities: Array.isArray(d.capabilities) ? d.capabilities : [],
    system: typeof d.system === 'string' ? d.system : '',
    parametersRaw: paramsRaw,
    temperature: extractNum('temperature'),
    topP: extractNum('top_p'),
    numCtx: extractNum('num_ctx'),
    maxContext: contextIn(d.model_info),
    licence: known('general.license'),
    madeFrom: known('general.base_model.0.name'),
    license: d.license ? d.license.slice(0, 600) : undefined,
    template: d.template ? d.template.slice(0, 800) : undefined,
    modifiedAt: d.modified_at,
  };
}

export async function copyOllamaModel(
  settings: AppSettings,
  source: string,
  destination: string,
): Promise<void> {
  const base = normalizeUrl(settings.ollamaUrl);
  const res = await fetch(`${base}/api/copy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: source.trim(), destination: destination.trim() }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Copy failed (HTTP ${res.status}): ${text || res.statusText}`);
  }
}

export async function createOllamaCustomModel(
  settings: AppSettings,
  input: {
    model: string;
    from: string;
    system?: string;
    temperature?: number;
    topP?: number;
    numCtx?: number;
  },
): Promise<void> {
  const base = normalizeUrl(settings.ollamaUrl);
  const parameters: Record<string, number> = {};
  if (typeof input.temperature === 'number' && Number.isFinite(input.temperature)) {
    parameters.temperature = input.temperature;
  }
  if (typeof input.topP === 'number' && Number.isFinite(input.topP)) {
    parameters.top_p = input.topP;
  }
  if (typeof input.numCtx === 'number' && Number.isFinite(input.numCtx)) {
    parameters.num_ctx = Math.round(input.numCtx);
  }
  const payload: Record<string, unknown> = {
    model: input.model.trim(),
    from: input.from.trim(),
    stream: false,
  };
  if (input.system !== undefined && input.system.trim().length > 0) {
    payload.system = input.system.trim();
  }
  if (Object.keys(parameters).length > 0) {
    payload.parameters = parameters;
  }
  const res = await fetch(`${base}/api/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Save failed (HTTP ${res.status}): ${text || res.statusText}`);
  }
}

export async function setOllamaModelKeepAlive(
  settings: AppSettings,
  modelName: string,
  keepAlive: string | number,
): Promise<void> {
  const base = normalizeUrl(settings.ollamaUrl);
  const res = await fetch(`${base}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: modelName,
      keep_alive: keepAlive,
      options: { num_ctx: await contextFor(settings, modelName) },
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Model state change failed (HTTP ${res.status}): ${text || res.statusText}`);
  }
}

export interface ChatParams {
  settings: AppSettings;
  model: string;
  messages: ProviderMessage[];
  tools?: ProviderToolSpec[];
  enableThinking: boolean;
  signal: AbortSignal;
  /** Leave this out of Analytics, as a temporary chat promises */
  uncounted?: boolean;
  onToken: (delta: string) => void;
  onThinking: (delta: string) => void;
  onThinkingDone: (durationMs: number) => void;
}

/** Adds what a cloud answer cost to this month's total, also when it was stopped halfway. */
async function countedCloudChat(params: ChatParams): Promise<StreamTurnResult> {
  let letters = 0;
  try {
    const result = await streamCloudChat({
      ...params,
      onToken: (delta) => {
        letters += delta.length;
        params.onToken(delta);
      },
      onThinking: (delta) => {
        letters += delta.length;
        params.onThinking(delta);
      },
    });
    addSpending(params.model, {
      read: result.promptTokens ?? 0,
      cached: result.cachedTokens,
      cacheWrite: result.cacheWriteTokens,
      written: result.completionTokens ?? 0,
      fast: result.fast,
      charged: result.cost,
    });
    return result;
  } catch (error) {
    // The company still charges for what it read and wrote. About four characters make a token.
    if (letters) {
      const read = params.messages.reduce((sum, message) => sum + message.content.length, 0);
      addSpending(params.model, { read: Math.ceil(read / 4), written: Math.ceil(letters / 4) });
    }
    throw error;
  }
}

export async function streamProviderChat(params: ChatParams): Promise<StreamTurnResult> {
  const effective = effectiveWorkload(params.settings, params.model,deviceLoad());
  const quietLocal = effective.workloadProfile === 'quiet' && effective.provider === 'ollama' && !runsOnline(params.model);
  const started = Date.now();
  const monotonicStart = performance.now();
  let firstOutputMs: number | undefined;
  const original = params;
  const note = (delta: string) => { if (delta && firstOutputMs === undefined) firstOutputMs = Math.round(performance.now() - monotonicStart); };
  params = { ...params, settings: effective, enableThinking: quietLocal ? false : params.enableThinking,
    onToken: delta => { note(delta); original.onToken(delta); },
    onThinking: delta => { note(delta); original.onThinking(delta); },
  };
  // The server's saved preference, not a caller's transient settings, governs spending.
  const { store } = await import('./store.js');
  const allowPaidModels=store.getSettings().allowPaidModels===true;
  params={...params,settings:{...params.settings,allowPaidModels}};
  const remoteAlias=params.settings.provider==='ollama'&&remoteModelsByEngine.get(normalizeUrl(params.settings.ollamaUrl))?.has(params.model);
  if(params.settings.blockOutside && !cloudProviderOf(params.model) && (runsOnline(params.model)||remoteAlias)) {
    recordConnection({host:'ollama.com',purpose:'Cloud model '+params.model,method:'POST',result:'blocked'});
    throw new Error(BLOCKED_MESSAGE);
  }
  if(!allowPaidModels && !cloudProviderOf(params.model) && (remoteAlias || modelTransportLeavesComputer(params.model,params.settings) || (params.settings.provider==='local_api' && new URL(params.settings.localApiUrl).port==='20128'))) throw new Error('Free-only mode: unknown-price remote or gateway inference is disabled. Choose a local model or verified free OpenRouter model.');

  if (cloudProviderOf(params.model)) assertWithinLimit(params.model);
  // Secret filter: a model that runs online never receives keys, tokens or passwords from the chat.
  if (modelTransportLeavesComputer(params.model, params.settings)) {
    const { messages, redacted } = redactForCloud(params.messages);
    if (redacted) {
      params = { ...params, messages };
      console.warn(`Secret filter: removed ${redacted} secret${redacted === 1 ? '' : 's'} before sending to ${params.model}.`);
    }
  }
  const result = cloudProviderOf(params.model)
    ? await countedCloudChat(params)
    : params.settings.provider === 'local_api'
      ? await streamCompatibleChat(params)
      : await streamOllamaChat(params, true, Boolean(params.tools?.length));
  const use = {
    read: result.promptTokens ?? 0,
    cached: result.cachedTokens,
    cacheWrite: result.cacheWriteTokens,
    written: result.completionTokens ?? 0,
    fast: result.fast,
    charged: result.cost,
  };
  if (cloudProviderOf(params.model)) result.cost = costOf(params.model, use);
  if (!params.uncounted) recordRequest(params.model, { ...use, ms: result.totalDurationMs ?? Date.now() - started, writingMs: result.evalDurationMs, speedBasis: result.speedBasis, firstOutputMs });
  return result;
}

/** Consume complete protocol records across byte chunks, including an unterminated last line. */
async function* providerLines(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buf = '';
  let ended = false;
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) {
        ended = true;
        buf += decoder.decode();
        if (buf) yield buf;
        break;
      }
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) { signal.throwIfAborted(); yield line; }
    }
  } finally {
    // A terminal record or a protocol error must not leave the request streaming.
    if (!ended) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** Invalid arguments are not an empty argument object. Never hand them to the agent. */
function requireToolArguments(raw: unknown): Record<string, unknown> {
  let args = raw;
  if (typeof args === 'string') {
    try { args = JSON.parse(args); }
    catch { throw new Error('The model returned malformed tool arguments. No tool was run for this response.'); }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('The model returned invalid tool arguments. No tool was run for this response.');
  }
  return args as Record<string, unknown>;
}

const LENGTH_NOTICE = '\n\n> The answer reached the model’s length limit. Send “continue” to get the rest.';

async function streamOllamaChat(
  params: ChatParams,
  allowThinkFlag: boolean,
  allowTools: boolean,
): Promise<StreamTurnResult> {
  const base = normalizeUrl(params.settings.ollamaUrl);
  const payload: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    stream: true,
    options: {
      num_ctx: await contextFor(params.settings, params.model),
      temperature: params.settings.temperature,
    },
  };
  if (allowThinkFlag) {
    const levels = /gpt-oss/i.test(params.model);
    const level = params.settings.effort;
    // Most local models can only think or not. A few have levels.
    payload.think =
      params.enableThinking &&
      (levels ? (level === 'low' || level === 'medium' ? level : 'high') : level === 'medium' ? needsThought(params.messages, getHardwareProfile().computer.fast) : level !== 'low');
  }
  if (allowTools && params.tools?.length) {
    payload.tools = params.tools;
  }

  const res = await patientPost(`${base}/api/chat`, payload, { signal: params.signal });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const lower = errText.toLowerCase();
    // Graceful fallback for models that don't accept `think`
    if (res.status === 400 && allowThinkFlag && lower.includes('think')) {
      return streamOllamaChat(params, false, allowTools);
    }
    // Graceful fallback for models that don't support native `tools`
    if (res.status === 400 && allowTools && lower.includes('tool')) {
      const fallback = await streamOllamaChat(params, allowThinkFlag, false);
      return { ...fallback, toolsUnsupported: true };
    }
    if (res.status === 404 && lower.includes('not found')) throw new Error(`${params.model} ${MISSING_MODEL}`);
    throw new Error(`Ollama error (HTTP ${res.status}): ${errText || res.statusText}`);
  }

  if (!res.body) throw new Error('Ollama returned an empty response stream.');

  const splitter = new ThinkTagSplitter();
  let completed = false;
  let lengthLimited = false;
  let content = '';
  let thinking = '';
  let thinkingStartedAt: number | null = null;
  let thinkingClosed = false;
  let promptTokens: number | undefined;
  let completionTokens: number | undefined;
  let evalDurationMs: number | undefined;
  let promptDurationMs: number | undefined;
  let totalDurationMs: number | undefined;
  const toolCalls: Array<{ name: string; args: Record<string, unknown> }> = [];

  const emitThinking = (delta: string) => {
    if (!delta) return;
    if (thinkingStartedAt === null) thinkingStartedAt = Date.now();
    thinking += delta;
    params.onThinking(delta);
  };

  const emitContent = (delta: string) => {
    if (!delta) return;
    if (thinkingStartedAt !== null && !thinkingClosed) {
      thinkingClosed = true;
      params.onThinkingDone(Date.now() - thinkingStartedAt);
    }
    content += delta;
    params.onToken(delta);
  };

  for await (const line of providerLines(res.body, params.signal)) {
    if (!line.trim()) continue;
    let chunk: {
      error?: string;
      done?: boolean;
      done_reason?: string;
      message?: {
        content?: string;
        thinking?: string;
        tool_calls?: Array<{
          function?: { name?: string; arguments?: Record<string, unknown> | string };
        }>;
      };
      prompt_eval_count?: number;
      eval_count?: number;
      eval_duration?: number;
      prompt_eval_duration?: number;
      total_duration?: number;
    };
    try {
      chunk = JSON.parse(line);
    } catch {
      throw new Error('Ollama returned a malformed response record. The answer is incomplete.');
    }

    if (!chunk || typeof chunk !== 'object' || Array.isArray(chunk)) throw new Error('Ollama returned a malformed response record. The answer is incomplete.');
    if (chunk.error) throw new Error(chunk.error);

    if (chunk.message?.thinking) {
      emitThinking(chunk.message.thinking);
    }
    if (chunk.message?.content) {
      const split = splitter.push(chunk.message.content);
      if (split.thinking) emitThinking(split.thinking);
      if (split.content) emitContent(split.content);
    }
    if (chunk.message?.tool_calls?.length) {
      for (const tc of chunk.message.tool_calls) {
        const name = tc.function?.name;
        if (typeof name !== 'string' || !name.trim()) throw new Error('Ollama returned an invalid tool call.');
        toolCalls.push({ name, args: requireToolArguments(tc.function?.arguments) });
      }
    }
    if (chunk.done === true) {
      completed = true;
      lengthLimited = chunk.done_reason === 'length';
      promptTokens = chunk.prompt_eval_count;
      completionTokens = chunk.eval_count;
      evalDurationMs = chunk.eval_duration ? Math.round(chunk.eval_duration / 1e6) : undefined;
      promptDurationMs = chunk.prompt_eval_duration
        ? Math.round(chunk.prompt_eval_duration / 1e6)
        : undefined;
      totalDurationMs = chunk.total_duration ? Math.round(chunk.total_duration / 1e6) : undefined;
      break;
    }
  }
  if (!completed) throw new Error('Ollama ended before confirming completion. The answer is incomplete.');
  if (lengthLimited && toolCalls.length) throw new Error('The model reached its length limit during a tool call. No tool was run for this response.');

  const tail = splitter.flush();
  if (tail.thinking) emitThinking(tail.thinking);
  if (tail.content) emitContent(tail.content);
  if (lengthLimited) emitContent(LENGTH_NOTICE);
  let thinkingDurationMs: number | undefined;
  if (thinkingStartedAt !== null) {
    thinkingDurationMs = Date.now() - thinkingStartedAt;
    if (!thinkingClosed) params.onThinkingDone(thinkingDurationMs);
  }

  const tokensPerSecond =
    completionTokens && evalDurationMs && evalDurationMs > 0
      ? Number(((completionTokens / evalDurationMs) * 1000).toFixed(1))
      : undefined;

  return {
    content,
    thinking,
    thinkingDurationMs,
    toolCalls,
    promptTokens,
    completionTokens,
    evalDurationMs,
    promptDurationMs,
    totalDurationMs,
    tokensPerSecond,
    speedBasis: tokensPerSecond !== undefined ? 'engine' : 'unknown',
  };
}

async function streamCompatibleChat(params: ChatParams): Promise<StreamTurnResult> {
  const base = normalizeUrl(params.settings.localApiUrl);
  const start = Date.now();
  const headers: Record<string, string> = {};
  if (params.settings.localApiKey) headers.Authorization = `Bearer ${params.settings.localApiKey}`;

  const mappedMessages = params.messages.map((m) => {
    if (m.images?.length && m.role === 'user') {
      return {
        role: 'user',
        content: [
          { type: 'text', text: m.content },
          ...m.images.map((img) => ({
            type: 'image_url',
            image_url: { url: `data:image/png;base64,${img}` },
          })),
        ],
      };
    }
    return { role: m.role === 'tool' ? 'user' : m.role, content: m.content };
  });

  const body: Record<string, unknown> = {
    model: params.model,
    messages: mappedMessages,
    temperature: params.settings.temperature,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (params.tools?.length) body.tools = params.tools;

  const res = await patientPost(`${base}/v1/chat/completions`, body, { headers, signal: params.signal });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    throw new Error(`Local API error (HTTP ${res.status}): ${text || res.statusText}`);
  }

  const splitter = new ThinkTagSplitter();
  let completed = false;
  let finishReason: string | undefined;
  let content = '';
  let thinking = '';
  let thinkingStartedAt: number | null = null;
  let thinkingClosed = false;
  let firstTokenAt: number | null = null;
  let completionTokens = 0;
  let promptTokens = 0;
  const toolAcc = new Map<number, { name: string; argsText: string }>();

  const emitThinking = (d: string) => {
    if (!d) return;
    if (thinkingStartedAt === null) thinkingStartedAt = Date.now();
    thinking += d;
    params.onThinking(d);
  };
  const emitContent = (d: string) => {
    if (!d) return;
    if (firstTokenAt === null) firstTokenAt = Date.now();
    if (thinkingStartedAt !== null && !thinkingClosed) {
      thinkingClosed = true;
      params.onThinkingDone(Date.now() - thinkingStartedAt);
    }
    content += d;
    params.onToken(d);
  };

  for await (const rawLine of providerLines(res.body, params.signal)) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    if (!payload) continue; // An empty SSE heartbeat carries no response record.
    if (payload === '[DONE]') { completed = true; break; }
    let parsed: {
      error?: { message?: string };
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      choices?: Array<{
        finish_reason?: string | null;
        delta?: {
          content?: string;
          reasoning_content?: string;
          tool_calls?: Array<{
            index?: number;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };
    try {
      parsed = JSON.parse(payload);
    } catch {
      throw new Error('The compatible API returned a malformed response record. The answer is incomplete.');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('The compatible API returned a malformed response record.');
    if (parsed.error) throw new Error('The compatible API interrupted the response: ' + (parsed.error.message || 'unknown error'));
    if (parsed.usage) {
      promptTokens = parsed.usage.prompt_tokens ?? promptTokens;
      completionTokens = parsed.usage.completion_tokens ?? completionTokens;
    }
    const choice = parsed.choices?.[0];
    if (choice?.finish_reason != null) {
      if (!['stop', 'length', 'tool_calls', 'function_call', 'content_filter'].includes(choice.finish_reason)) {
        throw new Error('The compatible API returned an unsuccessful completion reason.');
      }
      finishReason = choice.finish_reason;
      completed = true;
    }
    const delta = choice?.delta;
    if (!delta) continue;
    if (delta.reasoning_content) emitThinking(delta.reasoning_content);
    if (delta.content) {
      const sp = splitter.push(delta.content);
      if (sp.thinking) emitThinking(sp.thinking);
      if (sp.content) emitContent(sp.content);
    }
    if (delta.tool_calls?.length) {
      for (const tc of delta.tool_calls) {
        const idx = tc.index ?? 0;
        if (!Number.isInteger(idx) || idx < 0) throw new Error('The compatible API returned an invalid tool call index.');
        const prev = toolAcc.get(idx) ?? { name: '', argsText: '' };
        if (tc.function?.name) prev.name += tc.function.name;
        if (tc.function?.arguments) prev.argsText += tc.function.arguments;
        toolAcc.set(idx, prev);
      }
    }
  }
  if (!completed) throw new Error('The compatible API ended before confirming completion. The answer is incomplete.');
  if (finishReason === 'content_filter') throw new Error('The compatible API filtered the response before completion.');
  if ((finishReason === 'tool_calls' || finishReason === 'function_call') && !toolAcc.size) throw new Error('The compatible API announced a tool call without a complete tool call.');
  if (finishReason === 'length' && toolAcc.size) throw new Error('The model reached its length limit during a tool call. No tool was run for this response.');

  const tail = splitter.flush();
  if (tail.thinking) emitThinking(tail.thinking);
  if (tail.content) emitContent(tail.content);
  if (finishReason === 'length') emitContent(LENGTH_NOTICE);
  let thinkingDurationMs: number | undefined;
  if (thinkingStartedAt !== null) {
    thinkingDurationMs = Date.now() - thinkingStartedAt;
    if (!thinkingClosed) params.onThinkingDone(thinkingDurationMs);
  }

  const toolCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  for (const [, entry] of toolAcc) {
    if (!entry.name.trim()) throw new Error('The compatible API returned an invalid tool call.');
    toolCalls.push({ name: entry.name, args: requireToolArguments(entry.argsText) });
  }

  const totalDurationMs = Date.now() - start;
  const evalDurationMs = firstTokenAt ? Math.max(1, Date.now() - firstTokenAt) : totalDurationMs;
  const approxCompletion = completionTokens || Math.ceil((content.length + thinking.length) / 4);
  return {
    content,
    thinking,
    thinkingDurationMs,
    toolCalls,
    promptTokens: promptTokens || undefined,
    completionTokens: approxCompletion,
    evalDurationMs,
    totalDurationMs,
    tokensPerSecond: completionTokens > 0 && firstTokenAt ? Number(((completionTokens / evalDurationMs) * 1000).toFixed(1)) : undefined,
    speedBasis: completionTokens > 0 && firstTokenAt ? 'observed' : approxCompletion > 0 && !completionTokens ? 'estimated' : 'unknown',
  };
}
