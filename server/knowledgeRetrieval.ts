import type { KnowledgeDoc } from '../shared/types.js';

export const KNOWLEDGE_DOCUMENT_LIMIT = 30;
export const KNOWLEDGE_CAPACITY_ERROR = `The local knowledge library is full (${KNOWLEDGE_DOCUMENT_LIMIT} documents). Remove a document you no longer need before adding another.`;

export interface KnowledgeExcerpt {
  docId: string;
  chunkIndex: number;
  title: string;
  snippet: string;
  /** Half-open character range in the original stored content (JS string offsets). */
  startOffset: number;
  endOffset: number;
  createdAt: number;
}
export interface KnowledgeHit extends KnowledgeExcerpt { score: number }

const CHUNK_SIZE = 820;
const CHUNK_STEP = 660;
const STOP = new Set('a an and are as at be been but by can could did do does for from had has have how i in is it its may me my of on or our please should so than that the their them then there these they this to up us was were what when where which who why will with would you your'.split(' '));

/** Keep actual source offsets, not guessed page numbers. Overlap preserves nearby facts. */
export function knowledgeChunks(doc: KnowledgeDoc): KnowledgeExcerpt[] {
  const chunks: KnowledgeExcerpt[] = [];
  const wordChar = (c: string | undefined) => Boolean(c && /[\p{L}\p{N}\p{M}]/u.test(c));
  for (let start = 0, chunkIndex = 0; start < doc.content.length; start += CHUNK_STEP, chunkIndex++) {
    const nominalEnd = Math.min(doc.content.length, start + CHUNK_SIZE);
    let first = start, last = nominalEnd;
    // Do not manufacture a matching whole word by cutting a longer word at a chunk edge.
    if (first > 0 && wordChar(doc.content[first - 1]) && wordChar(doc.content[first])) {
      while (first < last && wordChar(doc.content[first])) first++;
    }
    if (last < doc.content.length && wordChar(doc.content[last - 1]) && wordChar(doc.content[last])) {
      while (last > first && wordChar(doc.content[last - 1])) last--;
    }
    const raw = doc.content.slice(first, last);
    const snippet = raw.trim();
    if (snippet) {
      const startOffset = first + raw.length - raw.trimStart().length;
      chunks.push({ docId: doc.id, chunkIndex, title: doc.title, snippet, startOffset, endOffset: startOffset + snippet.length, createdAt: doc.createdAt });
    }
    if (nominalEnd >= doc.content.length) break;
  }
  return chunks;
}

const words = (text: string) => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
const overlap = (terms: string[], values: Set<string>) => terms.reduce((n, term) => n + Number(values.has(term)), 0);

/** Local retrieval without network, model downloads or transcription. Match whole, Unicode words;
 * title-only matches can nominate an overview but cannot flood every chunk of a document. */
export function searchKnowledge(docs: readonly KnowledgeDoc[], query: string, maxChunks = 3): KnowledgeHit[] {
  const terms = [...new Set(words(query).filter(t => t.length > 1 && !STOP.has(t)))].slice(0, 100);
  if (!terms.length || maxChunks <= 0) return [];
  const hits: KnowledgeHit[] = [];
  for (const doc of docs) {
    const titleMatches = overlap(terms, new Set(words(doc.title)));
    const chunks = knowledgeChunks(doc);
    const bodyHits: KnowledgeHit[] = [];
    for (const chunk of chunks) {
      const bodyMatches = overlap(terms, new Set(words(chunk.snippet)));
      if (!bodyMatches) continue;
      // Body evidence outranks a title-only hit; coverage matters more than repetition.
      const score = bodyMatches * 4 + (bodyMatches / terms.length) * 3 + titleMatches * 0.25;
      bodyHits.push({ ...chunk, score: Number(score.toFixed(4)) });
    }
    if (bodyHits.length) hits.push(...bodyHits);
    else if (titleMatches && chunks[0]) hits.push({ ...chunks[0], score: Number((titleMatches / terms.length).toFixed(4)) });
  }
  hits.sort((a,b) => b.score - a.score || b.createdAt - a.createdAt || a.docId.localeCompare(b.docId) || a.chunkIndex - b.chunkIndex);
  const picked: KnowledgeHit[] = [];
  // Suppress only duplicate matching occurrences, not adjacent passages with distinct evidence.
  // Offsets refer to the original snippet, so normalization cannot shift source positions.
  const termSet = new Set(terms);
  for (const hit of hits) {
    const evidence = [...hit.snippet.matchAll(/[\p{L}\p{N}\p{M}]+/gu)]
      .filter(match => words(match[0]).some(word => termSet.has(word)))
      .map(match => ({
        start: hit.startOffset + match.index,
        end: hit.startOffset + match.index + match[0].length,
      }));
    if (evidence.length && evidence.every(position => picked.some(prior =>
      prior.docId === hit.docId && prior.startOffset <= position.start && prior.endOffset >= position.end,
    ))) continue;
    picked.push(hit);
    if (picked.length >= maxChunks) break;
  }
  return picked;
}

export const excerptKey = (item: Pick<KnowledgeExcerpt, 'docId' | 'chunkIndex'>) => `${item.docId}#${item.chunkIndex}`;
