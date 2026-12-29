import os from 'node:os';
import type { HuggingFaceModel } from '../shared/types.js';
import { searchHub } from './huggingface.js';

export type ModelSource = 'ollama' | 'huggingface' | 'x' | 'open';
export type ModelRole = 'chatbot' | 'coding' | 'reasoning' | 'vision';
export type TrendingWindow = '1d' | '7d' | '30d';
export type DiscoverySort = 'trending' | 'downloads' | 'likes' | 'score' | 'newest';

export interface UnifiedModelScores {
  overall: number;
  coding: number;
  reasoning: number;
  speed: number;
  vision: number;
}

export interface UnifiedModelTrending {
  d1: number;
  d7: number;
  d30: number;
}

export interface UnifiedModelEntry {
  id: string;
  name: string;
  provider: string;
  source: ModelSource;
  pullRef: string;
  paramsB: number;
  contextK: number;
  modalities: string[];
  quantizations: string[];
  ramGbEstimate: number;
  scores: UnifiedModelScores;
  trending: UnifiedModelTrending;
  downloads: number;
  likes: number;
  license: string;
  live: boolean;
  summary: string;
  tags: string[];
  releasedAt: string;
}

export interface DiscoverModelsOptions {
  query?: string;
  source?: 'all' | ModelSource;
  role?: 'all' | ModelRole;
  window?: TrendingWindow;
  sort?: DiscoverySort;
  limit?: number;
  liveSearch?: boolean;
  blockOutside?: boolean;
  /** Optional override for live Hugging Face search (primarily for testing). */
  searchHubFn?: typeof searchHub;
}

export interface DiscoverModelsResult {
  window: TrendingWindow;
  source: 'all' | ModelSource;
  liveHuggingFace: boolean;
  total: number;
  items: UnifiedModelEntry[];
}

export interface ModelSimilarityResult {
  similarityPct: number;
  matchedStrengths: string[];
  tradeoffs: string[];
}

export interface ComparedModelSpec {
  model: UnifiedModelEntry;
  fitsRam: boolean;
  ramNote: string;
}

export interface PairwiseSimilarityEntry {
  a: string;
  b: string;
  similarityPct: number;
  matchedStrengths: string[];
  tradeoffs: string[];
}

export interface SimilarModelRecommendation {
  model: UnifiedModelEntry;
  similarityPct: number;
  matchedStrengths: string[];
  tradeoffs: string[];
}

export interface CompareModelsResult {
  ramGb: number;
  models: ComparedModelSpec[];
  missingIds: string[];
  similarityMatrix: Record<string, Record<string, number>>;
  pairwise: PairwiseSimilarityEntry[];
  winners: {
    bestOverall: string;
    bestCoding: string;
    bestReasoning: string;
    fastest: string;
    longestContext: string;
    lightestRam: string;
  };
  similarRecommendations: SimilarModelRecommendation[];
}

const LIVE_HF_TIMEOUT_MS = 3500;

/**
 * Curated multi-source baseline catalog covering Ollama, Hugging Face GGUF,
 * X / xAI & community trending models, and open/frontier leaders.
 *
 * Trending scores are intentionally differentiated across 1d (daily breakout),
 * 7d (weekly momentum), and 30d (monthly sustained adoption) windows.
 */
