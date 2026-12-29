import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runsOnline } from '../shared/models.js';
import { costOf, type TokenUse } from '../shared/prices.js';
import type { AnalyticsRange, AnalyticsReport, AnalyticsTotals, Conversation, SpeedBasis } from '../shared/types.js';
import { DATA_DIR, store } from './store.js';

/**
 * Counts what U1 did: how many answers, tokens, edits and commands, with which model and when.
 * It never holds text, file names or commands, and it never leaves this computer.
 */
const FILE = path.join(DATA_DIR, 'analytics.sqlite');
const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA secure_delete = ON;
  CREATE TABLE IF NOT EXISTS events (
    at INTEGER NOT NULL,
    kind TEXT NOT NULL,
    model TEXT NOT NULL DEFAULT '',
    read INTEGER NOT NULL DEFAULT 0,
    written INTEGER NOT NULL DEFAULT 0,
    ms INTEGER NOT NULL DEFAULT 0,
    writing_ms INTEGER NOT NULL DEFAULT 0,
    cost REAL,
    speed_basis TEXT NOT NULL DEFAULT 'unknown',
    first_output_ms INTEGER,
    ok INTEGER NOT NULL DEFAULT 1
  ) STRICT;
  CREATE INDEX IF NOT EXISTS events_at ON events (at);
