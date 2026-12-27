import path from 'node:path';
import type { SearchService, SearchServiceState, WebSource } from '../shared/types.js';
import { SecretFile } from './secrets.js';
import { DATA_DIR } from './store.js';

/** A search service that the person chose. The free search needs no key, but it is often blocked. */

interface Saved {
  service?: SearchService;
  /** The person's own SearXNG */
  address?: string;
  keys?: Partial<Record<SearchService, string>>;
}
const file = new SecretFile<Saved>(path.join(DATA_DIR, 'search.json'));

export function searchState(): SearchServiceState {
  const { service = 'free', address = '', keys = {} } = file.read();
  return { service, address, hasKey: { brave: Boolean(keys.brave), tavily: Boolean(keys.tavily) } };
}

export function saveSearch(change: { service: SearchService; address?: string; key?: string }): SearchServiceState {
  const old = file.read();
  const { service, key } = change;
  const next: Saved = { service, address: change.address ?? old.address, keys: { ...old.keys, ...(key && { [service]: key }) } };
  if ((service === 'brave' || service === 'tavily') && !next.keys?.[service]) throw new Error('Paste the key of this service.');
  if (service === 'searxng') {
    const url = URL.canParse(next.address ?? '') ? new URL(next.address!) : undefined;
    if (!url || !/^https?:$/.test(url.protocol) || url.username) throw new Error('Type the address of your SearXNG, such as http://127.0.0.1:8888.');
    next.address = url.href.replace(/[?#].*$/, '').replace(/\/+$/, '');
  }
  file.write(next);
  return searchState();
}

export function forgetSearchKey(service: 'brave' | 'tavily'): SearchServiceState {
  const old = file.read();
  file.write({ ...old, service: old.service === service ? 'free' : old.service, keys: { ...old.keys, [service]: undefined } });
  return searchState();
}

const NAMES: Record<SearchService, string> = { free: 'The free search', brave: 'Brave Search', tavily: 'Tavily', searxng: 'Your SearXNG' };

/** The results of the chosen service, or undefined when the person uses the free search. */
export async function searchWithService(query: string, limit: number): Promise<{ sources: WebSource[]; provider: string } | undefined> {
  const { service = 'free', address, keys = {} } = file.read();
  if (service === 'free') return undefined;
  const signal = AbortSignal.timeout(12_000);
  let request: [string, RequestInit];
  if (service === 'brave') {
    request = [`https://api.search.brave.com/res/v1/web/search?${new URLSearchParams({ q: query.slice(0, 400), count: String(limit) })}`, { headers: { Accept: 'application/json', 'X-Subscription-Token': keys.brave ?? '' } }];
  } else if (service === 'tavily') {
    request = ['https://api.tavily.com/search', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keys.tavily ?? ''}` }, body: JSON.stringify({ query: query.slice(0, 400), max_results: limit }) }];
  } else {
    request = [`${address}/search?${new URLSearchParams({ q: query, format: 'json' })}`, { headers: { Accept: 'application/json' } }];
  }
  const response = await fetch(request[0], { ...request[1], signal }).catch(() => {
    throw new Error(`${NAMES[service]} can’t be reached.`);
  });
  if (response.status === 401 || (response.status === 403 && service !== 'searxng')) throw new Error(`${NAMES[service]} does not accept your key. Check it in Settings.`);
  if (response.status === 403) throw new Error('Your SearXNG does not give out results as data. Add “json” to search.formats in its settings.');
  if (response.status === 429 || response.status === 432) throw new Error(`You used up what ${NAMES[service]} allows for now.`);
  if (!response.ok) throw new Error(`${NAMES[service]} answered with an error (${response.status}).`);
  return { sources: readResults(service, await response.json()).slice(0, limit), provider: service };
}

/** All three give a title, an address and a few words, under different names. */
export function readResults(service: SearchService, data: unknown): WebSource[] {
  const body = (data ?? {}) as { results?: unknown; web?: { results?: unknown } };
  const list = service === 'brave' ? body.web?.results : body.results;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item: Record<string, unknown>): WebSource[] => {
    const url = String(item.url ?? '');
    if (!/^https?:\/\//.test(url) || !URL.canParse(url)) return [];
    const plain = (text: unknown, limit: number) => String(text ?? '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, ' ').trim().slice(0, limit);
    return [{ title: plain(item.title, 140) || url, url, snippet: plain(item.description ?? item.content, 500), domain: new URL(url).hostname.replace(/^www\./, '') }];
  });
}
