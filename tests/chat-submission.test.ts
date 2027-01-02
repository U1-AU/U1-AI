import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { randomUUID } from 'node:crypto';
import express from 'express';
import type { Conversation } from '../shared/types.js';
import { store } from '../server/store.js';
import { turns } from '../server/answers.js';
import { chatRoutes } from '../server/routes/chat.js';
import { conversationsRoutes } from '../server/routes/conversations.js';

function deferred() {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => { open = resolve; });
  return { promise, open };
}

async function fixture(t: TestContext) {
  const before = deferred();
  const release = deferred();
  let first = true;
  let modelCalls = 0;
  let discoveryCalls = 0;
  const fetchHttp = globalThis.fetch;
  const model = 'fixture';
  store.updateSettings({ provider: 'ollama', ollamaUrl: 'http://127.0.0.1:14111', defaultModel: model, contextLimit: 8192, autoSwitchModels: true, webResearchEnabled: false });
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input));
    if (url.pathname === '/api/tags') {
      discoveryCalls++;
      if (first) { first = false; before.open(); await release.promise; }
      return Response.json({ models: [{ name: model, capabilities: ['chat'] }] });
    }
    if (url.pathname === '/api/ps') return Response.json({ models: [] });
    if (url.pathname === '/api/chat') {
      modelCalls++;
      return new Response(JSON.stringify({ message: { content: 'Fixture answer.' }, done: true }) + '\n');
    }
    throw new Error('Unexpected fixture request: ' + url.pathname);
  });
  const app = express();
  app.use(express.json());
  app.use(chatRoutes, conversationsRoutes);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.on('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const id = randomUUID();
  const conv: Conversation = { id, title: 'Fixture', model, mode: 'chat', workspacePath: null, pinned: false, messages: [], createdAt: 1, updatedAt: 1 };
  store.saveConversation(conv);
  const send = (content: string, selected?:string) => fetchHttp(`${base}/api/chat/stream`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversationId: id, content, mode: 'chat', model:selected }) });
  const stop = () => fetchHttp(`${base}/api/chat/stop`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversationId: id }) });
  const watch = () => fetchHttp(`${base}/api/turns/${id}/events`);
  const remove = () => fetchHttp(`${base}/api/conversations/${id}`, { method: 'DELETE' });
  t.after(async () => {
    release.open();
    await turns.stop(id);
    store.deleteConversation(id);
    server.closeAllConnections();
    server.close();
  });
  return { id, send, stop, remove, watch, before, release, modelCalls: () => modelCalls, discoveryCalls:()=>discoveryCalls };
}

test('a second send is rejected before changing the chat while model discovery is pending', async (t) => {
  const f = await fixture(t);
  const first = f.send('First prompt');
  await f.before.promise;
  const second = await f.send('Second prompt');
  f.release.open();
  const response = await first;
  await response.text();
  await second.text();
  assert.equal(second.status, 409);
  assert.equal(response.status, 200);
  assert.deepEqual(store.getConversation(f.id)?.messages.map(m => m.content), ['First prompt', 'Fixture answer.']);
  assert.equal(f.modelCalls(), 1);
});

test('Stop cancels preparing chat without leaving a prompt, phantom answer or model call', async (t) => {
  const f = await fixture(t);
  const pending = f.send('Stopped prompt');
  await f.before.promise;
  assert.equal((await f.stop()).status, 200);
  f.release.open();
  const response = await pending; await response.text();
  assert.equal(response.status, 409);
  assert.equal(store.getConversation(f.id)?.messages.length, 0);
  assert.equal(f.modelCalls(), 0);
});

test('Delete during model discovery cancels preparation and never resurrects a chat', async (t) => {
  const f = await fixture(t);
  const pending = f.send('Deleted prompt');
  await f.before.promise;
  assert.equal((await f.remove()).status, 200);
  f.release.open();
  const response = await pending; await response.text();
  assert.equal(response.status, 409);
  assert.equal(store.getConversation(f.id), undefined);
  assert.equal(f.modelCalls(), 0);
});


test('a watcher reopening during preparation gets the committed prompt snapshot before streaming', async (t) => {
  const f = await fixture(t);
  const pending = f.send('Watched prompt');
  await f.before.promise;
  const watcher = await f.watch();
  f.release.open();
  const first = await pending;
  const [events] = await Promise.all([watcher.text(), first.text()]);
  const received = events.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
  assert.ok(received.some(event => event.type === 'snapshot' && event.conversation.messages[0]?.content === 'Watched prompt' && event.conversation.messages[1]?.streaming === true));
  assert.ok(received.some(event => event.type === 'done'));
});

test('a stopped old preparation cannot interfere with a new prompt for the same chat', async (t) => {
  const f = await fixture(t);
  const old = f.send('Old prompt');
  await f.before.promise;
  assert.equal((await f.stop()).status, 200);
  const fresh = await f.send('Fresh prompt');
  await fresh.text();
  f.release.open();
  const cancelled = await old; await cancelled.text();
  assert.equal(cancelled.status, 409);
  assert.equal(fresh.status, 200);
  assert.deepEqual(store.getConversation(f.id)?.messages.map(m => m.content), ['Fresh prompt', 'Fixture answer.']);
  assert.equal(f.modelCalls(), 1);
});

test('a picture request without a free maker returns setup help without calling a chat model', async (t) => {
  const f = await fixture(t);
  f.release.open();
  const response = await f.send('Generate a picture of a red fox');
  await response.text();
  assert.equal(response.status, 200);
  assert.match(store.getConversation(f.id)?.messages.at(-1)?.content ?? '', /free local/i);
  assert.equal(f.modelCalls(), 0);
});

test('a chat sent with an already selected model skips redundant inventory discovery',async t=>{
  const f=await fixture(t);
  f.release.open();
  const response=await f.send('Hello','fixture');
  await response.text();
  assert.equal(response.status,200);
  assert.equal(f.modelCalls(),1);
  assert.equal(f.discoveryCalls(),0);
});
