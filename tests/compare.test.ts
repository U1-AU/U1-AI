import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import type { CompareEvent } from '../shared/types.js';

// Stands in for Ollama. It notes how many answers run at once.
let running = 0;
let most = 0;
let broken = '';
const ollama = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  if (req.url !== '/api/chat') return void res.end('{}');
  const { model } = JSON.parse(raw);
  if (model === broken) return void res.writeHead(500).end(JSON.stringify({ error: 'out of memory' }));
  most = Math.max(most, ++running);
  res.write(JSON.stringify({ message: { content: `From ` } }) + '\n');
  await new Promise((done) => setTimeout(done, 60));
  running -= 1;
  res.end(JSON.stringify({ message: { content: model }, done: true, eval_count: 2, eval_duration: 1e8 }) + '\n');
}).listen(0, '127.0.0.1');
await once(ollama, 'listening');

const root = mkdtempSync(join(tmpdir(), 'u1-compare-'));
process.env.AETHER_DATA_DIR = root;
const { store } = await import('../server/store.js');
const { compareRoutes } = await import('../server/routes/compare.js');
store.updateSettings({ ollamaUrl: `http://127.0.0.1:${(ollama.address() as AddressInfo).port}` });
const server = express().use(express.json(), compareRoutes).listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/`;
test.after(() => {
  server.close();
  ollama.close();
  rmSync(root, { recursive: true, force: true });
});

const post = (route: string, body: unknown) =>
  fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const eventsOf = async (response: Response): Promise<any[]> =>
  (await response.text()).split('\n\n').filter(Boolean).map((line) => JSON.parse(line.slice(6)) as CompareEvent);
const textOf = (events: any[], side: string) => events.filter((e) => e.side === side && e.type === 'delta').map((e) => e.delta).join('');

test('Both models answer, one after the other on this computer', async () => {
  const events = await eventsOf(await post('compare', { prompt: 'Hi', modelA: 'one', modelB: 'two' }));
  assert.equal(textOf(events, 'a'), 'From one');
  assert.equal(textOf(events, 'b'), 'From two');
  assert.equal(most, 1);
  assert.equal(events.filter((e) => e.type === 'done').length, 2);
});

test('A model that fails does not stop the other one', async () => {
  broken = 'one';
  const events = await eventsOf(await post('compare', { prompt: 'Hi', modelA: 'one', modelB: 'two' }));
  broken = '';
  assert.ok(events.some((e) => e.side === 'a' && e.type === 'error'));
  assert.equal(textOf(events, 'b'), 'From two');
});

test('A kept answer is saved, in a new chat or the open one', async () => {
  const made: any = await (await post('compare/keep', { prompt: 'Which?', answer: 'This one', model: 'two' })).json();
  const again: any = await (await post('compare/keep', { prompt: 'And?', answer: 'That', model: 'one', conversationId: made.id })).json();
  assert.equal(again.id, made.id);
  assert.deepEqual(store.getConversation(made.id)?.messages.map((m) => m.content), ['Which?', 'This one', 'And?', 'That']);
  assert.equal((await post('compare/keep', { prompt: 'x', answer: ' ', model: 'one' })).status, 400);
});
