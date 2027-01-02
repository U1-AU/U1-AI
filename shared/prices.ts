import { runsOnline } from './models.js';

/** US dollars per million tokens. */
interface Price {
  read: number;
  /** Reading what an earlier request already sent */
  cached: number;
  /** Reading for the first time and keeping it for the next request */
  cacheWrite: number;
  write: number;
  /** Reading pictures, where that has its own price */
  readImages?: number;
  /** Long requests cost more. The factors are for everything read and everything written. */
  long?: { above: number; read: number; write: number };
}

export interface TokenUse {
  /** Every token read, cached ones included */
  read: number;
  cached?: number;
  cacheWrite?: number;
  /** The part of `read` that is pictures */
  readImages?: number;
  written: number;
  fast?: boolean;
  /** What the company itself says this request cost */
  charged?: number;
}

const claude = (read: number, cached: number, write: number, long?: Price['long']): Price => ({ read, cached, cacheWrite: read * 1.25, write, long });
const gemini = (read: number, cached: number, write: number, long?: Price['long']): Price => ({ read, cached, cacheWrite: read, write, long });
const gpt = (read: number, cached: number, write: number): Price => ({ read, cached, cacheWrite: read * 1.25, write, long: { above: 272_000, read: 2, write: 1.5 } });

/**
 * From the public price pages on 22 December 2026:
 * platform.claude.com/docs/en/about-claude/pricing, developers.openai.com/api/docs/pricing and
 * ai.google.dev/gemini-api/docs/pricing (copies from the autumn). Two Gemini Flash models have their price of
 * January 2027, which is double the introductory one. OpenRouter says with each answer what it cost.
 * A model that is not here has no cost in Analytics, instead of a guess.
 */
const PRICES: Array<[RegExp, Price]> = [
  [/^anthropic:claude-(fable|mythos)-5-2$/, claude(8, 0.2, 40)],
  [/^anthropic:claude-(fable|mythos)-5-1$/, claude(10, 0.25, 50)],
  [/^anthropic:claude-(fable|mythos)-5$/, claude(10, 1, 50)],
  [/^anthropic:claude-opus-5-[56]$/, claude(4, 0.2, 20)],
  [/^anthropic:claude-opus-(5|4-[5-8])(-\d{8})?$/, claude(5, 0.5, 25)],
  [/^anthropic:claude-sonnet-5-[56]$/, claude(2, 0.1, 10)],
  [/^anthropic:claude-sonnet-5$/, claude(2, 0.2, 10)],
  [/^anthropic:claude-sonnet-4-[56](-\d{8})?$/, claude(3, 0.3, 15)],
  [/^anthropic:claude-haiku-5-5$/, claude(0.1, 0.01, 0.5, { above: 100_000, read: 5, write: 5 })],
  [/^anthropic:claude-haiku-4-5(-\d{8})?$/, claude(1, 0.1, 5)],
  [/^openai:gpt-6\.3-astra$/, gpt(8, 0.4, 40)],
  [/^openai:gpt-6\.2-sol$/, gpt(2, 0.1, 10)],
  [/^openai:gpt-6\.1-terra$/, gpt(1, 0.05, 5)],
  [/^openai:gpt-6-luna$/, gpt(0.1, 0.01, 0.5)],
  [/^google:gemini-4-argon$/, gemini(4, 0.2, 20)],
  [/^google:gemini-3\.[68]-flash$/, gemini(1.5, 0.15, 7.5)],
  [/^google:gemini-3\.5-flash$/, gemini(1.5, 0.15, 9)],
  [/^google:gemini-3\.5-flash-lite$/, gemini(0.3, 0.03, 2.5)],
  [/^google:gemini-3\.1-pro-preview$/, gemini(2, 0.2, 12, { above: 200_000, read: 2, write: 1.5 })],
  [/^google:gemini-3\.1-flash-lite$/, gemini(0.25, 0.025, 1.5)],
  [/^google:gemini-2\.5-pro$/, gemini(1.25, 0.125, 10, { above: 200_000, read: 2, write: 1.5 })],
  [/^google:gemini-2\.5-flash$/, gemini(0.3, 0.03, 2.5)],
  [/^google:gemini-2\.5-flash-lite$/, gemini(0.1, 0.01, 0.4)],
  // Nano Banana 3 list pricing (Google, 2027-01-02); actual image/text split
  // is estimated in the image adapter, which supplies charged usage.
  [/^google:gemini-nano-banana-3$/, gemini(1.5,1.5,30)],
  [/^openai:gpt-image-2\.6-(sunburst|flare)$/, { read: 5, cached: 5, cacheWrite: 5, readImages: 8, write: 30 }],
];

/** What one request cost in US dollars: 0 on this computer, undefined when the price is not known. */
export function costOf(model: string, use: TokenUse): number | undefined {
  if (!runsOnline(model)) return 0;
  if (use.charged !== undefined) return use.charged;
  const price = PRICES.find(([pattern]) => pattern.test(model))?.[1];
  if (!price) return undefined;
  const long = price.long && use.read > price.long.above ? price.long : { read: 1, write: 1 };
  const cached = use.cached ?? 0;
  const cacheWrite = use.cacheWrite ?? 0;
  const images = price.readImages === undefined ? 0 : (use.readImages ?? 0);
  const fresh = Math.max(0, use.read - cached - cacheWrite - images);
  const reading = (images * (price.readImages ?? 0) + fresh * price.read + cached * price.cached + cacheWrite * price.cacheWrite) * long.read;
  // Both companies charge double for their fast mode.
  return ((reading + use.written * price.write * long.write) * (use.fast ? 2 : 1)) / 1_000_000;
}

/** Whether the cost of an answer will be known, so that a limit can be kept. */
export const hasPrice = (model: string) => model.startsWith('openrouter:') || costOf(model, { read: 1, written: 1 }) !== undefined;

export const money = (dollars: number) => (dollars < 0.01 ? 'under 1 US cent' : `$${dollars.toFixed(2)} US`);
