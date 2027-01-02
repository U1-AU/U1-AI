import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { KnowledgeDoc } from '../shared/types.js';
import { DATA_DIR, store } from './store.js';
import { excerptKey, knowledgeChunks, type KnowledgeExcerpt, type KnowledgeHit } from './knowledgeRetrieval.js';
import { guardedOutboundFetch } from './outboundFetch.js';

interface SqliteStatement { run: (...params: unknown[]) => unknown; all: (...params: unknown[]) => Array<Record<string, unknown>> }
interface SqliteDb { exec: (sql: string) => void; prepare: (sql: string) => SqliteStatement }
export interface SemanticRagHit extends KnowledgeHit { mode: 'semantic' | 'hybrid' | 'keyword' }
const EMBED_MODEL = 'nomic-embed-text';
const INDEX_SAMPLE = 40;
const QUERY_TIMEOUT = 1500;
let db: SqliteDb | null = null;
let initDone = false;
const runningIndex = new Map<string, symbol>();

function getVecDb(): SqliteDb | null {
  if (initDone) return db;
  initDone = true;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const require = createRequire(import.meta.url);
    const mod = require('node:sqlite') as { DatabaseSync?: new (file: string) => SqliteDb };
    if (!mod.DatabaseSync) return null;
    const conn = new mod.DatabaseSync(path.join(DATA_DIR, 'vectors.sqlite'));
    conn.exec(`CREATE TABLE IF NOT EXISTS doc_chunks (
      chunk_id TEXT PRIMARY KEY, doc_id TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL,
      embedding_json TEXT NOT NULL, updated_at INTEGER NOT NULL
    ); CREATE INDEX IF NOT EXISTS idx_doc_chunks_doc ON doc_chunks(doc_id);`);
    db = conn;
    return db;
  } catch { db = null; return null; }
}

function vector(value: unknown): number[] | undefined {
  return Array.isArray(value) && value.length > 0 && value.length <= 8192 && value.every(v => typeof v === 'number' && Number.isFinite(v)) && value.some(v => v !== 0) ? value : undefined;
}
function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  const denom = Math.sqrt(na * nb);
  const sim = denom > 0 ? dot / denom : 0;
  return Number.isFinite(sim) ? sim : 0;
}

/** Local knowledge never uses a remote embedding server. The transport also validates the
 * actual loopback connection and rejects redirects before any document or query can leave. */
function embeddingEndpoint(ollamaUrl: string): URL | undefined {
  try {
    const url = new URL(ollamaUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash
      || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname.toLowerCase())) return undefined;
    url.pathname = `${url.pathname.replace(/\/+$/, '')}/api/embeddings`;
    return url;
  } catch { return undefined; }
}
export async function embedText(ollamaUrl: string, text: string, timeoutMs = 12_000): Promise<number[] | null> {
  const endpoint = embeddingEndpoint(ollamaUrl);
  if (!endpoint) return null;
  try {
    const res = await guardedOutboundFetch(endpoint.toString(), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
      body: JSON.stringify({ model: EMBED_MODEL, prompt: text.slice(0, 2000), keep_alive: '2m' }),
      signal: AbortSignal.timeout(timeoutMs),
    }, true);
    if (!res.ok) return null;
    return vector((await res.json() as { embedding?: unknown }).embedding) ?? null;
  } catch { return null; }
}

const documents = () => store.getKnowledgeDocs();
const stillCurrent = (doc: KnowledgeDoc) => documents().some(d => d.id === doc.id && d.title === doc.title && d.content === doc.content && d.createdAt === doc.createdAt);
function currentExcerpts(): Map<string, KnowledgeExcerpt> {
  return new Map(documents().flatMap(doc => knowledgeChunks(doc).map(chunk => [excerptKey(chunk), chunk] as const)));
}
function currentRows(conn: SqliteDb, excerpts = currentExcerpts()): Array<{ excerpt: KnowledgeExcerpt; embedding: number[] }> {
  const rows: Array<{ excerpt: KnowledgeExcerpt; embedding: number[] }> = [];
  for (const row of conn.prepare('SELECT chunk_id, doc_id, title, text, embedding_json FROM doc_chunks').all()) {
    const excerpt = excerpts.get(String(row.chunk_id));
    if (!excerpt || excerpt.docId !== row.doc_id || excerpt.title !== row.title || excerpt.snippet !== row.text) continue;
    try {
      const embedding = vector(JSON.parse(String(row.embedding_json)));
      if (embedding) rows.push({ excerpt, embedding });
    } catch { /* Ignore malformed or stale cache rows; the local source document remains authoritative. */ }
  }
  return rows;
}

