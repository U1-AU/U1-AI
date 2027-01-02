import OpenAI from 'openai';
import { CLOUD, cloudProviderOf } from '../shared/models.js';
import type { CloudProviderId } from '../shared/types.js';
import { collector, effortFor, guardedFetch, imageType, type CloudModel } from './cloud.js';
import type { ChatParams, ProviderMessage, StreamTurnResult } from './providers.js';

// Gemini and OpenRouter. Both speak the older chat format of OpenAI.

const BASES = {
  google: () => process.env.GEMINI_BASE_URL ?? 'https://generativelanguage.googleapis.com/v1beta',
  openrouter: () => process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1',
};

export class KeyRefused extends Error {}

// ---------------------------------------------------------------- models

async function readList<T>(url: string, headers: Record<string, string>): Promise<T> {
  let response: Response;
  try {
    response = await guardedFetch(url, { headers, signal: AbortSignal.timeout(8000) });
  } catch (error) {
    throw new OpenAI.APIConnectionError({ cause: error as Error });
  }
  const body = await response.text();
  // Google answers 400 to a wrong key.
  if (response.status === 401 || response.status === 403 || (!response.ok && body.includes('API_KEY_INVALID'))) throw new KeyRefused();
  if (!response.ok) throw new Error(`The list of models could not be read (${response.status}).`);
  return JSON.parse(body) as T;
}

interface GoogleModel {
  name: string;
  displayName?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  supportedGenerationMethods?: string[];
  thinking?: boolean;
}

