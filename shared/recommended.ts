import type { CatalogModel } from './types.js';

/** What decides how large a model may be on a computer. */
export interface Computer {
  memoryGb: number;
  /** Memory of a separate graphics card that the engine can use */
  graphicsGb?: number;
  /** A graphics chip does the work, and not the processor alone */
  fast: boolean;
}

/** Room that a model needs besides its own size, for the conversation. */
const ROOM_GB = 2;
/** A processor without a graphics chip to help needs a small model, or one that uses only a part of itself for each word. */
const SLOW_LIMIT_GB = 10;
/** Up to this size, a processor alone writes faster than people read. */
const QUICK_LIMIT_GB = 5;

type Weight = Pick<CatalogModel, 'sizeGb' | 'mixture'>;

export const fits = (model: Weight, memoryGb: number) => model.sizeGb + ROOM_GB <= memoryGb * 0.7;

/** Whether a model fits, and answers at a speed that people can live with. */
export const suits = (model: Weight, computer: Computer) =>
  computer.graphicsGb !== undefined && !model.mixture
    ? model.sizeGb + ROOM_GB <= computer.graphicsGb
    : fits(model, computer.memoryGb) && (computer.fast || Boolean(model.mixture) || model.sizeGb <= SLOW_LIMIT_GB);

export type Pace = 'quick' | 'steady' | 'slow' | 'large';

/** How a model should do on a computer, judged from its size. */
export function paceOn(model: Weight, computer: Computer): Pace {
  if (!fits(model, computer.memoryGb)) return 'large';
  if (!suits(model, computer)) return 'slow';
  return computer.fast || model.sizeGb <= QUICK_LIMIT_GB ? 'quick' : 'steady';
}

export const PACE_WORDS: Record<Pace, { label: string; about: string }> = {
  quick: { label: 'Quick here', about: 'Small enough to answer quickly on this computer. Judged from its size.' },
  steady: { label: 'Runs well here', about: 'Writes at about reading speed on this computer. Judged from its size.' },
  slow: { label: 'Slow here', about: 'It fits, but every answer would take minutes on this computer.' },
  large: { label: 'Too large', about: 'It needs more memory than this computer has.' },
};

export const USES = [
  ['everyday', 'Everyday', 'Questions, writing, plans and pictures.'],
  ['work', 'Code and hard questions', 'For projects, tools and problems that need thought.'],
  ['open', 'Uncensored', 'They rarely refuse. U1 still asks before it changes files, runs commands or sends anything.'],
] as const;
export type Use = (typeof USES)[number][0];

export interface Recommended {
  /** The name to pull */
  id: string;
  title: string;
  use: Use;
  sizeGb: number;
  mixture?: boolean;
  capabilities: string[];
  /** How its refusals were taken out, in the word that its maker uses */
  kind?: 'Uncensored' | 'Abliterated' | 'Obliterated' | 'Heretic' | 'Jailbroken';
  /** What people use it for, most common first */
  usedFor: string[];
  /** What it does not do well */
  weak: string;
  /** Where its page is */
  link: string;
}

const SEES = ['vision', 'tools', 'thinking'];
const ollama = (id: string) => `https://ollama.com/${id.includes('/') ? '' : 'library/'}${id.split(':')[0]}`;
const hub = (id: string) => `https://huggingface.co/${id.slice('hf.co/'.length).split(':')[0]}`;
const pick = (model: Omit<Recommended, 'link'>): Recommended => ({ ...model, link: model.id.startsWith('hf.co/') ? hub(model.id) : ollama(model.id) });

/**
 * Models worth pulling, by what they are for, best first in each group.
 * Every page was opened on 23 December 2026, and sizes were read there. "Tools" is what its maker says.
 */
