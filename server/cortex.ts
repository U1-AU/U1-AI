import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Cortex Adaptive Memory Store (U1-0013, U1-0014)
// ---------------------------------------------------------------------------

export type CortexSource = 'explicit_user' | 'accepted_review' | 'project_config';

export type CortexScope = 'global' | `project:${string}`;

export type CortexValue =
  | string
  | number
  | boolean
  | Record<string, unknown>
  | unknown[];

export interface CortexEntry {
  id: string;
  scope: CortexScope;
  key: string;
  value: CortexValue;
  source: CortexSource;
  confidence: number;
  createdAt: number;
  updatedAt: number;
  expiresAt: number | null;
  note?: string;
}

export interface CortexCreateInput {
  scope: CortexScope;
  key: string;
  value: CortexValue;
  source: CortexSource;
  confidence?: number;
  expiresAt?: number | null;
  ttlMs?: number;
  note?: string;
}

export interface CortexUpdatePatch {
  value?: CortexValue;
  source?: CortexSource;
  confidence?: number;
  expiresAt?: number | null;
  ttlMs?: number;
  note?: string;
}

export interface CortexSessionOptions {
  temporarySession?: boolean;
}

export interface CortexQueryOptions extends CortexSessionOptions {
  scope?: CortexScope;
  /** When querying a `project:<id>` scope, optionally also include `global` entries (never other projects). */
  includeGlobal?: boolean;
  key?: string;
  source?: CortexSource;
  includeExpired?: boolean;
}

export interface CortexConflict {
  scope: CortexScope;
  key: string;
  entries: CortexEntry[];
  preferred: CortexEntry;
  reason: string;
}

export interface CortexInspectResult {
  enabled: boolean;
  temporarySessionBypassed: boolean;
  totalEntries: number;
  activeEntries: number;
  expiredEntries: number;
  entries: CortexEntry[];
  conflicts: CortexConflict[];
  byScope: Record<string, number>;
}

export interface CortexResolveResult {
  scope: CortexScope;
  temporarySessionBypassed: boolean;
  entries: CortexEntry[];
  conflicts: CortexConflict[];
}

export interface CortexImportResult {
  imported: number;
  skipped: number;
  temporarySessionBypassed: boolean;
}

export interface CortexStoreOptions {
  /** Opt-in state. Defaults to true when instantiated; can be toggled with setEnabled(). */
  enabled?: boolean;
  /** Optional disk persistence path (JSON, mode 0o600). Omit for pure in-memory store. */
  filePath?: string;
  /** Injectable clock for deterministic testing. */
  now?: () => number;
}

const PROJECT_SCOPE_RE = /^project:[A-Za-z0-9._-]{1,120}$/;

const SOURCE_PRIORITY: Record<CortexSource, number> = {
  explicit_user: 3,
  project_config: 2,
  accepted_review: 1,
};

const DEFAULT_CONFIDENCE: Record<CortexSource, number> = {
  explicit_user: 1.0,
  project_config: 0.9,
  accepted_review: 0.75,
};

export function isValidCortexScope(scope: string): scope is CortexScope {
  return scope === 'global' || PROJECT_SCOPE_RE.test(scope);
}

export function assertValidScope(scope: string): asserts scope is CortexScope {
  if (!isValidCortexScope(scope)) {
    throw new Error(
      `Invalid Cortex scope "${scope}". Scope must be "global" or "project:<id>" (alphanumeric, ".", "_", "-").`,
    );
  }
}

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerialize(obj[k])}`).join(',')}}`;
}

function cloneEntry(entry: CortexEntry): CortexEntry {
  return structuredClone(entry);
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error('Cortex confidence must be a finite number between 0 and 1.');
  }
  return value;
}

function compareEntryPreference(a: CortexEntry, b: CortexEntry): number {
  const sourceDiff = SOURCE_PRIORITY[b.source] - SOURCE_PRIORITY[a.source];
  if (sourceDiff !== 0) return sourceDiff;
  const confDiff = b.confidence - a.confidence;
  if (confDiff !== 0) return confDiff;
  const updatedDiff = b.updatedAt - a.updatedAt;
  if (updatedDiff !== 0) return updatedDiff;
  return b.createdAt - a.createdAt;
}

const CortexValueSchema: z.ZodType<CortexValue> = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.record(z.string(), z.unknown()),
  z.array(z.unknown()),
]);