export async function googleModels(key: string): Promise<CloudModel[]> {
  const { models = [] } = await readList<{ models?: GoogleModel[] }>(`${BASES.google()}/models?pageSize=1000`, { 'x-goog-api-key': key });
  const version = (id: string) => Number(id.match(/^gemini-(\d+(\.\d+)?)/)?.[1] ?? 0);
  // The list mixes in picture, speech and robot models, and dated copies of each model.
  const other = /image|tts|audio|live|robotics|computer|embedding|-\d{3}$|-\d\d-\d{4}$/;
  return models
    .map((model) => ({ ...model, id: model.name.replace(/^models\//, '') }))
    .filter(({ id, supportedGenerationMethods: can }) => version(id) > 0 && can?.includes('generateContent') && !other.test(id))
    .sort((a, b) => version(b.id) - version(a.id))
    .map((model) => ({
      name: `google:${model.id}`,
      label: model.displayName ?? model.id,
      cloud: 'google' as const,
      sizeBytes: 0,
      modifiedAt: '',
      contextLength: model.inputTokenLimit,
      capabilities: ['chat', 'tools', 'vision', ...(model.thinking ? ['thinking'] : [])],
      efforts: model.thinking ? ['low', 'medium', 'high'] : undefined,
    }));
}

interface RouterModel {
  id: string;
  name: string;
  created: number;
  context_length?: number;
  architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  pricing?: { prompt?: string; completion?: string; [key:string]: unknown };
  supported_parameters?: string[];
}

function routerCost(model: RouterModel): NonNullable<CloudModel['usageCost']> {
  const values = [model.pricing?.prompt, model.pricing?.completion];
  if (values.some(v => typeof v !== 'string' || !v.trim() || !Number.isFinite(Number(v)) || Number(v) < 0)) return 'unknown';
  if (values.some(v => Number(v) > 0)) return 'paid';
  if (Object.entries(model.pricing??{}).some(([key,value])=>!['prompt','completion'].includes(key) && (typeof value!=='string'||!value.trim()||!Number.isFinite(Number(value))||Number(value)!==0))) return 'unknown';
  return model.id.endsWith(':free') || model.id === 'openrouter/free' ? 'free' : 'zero-listed';
}

export async function routerModels(key: string): Promise<CloudModel[]> {
  const headers = { Authorization: `Bearer ${key}` };
  // Anyone can read the list, so the key is tried on its own page.
  await readList(`${BASES.openrouter()}/key`, headers);
  const { data } = await readList<{ data: RouterModel[] }>(`${BASES.openrouter()}/models`, headers);
  return data
    .filter((model) => model.supported_parameters?.includes('tools') && (model.architecture?.output_modalities ?? ['text']).join() === 'text')
    .sort((a, b) => Number(routerCost(b) === 'free') - Number(routerCost(a) === 'free') || b.created - a.created)
    .map((model) => {
      const reasons = model.supported_parameters?.includes('reasoning');
      return {
        name: `openrouter:${model.id}`,
        label: model.name,
        cloud: 'openrouter' as const,
        usageCost: routerCost(model),
        sizeBytes: 0,
        modifiedAt: new Date(model.created * 1000).toISOString(),
        contextLength: model.context_length,
        capabilities: ['chat', 'tools', ...(model.architecture?.input_modalities?.includes('image') ? ['vision'] : []), ...(reasons ? ['thinking'] : [])],
        efforts: reasons ? ['low', 'medium', 'high'] : undefined,
        prices: routerCost(model) === 'unknown' ? undefined : { read: Number(model.pricing?.prompt), write: Number(model.pricing?.completion) },
      };
    });
}

// ---------------------------------------------------------------- answers

type Extra = Record<string, unknown>;

/** A call as it arrives in pieces, with anything else the company put on it. */
interface PartialCall extends Extra {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

function compatibleMessages(messages: ProviderMessage[], provider: CloudProviderId): OpenAI.ChatCompletionMessageParam[] {
  return messages.flatMap((message): OpenAI.ChatCompletionMessageParam[] => {
    if (message.role === 'system') return message.content.trim() ? [{ role: 'system', content: message.content }] : [];
    if (message.role === 'assistant') {
      if (message.cloud?.provider === provider) return message.cloud.items as OpenAI.ChatCompletionMessageParam[];
      return message.content.trim() ? [{ role: 'assistant', content: message.content }] : [];
    }
    if (message.results) {
      return [
        ...message.results.map((result): OpenAI.ChatCompletionMessageParam => ({ role: 'tool', tool_call_id: result.id, content: result.text || 'Done' })),
        ...(message.images ?? []).map((data): OpenAI.ChatCompletionMessageParam => ({ role: 'user', content: [{ type: 'image_url', image_url: { url: `data:${imageType(data)};base64,${data}` } }] })),
      ];
    }
    if (!message.images?.length) return message.content.trim() ? [{ role: 'user', content: message.content }] : [];
    return [
      {
        role: 'user',
        content: [
          ...message.images.map((data) => ({ type: 'image_url' as const, image_url: { url: `data:${imageType(data)};base64,${data}` } })),
          { type: 'text', text: message.content },
        ],
      },
    ];
  });
}

/** A thought arrives in pieces with the same number, and must go back as one. */
function addThought(thoughts: Extra[], part: Extra): void {
  const last = thoughts.at(-1);
  if (!last || last.type !== part.type || last.index === undefined || last.index !== part.index) {
    thoughts.push({ ...part });
    return;
  }
  for (const [name, value] of Object.entries(part)) {
    const joins = ['text', 'summary', 'data'].includes(name) && typeof last[name] === 'string' && typeof value === 'string';
    if (joins) last[name] = `${last[name] as string}${value}`;
    else if (value !== null && value !== undefined) last[name] = value;
  }
}

function argumentsOf(call: PartialCall): Extra {
  try {
    const args: unknown = JSON.parse(call.function.arguments || '{}');
    return args && typeof args === 'object' ? (args as Extra) : {};
  } catch {
    return {};
  }
}

export async function streamCompatible(params: ChatParams, key: string, model: CloudModel, id: string): Promise<StreamTurnResult> {
  const provider = cloudProviderOf(params.model) as 'google' | 'openrouter';
  const { company } = CLOUD[provider];
  const collect = collector(params);
  const client = new OpenAI({
    apiKey: key,
    baseURL: provider === 'google' ? `${BASES.google()}/openai/` : BASES.openrouter(),
    // Without this, an account number for OpenAI in the environment would go along.
    organization: null,
    project: null,
    fetch: guardedFetch,
  });
  const effort = model.efforts?.length ? effortFor(params.settings.effort, model.efforts) : undefined;
  const body: OpenAI.ChatCompletionCreateParamsStreaming & Extra = {
    model: id,
    stream: true,
    stream_options: { include_usage: true },
    messages: compatibleMessages(params.messages, provider),
    tools: params.tools?.length
      ? params.tools.map((tool) => ({
          type: 'function',
          function: { name: tool.function.name, description: tool.function.description, parameters: tool.function.parameters },
        }))
      : undefined,
    ...(provider === 'google'
      ? { reasoning_effort: effort as OpenAI.ReasoningEffort }
      : // Only companies that promise not to keep what they are sent.
        { reasoning: effort && { effort }, provider: { data_collection: 'deny', ...((params.settings.allowPaidModels!==true || model.usageCost==='free') ? { max_price: { prompt:0, completion:0, image:0, request:0 }, allow_fallbacks:false } : {}) } }),
  };
  const calls: PartialCall[] = [];
  const thoughts: Extra[] = [];
  let usage: (OpenAI.CompletionUsage & { cost?: number }) | undefined;
  let ended: string | null = null;
  for await (const chunk of await client.chat.completions.create(body, { signal: params.signal })) {
    const failed = (chunk as { error?: { message?: string } }).error;
    if (failed) throw new Error(`${company}: ${failed.message ?? 'The answer failed.'}`);
    if (chunk.usage) usage = chunk.usage;
    const choice = chunk.choices?.[0];
    if (!choice) continue;
    ended = choice.finish_reason ?? ended;
    const delta = choice.delta as typeof choice.delta & { reasoning?: string; reasoning_details?: Extra[] };
    if (delta.reasoning) collect.think(delta.reasoning);
    for (const part of delta.reasoning_details ?? []) addThought(thoughts, part);
    if (delta.content) collect.write(delta.content);
    for (const { index, id: callId, type: _type, function: called, ...extra } of delta.tool_calls ?? []) {
      // Gemini can give several calls the same number, each complete and with its own id.
      const known = calls[index ?? 0];
      const at = known && callId && known.id !== callId ? calls.length : (index ?? 0);
      const call = (calls[at] ??= { id: callId || `call-${at}`, type: 'function', function: { name: '', arguments: '' } });
      if (called?.name) call.function.name = called.name;
      call.function.arguments += called?.arguments ?? '';
      // Gemini signs its calls, and refuses their results when the signature is missing.
      Object.assign(call, extra);
    }
  }
  if (!ended) throw new Error(`${company} ended the answer early. Try again.`);
  const cut = ended === 'length' || ended === 'content_filter';
  if (ended === 'length') collect.write('\n\n> The answer reached its longest length. Send "continue" to get the rest.');
  if (ended === 'content_filter') collect.write(`\n\n> ${company} stopped this answer. Try another model, or ask in another way.`);
  const asked = cut ? [] : calls.filter((call) => call?.function.name);
  const read = usage?.prompt_tokens ?? 0;
  const written = usage?.completion_tokens ?? 0;
  const done = collect.finish(read, written);
  return {
    ...done,
    cachedTokens: usage?.prompt_tokens_details?.cached_tokens,
    cost: usage?.cost ?? (model.prices && read * model.prices.read + written * model.prices.write),
    toolCalls: asked.map((call) => ({ id: call.id, name: call.function.name, args: argumentsOf(call) })),
    cloud: {
      provider,
      items: [
        {
          role: 'assistant',
          content: done.content || null,
          tool_calls: asked.length ? asked : undefined,
          reasoning_details: thoughts.length ? thoughts : undefined,
        },
      ],
    },
  };
}