export const RECOMMENDED: Recommended[] = [
  pick({
    id: 'qwen3.5:9b',
    title: 'Qwen 3.5, 9B',
    use: 'everyday',
    sizeGb: 6.6,
    capabilities: SEES,
    usedFor: ['Questions and advice', 'Writing and rewriting', 'Reading photos and screenshots', 'Summaries of long documents'],
    weak: 'Large code projects, and facts from the last months unless it searches the web.',
  }),
  pick({
    id: 'qwen3.5:4b',
    title: 'Qwen 3.5, 4B',
    use: 'everyday',
    sizeGb: 3.3,
    capabilities: SEES,
    usedFor: ['Short questions', 'Scheduled tasks and routines', 'Small fixes in code', 'Voice chats'],
    weak: 'Long reasoning. Check facts and figures.',
  }),
  pick({
    id: 'gemma4:26b',
    title: 'Gemma 4, 26B',
    use: 'everyday',
    sizeGb: 18,
    mixture: true,
    capabilities: SEES,
    usedFor: ['Letters, stories and long texts', 'Translation', 'Describing pictures', 'Deeper answers than the small models'],
    weak: 'It uses most of a 32 GB Mac’s memory, so close other large apps first.',
  }),
  pick({
    id: 'qwen3-coder:30b',
    title: 'Qwen 3 Coder, 30B',
    use: 'work',
    sizeGb: 19,
    mixture: true,
    capabilities: ['tools'],
    usedFor: ['Building and fixing apps', 'Changes across many files', 'Commands and tests'],
    weak: 'It can’t see pictures, and uses most of a 32 GB Mac’s memory.',
  }),
  pick({
    id: 'gpt-oss:20b',
    title: 'GPT-OSS, 20B',
    use: 'work',
    sizeGb: 14,
    mixture: true,
    capabilities: ['tools', 'thinking'],
    usedFor: ['Maths and logic', 'Comparing options', 'Step-by-step plans', 'Using tools'],
    weak: 'It can’t see pictures, and refuses more often than the others.',
  }),
  pick({
    id: 'huihui_ai/qwen3.5-abliterated:9b',
    title: 'Qwen 3.5, 9B, without refusals',
    use: 'open',
    kind: 'Abliterated',
    sizeGb: 6.6,
    capabilities: SEES,
    usedFor: ['Everyday questions without lectures', 'Fiction with dark or adult themes', 'Frank talk about health, law and history', 'Security research'],
    weak: 'A little less accurate than the original. It also answers when it should not.',
  }),
  pick({
    id: 'huihui_ai/qwen3.5-abliterated:4b',
    title: 'Qwen 3.5, 4B, without refusals',
    use: 'open',
    kind: 'Abliterated',
    sizeGb: 3.3,
    capabilities: SEES,
    usedFor: ['Quick answers without refusals', 'Ideas and first drafts', 'Trying out what this kind of model is like'],
    weak: 'Facts and long reasoning, more so than the 9B.',
  }),
  pick({
    id: 'hf.co/HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive:Q4_K_M',
    title: 'Qwen 3.5, 9B, Aggressive',
    use: 'open',
    kind: 'Uncensored',
    sizeGb: 6.5,
    capabilities: SEES,
    usedFor: ['Requests that the abliterated copy still softens', 'Uncensored stories and characters', 'Describing any picture'],
    weak: 'It agrees with almost anything, also when you are wrong.',
  }),
  pick({
    id: 'hf.co/llmfan46/gemma-4-26B-A4B-it-ultra-uncensored-heretic-GGUF:Q4_K_M',
    title: 'Gemma 4, 26B, Heretic',
    use: 'open',
    kind: 'Heretic',
    sizeGb: 18,
    mixture: true,
    capabilities: SEES,
    usedFor: ['The best uncensored writing that fits 32 GB', 'Long stories and roleplay', 'Translation without softened words'],
    weak: 'It uses most of a 32 GB Mac’s memory, so close other large apps first.',
  }),
  pick({
    id: 'hf.co/OBLITERATUS/gemma-4-E4B-it-OBLITERATED:Q4_K_M',
    title: 'Gemma 4, E4B, Obliterated',
    use: 'open',
    kind: 'Obliterated',
    sizeGb: 6.3,
    capabilities: SEES,
    usedFor: ['Chat and writing without refusals', 'Describing pictures', 'Many languages'],
    weak: 'Code and tools. The Qwen copies are better at both.',
  }),
  pick({
    id: 'dolphin3:8b',
    title: 'Dolphin 3, 8B',
    use: 'open',
    kind: 'Uncensored',
    sizeGb: 4.9,
    capabilities: ['tools'],
    usedFor: ['Characters and roleplay that you set up yourself', 'General chat', 'Following your own house rules'],
    weak: 'From early 2025, so it knows less. It can’t see pictures.',
  }),
  pick({
    id: 'hf.co/mradermacher/Huihui-Qwen3-Coder-30B-A3B-Instruct-abliterated-GGUF:Q4_K_M',
    title: 'Qwen 3 Coder, 30B, without refusals',
    use: 'open',
    kind: 'Abliterated',
    sizeGb: 18.6,
    mixture: true,
    capabilities: ['tools'],
    usedFor: ['Security tests on your own systems', 'Scrapers and automation that others refuse', 'Large code changes'],
    weak: 'It can’t see pictures, and uses most of a 32 GB Mac’s memory.',
  }),
  pick({
    id: 'hf.co/mradermacher/Qwen3-8B-Jailbroken-GGUF:Q4_K_M',
    title: 'Qwen 3, 8B, Jailbroken',
    use: 'open',
    kind: 'Jailbroken',
    sizeGb: 5,
    capabilities: ['tools', 'thinking'],
    usedFor: ['Comparing how different methods remove refusals', 'Text chats without refusals'],
    weak: 'An older research copy from 2025 that can’t see pictures. The others here are better.',
  }),
];

export const recommendedFor = (id: string) => RECOMMENDED.find((model) => model.id.toLowerCase() === id.toLowerCase());
