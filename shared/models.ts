import type { CloudProviderId, Effort } from './types.js';

/** The companies whose models can be used with an own key. */
export const CLOUD: Record<CloudProviderId, { name: string; company: string; color: string }> = {
  anthropic: { name: 'Claude', company: 'Anthropic', color: '#e08a63' },
  openai: { name: 'ChatGPT', company: 'OpenAI', color: '#35b795' },
  google: { name: 'Gemini', company: 'Google', color: '#6b9cff' },
  openrouter: { name: 'OpenRouter', company: 'OpenRouter', color: '#c9cdd6' },
};
export const CLOUD_IDS = Object.keys(CLOUD) as CloudProviderId[];
const CLOUD_NAME = new RegExp(`^(${CLOUD_IDS.join('|')}):(?=.)`);

/** The model's own name, without the company that U1 puts in front. */
export const bareModel = (model: string) => model.replace(CLOUD_NAME, '');

/** A display-only label; keep the original name for routing and exact model lookup. */
export function displayModelName(model: { name: string; label?: string }): string {
  return model.label?.trim() || bareModel(model.name).replace(/^hf\.co\/[^/]+\//i, '') || model.name;
}

/** Cloud models are saved as "anthropic:claude-…" or "openai:gpt-…". Everything else runs on this computer. */
export function cloudProviderOf(model: string): CloudProviderId | undefined {
  return model.match(CLOUD_NAME)?.[1] as CloudProviderId | undefined;
}

/** The end of the message for a model that was removed or never downloaded. The page puts a button next to it. */
export const MISSING_MODEL = 'is not on this computer. Get it under Models, or pick another model.';

/** The levels a model on this computer can tell apart. */
export function localEfforts(model: string, capabilities: string[] = []): Effort[] | undefined {
  if (/gpt-oss/i.test(model)) return ['low', 'medium', 'high'];
  return capabilities.includes('thinking') ? ['low', 'medium', 'high'] : undefined;
}

/** Ollama lists its own online models next to the ones on this computer. Their names end in "cloud". */
export const runsOnline = (model: string) => Boolean(cloudProviderOf(model)) || /[:-]cloud$/i.test(model);

/** Whether a model fits, with room for the conversation and for other apps. */
export const fitsMemory = (modelBytes: number, memoryBytes: number) => modelBytes * 1.2 < memoryBytes * 0.8;
