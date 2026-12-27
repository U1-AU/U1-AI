/** One version of a public test. A score only means something next to others from the same version. */
interface Test {
  name: string;
  source: string;
  date: string;
  /** Well-known models that took the same version, from low to high */
  known: Array<[name: string, value: number]>;
}

const V5_1: Test = {
  name: 'Artificial Analysis Intelligence Index 5.1',
  source: 'https://artificialanalysis.ai/leaderboards/models',
  date: 'December 2026',
  known: [
    ['GPT-6 Luna', 24],
    ['Claude Haiku 5.5', 34],
    ['GPT-6.2 Sol', 54],
    ['Claude Sonnet 5.6', 59],
    ['GPT-6.3 Astra', 61],
    ['Claude Fable 5.2', 62],
    ['Claude Opus 5.6', 65],
  ],
};
const V5_0: Test = {
  name: 'Artificial Analysis Intelligence Index 5.0',
  source: 'https://www.benchmarkalmanac.com/benchmarks/artificial-analysis-intelligence-index/',
  date: 'December 2026',
  known: [
    ['Claude Haiku 4.5', 7],
    ['GPT-6 Luna', 28],
    ['Claude Haiku 5.5', 37],
    ['GPT-6.2 Sol', 57],
    ['GPT-6.3 Astra', 64],
    ['Claude Fable 5.2', 65],
  ],
};
const SPRING: Test = {
  name: 'spring 2026 version of the Artificial Analysis Intelligence Index',
  source: 'https://artificialanalysis.ai/articles/sub-32b-open-weights',
  date: 'April 2026',
  known: [
    ['GPT-5 at low effort', 39],
    ['GPT-5 at medium effort', 42],
    ['GPT-5.4 at extra high effort', 57],
  ],
};
const SMALL_MODELS: Test = { ...SPRING, source: 'https://artificialanalysis.ai/articles/qwen3-5-small-models', date: 'March 2026' };
const QWEN_3_6: Test = { ...SPRING, source: 'https://x.com/ArtificialAnlys/status/2049881951260283097' };

export interface ModelNote {
  /** What it is good for, in a few words */
  about: string;
  /** A published score, where one exists */
  score?: { value: number; test: Test };
}

const scored = (about: string, value: number, test: Test): ModelNote => ({ about, score: { value, test } });

