import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { pickModels } from '../server/catalog.js';
import { compareScore, noteFor } from '../shared/modelNotes.js';

const pick = (memoryGb: number, fast: boolean, graphicsGb?: number) => {
  const { best, quicker } = pickModels({ memoryGb, fast, graphicsGb });
  return [best.id, quicker?.id];
};

test('the first start suggests a model that fits the computer', () => {
  // Macs with an Apple chip
  assert.deepEqual(pick(64, true), ['qwen4:35b-a3b', 'qwen3.8:27b']);
  assert.deepEqual(pick(32, true), ['qwen3.8:27b', 'qwen3.5:9b']);
  assert.deepEqual(pick(16, true), ['qwen3.5:9b', 'qwen3.5:2b']);
  assert.deepEqual(pick(8, true), ['qwen3.5:4b', undefined]);
  // An Intel Mac: no dense model that would crawl
  assert.deepEqual(pick(32, false), ['gemma4:26b', 'qwen3.5:4b']);
  assert.deepEqual(pick(16, false), ['qwen3.5:9b', 'qwen3.5:2b']);
  // A dense model must fit in a separate graphics card
  assert.equal(pick(32, true, 12)[0], 'gemma4:26b');
  // The smallest is still offered when nothing fits
  assert.equal(pick(4, false)[0], 'qwen3.5:2b');
});

test('a score is only compared with models that took the same version of the test', () => {
  const small = noteFor('qwen3.8:27b')!.score!;
  const { words, rows } = compareScore(small, 'qwen3.8:27b');
  assert.equal(words, 'Scores between Claude Haiku 4.5 and GPT-6 Luna');
  assert.deepEqual(rows.map((row) => row.value), [7, 20, 28, 65]);
  assert.match(compareScore(noteFor('qwen3.5:9b')!.score!, 'qwen3.5:9b').words, /GPT-5 at low effort/);

  // A known model is not compared with itself.
  const fable = compareScore(noteFor('anthropic:claude-fable-5-2')!.score!, 'anthropic:claude-fable-5-2');
  assert.equal(fable.words, 'Scores between GPT-6.3 Astra and Claude Opus 5.6');
  assert.equal(fable.rows.filter((row) => row.value === 62).length, 1);

  // An altered copy was not tested.
  assert.equal(noteFor('someone/qwen3.5-abliterated:9b')?.score, undefined);
  assert.equal(noteFor('hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M')?.score, undefined);
});

test('the first start never offers a model that can only search', async () => {
  const { store } = await import('../server/store.js');
  const { setupRoutes } = await import('../server/routes/setup.js');
  // Ollama reports what each model can do; the name alone does not decide it.
  const models = [
    { name: 'nomic-embed-text:latest', size: 274e6, details: {}, capabilities: ['embedding'] },
    { name: 'qwen3.5:4b', size: 3.3e9, details: {}, capabilities: ['completion', 'tools'] },
  ];
  const engine = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(req.url === '/api/tags' ? { models } : req.url === '/api/version' ? { version: '0.40.0' } : { models: [] }));
  }).listen(0, '127.0.0.1');
  const app = express().use(setupRoutes).listen(0, '127.0.0.1');
  await Promise.all([once(engine, 'listening'), once(app, 'listening')]);
  try {
    store.updateSettings({ ollamaUrl: `http://127.0.0.1:${(engine.address() as AddressInfo).port}` });
    const report = await (await fetch(`http://127.0.0.1:${(app.address() as AddressInfo).port}/api/setup`)).json();
    assert.equal(report.ollama, 'running');
    assert.deepEqual(report.installed, ['qwen3.5:4b']);
  } finally {
    engine.close();
    app.close();
  }
});
