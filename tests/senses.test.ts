import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { afterWakeWords, Hearing, toWav } from '../src/lib/wake.js';

process.env.AETHER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-senses-'));
const { buildProviderMessages } = await import('../server/providers.js');
const { leavesComputer } = await import('../server/limits.js');
const { store } = await import('../server/store.js');

test('"Hey U1" is found in the ways that it is written down, and other talk is not', () => {
  for (const text of ['Hey U1', 'Hey, U-1.', 'hey you one', 'Hey, you won!', 'Hey Yuan.', 'Okay U 1']) assert.equal(afterWakeWords(text), '', text);
  assert.equal(afterWakeWords(' Hey U1, what is on today?'), 'what is on today?');
  for (const text of ['Hey you, one moment', 'Hey you there', 'He said hey U1', 'U1', 'Hey U100 is a car', 'Hey, you wonder why', '']) assert.equal(afterWakeWords(text), undefined, text);
});

test('only short things that were said are kept, with their first moment', () => {
  const hearing = new Hearing();
  const feed = (seconds: number, loud: boolean) => {
    let heard: Float32Array | undefined;
    for (let i = 0; i < seconds * 20; i += 1) heard = hearing.push(new Float32Array(800).fill(loud ? 0.3 : 0.001)) ?? heard;
    return heard;
  };
  assert.equal(feed(30, false), undefined);
  feed(1.5, true);
  const said = feed(1, false)!;
  assert.ok(said.length > 16_000 * 2.4 && said.length < 16_000 * 3, String(said.length / 16_000));
  assert.ok(said[0] < 0.01, 'starts before the voice');
  assert.equal(feed(1, false), undefined);
  feed(25, true);
  assert.equal(feed(1, false), undefined, 'a long talk is not written down');
  const wav = Buffer.from(toWav(new Float32Array([0, 1, -1])), 'base64');
  assert.equal(wav.length, 50);
  assert.equal(wav.toString('latin1', 0, 4) + wav.readUInt32LE(24), 'RIFF16000');
  assert.deepEqual([wav.readInt16LE(46), wav.readInt16LE(48)], [32_767, -32_767]);
});

test('a picture of the screen stays away from models on other computers', () => {
  const message = { id: '1', role: 'user', content: 'What is this?', createdAt: 1, attachments: [{ id: 'a', name: 'Your screen', kind: 'image', mimeType: 'image/jpeg', size: 3, data: 'SCREEN', screen: true }, { id: 'b', name: 'cat', kind: 'image', mimeType: 'image/png', size: 3, data: 'CAT' }] };
  const send = (hide: boolean) => buildProviderMessages('', [message as never], undefined, hide)[0];
  assert.deepEqual(send(false).images, ['SCREEN', 'CAT']);
  assert.deepEqual(send(true).images, ['CAT']);
  assert.match(send(true).content, /left out/);
  assert.deepEqual(['anthropic:claude-opus-5-6', 'qwen4:cloud', 'qwen3.5:9b', 'local'].map(leavesComputer), [true, true, false, false]);
  store.updateSettings({ ollamaUrl: 'http://192.168.1.20:11434' });
  assert.equal(leavesComputer('qwen3.5:9b'), true);
  assert.deepEqual([store.getSettings().wakeWord, store.getSettings().screenLook, store.getSettings().screenToCloud], [false, false, false]);
});