export const BASELINE_MODEL_CATALOG: readonly UnifiedModelEntry[] = [
  // ── Ollama local models ────────────────────────────────────────────────────
  {
    id: 'qwen2.5-coder:14b',
    name: 'Qwen 2.5 Coder 14B',
    provider: 'Alibaba / Qwen',
    source: 'ollama',
    pullRef: 'qwen2.5-coder:14b',
    paramsB: 14.7,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['Q4_K_M', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate: 10.2,
    scores: { overall: 86, coding: 93, reasoning: 81, speed: 78, vision: 0 },
    trending: { d1: 81, d7: 93, d30: 91 },
    downloads: 4_850_000,
    likes: 14_200,
    license: 'Apache-2.0',
    live: false,
    summary: 'Flagship mid-sized local coding model with strong multi-language fill-in-the-middle and repository-scale edits.',
    tags: ['coding', 'local', 'gguf', 'tools', 'fim'],
    releasedAt: '2024-11-12',
  },
  {
    id: 'qwen2.5:7b',
    name: 'Qwen 2.5 7B',
    provider: 'Alibaba / Qwen',
    source: 'ollama',
    pullRef: 'qwen2.5:7b',
    paramsB: 7.6,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['Q4_K_M', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate: 5.5,
    scores: { overall: 79, coding: 82, reasoning: 76, speed: 91, vision: 0 },
    trending: { d1: 72, d7: 84, d30: 96 },
    downloads: 9_620_000,
    likes: 19_800,
    license: 'Apache-2.0',
    live: false,
    summary: 'Fast everyday 7B general assistant with 128K context, structured JSON output, and reliable tool calling.',
    tags: ['general', 'fast', 'local', 'tools', 'multilingual'],
    releasedAt: '2024-09-19',
  },
  {
    id: 'llama3.3:70b',
    name: 'Llama 3.3 70B',
    provider: 'Meta',
    source: 'ollama',
    pullRef: 'llama3.3:70b',
    paramsB: 70.6,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['Q4_K_M', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate: 43.0,
    scores: { overall: 90, coding: 88, reasoning: 89, speed: 46, vision: 0 },
    trending: { d1: 76, d7: 88, d30: 99 },
    downloads: 11_400_000,
    likes: 28_900,
    license: 'Llama-3.3-Community',
    live: false,
    summary: 'Workstation-class 70B dense model matching 405B-tier instruction following at a fraction of the memory footprint.',
    tags: ['general', 'flagship', 'local', 'workstation', 'tools'],
    releasedAt: '2024-12-06',
  },
  {
    id: 'llama3.2:3b',
    name: 'Llama 3.2 3B',
    provider: 'Meta',
    source: 'ollama',
    pullRef: 'llama3.2:3b',
    paramsB: 3.2,
    contextK: 128,
    modalities: ['text'],
    quantizations: ['Q4_K_M', 'Q6_K', 'Q8_0'],
    ramGbEstimate: 2.4,
    scores: { overall: 69, coding: 65, reasoning: 64, speed: 97, vision: 0 },
    trending: { d1: 68, d7: 79, d30: 95 },
    downloads: 12_900_000,
    likes: 21_300,
    license: 'Llama-3.2-Community',
    live: false,
    summary: 'Ultra-lightweight 3B edge model built for instant responses on laptops and low-RAM devices.',
    tags: ['lightweight', 'edge', 'fast', 'local'],
    releasedAt: '2024-09-25',
  },
  {
    id: 'deepseek-r1:14b',
    name: 'DeepSeek R1 14B',
    provider: 'DeepSeek',
    source: 'ollama',
    pullRef: 'deepseek-r1:14b',
    paramsB: 14.8,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['Q4_K_M', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate: 10.4,
    scores: { overall: 87, coding: 88, reasoning: 92, speed: 74, vision: 0 },
    trending: { d1: 86, d7: 98, d30: 93 },
    downloads: 8_410_000,
    likes: 26_400,
    license: 'MIT',
    live: false,
    summary: 'Distilled chain-of-thought reasoning specialist offering strong math, logic, and debugging on 16 GB laptops.',
    tags: ['reasoning', 'thinking', 'math', 'coding', 'local'],
    releasedAt: '2025-01-20',
  },
  {
    id: 'deepseek-r1:32b',
    name: 'DeepSeek R1 32B',
    provider: 'DeepSeek',
    source: 'ollama',
    pullRef: 'deepseek-r1:32b',
    paramsB: 32.8,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['Q4_K_M', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate: 21.5,
    scores: { overall: 91, coding: 91, reasoning: 95, speed: 60, vision: 0 },
    trending: { d1: 93, d7: 94, d30: 89 },
    downloads: 5_930_000,
    likes: 22_100,
    license: 'MIT',
    live: false,
    summary: 'High-accuracy 32B reasoning powerhouse distilled from DeepSeek-R1 for complex analysis and algorithmic coding.',
    tags: ['reasoning', 'thinking', 'coding', 'local', 'math'],
    releasedAt: '2025-01-20',
  },
  {
    id: 'gemma3:12b',
    name: 'Gemma 3 12B',
    provider: 'Google',
    source: 'ollama',
    pullRef: 'gemma3:12b',
    paramsB: 12.2,
    contextK: 128,
    modalities: ['text', 'vision'],
    quantizations: ['Q4_K_M', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate: 8.9,
    scores: { overall: 85, coding: 80, reasoning: 83, speed: 82, vision: 86 },
    trending: { d1: 91, d7: 90, d30: 84 },
    downloads: 4_120_000,
    likes: 16_700,
    license: 'Gemma',
    live: false,
    summary: 'Multimodal 12B model from Google combining crisp image understanding, 128K context, and fast local inference.',
    tags: ['vision', 'multimodal', 'local', 'google', 'general'],
    releasedAt: '2025-03-12',
  },
  {
    id: 'mistral-small:24b',
    name: 'Mistral Small 24B',
    provider: 'Mistral AI',
    source: 'ollama',
    pullRef: 'mistral-small:24b',
    paramsB: 24.0,
    contextK: 32,
    modalities: ['text', 'code'],
    quantizations: ['Q4_K_M', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate: 15.8,
    scores: { overall: 84, coding: 83, reasoning: 82, speed: 75, vision: 0 },
    trending: { d1: 77, d7: 82, d30: 83 },
    downloads: 2_890_000,
    likes: 9_600,
    license: 'Apache-2.0',
    live: false,
    summary: 'Low-latency 24B Apache-2.0 model tuned for enterprise function calling, summarization, and European languages.',
    tags: ['enterprise', 'tools', 'local', 'apache-2.0'],
    releasedAt: '2025-01-30',
  },
  {
    id: 'phi4:14b',
    name: 'Phi-4 14B',
    provider: 'Microsoft',
    source: 'ollama',
    pullRef: 'phi4:14b',
    paramsB: 14.7,
    contextK: 16,
    modalities: ['text', 'code'],
    quantizations: ['Q4_K_M', 'Q6_K', 'Q8_0'],
    ramGbEstimate: 10.0,
    scores: { overall: 84, coding: 85, reasoning: 87, speed: 81, vision: 0 },
    trending: { d1: 74, d7: 85, d30: 88 },
    downloads: 3_760_000,
    likes: 13_400,
    license: 'MIT',
    live: false,
    summary: 'Synthetic-data-trained 14B model punching above its weight on STEM reasoning, code synthesis, and structured QA.',
    tags: ['stem', 'reasoning', 'mit', 'local'],
    releasedAt: '2024-12-12',
  },
  {
    id: 'llava:13b',
    name: 'LLaVA 13B',
    provider: 'LLaVA / Community',
    source: 'ollama',
    pullRef: 'llava:13b',
    paramsB: 13.4,
    contextK: 4,
    modalities: ['text', 'vision'],
    quantizations: ['Q4_0', 'Q4_K_M', 'Q8_0'],
    ramGbEstimate: 9.2,
    scores: { overall: 71, coding: 52, reasoning: 63, speed: 80, vision: 82 },
    trending: { d1: 58, d7: 67, d30: 81 },
    downloads: 6_340_000,
    likes: 11_900,
    license: 'Apache-2.0',
    live: false,
    summary: 'Classic open vision-language assistant for image captioning, OCR inspection, and visual question answering.',
    tags: ['vision', 'multimodal', 'ocr', 'local'],
    releasedAt: '2024-02-01',
  },

  // ── Hugging Face GGUF models ───────────────────────────────────────────────
  {
    id: 'hf.co/bartowski/Qwen2.5-Coder-7B-Instruct-GGUF',
    name: 'Qwen2.5-Coder-7B-Instruct GGUF',
    provider: 'bartowski / Qwen',
    source: 'huggingface',
    pullRef: 'hf.co/bartowski/Qwen2.5-Coder-7B-Instruct-GGUF:Q4_K_M',
    paramsB: 7.6,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['IQ4_XS', 'Q4_K_M', 'Q5_K_M', 'Q6_K', 'Q8_0'],
    ramGbEstimate: 5.4,
    scores: { overall: 81, coding: 88, reasoning: 76, speed: 92, vision: 0 },
    trending: { d1: 79, d7: 87, d30: 88 },
    downloads: 1_940_000,
    likes: 3_420,
    license: 'Apache-2.0',
    live: false,
    summary: 'Imatrix-calibrated GGUF quantizations of Qwen2.5-Coder 7B for crisp local autocomplete and code chat.',
    tags: ['gguf', 'imatrix', 'coding', 'huggingface', 'local'],
    releasedAt: '2024-11-14',
  },
  {
    id: 'hf.co/bartowski/DeepSeek-R1-Distill-Qwen-14B-GGUF',
    name: 'DeepSeek-R1-Distill-Qwen-14B GGUF',
    provider: 'bartowski / DeepSeek',
    source: 'huggingface',
    pullRef: 'hf.co/bartowski/DeepSeek-R1-Distill-Qwen-14B-GGUF:Q4_K_M',
    paramsB: 14.8,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['IQ4_XS', 'Q4_K_M', 'Q5_K_M', 'Q6_K', 'Q8_0'],
    ramGbEstimate: 10.3,
    scores: { overall: 87, coding: 88, reasoning: 92, speed: 75, vision: 0 },
    trending: { d1: 84, d7: 92, d30: 90 },
    downloads: 2_610_000,
    likes: 4_850,
    license: 'MIT',
    live: false,
    summary: 'High-fidelity GGUF builds of DeepSeek-R1-Distill-Qwen-14B with imatrix calibration across 4-bit to 8-bit tiers.',
    tags: ['gguf', 'imatrix', 'reasoning', 'thinking', 'huggingface'],
    releasedAt: '2025-01-21',
  },
  {
    id: 'hf.co/unsloth/gemma-3-12b-it-GGUF',
    name: 'Gemma 3 12B Instruct GGUF (Unsloth)',
    provider: 'unsloth / Google',
    source: 'huggingface',
    pullRef: 'hf.co/unsloth/gemma-3-12b-it-GGUF:Q4_K_M',
    paramsB: 12.2,
    contextK: 128,
    modalities: ['text', 'vision'],
    quantizations: ['Q4_K_M', 'Q4_K_XL', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate: 8.8,
    scores: { overall: 85, coding: 80, reasoning: 83, speed: 84, vision: 86 },
    trending: { d1: 90, d7: 95, d30: 82 },
    downloads: 1_780_000,
    likes: 4_120,
    license: 'Gemma',
    live: false,
    summary: 'Unsloth Dynamic 2.0 GGUF package of Gemma 3 12B preserving vision projection accuracy at 4-bit.',
    tags: ['gguf', 'unsloth', 'vision', 'multimodal', 'huggingface'],
    releasedAt: '2025-03-13',
  },
  {
    id: 'hf.co/bartowski/Llama-3.3-70B-Instruct-GGUF',
    name: 'Llama-3.3-70B-Instruct GGUF',
    provider: 'bartowski / Meta',
    source: 'huggingface',
    pullRef: 'hf.co/bartowski/Llama-3.3-70B-Instruct-GGUF:Q4_K_M',
    paramsB: 70.6,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['IQ3_XS', 'IQ4_XS', 'Q4_K_M', 'Q5_K_M', 'Q6_K'],
    ramGbEstimate: 42.5,
    scores: { overall: 90, coding: 88, reasoning: 89, speed: 47, vision: 0 },
    trending: { d1: 71, d7: 83, d30: 94 },
    downloads: 2_350_000,
    likes: 3_980,
    license: 'Llama-3.3-Community',
    live: false,
    summary: 'Full quantization ladder for Llama 3.3 70B Instruct including compact IQ3/IQ4 options for 32-48 GB workstations.',
    tags: ['gguf', 'imatrix', 'flagship', 'workstation', 'huggingface'],
    releasedAt: '2024-12-07',
  },

  // ── X / xAI & community trending models ────────────────────────────────────
  {
    id: 'grok-3',
    name: 'Grok 3',
    provider: 'xAI',
    source: 'x',
    pullRef: 'xai/grok-3',
    paramsB: 300,
    contextK: 131,
    modalities: ['text', 'code', 'vision'],
    quantizations: ['Cloud API'],
    ramGbEstimate: 0,
    scores: { overall: 95, coding: 93, reasoning: 95, speed: 84, vision: 88 },
    trending: { d1: 96, d7: 91, d30: 87 },
    downloads: 3_400_000,
    likes: 31_200,
    license: 'Proprietary',
    live: false,
    summary: 'xAI flagship frontier model with DeepSearch synthesis, strong STEM reasoning, and real-time X trend awareness.',
    tags: ['xai', 'grok', 'reasoning', 'frontier', 'cloud'],
    releasedAt: '2025-02-18',
  },
  {
    id: 'grok-3-mini',
    name: 'Grok 3 Mini',
    provider: 'xAI',
    source: 'x',
    pullRef: 'xai/grok-3-mini',
    paramsB: 32,
    contextK: 131,
    modalities: ['text', 'code'],
    quantizations: ['Cloud API'],
    ramGbEstimate: 0,
    scores: { overall: 89, coding: 89, reasoning: 93, speed: 94, vision: 0 },
    trending: { d1: 89, d7: 86, d30: 80 },
    downloads: 2_150_000,
    likes: 18_400,
    license: 'Proprietary',
    live: false,
    summary: 'High-throughput reasoning model from xAI with configurable thinking effort and low per-token latency.',
    tags: ['xai', 'grok', 'reasoning', 'fast', 'cloud'],
    releasedAt: '2025-04-09',
  },
  {
    id: 'grok-2-vision',
    name: 'Grok 2 Vision',
    provider: 'xAI',
    source: 'x',
    pullRef: 'xai/grok-2-vision',
    paramsB: 120,
    contextK: 32,
    modalities: ['text', 'vision'],
    quantizations: ['Cloud API'],
    ramGbEstimate: 0,
    scores: { overall: 85, coding: 78, reasoning: 82, speed: 86, vision: 91 },
    trending: { d1: 73, d7: 78, d30: 85 },
    downloads: 1_850_000,
    likes: 14_700,
    license: 'Proprietary',
    live: false,
    summary: 'Multimodal xAI model tailored for chart reading, screenshot understanding, and document visual QA.',
    tags: ['xai', 'grok', 'vision', 'multimodal', 'cloud'],
    releasedAt: '2024-12-12',
  },
  {
    id: 'xai/grok-1-open-weights',
    name: 'Grok-1 Open Weights',
    provider: 'xAI',
    source: 'x',
    pullRef: 'hf.co/xai-org/grok-1',
    paramsB: 314,
    contextK: 8,
    modalities: ['text'],
    quantizations: ['FP8', 'INT8', 'Q4_K_M'],
    ramGbEstimate: 188.0,
    scores: { overall: 78, coding: 74, reasoning: 77, speed: 34, vision: 0 },
    trending: { d1: 62, d7: 69, d30: 79 },
    downloads: 1_420_000,
    likes: 51_000,
    license: 'Apache-2.0',
    live: false,
    summary: '314B Mixture-of-Experts base checkpoint released under Apache-2.0 by xAI for open research and fine-tuning.',
    tags: ['xai', 'grok', 'moe', 'open-weights', 'apache-2.0'],
    releasedAt: '2024-03-17',
  },

  // ── Open-source & frontier ecosystem leaders ───────────────────────────────
  {
    id: 'claude-3.7-sonnet',
    name: 'Claude 3.7 Sonnet',
    provider: 'Anthropic',
    source: 'open',
    pullRef: 'anthropic/claude-3.7-sonnet',
    paramsB: 175,
    contextK: 200,
    modalities: ['text', 'code', 'vision'],
    quantizations: ['Cloud API'],
    ramGbEstimate: 0,
    scores: { overall: 96, coding: 98, reasoning: 95, speed: 83, vision: 92 },
    trending: { d1: 92, d7: 96, d30: 97 },
    downloads: 7_200_000,
    likes: 42_500,
    license: 'Proprietary',
    live: false,
    summary: 'Hybrid reasoning frontier leader renowned for agentic software engineering, long-horizon refactors, and visual UI analysis.',
    tags: ['frontier', 'coding', 'reasoning', 'vision', 'agentic'],
    releasedAt: '2025-02-24',
  },
  {
    id: 'gpt-4.1',
    name: 'GPT-4.1',
    provider: 'OpenAI',
    source: 'open',
    pullRef: 'openai/gpt-4.1',
    paramsB: 200,
    contextK: 1000,
    modalities: ['text', 'code', 'vision'],
    quantizations: ['Cloud API'],
    ramGbEstimate: 0,
    scores: { overall: 95, coding: 95, reasoning: 93, speed: 86, vision: 93 },
    trending: { d1: 88, d7: 91, d30: 98 },
    downloads: 8_900_000,
    likes: 39_100,
    license: 'Proprietary',
    live: false,
    summary: '1M-context general and coding powerhouse with strict instruction adherence and fast tool-calling latency.',
    tags: ['frontier', 'long-context', 'coding', 'vision', 'tools'],
    releasedAt: '2025-04-14',
  },
  {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    provider: 'Google DeepMind',
    source: 'open',
    pullRef: 'google/gemini-2.5-pro',
    paramsB: 220,
    contextK: 1000,
    modalities: ['text', 'code', 'vision', 'audio'],
    quantizations: ['Cloud API'],
    ramGbEstimate: 0,
    scores: { overall: 97, coding: 96, reasoning: 97, speed: 82, vision: 96 },
    trending: { d1: 94, d7: 97, d30: 92 },
    downloads: 7_850_000,
    likes: 44_200,
    license: 'Proprietary',
    live: false,
    summary: 'Native multimodal thinking model with 1M-token context window excelling at repository synthesis, science, and video/image reasoning.',
    tags: ['frontier', 'multimodal', 'reasoning', 'long-context', 'coding'],
    releasedAt: '2025-03-25',
  },
  {
    id: 'kimi-k2',
    name: 'Kimi K2',
    provider: 'Moonshot AI',
    source: 'open',
    pullRef: 'moonshotai/kimi-k2',
    paramsB: 1000,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['FP8', 'INT4', 'Q4_K_M'],
    ramGbEstimate: 240.0,
    scores: { overall: 94, coding: 95, reasoning: 93, speed: 68, vision: 0 },
    trending: { d1: 98, d7: 89, d30: 76 },
    downloads: 2_980_000,
    likes: 27_600,
    license: 'Modified-MIT',
    live: false,
    summary: '1T-parameter open-weights MoE (32B active) built specifically for agentic tool use, shell workflows, and software engineering.',
    tags: ['open-weights', 'moe', 'agentic', 'coding', 'tools'],
    releasedAt: '2025-07-11',
  },
  {
    id: 'qwen3:30b-a3b',
    name: 'Qwen 3 30B-A3B',
    provider: 'Alibaba / Qwen',
    source: 'open',
    pullRef: 'qwen3:30b-a3b',
    paramsB: 30.5,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['Q4_K_M', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate: 19.2,
    scores: { overall: 90, coding: 91, reasoning: 91, speed: 93, vision: 0 },
    trending: { d1: 99, d7: 95, d30: 78 },
    downloads: 4_420_000,
    likes: 24_900,
    license: 'Apache-2.0',
    live: false,
    summary: 'Sparse 30B MoE with only 3B active parameters per token — delivers hybrid thinking quality at blazing local speeds.',
    tags: ['open-weights', 'moe', 'fast', 'thinking', 'coding', 'local', 'chatbot'],
    releasedAt: '2025-04-29',
  },
  {
    id: 'chatgpt-4o-latest',
    name: 'ChatGPT-4o (Chatbot)',
    provider: 'OpenAI',
    source: 'open',
    pullRef: 'openai:chatgpt-4o-latest',
    paramsB: 200,
    contextK: 128,
    modalities: ['text', 'code', 'vision'],
    quantizations: ['Cloud API'],
    ramGbEstimate: 0,
    scores: { overall: 94, coding: 90, reasoning: 91, speed: 88, vision: 94 },
    trending: { d1: 96, d7: 97, d30: 98 },
    downloads: 18_500_000,
    likes: 72_400,
    license: 'Commercial API',
    live: false,
    summary: 'Flagship conversational chatbot built to answer everyday questions naturally, explain topics clearly, and hand off coding jobs seamlessly.',
    tags: ['chatbot', 'qa', 'conversation', 'multimodal', 'cloud'],
    releasedAt: '2025-05-13',
  },
  {
    id: 'gemma3:4b',
    name: 'Gemma 3 4B (Chatbot)',
    provider: 'Google',
    source: 'ollama',
    pullRef: 'gemma3:4b',
    paramsB: 4.3,
    contextK: 128,
    modalities: ['text', 'vision'],
    quantizations: ['Q4_K_M', 'Q8_0'],
    ramGbEstimate: 3.3,
    scores: { overall: 82, coding: 74, reasoning: 79, speed: 97, vision: 84 },
    trending: { d1: 94, d7: 92, d30: 88 },
    downloads: 9_640_000,
    likes: 33_100,
    license: 'Gemma-Terms',
    live: false,
    summary: 'Ultra-fast local everyday chatbot for instant answers, writing, summaries, and Q&A on any laptop.',
    tags: ['chatbot', 'qa', 'fast', 'local', 'vision'],
    releasedAt: '2025-03-12',
  },
  {
    id: 'llama3.1:8b',
    name: 'Llama 3.1 8B (Chatbot)',
    provider: 'Meta',
    source: 'ollama',
    pullRef: 'llama3.1:8b',
    paramsB: 8.0,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['Q4_K_M', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate: 5.5,
    scores: { overall: 83, coding: 78, reasoning: 80, speed: 93, vision: 0 },
    trending: { d1: 88, d7: 91, d30: 96 },
    downloads: 24_800_000,
    likes: 61_500,
    license: 'Llama-3.1',
    live: false,
    summary: 'Classic reliable local chatbot — answers any general question clearly with great speed and low memory usage.',
    tags: ['chatbot', 'qa', 'conversation', 'local', 'general'],
    releasedAt: '2024-07-23',
  },
  {
    id: 'mistral:7b',
    name: 'Mistral 7B Instruct (Chatbot)',
    provider: 'Mistral AI',
    source: 'ollama',
    pullRef: 'mistral:7b',
    paramsB: 7.3,
    contextK: 32,
    modalities: ['text'],
    quantizations: ['Q4_K_M', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate: 4.8,
    scores: { overall: 80, coding: 73, reasoning: 76, speed: 95, vision: 0 },
    trending: { d1: 82, d7: 86, d30: 92 },
    downloads: 19_200_000,
    likes: 54_000,
    license: 'Apache-2.0',
    live: false,
    summary: 'Snappy, concise open-source local chatbot for everyday Q&A, brainstorming, and helpful conversation.',
    tags: ['chatbot', 'qa', 'fast', 'local', 'apache-2.0'],
    releasedAt: '2024-05-22',
  },
  {
    id: 'qwen3:8b',
    name: 'Qwen 3 8B (Chatbot)',
    provider: 'Alibaba / Qwen',
    source: 'ollama',
    pullRef: 'qwen3:8b',
    paramsB: 8.2,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['Q4_K_M', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate: 5.8,
    scores: { overall: 87, coding: 85, reasoning: 88, speed: 91, vision: 0 },
    trending: { d1: 97, d7: 94, d30: 84 },
    downloads: 6_850_000,
    likes: 28_400,
    license: 'Apache-2.0',
    live: false,
    summary: 'Smart all-round local chatbot with hybrid thinking — great for answering complex questions and switching smoothly into coding.',
    tags: ['chatbot', 'qa', 'thinking', 'local', 'coding'],
    releasedAt: '2025-04-29',
  },
  {
    id: 'deepseek-v3',
    name: 'DeepSeek V3 (Chatbot)',
    provider: 'DeepSeek',
    source: 'open',
    pullRef: 'deepseek-v3',
    paramsB: 671,
    contextK: 128,
    modalities: ['text', 'code'],
    quantizations: ['FP8', 'Q4_K_M'],
    ramGbEstimate: 160.0,
    scores: { overall: 93, coding: 92, reasoning: 91, speed: 78, vision: 0 },
    trending: { d1: 92, d7: 93, d30: 94 },
    downloads: 11_300_000,
    likes: 49_200,
    license: 'MIT',
    live: false,
    summary: 'Open-weights frontier conversational chatbot rivaling proprietary assistants across general Q&A, writing, and technical help.',
    tags: ['chatbot', 'qa', 'open-weights', 'moe', 'general'],
    releasedAt: '2025-03-24',
  },
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Deterministic conversion of a live Hugging Face model entry into a UnifiedModelEntry.
 * Computes reproducible 1d/7d/30d trending velocities from live downloads, likes, and trendingScore.
 */
export function mapHuggingFaceToUnified(hf: HuggingFaceModel): UnifiedModelEntry {
  const paramsB = round1(hf.sizeB ?? 7);
  const contextK = hf.maxContext ? Math.max(4, Math.round(hf.maxContext / 1024)) : 32;
  const ramGbEstimate = round1(Math.max(1.5, paramsB * 0.65 + 0.8));

  const lowerId = hf.id.toLowerCase();
  const lowerTags = hf.tags.map((t) => t.toLowerCase());
  const hasVision = hf.capabilities.includes('vision') || lowerTags.includes('vision') || /vl|vision|llava|gemma-3/i.test(lowerId);
  const hasCode = lowerTags.includes('code') || /coder|code|starcoder|devstral/i.test(lowerId);
  const hasReasoning = hf.capabilities.includes('thinking') || lowerTags.includes('reasoning') || /r1|reason|think|qwq/i.test(lowerId);

  const modalities = ['text'];
  if (hasCode) modalities.push('code');
  if (hasVision) modalities.push('vision');

  const logDl = Math.log10(Math.max(1, hf.downloads) + 1);
  const logLikes = Math.log10(Math.max(1, hf.likes) + 1);
  const baseTrend = hf.trendingScore ?? 0;

  const d1 = clamp(Math.round(baseTrend * 0.85 + logLikes * 12 + logDl * 4), 10, 99);
  const d7 = clamp(Math.round(baseTrend * 0.6 + logLikes * 10 + logDl * 8), 10, 99);
  const d30 = clamp(Math.round(baseTrend * 0.3 + logLikes * 8 + logDl * 12), 10, 99);

  const sizeBoost = clamp(Math.round(Math.log2(Math.max(1, paramsB)) * 4.5), 0, 26);
  const overall = clamp(62 + sizeBoost + Math.round(logLikes * 2), 55, 93);
  const coding = clamp(overall + (hasCode ? 8 : -2), 50, 95);
  const reasoning = clamp(overall + (hasReasoning ? 8 : -2), 50, 95);
  const speed = clamp(Math.round(98 - Math.log2(Math.max(1, paramsB)) * 8.5), 35, 97);
  const vision = hasVision ? clamp(overall + 2, 70, 92) : 0;

  return {
    id: `hf.co/${hf.id}`,
    name: hf.name || hf.id,
    provider: hf.author || hf.id.split('/')[0] || 'Hugging Face',
    source: 'huggingface',
    pullRef: hf.pullRef,
    paramsB,
    contextK,
    modalities,
    quantizations: ['Q4_K_M', 'Q5_K_M', 'Q8_0'],
    ramGbEstimate,
    scores: { overall, coding, reasoning, speed, vision },
    trending: { d1, d7, d30 },
    downloads: hf.downloads,
    likes: hf.likes,
    license: hf.licence ?? 'Community',
    live: true,
    summary: `Live Hugging Face GGUF repository by ${hf.author || 'community'} (${paramsB}B params, ~${ramGbEstimate} GB RAM).`,
    tags: Array.from(new Set(['gguf', 'huggingface', 'live', ...hf.tags.slice(0, 6)])),
    releasedAt: hf.updatedAt ? hf.updatedAt.slice(0, 10) : '2025-01-01',
  };
}

async function safeSearchHuggingFace(
  query: string,
  limit: number,
  sort: DiscoverySort,
  searchHubFn: typeof searchHub,
): Promise<HuggingFaceModel[] | null> {
  const hfSort = sort === 'downloads' || sort === 'likes' || sort === 'newest' ? sort : 'trending';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), LIVE_HF_TIMEOUT_MS);
    });
    const result = await Promise.race([
      searchHubFn({ query, limit: Math.min(20, Math.max(6, limit)), fitsOnly: false, sort: hfSort }),
      timeoutPromise,
    ]);
    return result;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function windowKey(window: TrendingWindow): keyof UnifiedModelTrending {
  if (window === '1d') return 'd1';
  if (window === '30d') return 'd30';
  return 'd7';
}

function matchesQuery(entry: UnifiedModelEntry, query: string): boolean {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const haystack = [
    entry.id,
    entry.name,
    entry.provider,
    entry.source,
    entry.pullRef,
    entry.summary,
    entry.license,
    ...entry.tags,
    ...entry.modalities,
  ]
    .join(' ')
    .toLowerCase();

  return tokens.every((token) => haystack.includes(token));
}

function matchesRole(entry: UnifiedModelEntry, role: 'all' | ModelRole): boolean {
  if (role === 'all') return true;
  const tags = entry.tags.map((t) => t.toLowerCase());
  if (role === 'chatbot') {
    return (
      tags.includes('chatbot') ||
      tags.includes('chat') ||
      tags.includes('qa') ||
      tags.includes('general') ||
      tags.includes('conversation') ||
      (entry.scores.overall >= 82 && !tags.includes('coding-only'))
    );
  }
  if (role === 'coding') {
    return entry.modalities.includes('code') || tags.includes('coding') || entry.scores.coding >= 85;
  }
  if (role === 'reasoning') {
    return tags.includes('reasoning') || tags.includes('thinking') || entry.scores.reasoning >= 88;
  }
  if (role === 'vision') {
    return entry.modalities.includes('vision') || tags.includes('vision') || entry.scores.vision >= 70;
  }
  return true;
}

export async function discoverModels(opts: DiscoverModelsOptions = {}): Promise<DiscoverModelsResult> {
  const source: 'all' | ModelSource = opts.source ?? 'all';
  const role: 'all' | ModelRole = opts.role ?? 'all';
  const window: TrendingWindow = opts.window ?? '7d';
  const sort: DiscoverySort = opts.sort ?? 'trending';
  const limit = clamp(Math.floor(opts.limit ?? 30), 1, 100);
  const query = opts.query ?? '';
  const blockOutside = Boolean(opts.blockOutside);
  const liveSearch = Boolean(opts.liveSearch);
  const searchHubFn = opts.searchHubFn ?? searchHub;

  const byId = new Map<string, UnifiedModelEntry>();
  for (const item of BASELINE_MODEL_CATALOG) {
    byId.set(item.id.toLowerCase(), { ...item });
  }

  let liveHuggingFace = false;
  if (liveSearch && !blockOutside && (source === 'all' || source === 'huggingface')) {
    const liveResults = await safeSearchHuggingFace(query, limit, sort, searchHubFn);
    if (liveResults !== null) {
      liveHuggingFace = true;
      for (const hf of liveResults) {
        const mapped = mapHuggingFaceToUnified(hf);
        const key = mapped.id.toLowerCase();
        const existing = byId.get(key);
        if (existing) {
          byId.set(key, {
            ...existing,
            downloads: Math.max(existing.downloads, mapped.downloads),
            likes: Math.max(existing.likes, mapped.likes),
            trending: mapped.trending,
            live: true,
          });
        } else {
          byId.set(key, mapped);
        }
      }
    }
  }

  const filtered = [...byId.values()].filter((entry) => {
    if (source !== 'all' && entry.source !== source) return false;
    if (!matchesRole(entry, role)) return false;
    return matchesQuery(entry, query);
  });

  const tKey = windowKey(window);
  filtered.sort((a, b) => {
    if (sort === 'trending') {
      return (
        b.trending[tKey] - a.trending[tKey] ||
        b.scores.overall - a.scores.overall ||
        b.downloads - a.downloads ||
        a.id.localeCompare(b.id)
      );
    }
    if (sort === 'downloads') {
      return b.downloads - a.downloads || b.likes - a.likes || a.id.localeCompare(b.id);
    }
    if (sort === 'likes') {
      return b.likes - a.likes || b.downloads - a.downloads || a.id.localeCompare(b.id);
    }
    if (sort === 'score') {
      return (
        b.scores.overall - a.scores.overall ||
        b.scores.coding + b.scores.reasoning - (a.scores.coding + a.scores.reasoning) ||
        a.id.localeCompare(b.id)
      );
    }
    // newest
    return (
      b.releasedAt.localeCompare(a.releasedAt) ||
      b.trending.d1 - a.trending.d1 ||
      a.id.localeCompare(b.id)
    );
  });

  return {
    window,
    source,
    liveHuggingFace,
    total: filtered.length,
    items: filtered.slice(0, limit),
  };
}

function capabilityVector(entry: UnifiedModelEntry): number[] {
  const logParams = clamp(Math.log10(Math.max(1, entry.paramsB) + 1) / Math.log10(1001), 0, 1);
  const logContext = clamp(Math.log10(Math.max(1, entry.contextK) + 1) / Math.log10(1025), 0, 1);
  return [
    clamp(entry.scores.overall / 100, 0, 1),
    clamp(entry.scores.coding / 100, 0, 1),
    clamp(entry.scores.reasoning / 100, 0, 1),
    clamp(entry.scores.speed / 100, 0, 1),
    clamp(entry.scores.vision / 100, 0, 1),
    logParams,
    logContext,
  ];
}

export function computeModelSimilarity(a: UnifiedModelEntry, b: UnifiedModelEntry): ModelSimilarityResult {
  const va = capabilityVector(a);
  const vb = capabilityVector(b);

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < va.length; i++) {
    dot += va[i] * vb[i];
    normA += va[i] * va[i];
    normB += vb[i] * vb[i];
  }

  let similarityPct: number;
  if (a.id === b.id) {
    similarityPct = 100;
  } else if (normA === 0 || normB === 0) {
    similarityPct = 0;
  } else {
    const cosine = clamp(dot / (Math.sqrt(normA) * Math.sqrt(normB)), 0, 1);
    similarityPct = round1(cosine * 100);
  }

  const matchedStrengths: string[] = [];
  if (a.scores.coding >= 85 && b.scores.coding >= 85) matchedStrengths.push('Strong coding performance');
  if (a.scores.reasoning >= 85 && b.scores.reasoning >= 85) matchedStrengths.push('High reasoning capability');
  if (a.scores.speed >= 80 && b.scores.speed >= 80) matchedStrengths.push('Fast inference speed');
  if (a.scores.vision >= 75 && b.scores.vision >= 75) matchedStrengths.push('Multimodal vision support');
  if (a.contextK >= 128 && b.contextK >= 128) matchedStrengths.push('Long context window (128K+)');
  if (a.ramGbEstimate > 0 && b.ramGbEstimate > 0 && a.ramGbEstimate <= 16 && b.ramGbEstimate <= 16) {
    matchedStrengths.push('Runs locally on 16 GB RAM');
  }
  if (matchedStrengths.length === 0 && a.scores.overall >= 75 && b.scores.overall >= 75) {
    matchedStrengths.push('Balanced general-purpose capability');
  }

  const tradeoffs: string[] = [];
  if (a.id !== b.id) {
    if (a.ramGbEstimate > 0 && b.ramGbEstimate > 0) {
      if (b.ramGbEstimate <= a.ramGbEstimate * 0.85) {
        tradeoffs.push(`Lighter RAM footprint (~${b.ramGbEstimate} GB vs ~${a.ramGbEstimate} GB)`);
      } else if (b.ramGbEstimate >= a.ramGbEstimate * 1.15) {
        tradeoffs.push(`Higher RAM requirement (~${b.ramGbEstimate} GB vs ~${a.ramGbEstimate} GB)`);
      }
    } else if (a.ramGbEstimate > 0 && b.ramGbEstimate === 0) {
      tradeoffs.push('Cloud API hosted (no local RAM needed)');
    } else if (a.ramGbEstimate === 0 && b.ramGbEstimate > 0) {
      tradeoffs.push(`Runs locally (~${b.ramGbEstimate} GB RAM)`);
    }

    const codingDelta = b.scores.coding - a.scores.coding;
    if (codingDelta >= 5) tradeoffs.push(`Higher coding score (+${codingDelta})`);
    else if (codingDelta <= -5) tradeoffs.push(`Lower coding score (${codingDelta})`);

    const reasoningDelta = b.scores.reasoning - a.scores.reasoning;
    if (reasoningDelta >= 5) tradeoffs.push(`Stronger reasoning (+${reasoningDelta})`);
    else if (reasoningDelta <= -5) tradeoffs.push(`Lower reasoning score (${reasoningDelta})`);

    const speedDelta = b.scores.speed - a.scores.speed;
    if (speedDelta >= 8) tradeoffs.push(`Faster throughput (+${speedDelta} speed)`);
    else if (speedDelta <= -8) tradeoffs.push(`Slower throughput (${speedDelta} speed)`);

    if (b.contextK >= a.contextK * 1.5) {
      tradeoffs.push(`Longer context (${b.contextK}K vs ${a.contextK}K)`);
    } else if (a.contextK >= b.contextK * 1.5) {
      tradeoffs.push(`Shorter context (${b.contextK}K vs ${a.contextK}K)`);
    }

    if (b.scores.vision >= 75 && a.scores.vision === 0) {
      tradeoffs.push('Adds native vision support');
    } else if (a.scores.vision >= 75 && b.scores.vision === 0) {
      tradeoffs.push('Text-only (no vision)');
    }
  }

  return { similarityPct, matchedStrengths, tradeoffs };
}

export function getCatalogModel(id: string): UnifiedModelEntry | undefined {
  const needle = id.trim().toLowerCase();
  if (!needle) return undefined;
  return BASELINE_MODEL_CATALOG.find(
    (entry) =>
      entry.id.toLowerCase() === needle ||
      entry.pullRef.toLowerCase() === needle ||
      entry.name.toLowerCase() === needle,
  );
}

export function findSimilarModels(id: string, limit = 5): {
  model: UnifiedModelEntry;
  recommendations: SimilarModelRecommendation[];
} | null {
  const target = getCatalogModel(id);
  if (!target) return null;
  const safeLimit = clamp(Math.floor(limit), 1, 20);
  const recommendations: SimilarModelRecommendation[] = BASELINE_MODEL_CATALOG
    .filter((candidate) => candidate.id !== target.id)
    .map((candidate) => {
      const sim = computeModelSimilarity(target, candidate);
      return {
        model: candidate,
        similarityPct: sim.similarityPct,
        matchedStrengths: sim.matchedStrengths,
        tradeoffs: sim.tradeoffs,
      };
    })
    .sort((x, y) => y.similarityPct - x.similarityPct || y.model.scores.overall - x.model.scores.overall)
    .slice(0, safeLimit);

  return { model: target, recommendations };
}

function evaluateRamFit(model: UnifiedModelEntry, ramGb: number): { fitsRam: boolean; ramNote: string } {
  if (model.ramGbEstimate <= 0) {
    return {
      fitsRam: true,
      ramNote: 'Cloud API hosted (no local RAM required)',
    };
  }
  if (model.ramGbEstimate <= ramGb * 0.75) {
    return {
      fitsRam: true,
      ramNote: `Fits comfortably in ${ramGb} GB RAM (~${model.ramGbEstimate} GB needed)`,
    };
  }
  if (model.ramGbEstimate <= ramGb) {
    return {
      fitsRam: true,
      ramNote: `Tight fit in ${ramGb} GB RAM (~${model.ramGbEstimate} GB needed; close heavy apps)`,
    };
  }
  return {
    fitsRam: false,
    ramNote: `Exceeds ${ramGb} GB RAM (~${model.ramGbEstimate} GB needed)`,
  };
}

function pickWinner(models: UnifiedModelEntry[], scoreFn: (m: UnifiedModelEntry) => number): string {
  let best = models[0];
  let bestVal = scoreFn(best);
  for (let i = 1; i < models.length; i++) {
    const val = scoreFn(models[i]);
    if (val > bestVal) {
      best = models[i];
      bestVal = val;
    }
  }
  return best.id;
}

export function compareModels(opts: { modelIds: string[]; ramGb?: number }): CompareModelsResult {
  const detectedRamGb = Math.max(4, Math.round(os.totalmem() / 1024 ** 3));
  const ramGb = opts.ramGb !== undefined && Number.isFinite(opts.ramGb) && opts.ramGb > 0
    ? round1(opts.ramGb)
    : detectedRamGb;

  const seen = new Set<string>();
  const resolved: UnifiedModelEntry[] = [];
  const missingIds: string[] = [];

  for (const rawId of opts.modelIds) {
    const found = getCatalogModel(rawId);
    if (!found) {
      missingIds.push(rawId);
      continue;
    }
    if (!seen.has(found.id)) {
      seen.add(found.id);
      resolved.push(found);
    }
  }

  if (resolved.length === 0) {
    throw new Error('No matching models found for comparison.');
  }

  const models: ComparedModelSpec[] = resolved.map((model) => {
    const { fitsRam, ramNote } = evaluateRamFit(model, ramGb);
    return { model, fitsRam, ramNote };
  });

  const similarityMatrix: Record<string, Record<string, number>> = {};
  const pairwise: PairwiseSimilarityEntry[] = [];

  for (let i = 0; i < resolved.length; i++) {
    const a = resolved[i];
    similarityMatrix[a.id] = {};
    for (let j = 0; j < resolved.length; j++) {
      const b = resolved[j];
      const sim = computeModelSimilarity(a, b);
      similarityMatrix[a.id][b.id] = sim.similarityPct;
      if (j > i) {
        pairwise.push({
          a: a.id,
          b: b.id,
          similarityPct: sim.similarityPct,
          matchedStrengths: sim.matchedStrengths,
          tradeoffs: sim.tradeoffs,
        });
      }
    }
  }

  const localModels = resolved.filter((m) => m.ramGbEstimate > 0);
  const ramPool = localModels.length > 0 ? localModels : resolved;
  const lightestRam = pickWinner(ramPool, (m) => -m.ramGbEstimate);

  const winners = {
    bestOverall: pickWinner(resolved, (m) => m.scores.overall),
    bestCoding: pickWinner(resolved, (m) => m.scores.coding),
    bestReasoning: pickWinner(resolved, (m) => m.scores.reasoning),
    fastest: pickWinner(resolved, (m) => m.scores.speed),
    longestContext: pickWinner(resolved, (m) => m.contextK),
    lightestRam,
  };

  const similar = findSimilarModels(resolved[0].id, 5);

  return {
    ramGb,
    models,
    missingIds,
    similarityMatrix,
    pairwise,
    winners,
    similarRecommendations: similar ? similar.recommendations : [],
  };
}
