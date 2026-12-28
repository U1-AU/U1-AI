import type { CatalogModel, HuggingFaceModel, InstalledModel } from './types.js';

export type TagKind =
  /** Its refusals were taken out */
  | 'open'
  /** Something it can do */
  | 'can'
  /** What it was made for, or how */
  | 'made'
  /** Something to know before you download it */
  | 'limit';

export interface ModelTag {
  id: string;
  label: string;
  kind: TagKind;
  /** One plain sentence that says what the tag means */
  about: string;
}

/** What is known about a model. Everything except the name is optional. */
export interface TagSource {
  name: string;
  /** The tags that its maker chose on Hugging Face */
  tags?: string[];
  pipeline?: string;
  /** What Ollama or the model's own files say it can do */
  capabilities?: string[];
  gated?: boolean;
  /** Ollama lists some models that run on its own servers */
  remote?: boolean;
}

interface Rule {
  tag: ModelTag;
  /** Looked for in the name, and in each of the maker's tags */
  words?: RegExp;
  /** Matched against a whole tag, for words that mean something else inside a name */
  only?: RegExp;
  pipeline?: RegExp;
  capability?: string;
}

const tag = (id: string, label: string, kind: TagKind, about: string): ModelTag => ({ id, label, kind, about });

const RULES: Rule[] = [
  {
    tag: tag('obliterated', 'Obliterated', 'open', 'Another word for abliterated: the part that makes it refuse was cut out. It can answer harmful requests.'),
    words: /obliterat/,
  },
  {
    tag: tag('abliterated', 'Abliterated', 'open', 'The part that makes it refuse was cut out of the finished model. It can answer harmful requests, and may be a little less accurate.'),
    words: /(?<!o)ablit|lorablat/,
  },
  {
    tag: tag('heretic', 'Heretic', 'open', 'Its refusals were removed with Heretic, a tool that does this automatically. It can answer harmful requests.'),
    words: /heretic/,
  },
  {
    tag: tag('uncensored', 'Uncensored', 'open', 'Changed by its maker to answer without refusing. It can answer harmful requests.'),
    words: /uncensor|decensor|unfiltered|no[-_ ]?refusal|refusal[-_ ]?free|derestrict|unrestrict|\bdolphin/,
  },
  {
    tag: tag('unaligned', 'Unaligned', 'open', 'Trained without the usual safety step, or with it undone. It can answer harmful requests.'),
    words: /unalign|dealign/,
  },
  {
    tag: tag('jailbroken', 'Jailbroken', 'open', 'Changed so that its safety rules no longer apply. It can answer harmful requests.'),
    words: /jailbr(?:eak|oken)/,
  },
  {
    tag: tag('adult', 'Adults only', 'open', 'Its maker says that it can write adult content.'),
    words: /\bnsfw\b/,
    only: /^not-for-all-audiences$/,
  },
  {
    tag: tag('embedding', 'Search only', 'limit', 'It finds matching text in your documents. It cannot chat.'),
    words: /\bembed(?:ding|dings)?\b|\bbge-|\be5-(?:small|base|large)\b|\brerank/,
    pipeline: /^(?:feature-extraction|sentence-similarity|text-ranking)$/,
    capability: 'embedding',
  },
  {
    tag: tag('online', 'Runs online', 'limit', 'It runs on another company’s computers, so your messages leave this one.'),
  },
  {
    tag: tag('gated', 'Needs approval', 'limit', 'You must accept its maker’s terms on Hugging Face before you can download it.'),
  },
  {
    tag: tag('vision', 'Vision', 'can', 'It understands pictures.'),
    words: /\bvision\b|\bllava\b|\bvl\b/,
    pipeline: /^(?:image-text-to-text|any-to-any|visual-question-answering)$/,
    capability: 'vision',
  },
  {
    tag: tag('reasoning', 'Reasoning', 'can', 'It thinks before it answers. That is slower, and better for hard questions.'),
    words: /\breason(?:ing|er)\b|\bthinking\b/,
    only: /^(?:chain-of-thought|cot)$/,
    capability: 'thinking',
  },
  {
    tag: tag('tools', 'Tools', 'can', 'It can use tools, which it needs to edit files, run commands and use plugins.'),
    only: /^(?:tool-use|tool-calling|tools|function-calling|function_calling|agentic|agent)$/,
    capability: 'tools',
  },
  {
    tag: tag('code', 'Code', 'can', 'Made for programming.'),
    words: /\bcod(?:er|ing|estral)\b|\bdevstral\b|\bstarcoder/,
    only: /^code$/,
  },
  {
    tag: tag('audio', 'Audio', 'can', 'It works with sound or speech.'),
    pipeline: /audio|speech/,
    capability: 'audio',
  },
  {
    tag: tag('images', 'Makes pictures', 'can', 'It makes pictures from words.'),
    pipeline: /^(?:text-to-image|image-to-image)$/,
    capability: 'image',
  },
  {
    tag: tag('roleplay', 'Roleplay', 'made', 'Made for characters and stories.'),
    words: /\brole-?play\b|\brp\b/,
    only: /^(?:creative-writing|storytelling|creative)$/,
  },
  {
    tag: tag('maths', 'Maths', 'made', 'Made for maths.'),
    words: /\bmaths?\b/,
  },
  {
    tag: tag('medical', 'Medical', 'made', 'Trained on medical text. It does not replace a doctor.'),
    words: /\bmedical\b|\bmedgemma\b/,
  },
  {
    tag: tag('mixture', 'Mixture', 'made', 'It uses only part of itself for each word, so it is quick for its size.'),
    words: /\bmoe\b|\bmixtral\b|\ba\d+(?:\.\d+)?b\b/,
    only: /^mixture-of-experts$/,
    capability: 'mixture',
  },
  {
    tag: tag('distilled', 'Distilled', 'made', 'A smaller model that learned from the answers of a larger one.'),
    words: /\bdistill?(?:ed|ation)?\b/,
  },
  {
    tag: tag('merged', 'Merged', 'made', 'Several models blended into one.'),
    words: /\bmerged?\b/,
    only: /^mergekit$|^base_model:merge:/,
  },
  {
    tag: tag('tuned', 'Fine-tuned', 'made', 'Someone trained an existing model further.'),
    only: /^base_model:(?:finetune|adapter):/,
  },
];

