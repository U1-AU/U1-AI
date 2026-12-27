import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { RECOMMENDED, paceOn, suits } from '../shared/recommended.js';
import { modelTags } from '../shared/modelTags.js';

const mac = { memoryGb: 32, fast: false };

test('a local model may be silent for longer than fetch waits, and Stop still works', async (t) => {
  const { sendPatiently } = await import('../server/patient.js');
  const server = http.createServer((request, response) => {
    let text = '';
    request.on('data', (part) => (text += part));
    request.on('end', () => {
      if (request.url === '/never') return;
      response.writeHead(200);
      response.write(`${text}\n`);
      setTimeout(() => response.end('done'), 30);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const answer = await sendPatiently(new URL(`${base}/ok`), { method: 'POST', body: 'größer', headers: {} });
  assert.equal(answer.status, 200);
  assert.equal(await answer.text(), 'größer\ndone');
  const stop = new AbortController();
  const waiting = sendPatiently(new URL(`${base}/never`), { method: 'POST', body: '', headers: {}, signal: stop.signal });
  setTimeout(() => stop.abort(), 20);
  await assert.rejects(waiting, { name: 'AbortError' });
});

test('recommended models say what they are for, and which suit an Intel Mac', () => {
  assert.equal(new Set(RECOMMENDED.map((model) => model.id)).size, RECOMMENDED.length);
  for (const model of RECOMMENDED) {
    assert.ok(model.usedFor.length >= 2 && model.weak, model.id);
    assert.match(model.id, /:/, 'the version is fixed');
    // The label on the card is one that the name itself carries.
    if (model.kind) assert.ok(modelTags({ name: model.id }).some((tag) => tag.kind === 'open'), model.id);
    assert.ok(suits(model, mac), `${model.id} fits a 32 GB Mac without a usable graphics chip`);
  }
  for (const use of ['everyday', 'work', 'open']) assert.ok(RECOMMENDED.some((model) => model.use === use));
  assert.equal(paceOn({ sizeGb: 18 }, mac), 'slow');
  assert.equal(paceOn({ sizeGb: 18, mixture: true }, mac), 'steady');
  assert.equal(paceOn({ sizeGb: 3.3 }, mac), 'quick');
  assert.equal(paceOn({ sizeGb: 37, mixture: true }, mac), 'large');
});

test('a computer without a fast chip thinks only when it is asked to', async () => {
  const { needsThought } = await import('../server/thinking.js');
  const ask = (content: string, fast: boolean) => needsThought([{ role: 'user', content }], fast);
  assert.equal(ask('How much is a cup of flour in grams?', true), true);
  assert.equal(ask('How much is a cup of flour in grams?', false), false);
  assert.equal(ask('Think hard: which of these two plans costs less?', false), true);
});
