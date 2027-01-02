import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { randomUUID } from 'node:crypto';
import type { ChatMessage, Conversation, StreamEvent } from '../shared/types.js';
import { answer } from '../server/answers.js';
import { store } from '../server/store.js';

const deferred = () => { let open!: () => void; const promise = new Promise<void>(resolve => { open = resolve; }); return { promise, open }; };

async function lateAnswerFixture(t: TestContext) {
  store.updateSettings({ provider: 'ollama', ollamaUrl: 'http://127.0.0.1:14111', defaultModel: 'fixture', contextLimit: 8192, webResearchEnabled: false });
  const reached = deferred(); const release = deferred();
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/chat') {
      reached.open();
      await release.promise;
      // A server which does not promptly respect abort must still be harmless.
      return new Response(JSON.stringify({ message: { content: 'Late answer' }, done: true }) + '\n');
    }
    if (url.pathname === '/api/tags') return Response.json({ models: [{ name: 'fixture', capabilities: ['chat'] }] });
    if (url.pathname === '/api/ps') return Response.json({ models: [] });
    throw new Error('Unexpected fixture request: ' + url.pathname);
  });
  const realInterval = globalThis.setInterval;
  let saveTick: () => void = () => { throw new Error('The progress saver was not registered.'); };
  t.mock.method(globalThis, 'setInterval', (callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    if (delay === 5000) {
      saveTick = () => callback(...args);
      return realInterval(() => {}, 60_000);
    }
    return realInterval(callback, delay, ...args);
  });
  const id = randomUUID();
  const message: ChatMessage = { id: randomUUID(), role: 'assistant', content: '', createdAt: 2, streaming: true };
  const conv: Conversation = { id, title: 'Old', model: 'fixture', mode: 'chat', workspacePath: null, pinned: false, createdAt: 1, updatedAt: 1, messages: [{ id: randomUUID(), role: 'user', content: 'Fixture question', createdAt: 1 }, message] };
  store.saveConversation(conv);
  const events: StreamEvent[] = [];
  const finished = answer(conv, message, event => events.push(event), controller.signal);
  t.after(async () => { controller.abort(); release.open(); await finished; store.deleteConversation(id); });
  await reached.promise;
  return { id, conv, finished, controller, release, saveTick, events };
}

test('a periodic answer save after Delete does not bring the chat back', async t => {
  const f = await lateAnswerFixture(t);
  f.controller.abort();
  store.deleteConversation(f.id);
  const beforeEvents = f.events.length;
  f.saveTick();
  const beforeCompletion = store.getConversation(f.id);
  f.release.open(); await f.finished;
  assert.equal(beforeCompletion, undefined);
  assert.equal(store.getConversation(f.id), undefined);
  assert.equal(f.events.length, beforeEvents, 'no late snapshot or done event can restore the removed chat in the UI');
});

test('a late answer and its progress saver cannot overwrite a replacement chat with the same id', async t => {
  const f = await lateAnswerFixture(t);
  f.controller.abort();
  store.deleteConversation(f.id);
  const replacement: Conversation = { ...f.conv, title: 'New chat', messages: [] };
  store.saveConversation(replacement);
  f.saveTick();
  const beforeCompletion = store.getConversation(f.id);
  f.release.open(); await f.finished;
  assert.equal(beforeCompletion, replacement);
  assert.equal(store.getConversation(f.id), replacement);
  assert.deepEqual(replacement.messages, []);
});
