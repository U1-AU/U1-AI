import os from 'node:os';
import { fitsMemory } from '../shared/models.js';
import type { HubFilter } from '../shared/modelTags.js';
import type { HuggingFaceDetails, HuggingFaceFile, HuggingFaceModel, HuggingFaceSort } from '../shared/types.js';

/** The parts of Hugging Face's answer that U1 reads. Any of them can be missing. */
interface HubEntry {
  id?: string;
  author?: string;
  downloads?: number;
  likes?: number;
  trendingScore?: number;
  lastModified?: string;
  tags?: string[];
  pipeline_tag?: string;
  gated?: false | 'auto' | 'manual';
  gguf?: { total?: number; architecture?: string; context_length?: number; chat_template?: string };
  cardData?: { license?: unknown; license_name?: unknown };
  siblings?: Array<{ rfilename?: string; size?: number }>;
}

const FIELDS = ['author', 'downloads', 'gated', 'gguf', 'lastModified', 'likes', 'pipeline_tag', 'tags', 'trendingScore'];
const SORTS: Record<HuggingFaceSort, string> = {
  trending: 'trendingScore',
  downloads: 'downloads',
  likes: 'likes',
  newest: 'lastModified',
};
const FILTERS: Record<HubFilter, [string, string]> = {
  uncensored: ['filter', 'uncensored'],
  obliterated: ['filter', 'abliterated'],
  heretic: ['filter', 'heretic'],
  vision: ['pipeline_tag', 'image-text-to-text'],
  reasoning: ['filter', 'reasoning'],
  code: ['filter', 'code'],
  roleplay: ['filter', 'roleplay'],
};
/** Tags about how Hugging Face stores a model, which say nothing about the model */
const NOISE = /^(?:arxiv|region|license|base_model:(?!finetune:|adapter:|merge:)|doi|dataset|deploy|endpoints_compatible|autotrain_compatible|gguf|transformers|safetensors|llama\.?-?cpp|us|imatrix|conversational)/;
/** A 4-bit file takes about 0.6 bytes for each parameter. */
const BYTES_PER_PARAMETER = 0.6;

/** Kinds of model that make pictures, sound or video, or write down speech. Ollama cannot chat with them. */
const NOT_CHAT = /^(?:text-to-(?!text)|text-to-speech|automatic-speech|audio-(?!text-to-text)|voice-|unconditional-|(?:image|video)-to-(?!text)|image-(?:segmentation|classification|feature)|depth-|object-detection|mask-)/;
/** An addition to a model, which does nothing on its own */
const ADDITION = /(?:^|[-_/.])lora(?=$|[-_.])/i;
/** Not even an uncompressed model takes more bytes than this for each parameter. */
const MOST_BYTES_PER_PARAMETER = 5;

/** Whether Ollama can hold a conversation with it, or use it for search */
export const isChatModel = (entry: HubEntry & { id: string }) =>
  !NOT_CHAT.test(entry.pipeline_tag ?? '') && !ADDITION.test(entry.id) && entry.gguf?.architecture !== 'controlvector';

async function ask<T>(path: string): Promise<T> {
  const response = await fetch(`https://huggingface.co/api/models${path}`, { signal: AbortSignal.timeout(8000) });
  if (response.status === 401 || response.status === 404) throw new Error('Hugging Face has no public model with that name.');
  if (response.status === 429) throw new Error('Hugging Face is getting too many requests from your network. Try again in a minute.');
  if (!response.ok) throw new Error(`Hugging Face answered with an error (${response.status}). Try again in a minute.`);
  return (await response.json()) as T;
}

/** Billions of parameters, from a name such as "Qwen3.5-9B" or "Mixtral-8x7B" */
function sizeInName(name: string): number {
  const [, experts, size, unit] = name.match(/(?:^|[-_/])(?:(\d+)x)?(\d+(?:\.\d+)?)(b|m)(?=$|[-_.])/i) ?? [];
  return size ? (Number(experts ?? 1) * Number(size)) / (unit.toLowerCase() === 'm' ? 1000 : 1) : 0;
}

