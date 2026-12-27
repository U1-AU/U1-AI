import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { Conversation, KnowledgeDoc } from '../shared/types.js';
import { DATA_DIR } from './store.js';

interface SqliteStatement {
  run: (...params: unknown[]) => unknown;
  all: (...params: unknown[]) => Array<Record<string, unknown>>;
}

interface SqliteDb {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqliteStatement;
}

export interface SearchHit {
  kind: 'chat' | 'doc';
  id: string;
  title: string;
  subtitle: string;
  snippet: string;
  score: number;
}

let db: SqliteDb | null = null;
let initTried = false;

/** The index lives in memory, so the text of a deleted chat never stays behind in a file. */
function getDb(): SqliteDb | null {
  if (initTried) return db;
  initTried = true;
  // Older versions kept the index, and with it every chat, in a file of its own.
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(path.join(DATA_DIR, `search.sqlite${suffix}`), { force: true });
  try {
    const require = createRequire(import.meta.url);
    const mod = require('node:sqlite') as { DatabaseSync?: new (file: string) => SqliteDb };
    if (!mod.DatabaseSync) return null;
    const instance = new mod.DatabaseSync(':memory:');
    instance.exec(`CREATE VIRTUAL TABLE fts_index USING fts5(kind, item_id, title, subtitle, body, tokenize='unicode61');`);
    db = instance;
  } catch {
    db = null;
  }
  return db;
}

export function isFtsAvailable(): boolean {
  return getDb() !== null;
}

/** What the index holds, so that a search only reads what changed since the last one. */
const indexed = new Map<string, string>();

export function rebuildSearchIndex(conversations: Conversation[], docs: KnowledgeDoc[]): void {
  const conn = getDb();
  if (!conn) return;
  const wanted = new Map<string, { version: string; add: () => unknown[] }>();
  for (const c of conversations) {
    wanted.set(`chat ${c.id}`, {
      version: `${c.updatedAt} ${c.messages.length} ${c.messages.at(-1)?.content.length ?? 0} ${c.title}`,
      add: () => ['chat', c.id, c.title, c.model, c.messages.map((m) => m.content).join('\n').slice(0, 60_000)],
    });
  }
  for (const d of docs) {
    wanted.set(`doc ${d.id}`, { version: `${d.title} ${d.content?.length ?? 0}`, add: () => ['doc', d.id, d.title, 'Knowledge Base', (d.content || '').slice(0, 80_000)] });
  }
  try {
    conn.exec('BEGIN');
    const drop = conn.prepare('DELETE FROM fts_index WHERE kind = ? AND item_id = ?');
    const insert = conn.prepare('INSERT INTO fts_index (kind, item_id, title, subtitle, body) VALUES (?, ?, ?, ?, ?)');
    const changed = [...wanted].filter(([key, item]) => indexed.get(key) !== item.version);
    const gone = [...indexed.keys()].filter((key) => !wanted.has(key));
    for (const key of [...gone, ...changed.map(([key]) => key)]) {
      if (indexed.has(key)) drop.run(key.slice(0, key.indexOf(' ')), key.slice(key.indexOf(' ') + 1));
    }
    for (const [, item] of changed) insert.run(...item.add());
    conn.exec('COMMIT');
    for (const key of gone) indexed.delete(key);
    for (const [key, item] of changed) indexed.set(key, item.version);
  } catch {
    try { conn.exec('ROLLBACK'); } catch { /* ignore */ }
  }
}

function toFtsQuery(raw: string): string {
  const tokens = raw
    .replace(/[^\p{L}\p{N}_-]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 8);
  return tokens.map((t) => `"${t}"*`).join(' AND ');
}

export function runSearch(
  rawQuery: string,
  conversations: Conversation[],
  docs: KnowledgeDoc[],
  limit = 20,
): { engine: 'sqlite-fts5' | 'memory'; hits: SearchHit[] } {
  const q = rawQuery.trim();
  if (!q) return { engine: isFtsAvailable() ? 'sqlite-fts5' : 'memory', hits: [] };

  const conn = getDb();
  if (conn) {
    const ftsQ = toFtsQuery(q);
    if (ftsQ) {
      try {
        const rows = conn
          .prepare(
            `SELECT kind, item_id, title, subtitle, snippet(fts_index, 4, '[', ']', '…', 18) AS snip, bm25(fts_index) AS rank
             FROM fts_index WHERE fts_index MATCH ? ORDER BY rank LIMIT ?`,
          )
          .all(ftsQ, limit);
        const hits: SearchHit[] = rows.map((r) => ({
          kind: r.kind === 'doc' ? 'doc' : 'chat',
          id: String(r.item_id ?? ''),
          title: String(r.title ?? ''),
          subtitle: String(r.subtitle ?? ''),
          snippet: String(r.snip ?? ''),
          score: Number(r.rank ?? 0),
        }));
        return { engine: 'sqlite-fts5', hits };
      } catch {
        // fall back below
      }
    }
  }

  const lower = q.toLowerCase();
  const hits: SearchHit[] = [];
  for (const c of conversations) {
    const hay = `${c.title}\n${c.model}\n${c.messages.map((m) => m.content).join('\n')}`;
    const idx = hay.toLowerCase().indexOf(lower);
    if (idx >= 0) {
      hits.push({
        kind: 'chat',
        id: c.id,
        title: c.title,
        subtitle: c.model,
        snippet: hay.slice(Math.max(0, idx - 40), idx + 110).replace(/\s+/g, ' '),
        score: idx === 0 ? 0 : 1,
      });
    }
  }
  for (const d of docs) {
    const hay = `${d.title}\n${d.content || ''}`;
    const idx = hay.toLowerCase().indexOf(lower);
    if (idx >= 0) {
      hits.push({
        kind: 'doc',
        id: d.id,
        title: d.title,
        subtitle: 'Knowledge Base',
        snippet: hay.slice(Math.max(0, idx - 40), idx + 110).replace(/\s+/g, ' '),
        score: 2,
      });
    }
  }
  return { engine: 'memory', hits: hits.slice(0, limit) };
}
