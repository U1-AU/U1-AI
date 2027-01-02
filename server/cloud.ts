import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import type { CloudProvider, CloudProviderId, Effort, InstalledModel } from '../shared/types.js';
import { CLOUD, CLOUD_IDS, cloudProviderOf } from '../shared/models.js';
import type { ChatParams, ProviderMessage, StreamTurnResult } from './providers.js';
import { SecretFile } from './secrets.js';
import { DATA_DIR, store } from './store.js';
import { googleModels, KeyRefused, routerModels, streamCompatible } from './moreCloud.js';

const KEYS_FILE = path.join(DATA_DIR, 'keys.json');
const LIST_FRESH_MS = 10 * 60 * 1000;
const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];


/** A cloud model, with what its next request needs to know. */
export interface CloudModel extends InstalledModel {
  maxOutput?: number;
  thinking?: 'adaptive' | 'budget';
  /** US dollars per token, for when an answer does not say what it cost */
  prices?: { read: number; write: number };
}

// ---------------------------------------------------------------- keys

/** Keys stay in their own file, which only this user can read and commands never can. */
const keys = new SecretFile<Partial<Record<CloudProviderId, string>>>(KEYS_FILE);
const loadKeys = () => keys.read();
const saveKeys = (next: Partial<Record<CloudProviderId, string>>) => keys.write(next);

export function listProviders(): CloudProvider[] {
  return CLOUD_IDS.map((id) => ({
    id,
    name: CLOUD[id].name,
    company: CLOUD[id].company,
    keyEnding: loadKeys()[id]?.slice(-4),
    error: lists.get(id)?.error,
  }));
}

/** Tries the key first, so that a wrong one is never saved. */
export async function connectProvider(id: CloudProviderId, key: string, maySave: () => boolean = () => true): Promise<void> {
  const models = await fetchModels(id, key);
  if (!maySave()) throw new Error("Connection cancelled.");
  const previous=loadKeys()[id];
  saveKeys({ ...loadKeys(), [id]: key });
  if(id==='openrouter'&&previous!==key)store.updateSettings({openRouterEnabled:false,openRouterAllowedModels:[]});
  lists.set(id, { at: Date.now(), models });
}

export function disconnectProvider(id: CloudProviderId): void {
  const next = { ...loadKeys() };
  delete next[id];
  saveKeys(next);
  lists.delete(id);
  if(id==='openrouter')store.updateSettings({openRouterEnabled:false,openRouterAllowedModels:[]});
}

// ---------------------------------------------------------------- models

const lists = new Map<CloudProviderId, { at: number; models: CloudModel[]; error?: string }>();

// Looked up on each call, so that requests pass through the connection guard.
export const guardedFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

const anthropic = (apiKey: string) => new Anthropic({ apiKey, authToken: null, fetch: guardedFetch });
const openai = (apiKey: string) => new OpenAI({ apiKey, fetch: guardedFetch });

async function fetchModels(id: CloudProviderId, key: string): Promise<CloudModel[]> {
  const options = { timeout: 8000, maxRetries: 1 };
  try {
    if (id === 'google') return await googleModels(key);
    if (id === 'openrouter') return await routerModels(key);
    if (id === 'anthropic') {
      const models: CloudModel[] = [];
      for await (const model of anthropic(key).models.list({ limit: 100 }, options)) {
        if (model.lifecycle === 'retired') continue;
        const can = model.capabilities;
        const types = can?.thinking.types;
        models.push({
          name: `anthropic:${model.id}`,
          label: model.display_name,
          cloud: id,
          sizeBytes: 0,
          modifiedAt: model.created_at,
          contextLength: model.max_input_tokens ?? undefined,
          capabilities: ['chat', 'tools', ...(can?.image_input.supported ? ['vision'] : []), ...(can?.thinking.supported ? ['thinking'] : [])],
          efforts: can?.effort.supported ? EFFORTS.filter((level) => can.effort[level]?.supported) : undefined,
          // Not in the model list. From the fast mode page, December 2026.
          fast: /^claude-(opus-5-[56]|fable-5-2|mythos-5-2)$/.test(model.id),
          maxOutput: model.max_tokens ?? undefined,
          thinking: types?.adaptive.supported ? 'adaptive' : types?.enabled.supported ? 'budget' : undefined,
        });
      }
      return models.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    }
    const models: CloudModel[] = [];
    const today = new Date().toISOString().slice(0, 10);
    for await (const model of openai(key).models.list(options)) {
      // The list mixes in speech, image and search models, and dated copies of each model.
      if (!/^(gpt-|o\d|chatgpt-)/.test(model.id) || /^gpt-3|audio|realtime|transcribe|tts|image|instruct|search|-\d{4}(-\d\d-\d\d)?(-preview)?$/.test(model.id)) continue;
      if (model.shutdown_date && model.shutdown_date.slice(0, 10) <= today) continue;
      const reasons = /^(gpt-([5-9]|\d\d)|o\d)/.test(model.id) && !model.id.includes('chat');
      models.push({
        name: `openai:${model.id}`,
        label: model.id.replace(/^gpt/, 'GPT'),
        cloud: id,
        sizeBytes: 0,
        modifiedAt: new Date(model.created * 1000).toISOString(),
        // The list has no sizes. These two are from their model pages, December 2026.
        contextLength: /^gpt-6\.(3-astra|2-sol)$/.test(model.id) ? 1_050_000 : undefined,
        capabilities: ['chat', 'tools', 'vision', ...(reasons ? ['thinking'] : [])],
        efforts: reasons ? EFFORTS : undefined,
        fast: /^gpt-6\.(3-astra|2-sol)$/.test(model.id),
      });
    }
    return models.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  } catch (error) {
    throw plainError(id, error);
  }
}

