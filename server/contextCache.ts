// ---------------------------------------------------------------------------
// Project-Scoped Context Cache & Model-Specific Prompt Optimisation Metadata
// Covers U1-0015, U1-0215, U1-0601, U1-0602
// ---------------------------------------------------------------------------

const PROJECT_SCOPE_RE = /^project:[A-Za-z0-9._-]+$/;
const DEFAULT_MAX_ENTRIES = 128;
const DEFAULT_TTL_MS = 5 * 60 * 1000;

export type CacheScope = 'global' | `project:${string}`;

export function isValidCacheScope(scope: string): scope is CacheScope {
  return scope === 'global' || PROJECT_SCOPE_RE.test(scope);
}

export function assertValidCacheScope(scope: string): asserts scope is CacheScope {
  if (!isValidCacheScope(scope)) {
    throw new Error(
      `Invalid cache scope "${scope}". Scope must be "global" or "project:<id>" (alphanumeric, ".", "_", "-").`,
    );
  }
}

export interface ContextCacheOptions {
  /** Maximum number of live entries allowed inside each isolated scope bucket. */
  maxEntries?: number;
  /** Default time-to-live in milliseconds for cached entries. */
  defaultTtlMs?: number;
  /** Injectable clock source for deterministic expiry checks and tests. */
  now?: () => number;
}

export interface CacheSetOptions {
  ttlMs?: number;
  estimatedTokens?: number;
}

interface CacheEntry<T> {
  key: string;
  namespacedKey: string;
  value: T;
  estimatedTokens: number;
  createdAt: number;
  expiresAt: number;
  lastAccessedAt: number;
}

interface ScopeBucket<T> {
  entries: Map<string, CacheEntry<T>>;
  hits: number;
  misses: number;
  evictions: number;
  expirations: number;
  estimatedTokensSaved: number;
}

export interface CacheScopeStats {
  scope: CacheScope | 'all';
  size: number;
  maxEntries: number;
  hits: number;
  misses: number;
  evictions: number;
  expirations: number;
  estimatedTokensSaved: number;
  hitRate: number;
  scopes?: Record<string, Omit<CacheScopeStats, 'scopes'>>;
}

function estimateTokenCount(value: unknown): number {
  try {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    if (!serialized) return 0;
    return Math.ceil(serialized.length / 4);
  } catch {
    return 0;
  }
}

function computeHitRate(hits: number, misses: number): number {
  const total = hits + misses;
  return total === 0 ? 0 : Number((hits / total).toFixed(4));
}

function createEmptyBucket<T>(): ScopeBucket<T> {
  return {
    entries: new Map<string, CacheEntry<T>>(),
    hits: 0,
    misses: 0,
    evictions: 0,
    expirations: 0,
    estimatedTokensSaved: 0,
  };
}

/**
 * Project-scoped LRU + TTL prefix cache.
 *
 * Each scope (`global` or `project:<id>`) maintains its own isolated LRU bucket
 * and counters so Project A can never read, hit, observe, or cause eviction of
 * Project B's entries.
 */
export class ContextCache<T = unknown> {
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  private readonly now: () => number;
  private readonly buckets = new Map<CacheScope, ScopeBucket<T>>();

  constructor(options: ContextCacheOptions = {}) {
    const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    const defaultTtlMs = options.defaultTtlMs ?? DEFAULT_TTL_MS;

    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new Error('ContextCache maxEntries must be a positive integer.');
    }
    if (!Number.isFinite(defaultTtlMs) || defaultTtlMs <= 0) {
      throw new Error('ContextCache defaultTtlMs must be a positive finite number.');
    }