const NOTES: Array<[RegExp, ModelNote]> = [
  [/^qwen4(:35b(-a3b)?(-q4_k_m)?|:latest|$)/, scored('Made for code and long tasks, sees images', 24, V5_1)],
  [/^qwen3\.8(:27b|:latest|$)/, scored('Made for code and long tasks, sees images', 20, V5_0)],
  [/^qwen3\.6:27b/, scored('Strong at code, sees images', 46, QWEN_3_6)],
  [/^qwen3\.6(:35b|:latest|$)/, scored('Strong at code and quick for its size, sees images', 43, QWEN_3_6)],
  [/^qwen3\.5:27b/, scored('Strong all-rounder that sees images', 42, SPRING)],
  [/^qwen3\.5:35b/, scored('Quick for its size, sees images', 37, SPRING)],
  [/^qwen3\.5(:9b|:latest|$)/, scored('Good all-rounder that sees images', 32, SMALL_MODELS)],
  [/^qwen3\.5:4b/, scored('Small and quick, sees images', 27, SMALL_MODELS)],
  [/^qwen3\.5:2b/, scored('Very small, for simple tasks', 16, SMALL_MODELS)],
  [/^gemma4:31b/, scored('Good writer that sees images', 4, V5_0)],
  [/^gemma4:26b/, scored('Quick for its size, sees images', 4, V5_0)],
  [/^gemma4:12b/, scored('General chat, sees images', 3, V5_0)],
  [/^gemma4(:e4b|:latest|$)/, scored('Small general model that sees images', 5, V5_0)],
  [/^gpt-oss(:20b|:latest|$)/, scored('OpenAI’s open model, good at reasoning', 24, SPRING)],
  [/^gpt-oss:120b/, scored('OpenAI’s larger open model, good at reasoning', 4, V5_0)],
  [/^anthropic:claude-fable-5-2/, scored('The most capable Claude, for the hardest work', 62, V5_1)],
  [/^anthropic:claude-opus-5-6/, scored('For complex coding and long tasks', 65, V5_1)],
  [/^anthropic:claude-sonnet-5-6/, scored('Balances ability, speed and price', 59, V5_1)],
  [/^anthropic:claude-haiku-5-5/, scored('The quickest and cheapest Claude', 34, V5_1)],
  [/^anthropic:claude-haiku-4-5/, scored('An older quick Claude', 7, V5_0)],
  [/^openai:gpt-6\.3-astra/, scored('OpenAI’s flagship, for complex reasoning and coding', 61, V5_1)],
  [/^openai:gpt-6\.2-sol/, scored('Balances ability and price', 54, V5_1)],
  [/^openai:gpt-6-luna/, scored('Cheap, for large amounts of simple work', 24, V5_1)],
  [/^anthropic:claude-(fable|mythos)/, { about: 'Made for the hardest work' }],
  [/^anthropic:claude-opus/, { about: 'For complex coding and long tasks' }],
  [/^anthropic:claude-sonnet/, { about: 'Balances ability, speed and price' }],
  [/^anthropic:claude-haiku/, { about: 'Quick and cheap' }],
  [/^openai:gpt-6\.\d+-astra/, { about: 'For complex reasoning and coding' }],
  [/^openai:gpt-6\.\d+-sol/, { about: 'Balances ability and price' }],
  [/^openai:gpt-6\.\d+-luna/, { about: 'Cheap, for large amounts of simple work' }],
  [/^google:gemini-4-argon/, { about: 'Google’s largest, for complex work' }],
  [/^google:gemini-[\d.]+-pro/, { about: 'For complex work and long documents' }],
  [/^google:gemini-[\d.]+-flash-lite/, { about: 'The cheapest Gemini, for simple work' }],
  [/^google:gemini-[\d.]+-flash/, { about: 'Quick, and good at most things' }],
  [/coder|codestral|devstral/, { about: 'Made for code' }],
  [/deepseek-r1|qwq/, { about: 'Reasons step by step, slower' }],
  [/gemma/, { about: 'General chat and writing' }],
  [/llama3\.2/, { about: 'Small general model' }],
];

export function noteFor(model: string): ModelNote | undefined {
  // An altered copy of a model has not been tested, so it gets no score.
  return NOTES.find(([pattern]) => pattern.test(model.toLowerCase()))?.[1];
}

export interface Comparison {
  name: string;
  value: number;
  /** The model that is being described */
  self?: boolean;
}

/** A model's score between the nearest well-known models and the best one, from low to high. */
export function compareScore({ value, test }: NonNullable<ModelNote['score']>, name: string): { words: string; rows: Comparison[] } {
  const others = test.known.filter(([known, score]) => !(score === value && name.toLowerCase().includes(known.toLowerCase().replace(/ /g, '-').replace(/(\d)\.(\d)/g, '$1-$2'))));
  const same = others.find(([, score]) => score === value);
  const below = others.filter(([, score]) => score < value).at(-1);
  const above = others.find(([, score]) => score > value);
  const words = same
    ? `Scores the same as ${same[0]}`
    : above && below
      ? `Scores between ${below[0]} and ${above[0]}`
      : above
        ? `Scores below ${above[0]}`
        : 'Scores above every model compared here';
  const shown = new Map<string, number>([below, same, above, others.at(-1)].flatMap((row) => (row ? [row] : [])));
  const rows: Comparison[] = [...shown].map(([known, score]) => ({ name: known, value: score }));
  return { words, rows: [...rows, { name, value, self: true }].sort((a, b) => a.value - b.value) };
}