async function modelsOf(id: CloudProviderId): Promise<CloudModel[]> {
  const key = loadKeys()[id];
  if (!key || store.getSettings().blockOutside) return [];
  if (id==='openrouter' && !store.getSettings().openRouterEnabled) return [];
  const saved = lists.get(id);
  const refresh = async () => {
    try {
      const models = await fetchModels(id, key);
      if (loadKeys()[id] === key) lists.set(id, { at: Date.now(), models });
    } catch (error) {
      lists.set(id, { at: Date.now(), models: lists.get(id)?.models ?? [], error: (error as Error).message });
    }
  };
  if (!saved || (!saved.models.length && Date.now() - saved.at > 30_000)) await refresh();
  else if (Date.now() - saved.at > LIST_FRESH_MS) void refresh();
  return lists.get(id)?.models ?? [];
}

function routerAllowed(model: InstalledModel, settings=store.getSettings()):boolean {
  const id=model.name.slice('openrouter:'.length);
  const freeVariant=id.endsWith(':free')||id==='openrouter/free';
  const free=model.usageCost==='free'&&freeVariant;
  return Boolean(settings.openRouterEnabled && settings.openRouterAllowedModels?.includes(model.name) &&
    (free || (!freeVariant && settings.allowPaidModels===true && model.usageCost==='paid')));
}
function publicModels(models:CloudModel[]):InstalledModel[] {
  return models.map(({maxOutput,thinking,prices,...model})=>model);
}
/** Separate read-only inventory for the model settings, including disabled models.
 * Refresh only on the user's explicit action, even while inference is paused. */
export async function openRouterCatalog(refresh=false):Promise<InstalledModel[]> {
  const key=loadKeys().openrouter;
  if(!key||store.getSettings().blockOutside)return [];
  if(refresh){
    const models=await fetchModels('openrouter',key);
    if(loadKeys().openrouter!==key||store.getSettings().blockOutside)throw new Error('OpenRouter connection changed.');
    lists.set('openrouter',{at:Date.now(),models});
  }
  return publicModels(lists.get('openrouter')?.models??[]);
}
/** Only individually allowed OpenRouter models appear in the picker and router. */
export async function listCloudModels(): Promise<InstalledModel[]> {
  const models=(await Promise.all(CLOUD_IDS.map(modelsOf))).flat();
  const settings=store.getSettings();
  if(settings.blockOutside)return [];
  return publicModels(models.filter(model=>model.cloud==='openrouter'?routerAllowed(model,settings):settings.allowPaidModels===true));
}

// ---------------------------------------------------------------- answers

/** For requests that are not a chat, such as pictures. Undefined without a key. */
export const googleImageKey = (): string | undefined => loadKeys().google;
export function openaiClient(): OpenAI | undefined {
  const key = loadKeys().openai;
  return key ? openai(key) : undefined;
}