const CortexEntrySchema = z.object({
  id: z.string().min(1),
  scope: z.string().refine(isValidCortexScope, { message: 'Invalid scope' }),
  key: z.string().trim().min(1).max(200),
  value: CortexValueSchema,
  source: z.enum(['explicit_user', 'accepted_review', 'project_config']),
  confidence: z.number().finite().min(0).max(1),
  createdAt: z.number().finite(),
  updatedAt: z.number().finite(),
  expiresAt: z.number().finite().nullable().optional().default(null),
  note: z.string().max(1000).optional(),
});

const CortexExportSchema = z.object({
  schemaVersion: z.literal(1),
  exportedAt: z.string().optional(),
  enabled: z.boolean().optional(),
  entries: z.array(CortexEntrySchema),
});

export class CortexStore {
  private enabled: boolean;
  private readonly filePath?: string;
  private readonly now: () => number;
  private entries = new Map<string, CortexEntry>();

  constructor(options: CortexStoreOptions = {}) {
    this.enabled = options.enabled ?? true;
    this.filePath = options.filePath;
    this.now = options.now ?? (() => Date.now());
    if (this.filePath) {
      this.loadFromDisk();
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.persist();
  }

  private isExpired(entry: CortexEntry, currentTime = this.now()): boolean {
    return entry.expiresAt !== null && entry.expiresAt <= currentTime;
  }

  add(input: CortexCreateInput, options: CortexSessionOptions = {}): CortexEntry | null {
    if (options.temporarySession === true || !this.enabled) {
      return null;
    }

    assertValidScope(input.scope);
    const cleanKey = input.key.trim();
    if (!cleanKey) {
      throw new Error('Cortex memory key must be a non-empty string.');
    }

    const timestamp = this.now();
    let expiresAt: number | null = input.expiresAt ?? null;
    if (input.ttlMs !== undefined) {
      if (!Number.isFinite(input.ttlMs) || input.ttlMs <= 0) {
        throw new Error('Cortex ttlMs must be a finite positive number.');
      }
      expiresAt = timestamp + input.ttlMs;
    } else if (expiresAt !== null && !Number.isFinite(expiresAt)) {
      throw new Error('Cortex expiresAt must be a finite timestamp or null.');
    }

    const confidence = clampConfidence(input.confidence ?? DEFAULT_CONFIDENCE[input.source]);

    const entry: CortexEntry = {
      id: crypto.randomUUID(),
      scope: input.scope,
      key: cleanKey,
      value: structuredClone(input.value),
      source: input.source,
      confidence,
      createdAt: timestamp,
      updatedAt: timestamp,
      expiresAt,
      ...(input.note !== undefined ? { note: input.note } : {}),
    };

    this.entries.set(entry.id, entry);
    this.persist();
    return cloneEntry(entry);
  }

  get(id: string, options: CortexSessionOptions = {}): CortexEntry | null {
    if (options.temporarySession === true) return null;
    const entry = this.entries.get(id);
    if (!entry) return null;
    return cloneEntry(entry);
  }

  edit(id: string, patch: CortexUpdatePatch, options: CortexSessionOptions = {}): CortexEntry | null {
    if (options.temporarySession === true || !this.enabled) {
      return null;
    }
    const existing = this.entries.get(id);
    if (!existing) return null;

    const timestamp = this.now();
    let nextExpiresAt = existing.expiresAt;
    if (patch.ttlMs !== undefined) {
      if (!Number.isFinite(patch.ttlMs) || patch.ttlMs <= 0) {
        throw new Error('Cortex ttlMs must be a finite positive number.');
      }
      nextExpiresAt = timestamp + patch.ttlMs;
    } else if (patch.expiresAt !== undefined) {
      if (patch.expiresAt !== null && !Number.isFinite(patch.expiresAt)) {
        throw new Error('Cortex expiresAt must be a finite timestamp or null.');
      }
      nextExpiresAt = patch.expiresAt;
    }

    const updated: CortexEntry = {
      ...existing,
      value: patch.value !== undefined ? structuredClone(patch.value) : existing.value,
      source: patch.source ?? existing.source,
      confidence: patch.confidence !== undefined ? clampConfidence(patch.confidence) : existing.confidence,
      expiresAt: nextExpiresAt,
      note: patch.note !== undefined ? patch.note : existing.note,
      updatedAt: timestamp,
    };

    this.entries.set(id, updated);
    this.persist();
    return cloneEntry(updated);
  }

  delete(id: string, options: CortexSessionOptions = {}): boolean {
    if (options.temporarySession === true) {
      return false;
    }
    const removed = this.entries.delete(id);
    if (removed) {
      this.persist();
    }
    return removed;
  }

  pruneExpired(currentTime = this.now()): number {
    let removed = 0;
    for (const [id, entry] of this.entries.entries()) {
      if (this.isExpired(entry, currentTime)) {
        this.entries.delete(id);
        removed += 1;
      }
    }
    if (removed > 0) {
      this.persist();
    }
    return removed;
  }

  query(options: CortexQueryOptions = {}): CortexEntry[] {
    if (options.temporarySession === true || !this.enabled) {
      return [];
    }

    if (options.scope !== undefined) {
      assertValidScope(options.scope);
    }

    const currentTime = this.now();
    const results: CortexEntry[] = [];

    for (const entry of this.entries.values()) {
      if (!options.includeExpired && this.isExpired(entry, currentTime)) {
        continue;
      }

      if (options.scope !== undefined) {
        if (options.scope === 'global') {
          if (entry.scope !== 'global') continue;
        } else {
          // Strict scope isolation: project:A NEVER returns project:B entries.
          const allowedScope =
            entry.scope === options.scope || (options.includeGlobal === true && entry.scope === 'global');
          if (!allowedScope) continue;
        }
      }

      if (options.key !== undefined && entry.key !== options.key) {
        continue;
      }

      if (options.source !== undefined && entry.source !== options.source) {
        continue;
      }

      results.push(cloneEntry(entry));
    }

    results.sort((a, b) => compareEntryPreference(a, b));
    return results;
  }

  detectConflicts(options: { scope?: CortexScope; temporarySession?: boolean } = {}): CortexConflict[] {
    if (options.temporarySession === true) {
      return [];
    }
    if (options.scope !== undefined) {
      assertValidScope(options.scope);
    }

    const currentTime = this.now();
    const grouped = new Map<string, CortexEntry[]>();

    for (const entry of this.entries.values()) {
      if (this.isExpired(entry, currentTime)) continue;
      if (options.scope !== undefined && entry.scope !== options.scope) continue;
      const bucketKey = `${entry.scope}\u0000${entry.key}`;
      const list = grouped.get(bucketKey) ?? [];
      list.push(cloneEntry(entry));
      grouped.set(bucketKey, list);
    }

    const conflicts: CortexConflict[] = [];
    for (const group of grouped.values()) {
      if (group.length < 2) continue;
      const distinctValues = new Set(group.map((entry) => stableSerialize(entry.value)));
      if (distinctValues.size < 2) continue;

      group.sort(compareEntryPreference);
      const preferred = group[0];
      const hasExplicitOverride =
        preferred.source === 'explicit_user' && group.some((entry) => entry.source !== 'explicit_user');

      conflicts.push({
        scope: preferred.scope,
        key: preferred.key,
        entries: group,
        preferred,
        reason: hasExplicitOverride
          ? 'Explicit user preference takes precedence over inferred or config entries.'
          : `Resolved by source precedence (${preferred.source}), confidence (${preferred.confidence}), and recency.`,
      });
    }

    return conflicts;
  }

  resolveEffective(
    scope: CortexScope,
    options: { includeGlobal?: boolean; temporarySession?: boolean } = {},
  ): CortexResolveResult {
    assertValidScope(scope);
    if (options.temporarySession === true || !this.enabled) {
      return {
        scope,
        temporarySessionBypassed: options.temporarySession === true,
        entries: [],
        conflicts: [],
      };
    }

    const scopedEntries = this.query({
      scope,
      includeGlobal: false,
      includeExpired: false,
    });
    const globalEntries =
      scope !== 'global' && options.includeGlobal === true
        ? this.query({ scope: 'global', includeExpired: false })
        : [];

    const pickByKey = (list: CortexEntry[]): Map<string, CortexEntry> => {
      const byKey = new Map<string, CortexEntry[]>();
      for (const entry of list) {
        const arr = byKey.get(entry.key) ?? [];
        arr.push(entry);
        byKey.set(entry.key, arr);
      }
      const picked = new Map<string, CortexEntry>();
      for (const [k, arr] of byKey.entries()) {
        arr.sort(compareEntryPreference);
        picked.set(k, arr[0]);
      }
      return picked;
    };

    const resolvedMap = new Map<string, CortexEntry>();
    for (const [k, entry] of pickByKey(globalEntries)) {
      resolvedMap.set(k, entry);
    }
    // Project scope overrides global scope for the same key.
    for (const [k, entry] of pickByKey(scopedEntries)) {
      resolvedMap.set(k, entry);
    }

    const conflicts = [
      ...this.detectConflicts({ scope }),
      ...(scope !== 'global' && options.includeGlobal === true
        ? this.detectConflicts({ scope: 'global' })
        : []),
    ];

    return {
      scope,
      temporarySessionBypassed: false,
      entries: [...resolvedMap.values()],
      conflicts,
    };
  }

  inspect(options: { scope?: CortexScope; includeExpired?: boolean; temporarySession?: boolean } = {}): CortexInspectResult {
    if (options.temporarySession === true) {
      return {
        enabled: this.enabled,
        temporarySessionBypassed: true,
        totalEntries: 0,
        activeEntries: 0,
        expiredEntries: 0,
        entries: [],
        conflicts: [],
        byScope: {},
      };
    }

    if (options.scope !== undefined) {
      assertValidScope(options.scope);
    }

    const currentTime = this.now();
    const matched: CortexEntry[] = [];
    let activeEntries = 0;
    let expiredEntries = 0;
    const byScope: Record<string, number> = {};

    for (const entry of this.entries.values()) {
      if (options.scope !== undefined && entry.scope !== options.scope) continue;
      const expired = this.isExpired(entry, currentTime);
      if (expired) expiredEntries += 1;
      else activeEntries += 1;

      if (!expired || options.includeExpired) {
        matched.push(cloneEntry(entry));
        byScope[entry.scope] = (byScope[entry.scope] ?? 0) + 1;
      }
    }

    matched.sort(compareEntryPreference);

    return {
      enabled: this.enabled,
      temporarySessionBypassed: false,
      totalEntries: activeEntries + expiredEntries,
      activeEntries,
      expiredEntries,
      entries: matched,
      conflicts: this.detectConflicts({ scope: options.scope }),
      byScope,
    };
  }

  exportJson(options: { includeExpired?: boolean; scope?: CortexScope } = {}): string {
    if (options.scope !== undefined) {
      assertValidScope(options.scope);
    }
    const currentTime = this.now();
    const list: CortexEntry[] = [];
    for (const entry of this.entries.values()) {
      if (options.scope !== undefined && entry.scope !== options.scope) continue;
      if (!options.includeExpired && this.isExpired(entry, currentTime)) continue;
      list.push(cloneEntry(entry));
    }
    return JSON.stringify(
      {
        schemaVersion: 1,
        exportedAt: new Date(currentTime).toISOString(),
        enabled: this.enabled,
        entries: list,
      },
      null,
      2,
    );
  }

  importJson(
    json: string,
    options: { mode?: 'merge' | 'replace'; temporarySession?: boolean } = {},
  ): CortexImportResult {
    if (options.temporarySession === true || !this.enabled) {
      return {
        imported: 0,
        skipped: 0,
        temporarySessionBypassed: options.temporarySession === true,
      };
    }

    let raw: unknown;
    try {
      raw = JSON.parse(json);
    } catch {
      throw new Error('Invalid Cortex export JSON.');
    }

    const parsed = CortexExportSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Invalid Cortex import payload: ${parsed.error.issues[0]?.message ?? 'schema mismatch'}`);
    }

    const mode = options.mode ?? 'merge';
    if (mode === 'replace') {
      this.entries.clear();
    }

    const currentTime = this.now();
    let imported = 0;
    let skipped = 0;

    for (const item of parsed.data.entries) {
      const entry: CortexEntry = {
        id: item.id,
        scope: item.scope as CortexScope,
        key: item.key,
        value: structuredClone(item.value),
        source: item.source,
        confidence: item.confidence,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        expiresAt: item.expiresAt ?? null,
        ...(item.note !== undefined ? { note: item.note } : {}),
      };
      if (this.isExpired(entry, currentTime)) {
        skipped += 1;
        continue;
      }
      this.entries.set(entry.id, entry);
      imported += 1;
    }

    this.persist();
    return {
      imported,
      skipped,
      temporarySessionBypassed: false,
    };
  }

  clear(): void {
    this.entries.clear();
    this.persist();
  }

  private loadFromDisk(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = CortexExportSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) return;
      if (typeof parsed.data.enabled === 'boolean') {
        this.enabled = parsed.data.enabled;
      }
      this.entries.clear();
      for (const item of parsed.data.entries) {
        this.entries.set(item.id, {
          id: item.id,
          scope: item.scope as CortexScope,
          key: item.key,
          value: structuredClone(item.value),
          source: item.source,
          confidence: item.confidence,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          expiresAt: item.expiresAt ?? null,
          ...(item.note !== undefined ? { note: item.note } : {}),
        });
      }
    } catch {
      // Preserve existing file on disk if unreadable; start clean in memory.
    }
  }

  private persist(): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    const payload = this.exportJson({ includeExpired: true });
    fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }
}

export const cortexStore = new CortexStore();
