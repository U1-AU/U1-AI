import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { KnowledgeDoc } from '../shared/types.js';
import { store } from '../server/store.js';
import { deleteKnowledgeDocVectors, embedText, getVectorIndexStats, hybridRagSearch, indexKnowledgeDocVectors } from '../server/embeddings.js';

function add(t: test.TestContext, title: string, content: string): KnowledgeDoc {
  const doc: KnowledgeDoc = { id: randomUUID(), title, content, createdAt: Date.now(), sizeChars: content.length };
  store.addKnowledgeDoc(doc);
  t.after(() => { store.deleteKnowledgeDoc(doc.id); deleteKnowledgeDocVectors(doc.id); });
  return doc;
}

test('local knowledge ranks real body matches above title noise and returns stable source boundaries', (t) => {
  const filler = add(t, 'Audit', 'Unrelated background. '.repeat(100));
  const actual = add(t, 'Reference', 'The audit finding involved a missing certificate and a failing integrity check.');
  const hits = store.searchKnowledgeChunks('audit certificate integrity', 4);
  assert.equal(hits[0]?.title, actual.title);
  assert.equal(hits[0]?.docId, actual.id);
  const hit = hits[0];
  assert.equal(actual.content.slice(hit.startOffset, hit.endOffset), hit.snippet);
  assert.ok(hits.filter(item => item.title === filler.title).length <= 1, 'Title-only hits must not flood the results');
});

test('keyword retrieval searches the entire document and respects Unicode and whole words', (t) => {
  const doc = add(t, 'Reference manual', 'Nothing relevant. '.repeat(3000) + 'The mémoire dataset contains a verified result.');
  const falseMatch = add(t, 'Other', 'This says subaudit and auditing but does not contain the exact requested word.');
  const hits = store.searchKnowledgeChunks('mémoire', 3);
  assert.equal(hits[0]?.title, doc.title);
  assert.match(hits[0]?.snippet ?? '', /mémoire/);
  assert.ok(hits[0].startOffset > 40_000);
  assert.ok(!store.searchKnowledgeChunks('audit', 3).some(item => item.title === falseMatch.title));
});

test('additions never silently evict previously saved knowledge', (t) => {
  const docs = Array.from({length: 30}, (_,i) => add(t, `Fixture ${i}`, 'Synthetic content for the document.'));
  const extra: KnowledgeDoc = { id: randomUUID(), title: 'Extra', content: 'Synthetic content.', sizeChars: 18, createdAt: Date.now() };
  t.after(() => store.deleteKnowledgeDoc(extra.id));
  assert.throws(() => store.addKnowledgeDoc(extra), /limit|full/i);
  assert.ok(docs.every(doc => store.getKnowledgeDocs().some(saved => saved.id === doc.id)));
});

test('remote embedding endpoints cannot receive private local knowledge or queries', async (t) => {
  let calls = 0;
  const mock = t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({ embedding: [1, 0] }); });
  assert.equal(await embedText('https://example.com', 'synthetic private content'), null);
  assert.equal(calls, 0);
  mock.mock.restore();
});

test('deleting knowledge during indexing does not resurrect it', async (t) => {
  const doc = add(t, 'Deleted fixture', 'The synthetic private fact is to be removed.');
  let finish!: (result: Response) => void;
  let started!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  const mockedResponse = new Promise<Response>(resolve => { finish = resolve; });
  const mock = t.mock.method(globalThis, 'fetch', async () => { started(); return mockedResponse; });
  const pending = indexKnowledgeDocVectors('http://127.0.0.1:11434', doc);
  await ready;
  store.deleteKnowledgeDoc(doc.id);
  deleteKnowledgeDocVectors(doc.id);
  finish(Response.json({ embedding: [1, 0] }));
  assert.equal(await pending, 0);
  mock.mock.restore();
  assert.equal(getVectorIndexStats().chunks, 0);
});

test('stale vector entries from earlier builds are not returned after document removal', async (t) => {
  const doc = add(t, 'Old fixture', 'The synthetic obsolete detail must not reach the model.');
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ embedding: [1, 0] }));
  assert.equal(await indexKnowledgeDocVectors('http://127.0.0.1:11434', doc), 1);
  assert.equal(getVectorIndexStats().chunks, 1);
  store.deleteKnowledgeDoc(doc.id); // Simulate an old build removing/evicting the document but leaving its index rows.
  const hits = await hybridRagSearch({ ollamaUrl: 'http://127.0.0.1:11434', query: 'detail', keywordHits: [] });
  assert.deepEqual(hits, []);
  assert.equal(getVectorIndexStats().chunks, 0);
  mock.mock.restore();
});

test('overlap boundaries never fabricate a whole-word match from a portion of a longer word', (t) => {
  const leading = add(t, 'First boundary', ' '.repeat(657) + 'subaudit' + ' background'.repeat(85));
  const trailing = add(t, 'Second boundary', ' '.repeat(815) + 'audittrail' + ' background'.repeat(85));
  assert.ok(!store.searchKnowledgeChunks('audit', 5).some(hit => hit.docId === leading.id || hit.docId === trailing.id));
});

test('hybrid fusion preserves distinct source IDs for identically titled documents', async (t) => {
  const a = add(t, 'Report', 'The synthetic title is shared but the document ID is unique.');
  const b = add(t, 'Report', 'The synthetic title is shared but the document ID is unique.');
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ embedding: [1, 0] }));
  await indexKnowledgeDocVectors('http://127.0.0.1:11434', a);
  await indexKnowledgeDocVectors('http://127.0.0.1:11434', b);
  const hits = await hybridRagSearch({ ollamaUrl: 'http://127.0.0.1:11434', query: 'synthetic', keywordHits: store.searchKnowledgeChunks('synthetic', 5) });
  assert.deepEqual(new Set(hits.map(hit => hit.docId)), new Set([a.id, b.id]));
  assert.ok(hits.every(hit => hit.mode === 'hybrid' && hit.endOffset > hit.startOffset));
  mock.mock.restore();
});

test('overlapping chunks retain separate audit and certificate evidence', async (t) => {
  const body = 'x '.repeat(55) + 'audit ' + 'x '.repeat(440) + 'certificate ' + 'x '.repeat(20);
  const doc = add(t, 'Separate findings', body);
  assert.equal(body.indexOf('audit'), 110);
  assert.equal(body.indexOf('certificate'), 996);
  const query = 'audit certificate';
  const keywords = store.searchKnowledgeChunks(query, 5).filter(h => h.docId === doc.id);
  assert.equal(keywords.length, 2);
  assert.ok(keywords.some(h => h.snippet.includes('audit')));
  assert.ok(keywords.some(h => h.snippet.includes('certificate')));
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ embedding: [1, 0] }));
  await indexKnowledgeDocVectors('http://127.0.0.1:11434', doc);
  const hits = await hybridRagSearch({ ollamaUrl: 'http://127.0.0.1:11434', query, keywordHits: keywords });
  assert.ok(hits.some(h => h.docId === doc.id && h.snippet.includes('audit')));
  assert.ok(hits.some(h => h.docId === doc.id && h.snippet.includes('certificate')));
  for (const hit of hits) assert.equal(body.slice(hit.startOffset, hit.endOffset), hit.snippet);
  mock.mock.restore();
});

test('adjacent excerpts sharing only the same keyword occurrence do not crowd lexical retrieval', (t) => {
  const doc = add(t, 'One finding', 'x '.repeat(355) + 'audit ' + 'x '.repeat(100));
  const hits = store.searchKnowledgeChunks('audit', 5).filter(h => h.docId === doc.id);
  assert.equal(hits.length, 1);
});