const LANGUAGES = new Intl.DisplayNames('en', { type: 'language' });
const isLanguage = (code: string) => /^[a-z]{2}$/.test(code) && LANGUAGES.of(code) !== code;

export function readEntry(entry: HubEntry & { id: string }): HuggingFaceModel {
  const [owner, ...rest] = entry.id.split('/');
  const tags = entry.tags ?? [];
  const after = (start: string) => tags.find((tag) => tag.startsWith(start))?.slice(start.length);
  const template = entry.gguf?.chat_template ?? '';
  // A repository can hold a small helper file next to the model, so the count may be of the wrong file.
  const sizeB = Math.max(sizeInName(entry.id), (entry.gguf?.total ?? 0) / 1e9);
  const licence = after('license:') ?? entry.cardData?.license;
  const licenceName = licence === 'other' ? (entry.cardData?.license_name ?? 'other') : licence;
  return {
    id: entry.id,
    author: entry.author ?? owner,
    name: rest.join('/'),
    downloads: entry.downloads ?? 0,
    likes: entry.likes ?? 0,
    trendingScore: entry.trendingScore === undefined ? undefined : Math.round(entry.trendingScore),
    updatedAt: entry.lastModified,
    tags: tags.filter((tag) => !NOISE.test(tag) && !isLanguage(tag)),
    pipelineTag: entry.pipeline_tag,
    gated: Boolean(entry.gated),
    capabilities: [
      ...(/\btools\b/.test(template) ? ['tools'] : []),
      ...(/<think>|enable_thinking|reasoning_effort/.test(template) ? ['thinking'] : []),
      ...(entry.siblings?.some((file) => /mmproj/i.test(file.rfilename ?? '')) ? ['vision'] : []),
    ],
    sizeB: sizeB >= 0.05 ? Number(sizeB.toPrecision(3)) : undefined,
    maxContext: entry.gguf?.context_length,
    licence: typeof licenceName === 'string' ? licenceName : undefined,
    madeFrom: tags.find((tag) => /^base_model:[^:]+$/.test(tag))?.slice('base_model:'.length),
    languages: tags.filter(isLanguage),
    pullRef: `hf.co/${entry.id}:Q4_K_M`,
  };
}