    this.maxEntries = maxEntries;
    this.defaultTtlMs = defaultTtlMs;
    this.now = options.now ?? (() => Date.now());
  }

  private getOrCreateBucket(scope: CacheScope): ScopeBucket<T> {
    let bucket = this.buckets.get(scope);
    if (!bucket) {
      bucket = createEmptyBucket<T>();
      this.buckets.set(scope, bucket);
    }
    return bucket;
  }

  private pruneExpired(bucket: ScopeBucket<T>, nowMs: number): void {
    for (const [key, entry] of bucket.entries) {
      if (nowMs >= entry.expiresAt) {
        bucket.entries.delete(key);
        bucket.expirations += 1;
      }
    }
  }

  private buildNamespacedKey(scope: CacheScope, key: string): string {
    return `${scope}\0${key}`;
  }

  private assertValidKey(key: string): void {
    if (typeof key !== 'string' || key.length === 0) {
      throw new Error('Cache key must be a non-empty string.');
    }
  }

  get(scope: CacheScope, key: string): T | undefined {
    assertValidCacheScope(scope);
    this.assertValidKey(key);

    const bucket = this.getOrCreateBucket(scope);
    const entry = bucket.entries.get(key);
    if (!entry) {
      bucket.misses += 1;
      return undefined;
    }

    const nowMs = this.now();
    if (nowMs >= entry.expiresAt) {
      bucket.entries.delete(key);
      bucket.expirations += 1;
      bucket.misses += 1;
      return undefined;
    }

    // Refresh recency position in insertion-ordered Map (LRU tail -> MRU head).
    bucket.entries.delete(key);
    entry.lastAccessedAt = nowMs;
    bucket.entries.set(key, entry);

    bucket.hits += 1;
    bucket.estimatedTokensSaved += entry.estimatedTokens;
    return structuredClone(entry.value);
  }

  set(scope: CacheScope, key: string, value: T, options: CacheSetOptions = {}): void {
    assertValidCacheScope(scope);
    this.assertValidKey(key);

    const nowMs = this.now();
    const ttlMs = options.ttlMs ?? this.defaultTtlMs;
    if (!Number.isFinite(ttlMs)) {
      throw new Error('Cache ttlMs must be a finite number.');
    }

    const bucket = this.getOrCreateBucket(scope);
    if (ttlMs <= 0) {
      bucket.entries.delete(key);
      return;
    }

    this.pruneExpired(bucket, nowMs);

    // Updating an existing key refreshes recency without consuming an extra slot.
    if (bucket.entries.has(key)) {
      bucket.entries.delete(key);
    } else {
      while (bucket.entries.size >= this.maxEntries) {
        const oldestKey = bucket.entries.keys().next().value;
        if (oldestKey === undefined) break;
        bucket.entries.delete(oldestKey);
        bucket.evictions += 1;
      }
    }

    const estimatedTokens =
      options.estimatedTokens !== undefined &&
      Number.isFinite(options.estimatedTokens) &&
      options.estimatedTokens >= 0
        ? Math.floor(options.estimatedTokens)
        : estimateTokenCount(value);

    bucket.entries.set(key, {
      key,
      namespacedKey: this.buildNamespacedKey(scope, key),
      value: structuredClone(value),
      estimatedTokens,
      createdAt: nowMs,
      expiresAt: nowMs + ttlMs,
      lastAccessedAt: nowMs,
    });
  }

  has(scope: CacheScope, key: string): boolean {
    assertValidCacheScope(scope);
    this.assertValidKey(key);

    const bucket = this.buckets.get(scope);
    if (!bucket) return false;

    const entry = bucket.entries.get(key);
    if (!entry) return false;

    if (this.now() >= entry.expiresAt) {
      bucket.entries.delete(key);
      bucket.expirations += 1;
      return false;
    }
    return true;
  }

  delete(scope: CacheScope, key: string): boolean {
    assertValidCacheScope(scope);
    this.assertValidKey(key);

    const bucket = this.buckets.get(scope);
    if (!bucket) return false;
    return bucket.entries.delete(key);
  }

  clear(scope?: CacheScope): void {
    if (scope !== undefined) {
      assertValidCacheScope(scope);
      this.buckets.delete(scope);
      return;
    }
    this.buckets.clear();
  }

  stats(scope?: CacheScope): CacheScopeStats {
    const nowMs = this.now();

    if (scope !== undefined) {
      assertValidCacheScope(scope);
      const bucket = this.buckets.get(scope);
      if (!bucket) {
        return {
          scope,
          size: 0,
          maxEntries: this.maxEntries,
          hits: 0,
          misses: 0,
          evictions: 0,
          expirations: 0,
          estimatedTokensSaved: 0,
          hitRate: 0,
        };
      }
      this.pruneExpired(bucket, nowMs);
      return {
        scope,
        size: bucket.entries.size,
        maxEntries: this.maxEntries,
        hits: bucket.hits,
        misses: bucket.misses,
        evictions: bucket.evictions,
        expirations: bucket.expirations,
        estimatedTokensSaved: bucket.estimatedTokensSaved,
        hitRate: computeHitRate(bucket.hits, bucket.misses),
      };
    }

    let size = 0;
    let hits = 0;
    let misses = 0;
    let evictions = 0;
    let expirations = 0;
    let estimatedTokensSaved = 0;
    const scopes: Record<string, Omit<CacheScopeStats, 'scopes'>> = {};

    for (const [bucketScope, bucket] of this.buckets) {
      this.pruneExpired(bucket, nowMs);
      const scopeSnapshot: Omit<CacheScopeStats, 'scopes'> = {
        scope: bucketScope,
        size: bucket.entries.size,
        maxEntries: this.maxEntries,
        hits: bucket.hits,
        misses: bucket.misses,
        evictions: bucket.evictions,
        expirations: bucket.expirations,
        estimatedTokensSaved: bucket.estimatedTokensSaved,
        hitRate: computeHitRate(bucket.hits, bucket.misses),
      };
      scopes[bucketScope] = scopeSnapshot;
      size += scopeSnapshot.size;
      hits += scopeSnapshot.hits;
      misses += scopeSnapshot.misses;
      evictions += scopeSnapshot.evictions;
      expirations += scopeSnapshot.expirations;
      estimatedTokensSaved += scopeSnapshot.estimatedTokensSaved;
    }

    return {
      scope: 'all',
      size,
      maxEntries: this.maxEntries,
      hits,
      misses,
      evictions,
      expirations,
      estimatedTokensSaved,
      hitRate: computeHitRate(hits, misses),
      scopes,
    };
  }
}