`;

interface Row {
  at: number;
  /** A request to a model, a finished answer, a saved file edit or a command that ran */
  kind: 'request' | 'answer' | 'edit' | 'command';
  model?: string;
  read?: number;
  written?: number;
  ms?: number;
  writingMs?: number;
  speedBasis?: SpeedBasis;
  firstOutputMs?: number;
  /** Undefined when the price is not known */
  cost?: number;
  ok?: boolean;
}

let db: DatabaseSync | undefined;

function open(): DatabaseSync {
  if (db) return db;
  const first = !fs.existsSync(FILE);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new DatabaseSync(FILE);
  db.exec(SCHEMA);
  const columns = new Set(db.prepare('PRAGMA table_info(events)').all().map(row => row.name));
  if (!columns.has('speed_basis')) db.exec("ALTER TABLE events ADD COLUMN speed_basis TEXT NOT NULL DEFAULT 'unknown'");
  if (!columns.has('first_output_ms')) db.exec('ALTER TABLE events ADD COLUMN first_output_ms INTEGER');
  fs.chmodSync(FILE, 0o600);
  // The chats that are already here say what earlier answers used.
  if (first && store.getSettings().analytics) insert(earlier(store.listConversations()));
  return db;
}

function insert(rows: Row[]): void {
  const database = open();
  const add = database.prepare('INSERT INTO events (at, kind, model, read, written, ms, writing_ms, cost, ok, speed_basis, first_output_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  database.exec('BEGIN');
  try {
    for (const row of rows) {
      add.run(
        Math.trunc(row.at),
        row.kind,
        row.model ?? '',
        Math.round(row.read ?? 0),
        Math.round(row.written ?? 0),
        Math.round(row.ms ?? 0),
        Math.round(row.writingMs ?? 0),
        row.cost ?? null,
        row.ok === false ? 0 : 1,
        row.speedBasis ?? 'unknown',
        Number.isFinite(row.firstOutputMs) && row.firstOutputMs! >= 0 ? Math.round(row.firstOutputMs!) : null,
      );
    }
    database.exec('COMMIT');
  } catch (error) { database.exec('ROLLBACK'); throw error; }
}

/** Counting must never break an answer, so a failure is only written to the log. */
function record(row: Row): void {
  if (!store.getSettings().analytics) return;
  try {
    insert([row]);
  } catch (error) {
    console.error('Analytics could not be saved:', error);
  }
}

function earlier(conversations: Conversation[]): Row[] {
  const rows: Row[] = [];
  for (const chat of conversations) {
    for (const message of chat.messages) {
      if (message.role !== 'assistant') continue;
      for (const { metrics } of message.versions?.length ? message.versions : [message]) {
        if (!metrics) continue;
        const at = message.createdAt;
        const model = metrics.model ?? chat.model;
        // Older answers do not say how much was cached, so what a cloud model cost is unknown.
        const cost = runsOnline(model) ? undefined : 0;
        rows.push({ at, kind: 'request', model, read: metrics.promptTokens, written: metrics.completionTokens, ms: metrics.totalDurationMs, writingMs: metrics.evalDurationMs, cost });
        rows.push({ at, kind: 'answer', model });
      }
    }
  }
  return rows;
}

export function recordRequest(model: string, use: TokenUse & { ms?: number; writingMs?: number; speedBasis?: SpeedBasis; firstOutputMs?: number }): void {
  record({ at: Date.now(), kind: 'request', model, read: use.read, written: use.written, ms: use.ms, writingMs: use.writingMs, speedBasis: use.speedBasis, firstOutputMs: use.firstOutputMs, cost: costOf(model, use) });
}

export function recordAnswer(model: string, ok: boolean): void {
  record({ at: Date.now(), kind: 'answer', model, ok });
}

export function recordWork(kind: 'edit' | 'command', ok: boolean): void {
  record({ at: Date.now(), kind, ok });
}

export function clearAnalytics(): void {
  open().exec('DELETE FROM events');
}

// ---------------------------------------------------------------- report

const RANGES: Record<AnalyticsRange, { days: number; step: 'day' | 'week' | 'month' }> = {
  '7': { days: 7, step: 'day' },
  '30': { days: 30, step: 'day' },
  '90': { days: 91, step: 'week' },
  '365': { days: 365, step: 'month' },
};
export const isRange = (value: unknown): value is AnalyticsRange => typeof value === 'string' && value in RANGES;

const midnight = (time: number, shift = 0) => {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + shift).getTime();
};

/** The start of each column, oldest first. Days are the person's own, so a clock change does not move one. */
function columns(now: number, { days, step }: (typeof RANGES)[AnalyticsRange]): number[] {
  if (step === 'month') {
    const date = new Date(now);
    return Array.from({ length: 12 }, (_, index) => new Date(date.getFullYear(), date.getMonth() - 11 + index, 1).getTime());
  }
  const width = step === 'week' ? 7 : 1;
  return Array.from({ length: days / width }, (_, index) => midnight(now, 1 - days + index * width));
}

const nothing = (): AnalyticsTotals => ({ answers: 0, failed: 0, read: 0, written: 0, ms: 0, cost: 0, edits: 0, commands: 0 });

export function analyticsReport(range: AnalyticsRange, now = Date.now()): AnalyticsReport {
  const starts = columns(now, RANGES[range]);
  const from = starts[0];
  const before = from - (now - from);
  const rows = open()
    .prepare('SELECT at, kind, model, read, written, ms, writing_ms AS writingMs, cost, ok, speed_basis AS speedBasis, first_output_ms AS firstOutputMs FROM events WHERE at >= ? AND at <= ? ORDER BY at')
    .all(before, now) as unknown as Array<Required<Omit<Row, 'cost' | 'ok'>> & { cost: number | null; ok: number }>;

  const total = nothing();
  const earlierTotal = nothing();
  const steps = starts.map((start) => ({ start, local: nothing(), cloud: nothing() }));
  const hours = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const models = new Map<string, AnalyticsReport['models'][number] & { engineMs: number; engineTokens: number; observedMs: number; observedTokens: number; firstMs: number }>();
  const unpriced = new Set<string>();

  const add = (to: AnalyticsTotals, row: (typeof rows)[number]) => {
    if (row.kind === 'answer') {
      to.answers += 1;
      if (!row.ok) to.failed += 1;
    } else if (row.kind === 'edit') to.edits += row.ok;
    else if (row.kind === 'command') to.commands += 1;
    else {
      to.read += row.read;
      to.written += row.written;
      to.ms += row.ms;
      to.cost += row.cost ?? 0;
    }
  };

  for (const row of rows) {
    if (row.at < from) {
      add(earlierTotal, row);
      continue;
    }
    add(total, row);
    if (row.kind === 'edit' || row.kind === 'command') continue;
    const cloud = runsOnline(row.model);
    add(steps.findLast((step) => step.start <= row.at)![cloud ? 'cloud' : 'local'], row);
    const model = models.get(row.model) ?? { model: row.model, cloud, answers: 0, tokens: 0, cost: 0, engineMs: 0, engineTokens: 0, observedMs: 0, observedTokens: 0, firstMs: 0, engineSamples: 0, observedSamples: 0, unverifiedSamples: 0, firstOutputSamples: 0 };
    models.set(row.model, model);
    if (row.kind === 'answer') {
      model.answers += 1;
      const time = new Date(row.at);
      hours[(time.getDay() + 6) % 7][time.getHours()] += 1;
      continue;
    }
    model.tokens += row.read + row.written;
    model.cost += row.cost ?? 0;
    if (row.cost === null) unpriced.add(row.model);
    if (row.writingMs > 0 && row.written > 0 && row.speedBasis === 'engine') {
      model.engineMs += row.writingMs;
      model.engineTokens += row.written;
      model.engineSamples = (model.engineSamples ?? 0) + 1;
    } else if (row.writingMs > 0 && row.written > 0 && row.speedBasis === 'observed') {
      model.observedMs += row.writingMs;
      model.observedTokens += row.written;
      model.observedSamples = (model.observedSamples ?? 0) + 1;
    } else {
      model.unverifiedSamples = (model.unverifiedSamples ?? 0) + 1;
    }
    if (typeof row.firstOutputMs === 'number' && row.firstOutputMs >= 0) {
      model.firstMs += row.firstOutputMs;
      model.firstOutputSamples = (model.firstOutputSamples ?? 0) + 1;
    }
  }

  const oldest = open().prepare('SELECT min(at) AS at FROM events').get()?.at as number | null;
  return {
    on: store.getSettings().analytics,
    range,
    step: RANGES[range].step,
    since: oldest ?? undefined,
    total,
    // Comparing with a period from before counting began would only show growth that did not happen.
    before: oldest !== null && oldest <= before ? earlierTotal : undefined,
    steps,
    hours,
    models: [...models.values()]
      .map(({ engineMs, engineTokens, observedMs, observedTokens, firstMs, ...model }) => ({
        ...model, speed: engineMs ? Number(((engineTokens / engineMs) * 1000).toFixed(1)) : undefined,
        observedSpeed: observedMs ? Number(((observedTokens / observedMs) * 1000).toFixed(1)) : undefined,
        firstOutputMs: model.firstOutputSamples ? Math.round(firstMs / model.firstOutputSamples) : undefined,
      }))
      .sort((a, b) => b.tokens - a.tokens || b.answers - a.answers),
    unpriced: [...unpriced],
  };
}

/** Every event as a table that a spreadsheet can open. */
export function analyticsCsv(): string {
  const rows = open().prepare('SELECT at, kind, model, read, written, ms, cost, ok, speed_basis AS speedBasis, first_output_ms AS firstOutputMs FROM events ORDER BY at').all() as unknown as Row[];
  // Model names come from outside. A leading = + - or @ would run as a formula in a spreadsheet.
  const cell = (value: unknown) => {
    const text = String(value ?? '');
    return /[",\n]|^[=+\-@]/.test(text) ? `"${(/^[=+\-@]/.test(text) ? "'" : '') + text.replaceAll('"', '""')}"` : text;
  };
  return [
    'time,what,model,tokens read,tokens written,milliseconds,cost in US dollars,worked,speed evidence,first output milliseconds',
    ...rows.map((row) => [new Date(row.at).toISOString(), row.kind, row.model, row.read, row.written, row.ms, row.cost, row.ok ? 'yes' : 'no', row.speedBasis, row.firstOutputMs].map(cell).join(',')),
  ].join('\n');
}