export function plainError(id: CloudProviderId, error: unknown): Error {
  const { name, company } = CLOUD[id];
  if (error instanceof Anthropic.APIUserAbortError || error instanceof OpenAI.APIUserAbortError) return new Error('Stopped');
  if (error instanceof KeyRefused || error instanceof Anthropic.AuthenticationError || error instanceof OpenAI.AuthenticationError) {
    return new Error(`${company} did not accept the key. Check it under Models, Cloud.`);
  }
  if (error instanceof Anthropic.RateLimitError || error instanceof OpenAI.RateLimitError) {
    return new Error(`${company} says your account reached a limit. Wait a little, or check your plan with ${company}. (${error.message})`);
  }
  if (error instanceof Anthropic.APIConnectionError || error instanceof OpenAI.APIConnectionError) {
    const cause = (error.cause as Error | undefined)?.message;
    return new Error(cause?.startsWith('Outside connections') ? cause : `${name} could not be reached. Check your internet connection.`);
  }
  if (error instanceof Anthropic.APIError || error instanceof OpenAI.APIError) return new Error(`${company}: ${error.message}`);
  return error instanceof Error ? error : new Error(String(error));
}

export function imageType(base64: string): 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' {
  if (base64.startsWith('/9j/')) return 'image/jpeg';
  if (base64.startsWith('R0lGOD')) return 'image/gif';
  if (base64.startsWith('UklGR')) return 'image/webp';
  return 'image/png';
}

/** Uses the chosen effort, or the highest one below it that the model has. */
export function effortFor(wanted: Effort, available: Effort[]): Effort {
  const limit = EFFORTS.indexOf(wanted);
  return [...available].reverse().find((level) => EFFORTS.indexOf(level) <= limit) ?? available[0];
}

/** Collects what is streamed, and measures how long thinking and writing took. */
export function collector(params: ChatParams) {
  const started = Date.now();
  let thinkingAt: number | undefined;
  let thinkingMs: number | undefined;
  let writingAt: number | undefined;
  const out = { content: '', thinking: '' };
  const endThinking = () => {
    if (thinkingAt === undefined || thinkingMs !== undefined) return;
    thinkingMs = Date.now() - thinkingAt;
    params.onThinkingDone(thinkingMs);
  };
  return {
    out,
    startThinking: () => {
      thinkingAt ??= Date.now();
    },
    think(delta: string) {
      thinkingAt ??= Date.now();
      out.thinking += delta;
      params.onThinking(delta);
    },
    write(delta: string) {
      endThinking();
      writingAt ??= Date.now();
      out.content += delta;
      params.onToken(delta);
    },
    finish(promptTokens: number, completionTokens: number) {
      endThinking();
      const evalDurationMs = Math.max(1, Date.now() - (thinkingAt ?? writingAt ?? started));
      return {
        ...out,
        thinkingDurationMs: thinkingMs,
        promptTokens,
        completionTokens,
        evalDurationMs,
        totalDurationMs: Date.now() - started,
        tokensPerSecond: completionTokens > 0 && (thinkingAt !== undefined || writingAt !== undefined) ? Number(((completionTokens / evalDurationMs) * 1000).toFixed(1)) : undefined,
        speedBasis: completionTokens > 0 && (thinkingAt !== undefined || writingAt !== undefined) ? 'observed' as const : 'unknown' as const,
      };
    },
  };
}