export const defaultContextCache = new ContextCache();

export type ProviderFamily = 'anthropic' | 'openai' | 'google' | 'local' | 'other';

export interface OptimizedPromptMetadata {
  providerFamily: ProviderFamily;
  originalPrompt: string;
  estimatedTokens: number;
  recommendedFormat:
    | 'xml_sections'
    | 'markdown_headings'
    | 'system_instruction_parts'
    | 'compact_plain';
  supportsPrefixCaching: boolean;
  recommendedCacheBreakpoint: string;
  structuralNotes: string[];
  intentPreserved: true;
}

function normalizeProviderFamily(raw: string): ProviderFamily {
  const lowered = raw.trim().toLowerCase();
  if (lowered.includes('anthropic') || lowered.includes('claude')) return 'anthropic';
  if (lowered.includes('openai') || lowered.includes('gpt') || /^o\d/.test(lowered)) {
    return 'openai';
  }
  if (lowered.includes('google') || lowered.includes('gemini')) return 'google';
  if (
    lowered.includes('local') ||
    lowered.includes('ollama') ||
    lowered.includes('llama') ||
    lowered.includes('mlx') ||
    lowered.includes('qwen') ||
    lowered.includes('mistral') ||
    lowered.includes('deepseek')
  ) {
    return 'local';
  }
  return 'other';
}

/**
 * Produces model-family-aware prompt formatting metadata without mutating
 * the caller's prompt text or user intent.
 */
export function optimizePromptForModel(
  prompt: string,
  providerFamily: string,
): OptimizedPromptMetadata {
  const family = normalizeProviderFamily(providerFamily);
  const estimatedTokens = estimateTokenCount(prompt);

  switch (family) {
    case 'anthropic':
      return {
        providerFamily: family,
        originalPrompt: prompt,
        estimatedTokens,
        recommendedFormat: 'xml_sections',
        supportsPrefixCaching: true,
        recommendedCacheBreakpoint: 'End of stable system rules and reference context block.',
        structuralNotes: [
          'Keep static instructions and reference documents separated with explicit XML-style tags.',
          'Place volatile user turns after the cached prefix to maximize prefix reuse.',
          'State output format constraints explicitly inside a dedicated instructions block.',
        ],
        intentPreserved: true,
      };
    case 'openai':
      return {
        providerFamily: family,
        originalPrompt: prompt,
        estimatedTokens,
        recommendedFormat: 'markdown_headings',
        supportsPrefixCaching: true,
        recommendedCacheBreakpoint: 'Keep leading system/developer message stable across turns.',
        structuralNotes: [
          'Use concise Markdown headings and bulleted constraints in the system/developer prefix.',
          'Put unchanging tool schemas and instructions first to preserve automatic prefix caching.',
          'Pair structured outputs with an explicit JSON schema when deterministic parsing is needed.',
        ],
        intentPreserved: true,
      };
    case 'google':
      return {
        providerFamily: family,
        originalPrompt: prompt,
        estimatedTokens,
        recommendedFormat: 'system_instruction_parts',
        supportsPrefixCaching: true,
        recommendedCacheBreakpoint: 'Pin large static documents or repo context via system instructions / context cache.',
        structuralNotes: [
          'Separate persistent guidance into system instructions and task input into user parts.',
          'Order long reference material before the final task question for grounding clarity.',
          'Keep output schema requirements terse and placed near the end of the turn.',
        ],
        intentPreserved: true,
      };
    case 'local':
      return {
        providerFamily: family,
        originalPrompt: prompt,
        estimatedTokens,
        recommendedFormat: 'compact_plain',
        supportsPrefixCaching: true,
        recommendedCacheBreakpoint: 'Maintain an invariant system preamble to reuse local KV cache slots.',
        structuralNotes: [
          'Keep system instructions compact to preserve finite local context window and KV memory.',
          'Prefer direct, unambiguous directives over redundant examples on smaller quantizations.',
          'Use strict JSON validation with repair retries for structured tool responses.',
        ],
        intentPreserved: true,
      };
    default:
      return {
        providerFamily: 'other',
        originalPrompt: prompt,
        estimatedTokens,
        recommendedFormat: 'markdown_headings',
        supportsPrefixCaching: false,
        recommendedCacheBreakpoint: 'Keep stable instructions ahead of dynamic user input.',
        structuralNotes: [
          'Separate instructions, context, and task request with clean headings.',
          'Avoid duplicating long context blocks across turns.',
        ],
        intentPreserved: true,
      };
  }
}
