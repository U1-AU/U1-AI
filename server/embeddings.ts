import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { KnowledgeDoc } from '../shared/types.js';
import { DATA_DIR } from './store.js';

interface SqliteStatement {
  run: (...params: unknown[]) => unknown;
  all: (...params: unknown[]) => Array<Record<string, unknown>>;
}

interface SqliteDb {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqliteStatement;
}

export interface SemanticRagHit {
  title: string;
  snippet: string;
  score: number;
  mode: 'semantic' | 'hybrid' | 'keyword';
}

const EMBED_MODEL = 'nomic-embed-text';
const CHUNK_SIZE = 720;
const CHUNK_OVERLAP = 120;

let db: SqliteDb | null = null;
let initDone = false;

function getVecDb(): SqliteDb | null {
  if (initDone) return db;
  initDone = true;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const require = createRequire(import.meta.url);
    const mod = require('node:sqlite') as { DatabaseSync?: new (file: string) => SqliteDb };
    if (!mod.DatabaseSync) return null;
    const conn = new mod.DatabaseSync(path.join(DATA_DIR, 'vectors.sqlite'));
    conn.exec(`
      CREATE TABLE IF NOT EXISTS doc_chunks (
        chunk_id TEXT PRIMARY KEY,
        doc_id TEXT NOT NULL,
        title TEXT NOT NULL,
        text TEXT NOT NULL,
        embedding_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_doc_chunks_doc ON doc_chunks(doc_id);
    `);
    db = conn;
    return db;
  } catch {
    db = null;
    return null;
  }
}

function splitChunks(content: string): string[] {
  const clean = content.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length && chunks.length < 40) {
    const end = Math.min(clean.length, start + CHUNK_SIZE);
    chunks.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = Math.max(start + 1, end - CHUNK_OVERLAP);
  }
  return chunks.filter((c) => c.length > 20);
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

export async function embedText(ollamaUrl: string, text: string): Promise<number[] | null> {
  const base = ollamaUrl.replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const res = await fetch(`${base}/api/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: EMBED_MODEL, prompt: text.slice(0, 2000), keep_alive: '2m' }),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { embedding?: number[] };
    return Array.isArray(data.embedding) && data.embedding.length > 0 ? data.embedding : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function indexKnowledgeDocVectors(ollamaUrl: string, doc: KnowledgeDoc): Promise<number> {
  const conn = getVecDb();
  if (!conn) return 0;
  const chunks = splitChunks(doc.content || '');
  if (chunks.length === 0) return 0;

  conn.prepare('DELETE FROM doc_chunks WHERE doc_id = ?').run(doc.id);
  const ins = conn.prepare(
    'INSERT OR REPLACE INTO doc_chunks (chunk_id, doc_id, title, text, embedding_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  let stored = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    const vec = await embedText(ollamaUrl, `${doc.title}\n\n${chunks[i]}`);
    if (!vec) continue;
    ins.run(`${doc.id}#${i}`, doc.id, doc.title, chunks[i], JSON.stringify(vec), Date.now());
    stored += 1;
  }
  return stored;
}

export function deleteKnowledgeDocVectors(docId: string): void {
  const conn = getVecDb();
  if (!conn) return;
  try {
    conn.prepare('DELETE FROM doc_chunks WHERE doc_id = ?').run(docId);
  } catch {
    // ignore
  }
}

export function getVectorIndexStats(): { available: boolean; chunks: number; docs: number; model: string } {
  const conn = getVecDb();
  if (!conn) return { available: false, chunks: 0, docs: 0, model: EMBED_MODEL };
  try {
    const row = conn.prepare('SELECT COUNT(*) AS chunks, COUNT(DISTINCT doc_id) AS docs FROM doc_chunks').all()[0] ?? {};
    return {
      available: true,
      chunks: Number(row.chunks ?? 0),
      docs: Number(row.docs ?? 0),
      model: EMBED_MODEL,
    };
  } catch {
    return { available: false, chunks: 0, docs: 0, model: EMBED_MODEL };
  }
}

export async function hybridRagSearch(params: {
  ollamaUrl: string;
  query: string;
  keywordHits: Array<{ title: string; snippet: string; score: number }>;
  maxResults?: number;
}): Promise<SemanticRagHit[]> {
  const { ollamaUrl, query, keywordHits, maxResults = 4 } = params;
  const conn = getVecDb();
  if (!conn || !query.trim()) {
    return keywordHits.slice(0, maxResults).map((h) => ({ ...h, mode: 'keyword' as const }));
  }

  const rows = conn.prepare('SELECT doc_id, title, text, embedding_json FROM doc_chunks').all();
  if (rows.length === 0) {
    return keywordHits.slice(0, maxResults).map((h) => ({ ...h, mode: 'keyword' as const }));
  }

  const qVec = await embedText(ollamaUrl, query);
  if (!qVec) {
    return keywordHits.slice(0, maxResults).map((h) => ({ ...h, mode: 'keyword' as const }));
  }

  const scored: Array<{ title: string; snippet: string; sim: number }> = [];
  for (const r of rows) {
    try {
      const vec = JSON.parse(String(r.embedding_json ?? '[]')) as number[];
      const sim = cosineSimilarity(qVec, vec);
      if (sim > 0.25) {
        scored.push({
          title: String(r.title ?? 'Doc'),
          snippet: String(r.text ?? '').slice(0, 720),
          sim,
        });
      }
    } catch {
      // skip malformed embedding
    }
  }
  scored.sort((a, b) => b.sim - a.sim);

  // Reciprocal Rank Fusion between semantic vector ranks & keyword ranks
  const fused = new Map<string, { title: string; snippet: string; rrf: number; hasSem: boolean; hasKw: boolean }>();
  const keyOf = (title: string, snippet: string) => `${title}::${snippet.slice(0, 80)}`;

  scored.slice(0, 12).forEach((s, idx) => {
    const k = keyOf(s.title, s.snippet);
    fused.set(k, {
      title: s.title,
      snippet: s.snippet,
      rrf: 1 / (60 + idx + 1),
      hasSem: true,
      hasKw: false,
    });
  });

  keywordHits.slice(0, 12).forEach((h, idx) => {
    const k = keyOf(h.title, h.snippet);
    const existing = fused.get(k);
    if (existing) {
      existing.rrf += 1 / (60 + idx + 1);
      existing.hasKw = true;
    } else {
      fused.set(k, {
        title: h.title,
        snippet: h.snippet,
        rrf: 1 / (60 + idx + 1),
        hasSem: false,
        hasKw: true,
      });
    }
  });

  return Array.from(fused.values())
    .sort((a, b) => b.rrf - a.rrf)
    .slice(0, maxResults)
    .map((x) => ({
      title: x.title,
      snippet: x.snippet,
      score: Number(x.rrf.toFixed(4)),
      mode: x.hasSem && x.hasKw ? 'hybrid' : x.hasSem ? 'semantic' : 'keyword',
    }));
}