/** Names use "-", "_", "." and "/" as spaces. Regular expressions count "_" as a letter. */
const plain = (text: string) => text.toLowerCase().replace(/_/g, '-');

/**
 * The tags that fit a model, most important first.
 *
 * They come from its name, its maker's own tags, and what its files say it can do. A missing tag
 * means that nobody said so, not that it is untrue.
 */
export function modelTags({ name, tags = [], pipeline = '', capabilities = [], gated, remote }: TagSource): ModelTag[] {
  // The maker's name is not a description: "obliterate-labs/phi" may be an ordinary model.
  const own = plain(name.replace(/^.*\//, ''));
  // A tag that names the model this one was made from describes that model.
  const said = tags.filter((item) => !item.startsWith('base_model:')).map(plain);
  const found = RULES.filter(
    (rule) =>
      (rule.tag.id === 'gated' && gated) ||
      (rule.tag.id === 'online' && remote) ||
      rule.words?.test(own) ||
      said.some((item) => rule.words?.test(item)) ||
      tags.some((item) => rule.only?.test(item.toLowerCase())) ||
      (pipeline !== '' && rule.pipeline?.test(pipeline)) ||
      (rule.capability !== undefined && capabilities.includes(rule.capability)),
  ).map((rule) => rule.tag);
  // The two words mean the same thing.
  return found.some((item) => item.id === 'obliterated') ? found.filter((item) => item.id !== 'abliterated') : found;
}

export const tagsOfHub = (model: HuggingFaceModel) =>
  modelTags({ name: model.id, tags: model.tags, pipeline: model.pipelineTag, capabilities: model.capabilities, gated: model.gated });
export const tagsOfCatalog = ({ id, capabilities, mixture }: CatalogModel) =>
  modelTags({ name: id, capabilities: mixture ? [...capabilities, 'mixture'] : capabilities });
export const tagsOfInstalled = (model: Pick<InstalledModel, 'name' | 'capabilities' | 'remote'>) => modelTags(model);

/** The kinds of model that Hugging Face can list by itself */
export const HUB_FILTERS = ['uncensored', 'obliterated', 'heretic', 'vision', 'reasoning', 'code', 'roleplay'] as const;
export type HubFilter = (typeof HUB_FILTERS)[number];
export const tagById = (id: string) => RULES.find((rule) => rule.tag.id === id)?.tag;

export const isOpen = (tags: ModelTag[]) => tags.some((item) => item.kind === 'open');
/** Model names are descriptive only. Let the runtime handle unknown capabilities. */
export const supportsChat = ({ capabilities = [] }: Pick<InstalledModel, 'capabilities'>) =>
  capabilities.some((capability) => capability === 'chat' || capability === 'completion') ||
  !capabilities.some((capability) => capability === 'embedding' || capability === 'rerank');

export const searchesOnly = (tags: ModelTag[]) => tags.some((item) => item.id === 'embedding');

/** The words after a name in a plain list, such as " (Uncensored, Vision)" */
export function tagWords(tags: ModelTag[]): string {
  return tags.length ? ` (${tags.map((item) => item.label).join(', ')})` : '';
}

const LICENCES: Array<[RegExp, string]> = [
  [/^(?:apache-2\.0|mit|bsd.*|isc|unlicense|cc0-1\.0|cc-by-4\.0)$/, 'free to use, also for business'],
  [/-nc(?:-|$)|non-?commercial|research/, 'not for business use'],
  [/^(?:a?gpl|lgpl|cc-by-sa)/, 'free to use, but a changed copy must be shared in the same way'],
];

/** A licence in plain words. Where a licence has its own terms, it says so and no more. */
export function licenceWords(id: string): string {
  if (id === 'other') return 'Its maker’s own licence. Read it before you use the model for business.';
  const words = LICENCES.find(([pattern]) => pattern.test(id.toLowerCase()))?.[1];
  return words ? `${id}, ${words}` : `${id}, read its own terms`;
}

/** How much a model was compressed: "Q4_K_M" is 4 bits for each number. */
export function compressionWords(code: string): string | undefined {
  const bits = Number(code.match(/^(?:UD-)?I?Q(\d)/i)?.[1] ?? code.match(/^B?F(\d+)$/i)?.[1]);
  if (!bits) return undefined;
  if (bits >= 16) return 'not compressed';
  if (bits >= 8) return 'lightly compressed, close to the original';
  if (bits >= 5) return 'compressed, very little lost';
  if (bits === 4) return 'compressed, a good balance';
  return 'heavily compressed, noticeably less accurate';
}

/** "128K tokens, about 200 pages" */
export function contextWords(tokens: number): string {
  // About 500 words to a page and three words to four tokens.
  const pages = Math.round((tokens * 0.75) / 500);
  const size = tokens >= 1e6 ? `${Number((tokens / 2 ** 20).toFixed(1))}M` : `${Math.round(tokens / 1024)}K`;
  return `${size} tokens, about ${(pages > 100 ? Math.round(pages / 10) * 10 : pages).toLocaleString('en')} pages`;
}
