import { suits, type Computer } from '../shared/recommended.js';
import type { CatalogModel } from '../shared/types.js';

const K = 1024;
const SEES = ['vision', 'tools', 'thinking'];

/**
 * Models from ollama.com that can use tools, best first. Sizes are Ollama's default downloads.
 * Sizes, abilities and context were read on 22 December 2026.
 */
export const CATALOG: CatalogModel[] = [
  { id: 'qwen4:35b-a3b', sizeGb: 37, mixture: true, capabilities: SEES, maxContext: 1024 * K },
  { id: 'qwen3.8:27b', sizeGb: 18, capabilities: SEES, maxContext: 256 * K },
  { id: 'qwen3.6:35b', sizeGb: 23, mixture: true, capabilities: SEES, maxContext: 256 * K },
  { id: 'gemma4:26b', sizeGb: 18, mixture: true, capabilities: SEES, maxContext: 256 * K },
  { id: 'qwen3-coder:30b', sizeGb: 19, mixture: true, capabilities: ['tools'], maxContext: 256 * K },
  { id: 'qwen3.5:9b', sizeGb: 6.6, capabilities: SEES, maxContext: 256 * K },
  { id: 'gpt-oss:20b', sizeGb: 14, mixture: true, capabilities: ['tools', 'thinking'], maxContext: 128 * K },
  { id: 'gemma4:e4b', sizeGb: 9.5, capabilities: [...SEES, 'audio'], maxContext: 128 * K },
  { id: 'qwen3.5:4b', sizeGb: 3.3, capabilities: SEES, maxContext: 256 * K },
  { id: 'qwen3.5:2b', sizeGb: 2.7, capabilities: SEES, maxContext: 256 * K },
];

/** The best model for a computer, and one that answers sooner if there is one. */
export function pickModels(computer: Computer): { best: CatalogModel; quicker?: CatalogModel } {
  const usable = CATALOG.filter((model) => suits(model, computer));
  const best = usable[0] ?? CATALOG[CATALOG.length - 1];
  // Without graphics, a mixture is as quick as a model of about 4 GB.
  const limit = !computer.fast && best.mixture ? 4 : best.sizeGb / 2;
  return { best, quicker: usable.find((model) => model.sizeGb < limit) };
}
