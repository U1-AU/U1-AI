import os from 'node:os';
import { STARTER_CONTEXT, STARTER_MODEL } from '../shared/starterModel.js';
import { cloudProviderOf } from '../shared/models.js';
import type { AppSettings, ContextLimit } from '../shared/types.js';

/** Ollama advises at least 64,000 tokens for agents. */
const SIZES = [65536, 32768, 16384, 8192] as const satisfies readonly ContextLimit[];

interface ModelShape {
  maxTokens: number;
  /** Memory that each token of context needs */
  bytesPerToken: number;
  weightBytes: number;
}

const shapes = new Map<string, ModelShape>();

/** Reads the numbers that decide how much context a model can hold in memory. */
export function readShape(info: Record<string, unknown>, weightBytes: number): ModelShape {
  const find = (ending: string) => {
    const value = Object.entries(info).find(([key]) => key.endsWith(ending))?.[1];
    // Some models give one number for each layer.
    const number = Array.isArray(value) ? Math.max(...value.map(Number)) : Number(value);
    return Number.isFinite(number) && number > 0 ? number : 0;
  };
  const heads = find('.attention.head_count') || 32;
  const keyValueHeads = find('.attention.head_count_kv') || heads;
  const headSize = find('.attention.key_length') || (find('.embedding_length') || 4096) / heads;
  return {
    maxTokens: find('.context_length') || 8192,
    // A key and a value for every layer, at two bytes a number.
    bytesPerToken: 2 * 2 * (find('.block_count') || 32) * keyValueHeads * headSize,
    weightBytes,
  };
}

/** The largest context that the model supports and that leaves room for other apps. */
export function fitContext(shape: ModelShape, totalMemory: number): number {
  const spare = totalMemory * 0.75 - shape.weightBytes;
  const size = SIZES.find((tokens) => tokens <= shape.maxTokens && tokens * shape.bytesPerToken <= spare);
  return size ?? Math.min(8192, shape.maxTokens);
}

/** The context to use for a model: the one the person chose, or the best fit for this computer. */
export async function contextFor(settings: AppSettings, model: string): Promise<number> {
  if (settings.contextLimit) return settings.contextLimit;
  if (settings.provider === 'ollama' && model === STARTER_MODEL.id) return STARTER_CONTEXT;
  if (cloudProviderOf(model) || settings.provider !== 'ollama') return 32768;
  let shape = shapes.get(model);
  if (!shape) {
    try {
      const base = settings.ollamaUrl.replace(/\/+$/, '');
      const signal = AbortSignal.timeout(5000);
      const [show, tags] = await Promise.all([
        fetch(`${base}/api/show`, { method: 'POST', body: JSON.stringify({ model }), headers: { 'Content-Type': 'application/json' }, signal }),
        fetch(`${base}/api/tags`, { signal }),
      ]);
      const { model_info: info } = (await show.json()) as { model_info?: Record<string, unknown> };
      const { models } = (await tags.json()) as { models?: Array<{ name: string; size?: number }> };
      if (!info) return 8192;
      shape = readShape(info, models?.find((item) => item.name === model || item.name === `${model}:latest`)?.size ?? 0);
      shapes.set(model, shape);
    } catch {
      return 8192;
    }
  }
  return fitContext(shape, os.totalmem());
}

const RESULTS = 'Tool results:';

/**
 * Cuts the oldest tool results when a long task no longer fits. Otherwise Ollama drops the start of
 * the conversation without saying so, and the model forgets its task.
 */
export function shortenOldResults(messages: Array<{ role: string; content: string }>, limit: number): void {
  // About three characters to a token for code, with room left for the answer.
  let excess = messages.reduce((sum, message) => sum + message.content.length, 0) - limit * 3 * 0.8;
  for (const message of messages.slice(0, -2)) {
    if (excess <= 0) return;
    if (message.role !== 'user' || !message.content.startsWith(RESULTS) || message.content.length < 600) continue;
    const short = `${message.content.slice(0, 400)}\n[Cut to save space. Run the tool again if you need the rest.]`;
    excess -= message.content.length - short.length;
    message.content = short;
  }
}