export async function indexKnowledgeDocVectors(ollamaUrl: string, doc: KnowledgeDoc): Promise<number> {
  if (!embeddingEndpoint(ollamaUrl) || !stillCurrent(doc)) return 0;
  const conn = getVecDb();
  if (!conn) return 0;
  const chunks = knowledgeChunks(doc);
  if (!chunks.length) return 0;
  // Bounded optional semantic index samples the entire document; keyword search always reads all of it.
  const sample = chunks.length <= INDEX_SAMPLE ? chunks : Array.from({ length: INDEX_SAMPLE }, (_, i) => chunks[Math.round(i * (chunks.length - 1) / (INDEX_SAMPLE - 1))]);
  const token = Symbol();
  runningIndex.set(doc.id, token);
  const active = () => runningIndex.get(doc.id) === token && stillCurrent(doc);
  const ins = conn.prepare('INSERT OR REPLACE INTO doc_chunks (chunk_id, doc_id, title, text, embedding_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)');
  let count = 0;
  try {
    for (const chunk of sample) {
      if (!active()) break;
      const embedding = await embedText(ollamaUrl, `${doc.title}\n\n${chunk.snippet}`);
      // A concurrent removal, replacement or reindex invalidates work already in flight.
      if (!active() || !embedding) break;
      ins.run(excerptKey(chunk), doc.id, doc.title, chunk.snippet, JSON.stringify(embedding), Date.now());
      count++;
    }
    return active() ? count : 0;
  } finally { if (runningIndex.get(doc.id) === token) runningIndex.delete(doc.id); }
}

export function deleteKnowledgeDocVectors(docId: string): void {
  runningIndex.delete(docId);
  const conn = getVecDb();
  if (!conn) return;
  try { conn.prepare('DELETE FROM doc_chunks WHERE doc_id = ?').run(docId); } catch { /* Source deletion remains authoritative. */ }
}

export function getVectorIndexStats(): { available: boolean; chunks: number; docs: number; model: string } {
  const conn = getVecDb();
  if (!conn) return { available: false, chunks: 0, docs: 0, model: EMBED_MODEL };
  try {
    const rows = currentRows(conn);
    return { available: true, chunks: rows.length, docs: new Set(rows.map(r => r.excerpt.docId)).size, model: EMBED_MODEL };
  } catch { return { available: false, chunks: 0, docs: 0, model: EMBED_MODEL }; }
}

export async function hybridRagSearch(params: { ollamaUrl: string; query: string; keywordHits: KnowledgeHit[]; maxResults?: number }): Promise<SemanticRagHit[]> {
  const { ollamaUrl, query, keywordHits } = params;
  const maxResults = Math.max(0, Math.min(24, Math.floor(params.maxResults ?? 4)));
  if (!maxResults) return [];
  const validKeywords = (excerpts: Map<string, KnowledgeExcerpt>) => keywordHits.filter(hit => {
    const current = excerpts.get(excerptKey(hit));
    return current?.snippet === hit.snippet && current?.title === hit.title && current?.createdAt === hit.createdAt;
  });
  const keywordOnly = () => validKeywords(currentExcerpts()).slice(0, maxResults).map(h => ({ ...h, mode: 'keyword' as const }));
  const conn = getVecDb();
  if (!conn || !query.trim() || !embeddingEndpoint(ollamaUrl)) return keywordOnly();
  try { if (!currentRows(conn).length) return keywordOnly(); } catch { return keywordOnly(); }
  // Normal chat should not wait indefinitely for an optional embedding engine.
  const qVec = await embedText(ollamaUrl, query, QUERY_TIMEOUT);
  if (!qVec) return keywordOnly();
  const excerpts = currentExcerpts();
  let rows: ReturnType<typeof currentRows>;
  try { rows = currentRows(conn, excerpts); } catch { return keywordOnly(); }
  const semantic = rows
    .map(row => ({ ...row.excerpt, sim: cosineSimilarity(qVec, row.embedding) }))
    .filter(row => row.sim > 0.25).sort((a,b) => b.sim - a.sim);
  const fused = new Map<string, { excerpt: KnowledgeExcerpt; rrf: number; semantic: boolean; keyword: boolean }>();
  semantic.slice(0, 12).forEach((row, i) => { const { sim: _sim, ...excerpt } = row; fused.set(excerptKey(excerpt), { excerpt, rrf: 1 / (60 + i + 1), semantic: true, keyword: false }); });
  validKeywords(excerpts).slice(0, 12).forEach((hit, i) => {
    const key = excerptKey(hit), old = fused.get(key);
    if (old) { old.rrf += 1 / (60 + i + 1); old.keyword = true; }
    else { const { score: _score, ...excerpt } = hit; fused.set(key, { excerpt, rrf: 1 / (60 + i + 1), semantic: false, keyword: true }); }
  });
  const hits: SemanticRagHit[] = [];
  for (const row of [...fused.values()].sort((a,b) => b.rrf - a.rrf)) {
    if (hits.some(h => h.docId === row.excerpt.docId && Math.min(h.endOffset,row.excerpt.endOffset) - Math.max(h.startOffset,row.excerpt.startOffset) > 0)) continue;
    hits.push({ ...row.excerpt, score: Number(row.rrf.toFixed(4)), mode: row.semantic && row.keyword ? 'hybrid' : row.semantic ? 'semantic' : 'keyword' });
    if (hits.length >= maxResults) break;
  }
  return hits;
}
