import dns from 'node:dns/promises';
import net from 'node:net';
import { guardedOutboundFetch } from './outboundFetch.js';
import { isPrivateAddress } from './addresses.js';
import { searchWithService } from './searchService.js';
import type { WebSource } from '../shared/types.js';

const USER_AGENT = 'U1AiLocalStudio/1.0 (+local-desktop-research)';

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function stripTags(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function getDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are allowed.');
  }
  // A trailing dot names the same host, so "localhost." is checked as "localhost".
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Local or internal hostnames are blocked for safety.');
  }
  if (isPrivateAddress(host)) throw new Error('Private or loopback IP addresses are blocked.');
  if (net.isIP(host.replace(/^\[|\]$/g, ''))) return parsed;
  const records = await dns.lookup(host, { all: true });
  if (!records.length) {
    throw new Error(`Could not resolve hostname: ${host}`);
  }
  for (const rec of records) {
    if (isPrivateAddress(rec.address)) {
      throw new Error('Target URL resolved to a private or loopback IP address.');
    }
  }
  return parsed;
}

function unwrapDdgHref(rawHref: string): string {
  const decoded = decodeEntities(rawHref.trim());
  if (decoded.startsWith('//')) {
    try {
      const full = new URL(`https:${decoded}`);
      const uddg = full.searchParams.get('uddg');
      if (uddg) return decodeURIComponent(uddg);
      return full.toString();
    } catch {
      return '';
    }
  }
  try {
    const full = new URL(decoded, 'https://duckduckgo.com');
    const uddg = full.searchParams.get('uddg');
    if (uddg) return decodeURIComponent(uddg);
    if (full.protocol === 'http:' || full.protocol === 'https:') {
      return full.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function parseDdgLite(html: string, limit: number): WebSource[] {
  const results: WebSource[] = [];
  const linkRe = /<a[^>]*class=["'][^"']*result-link[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRe = /<td[^>]*class=["'][^"']*result-snippet[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi;

  const links: Array<{ url: string; title: string }> = [];
  let lm: RegExpExecArray | null;
  while ((lm = linkRe.exec(html)) !== null && links.length < limit * 2) {
    const url = unwrapDdgHref(lm[1]);
    const title = stripTags(lm[2]);
    if (url && title && /^https?:\/\//i.test(url)) {
      links.push({ url, title });
    }
  }

  const snippets: string[] = [];
  let sm: RegExpExecArray | null;
  while ((sm = snippetRe.exec(html)) !== null && snippets.length < limit * 2) {
    snippets.push(stripTags(sm[1]));
  }

  const seen = new Set<string>();
  for (let i = 0; i < links.length && results.length < limit; i += 1) {
    const { url, title } = links[i];
    if (seen.has(url)) continue;
    seen.add(url);
    results.push({
      title: title.slice(0, 140),
      url,
      snippet: (snippets[i] || '').slice(0, 320),
      domain: getDomain(url),
    });
  }
  return results;
}

function parseDdgHtml(html: string, limit: number): WebSource[] {
  const results: WebSource[] = [];
  const blockRe = /<a[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>[\s\S]{0,1200}?(?:<a[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/a>|<div[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/div>)?/gi;
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(html)) !== null && results.length < limit) {
    const url = unwrapDdgHref(m[1]);
    const title = stripTags(m[2]);
    const snippet = stripTags(m[3] || m[4] || '');
    if (!url || !title || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    results.push({
      title: title.slice(0, 140),
      url,
      snippet: snippet.slice(0, 320),
      domain: getDomain(url),
    });
  }
  return results;
}

function looksBlocked(html: string): boolean {
  const sample = html.slice(0, 6000).toLowerCase();
  return (
    sample.includes('anomaly-modal') ||
    sample.includes('captcha') ||
    sample.includes('verify you are human') ||
    sample.includes('bots use duckduckgo')
  );
}

async function searchHackerNews(query: string, limit: number): Promise<WebSource[]> {
  try {
    const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=${limit}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      hits?: Array<{ title?: string; url?: string; story_text?: string; objectID?: string; points?: number }>;
    };
    return (data.hits ?? [])
      .filter((h) => h.title && (h.url || h.objectID))
      .slice(0, limit)
      .map((h) => {
        const target = h.url || `https://news.ycombinator.com/item?id=${h.objectID}`;
        return {
          title: (h.title || '').slice(0, 140),
          url: target,
          snippet: stripTags(h.story_text || `Tech discussion (${h.points ?? 0} pts on Hacker News)`).slice(0, 280),
          domain: getDomain(target),
        };
      });
  } catch {
    return [];
  }
}

async function searchWikipedia(query: string, limit: number): Promise<WebSource[]> {
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=${limit}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: { search?: Array<{ title: string; snippet: string; pageid: number }> };
    };
    return (data.query?.search ?? []).slice(0, limit).map((item) => {
      const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`;
      return {
        title: item.title,
        url: pageUrl,
        snippet: stripTags(item.snippet || '').slice(0, 280),
        domain: 'wikipedia.org',
      };
    });
  } catch {
    return [];
  }
}

export async function searchWeb(
  query: string,
  limit = 6,
): Promise<{ sources: WebSource[]; provider: string; warning?: string }> {
  const clean = query.trim();
  if (!clean) return { sources: [], provider: 'none' };
  const max = Math.max(1, Math.min(limit, 10));

  let problem = '';
  try {
    const chosen = await searchWithService(clean, max);
    if (chosen?.sources.length) return chosen;
  } catch (error) {
    problem = `${error instanceof Error ? error.message : String(error)} U1 used the free search instead.`;
  }

  // Primary keyless web search via DuckDuckGo Lite
  let ddgBlocked = false;
  try {
    const res = await fetch('https://lite.duckduckgo.com/lite/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': USER_AGENT,
      },
      body: new URLSearchParams({ q: clean }).toString(),
      signal: AbortSignal.timeout(9000),
    });
    if (res.ok) {
      const html = await res.text();
      if (looksBlocked(html)) {
        ddgBlocked = true;
      } else {
        const parsed = parseDdgLite(html, max);
        if (parsed.length > 0) {
          return { sources: parsed, provider: 'duckduckgo-lite', warning: problem || undefined };
        }
      }
    }
  } catch {
    // try HTML fallback below
  }

  // Secondary DuckDuckGo HTML endpoint (skip if Lite already signalled a bot gate)
  if (!ddgBlocked) {
    try {
      const res = await fetch(
        `https://html.duckduckgo.com/html/?q=${encodeURIComponent(clean)}`,
        {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(9000),
        },
      );
      if (res.ok) {
        const html = await res.text();
        if (looksBlocked(html)) {
          ddgBlocked = true;
        } else {
          const parsed = parseDdgHtml(html, max);
          if (parsed.length > 0) {
            return { sources: parsed, provider: 'duckduckgo-html', warning: problem || undefined };
          }
        }
      }
    } catch {
      // fall through to public JSON APIs
    }
  }

  // Clean public JSON API fallbacks (Wikipedia + Hacker News Algolia)
  const [wiki, hn] = await Promise.all([
    searchWikipedia(clean, Math.ceil(max / 2)),
    searchHackerNews(clean, Math.ceil(max / 2)),
  ]);
  const merged = [...hn, ...wiki].slice(0, max);
  return {
    sources: merged,
    provider: merged.length > 0 ? 'hn+wikipedia' : 'none',
    warning:
      [problem, ddgBlocked && 'The free search is blocked right now, so these results are only from Wikipedia and Hacker News. Choose a search service in Settings for the whole web.']
        .filter(Boolean)
        .join(' ') || undefined,
  };
}

export async function fetchPageText(
  rawUrl: string,
  maxChars = 8000,
  redirects = 5,
): Promise<{ url: string; title: string; text: string; truncated: boolean }> {
  const safeUrl = await assertSafePublicUrl(rawUrl);
  const res = await guardedOutboundFetch(safeUrl.toString(), {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9',
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });

  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get('location');
    if (loc) {
      void res.body?.cancel().catch(() => {});
      if (!redirects) throw new Error('This page keeps sending visitors on to another address.');
      return fetchPageText(new URL(loc, safeUrl).toString(), maxChars, redirects - 1);
    }
  }

  if (!res.ok) {
    void res.body?.cancel().catch(() => {});
    throw new Error(`HTTP ${res.status} fetching ${safeUrl.hostname}`);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!/text|json|xml|javascript/.test(contentType) && contentType !== '') {
    void res.body?.cancel().catch(() => {});
    throw new Error(`Unsupported content type: ${contentType}`);
  }

  const reader = res.body?.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  const maxBytes = 512_000;
  if (reader) {
    while (totalBytes < maxBytes) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      totalBytes += value.byteLength;
    }
    reader.cancel().catch(() => {});
  }
  const rawBody = new TextDecoder().decode(Buffer.concat(chunks));
  const titleMatch = rawBody.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]).slice(0, 140) : safeUrl.hostname;
  const text = contentType.includes('json') ? rawBody : stripTags(rawBody);
  const truncated = text.length > maxChars;
  return {
    url: safeUrl.toString(),
    title,
    text: text.slice(0, maxChars),
    truncated,
  };
}