function claudeMessages(messages: ProviderMessage[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  for (const message of messages) {
    if (message.role === 'system') continue;
    if (message.role === 'assistant') {
      const own = message.cloud?.provider === 'anthropic' ? (message.cloud.items as Anthropic.ContentBlockParam[]) : undefined;
      if (own?.length) out.push({ role: 'assistant', content: own });
      else if (message.content.trim()) out.push({ role: 'assistant', content: message.content });
      continue;
    }
    if (message.results) {
      out.push({
        role: 'user',
        content: [
          ...message.results.map((result): Anthropic.ToolResultBlockParam => ({ type: 'tool_result', tool_use_id: result.id, content: result.text || 'Done', is_error: result.failed })),
          ...(message.images ?? []).map((data): Anthropic.ImageBlockParam => ({ type: 'image', source: { type: 'base64', media_type: imageType(data), data } })),
        ],
      });
      continue;
    }
    const images = (message.images ?? []).map(
      (data): Anthropic.ImageBlockParam => ({ type: 'image', source: { type: 'base64', media_type: imageType(data), data } }),
    );
    if (images.length || message.content.trim()) {
      out.push({ role: 'user', content: [...images, ...(message.content.trim() ? [{ type: 'text' as const, text: message.content }] : [])] });
    }
  }
  return out;
}

async function streamClaude(params: ChatParams, key: string, model: CloudModel, id: string): Promise<StreamTurnResult> {
  const collect = collector(params);
  const maxTokens = Math.min(model.maxOutput ?? 32_000, 64_000);
  const stream = anthropic(key).messages.stream(
    {
      model: id,
      max_tokens: maxTokens,
      cache_control: { type: 'ephemeral' },
      system: params.messages.filter((message) => message.role === 'system').map((message) => message.content).join('\n\n') || undefined,
      messages: claudeMessages(params.messages),
      tools: params.tools?.map((tool) => ({
        name: tool.function.name,
        description: tool.function.description,
        input_schema: tool.function.parameters as Anthropic.Tool.InputSchema,
      })),
      thinking:
        model.thinking === 'adaptive'
          ? { type: 'adaptive', display: 'summarized' }
          : model.thinking === 'budget' && params.settings.effort !== 'low'
            ? { type: 'enabled', budget_tokens: Math.min(10_000, maxTokens - 1) }
            : undefined,
      output_config: model.efforts?.length ? { effort: effortFor(params.settings.effort, model.efforts) } : undefined,
      speed: params.settings.fastMode && model.fast ? 'fast' : undefined,
    },
    { signal: params.signal },
  );
  for await (const event of stream) {
    if (event.type === 'content_block_start' && event.content_block.type === 'thinking') collect.startThinking();
    if (event.type !== 'content_block_delta') continue;
    if (event.delta.type === 'text_delta') collect.write(event.delta.text);
    if (event.delta.type === 'thinking_delta' && event.delta.thinking) collect.think(event.delta.thinking);
  }
  const message = await stream.finalMessage();
  if (message.stop_reason === 'refusal') collect.write('\n\n> Claude declined to answer this. Try another model, or ask in another way.');
  if (message.stop_reason === 'max_tokens') collect.write('\n\n> The answer reached its longest length. Send "continue" to get the rest.');
  // A call that was cut short can still look complete, so it only counts when Claude ended its turn with it.
  const calls = message.stop_reason === 'tool_use' ? message.content.filter((block) => block.type === 'tool_use') : [];
  const usage = message.usage;
  return {
    ...collect.finish(
      usage.input_tokens + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
      usage.output_tokens,
    ),
    cachedTokens: usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
    fast: usage.speed === 'fast',
    toolCalls: calls.map((call) => ({ id: call.id, name: call.name, args: (call.input ?? {}) as Record<string, unknown> })),
    cloud: { provider: 'anthropic', items: message.content },
  };
}

function openaiInput(messages: ProviderMessage[]): OpenAI.Responses.ResponseInput {
  return messages.flatMap((message): OpenAI.Responses.ResponseInput => {
    if (message.role === 'system') return [];
    if (message.role === 'assistant') {
      if (message.cloud?.provider === 'openai') return message.cloud.items as OpenAI.Responses.ResponseInput;
      return message.content.trim() ? [{ role: 'assistant', content: message.content }] : [];
    }
    if (message.results) {
      return [
        ...message.results.map((result): OpenAI.Responses.ResponseInputItem => ({ type: 'function_call_output', call_id: result.id, output: result.text || 'Done' })),
        ...(message.images ?? []).map((data): OpenAI.Responses.ResponseInputItem => ({ role: 'user', content: [{ type: 'input_image', detail: 'auto', image_url: `data:${imageType(data)};base64,${data}` }] })),
      ];
    }
    return [
      {
        role: 'user',
        content: [
          ...(message.images ?? []).map((data) => ({
            type: 'input_image' as const,
            detail: 'auto' as const,
            image_url: `data:${imageType(data)};base64,${data}`,
          })),
          { type: 'input_text', text: message.content },
        ],
      },
    ];
  });
}

async function streamOpenai(params: ChatParams, key: string, model: CloudModel, id: string): Promise<StreamTurnResult> {
  const collect = collector(params);
  let reasoning: OpenAI.Reasoning | undefined = model.efforts?.length
    ? { effort: effortFor(params.settings.effort, model.efforts), summary: 'auto' }
    : undefined;
  const open = () =>
    openai(key).responses.create(
      {
        model: id,
        stream: true,
        store: false,
        include: reasoning ? ['reasoning.encrypted_content'] : undefined,
        instructions: params.messages.filter((message) => message.role === 'system').map((message) => message.content).join('\n\n') || undefined,
        input: openaiInput(params.messages),
        tools: params.tools?.map((tool) => ({
          type: 'function',
          name: tool.function.name,
          description: tool.function.description,
          parameters: tool.function.parameters,
          strict: false,
        })),
        reasoning,
        service_tier: params.settings.fastMode && model.fast ? 'fast' : undefined,
      },
      { signal: params.signal },
    );
  // The model list does not say what each model accepts, so a refused setting is dropped and tried again.
  let stream: Awaited<ReturnType<typeof open>> | undefined;
  while (!stream) {
    try {
      stream = await open();
    } catch (error) {
      if (!(error instanceof OpenAI.BadRequestError) || !reasoning) throw error;
      const about = `${error.param ?? ''} ${error.message}`;
      if (/summary/i.test(about) && reasoning.summary) reasoning = { effort: reasoning.effort };
      else if (/effort/i.test(about) && (reasoning.effort === 'max' || reasoning.effort === 'xhigh')) reasoning = { ...reasoning, effort: 'high' };
      else if (/reasoning|effort/i.test(about)) reasoning = undefined;
      else throw error;
    }
  }
  let response: OpenAI.Responses.Response | undefined;
  for await (const event of stream) {
    if (event.type === 'response.output_text.delta' || event.type === 'response.refusal.delta') collect.write(event.delta);
    if (event.type === 'response.output_item.added' && event.item.type === 'reasoning') collect.startThinking();
    if (event.type === 'response.reasoning_summary_text.delta') collect.think(event.delta);
    if (event.type === 'response.reasoning_summary_part.added' && event.summary_index > 0) collect.think('\n\n');
    if (event.type === 'response.completed' || event.type === 'response.incomplete') response = event.response;
    if (event.type === 'response.failed') throw new Error(`OpenAI: ${event.response.error?.message ?? 'The answer failed.'}`);
    if (event.type === 'error') throw new Error(`OpenAI: ${event.message}`);
  }
  if (!response) throw new Error('OpenAI ended the answer early. Try again.');
  if (response.status === 'incomplete') {
    collect.write(
      response.incomplete_details?.reason === 'content_filter'
        ? '\n\n> OpenAI stopped this answer. Try another model, or ask in another way.'
        : '\n\n> The answer reached its longest length. Send "continue" to get the rest.',
    );
  }
  const calls = response.status === 'completed' ? response.output.filter((item) => item.type === 'function_call') : [];
  return {
    ...collect.finish(response.usage?.input_tokens ?? 0, response.usage?.output_tokens ?? 0),
    cachedTokens: response.usage?.input_tokens_details?.cached_tokens,
    cacheWriteTokens: response.usage?.input_tokens_details?.cache_write_tokens,
    fast: response.service_tier === 'fast' || response.service_tier === 'priority',
    toolCalls: calls.map((call) => {
      let args: unknown;
      try {
        args = JSON.parse(call.arguments || '{}');
      } catch {
        args = {};
      }
      return { id: call.call_id, name: call.name, args: (args && typeof args === 'object' ? args : {}) as Record<string, unknown> };
    }),
    cloud: { provider: 'openai', items: response.output },
  };
}

export async function streamCloudChat(params: ChatParams): Promise<StreamTurnResult> {
  const provider = cloudProviderOf(params.model)!;
  const id = params.model.slice(provider.length + 1);
  const key = loadKeys()[provider];
  if (!key) throw new Error(`Add your ${CLOUD[provider].company} key under Models, Cloud to use this model.`);
  const initial=store.getSettings();
  if(provider==='openrouter'&&!initial.openRouterEnabled)throw new Error('OpenRouter inference is disabled. Enable it in Models, OpenRouter.');
  const freeOnly=initial.allowPaidModels!==true;
  if(freeOnly && provider!=='openrouter') throw new Error('Free-only mode: paid cloud providers are disabled.');
  const model = (await modelsOf(provider)).find((item) => item.name === params.model) ?? { name: params.model, sizeBytes: 0, modifiedAt: '' };
  const current=store.getSettings();
  if(current.blockOutside||loadKeys()[provider]!==key)throw new Error('Provider connection is unavailable or changed.');
  if(current.allowPaidModels!==true && (provider!=='openrouter'||model.usageCost!=='free'||!(id.endsWith(':free')||id==='openrouter/free')))throw new Error('Free-only mode: choose a verified free OpenRouter model. Paid and unknown prices are blocked.');
  if(provider==='openrouter'&&!routerAllowed(model,current))throw new Error('OpenRouter model is not enabled or its price is unavailable. Review it in Models, OpenRouter.');
  try {
    return await { anthropic: streamClaude, openai: streamOpenai, google: streamCompatible, openrouter: streamCompatible }[provider](params, key, model, id);
  } catch (error) {
    throw plainError(provider, error);
  }
}
