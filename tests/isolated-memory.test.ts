import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Conversation } from '../shared/types.js';
import { store } from '../server/store.js';
import { learnFrom } from '../server/memory.js';

test('private and isolated projects never read a model to learn global memory, while normal chat can', async (t) => {
  const isolated = randomUUID();
  const localOnly = randomUUID();
  const shared = randomUUID();
  store.updateSettings({ provider: 'ollama', ollamaUrl: 'http://127.0.0.1:11434', defaultModel: 'fixture', contextLimit: 8192, projects: [
    { id: isolated, name: 'Isolated', instructions: '', isolated: true },
    { id: localOnly, name: 'Local only', instructions: '', localOnly: true },
    { id: shared, name: 'Shared', instructions: '' },
  ] });
  const sample = (projectId: string): Conversation => ({ id: randomUUID(), projectId, title: 'Fixture', model: 'fixture', mode: 'chat', pinned: false,
    workspacePath: null, createdAt: 1, updatedAt: 1, messages: [{ id: randomUUID(), role: 'user', content: 'I prefer alpha workouts.', createdAt: 1 }] });
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (url.pathname === '/api/tags') return Response.json({ models: [{ name: 'fixture', capabilities: ['chat'] }] });
    if (url.pathname === '/api/ps') return Response.json({ models: [] });
    if (url.pathname === '/api/chat') return new Response(JSON.stringify({ message: { content: 'NEW preference: Prefers alpha workouts.' }, done: true }) + '\n');
    throw new Error('Unexpected fixture endpoint: ' + url.pathname);
  });
  assert.deepEqual(await learnFrom(sample(isolated)), []);
  assert.deepEqual(await learnFrom(sample(localOnly)), []);
  assert.deepEqual(calls, [], 'no inference or discovery request for private project');
  assert.equal(store.getMemories().length, 0);
  const learned = await learnFrom(sample(shared));
  assert.ok(calls.includes('/api/chat'), 'positive control reached fake local model');
  assert.equal(learned[0]?.text, 'Prefers alpha workouts.');
  assert.equal(store.getMemories().length, 1);
});