/** The sizes that a model comes in, smallest first. */
export function readFiles(id: string, siblings: NonNullable<HubEntry['siblings']>): HuggingFaceFile[] {
  const models = new Map<string, number>();
  for (const { rfilename = '', size = 0 } of siblings) {
    // Picture readers and measurements come with the model, and are not models.
    if (!/\.gguf$/i.test(rfilename) || /mmproj|imatrix/i.test(rfilename) || ADDITION.test(rfilename)) continue;
    // A large model is split into parts, which are downloaded together.
    const whole = rfilename.replace(/^.*\//, '').replace(/(?:-\d{5}-of-\d{5})?\.gguf$/i, '');
    models.set(whole, (models.get(whole) ?? 0) + size);
  }
  const files = new Map<string, HuggingFaceFile>();
  for (const [whole, sizeBytes] of models) {
    const quant = whole.match(/(?:UD-)?(?:I?Q\d(?:_[A-Z0-9]+)*|BF16|F16|F32)$/i)?.[0].toUpperCase();
    const label = quant ?? whole;
    // Next to the model there can be a small helper with the same compression.
    if ((files.get(label)?.sizeBytes ?? -1) >= sizeBytes) continue;
    files.set(label, { quant: label, sizeBytes, pullRef: `hf.co/${id}:${quant ?? `${whole}.gguf`}` });
  }
  return [...files.values()].sort((a, b) => a.sizeBytes - b.sizeBytes);
}

/** The size of an ordinary download: 4-bit where there is one, or else the middle of the list. */
const ordinaryBytes = (files: HuggingFaceFile[]) =>
  (files.find((file) => file.quant === 'Q4_K_M') ?? files[Math.floor(files.length / 2)])?.sizeBytes;

/** Leaves out a parameter count that the files show to be of some small helper. */
export function withoutWrongSize(model: HuggingFaceModel, files: HuggingFaceFile[]): HuggingFaceModel {
  const bytes = ordinaryBytes(files);
  const wrong = bytes && model.sizeB && !sizeInName(model.id) && bytes > model.sizeB * 1e9 * MOST_BYTES_PER_PARAMETER;
  return wrong ? { ...model, sizeB: undefined } : model;
}

const measured = new Map<string, { at: number; files: HuggingFaceFile[] }>();
const HOUR = 3_600_000;

async function filesOf(id: string): Promise<HuggingFaceFile[]> {
  const known = measured.get(id);
  if (known && Date.now() - known.at < HOUR) return known.files;
  const entry = await ask<HubEntry>(`/${id}?blobs=true`);
  const files = readFiles(id, entry.siblings ?? []);
  if (measured.size > 500) measured.clear();
  measured.set(id, { at: Date.now(), files });
  return files;
}

/** A count below this can be of a helper file, so it is checked against the files. */
const DOUBTFUL_BELOW = 3;

/** The model, or nothing when it is too large. Looks up its files only when the stated size is in doubt. */
async function ifItFits(model: HuggingFaceModel, fitsOnly: boolean): Promise<HuggingFaceModel | undefined> {
  const fits = (bytes: number) => !fitsOnly || (bytes > 0 && fitsMemory(bytes, os.totalmem()));
  const stated = fits((model.sizeB ?? 0) * 1e9 * BYTES_PER_PARAMETER) ? model : undefined;
  if (sizeInName(model.id) || (model.sizeB ?? 0) >= DOUBTFUL_BELOW) return stated;
  const files = await filesOf(model.id).catch(() => undefined);
  if (!files) return stated;
  const bytes = ordinaryBytes(files);
  return bytes && fits(bytes) ? withoutWrongSize(model, files) : undefined;
}

const searches = new Map<string, { at: number; entries: HubEntry[] }>();
const FIVE_MINUTES = 300_000;

/** Typing the same words again does not ask Hugging Face again. */
async function askSearch(params: string): Promise<HubEntry[]> {
  const known = searches.get(params);
  if (known && Date.now() - known.at < FIVE_MINUTES) return known.entries;
  const entries = await ask<HubEntry[]>(`?${params}`);
  if (searches.size > 50) searches.clear();
  searches.set(params, { at: Date.now(), entries });
  return entries;
}

/** Models that Ollama can run, from Hugging Face's own search. */
export async function searchHub({
  query = '',
  limit = 24,
  fitsOnly = true,
  sort = 'trending',
  filters = [],
}: {
  query?: string;
  limit?: number;
  fitsOnly?: boolean;
  sort?: HuggingFaceSort;
  filters?: HubFilter[];
}): Promise<HuggingFaceModel[]> {
  const params = new URLSearchParams([
    ['filter', 'gguf'],
    ...filters.map((id) => FILTERS[id]),
    ['sort', SORTS[sort]],
    ['direction', '-1'],
    ['limit', fitsOnly ? '100' : String(Math.min(100, limit * 2))],
    ...FIELDS.map((field): [string, string] => ['expand', field]),
  ]);
  if (query.trim()) params.set('search', query.trim());
  const entries = await askSearch(String(params));
  const models = entries
    .filter((entry): entry is HubEntry & { id: string } => Boolean(entry.id?.includes('/')))
    .filter(isChatModel)
    .map(readEntry);
  const found: HuggingFaceModel[] = [];
  for (let start = 0; start < models.length && found.length < limit; start += limit) {
    const checked = await Promise.all(models.slice(start, start + limit).map((model) => ifItFits(model, fitsOnly)));
    found.push(...checked.filter((model) => model !== undefined));
  }
  return found.slice(0, limit);
}

/** One model, with the sizes that it can be downloaded in. */
export async function readHub(repo: string): Promise<HuggingFaceDetails> {
  const id = repo.trim().replace(/^(?:https?:\/\/)?(?:www\.)?(?:hf\.co|huggingface\.co)\//i, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(id)) throw new Error('That is not the name of a Hugging Face model.');
  const entry = await ask<HubEntry>(`/${id}?blobs=true`);
  const files = readFiles(id, entry.siblings ?? []);
  return { model: withoutWrongSize(readEntry({ ...entry, id: entry.id ?? id }), files), files };
}
