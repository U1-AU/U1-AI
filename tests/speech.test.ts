import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextSentences, SpeechDetector } from '../src/lib/speech.js';

test('An answer is read aloud one finished sentence at a time, without code', () => {
  const text = 'Hello there. This is **bold**, version 2.5 of it! And then';
  const first = nextSentences(text, 0, false);
  assert.deepEqual(first.say, ['Hello there.', 'This is bold, version 2.5 of it!']);
  assert.deepEqual(nextSentences(text, first.to, false).say, []);
  assert.deepEqual(nextSentences(text, first.to, true).say, ['And then']);

  const code = 'Run this:\n```sh\nrm. x\n';
  assert.deepEqual(nextSentences(code, 0, false).say, ['Run this:']);
  assert.deepEqual(nextSentences(`${code}\`\`\`\nDone.`, 0, true).say, ['Run this:', 'The code is on screen.', 'Done.']);
  assert.deepEqual(nextSentences('---\n', 0, true).say, []);
});

test('Talking starts with a voice and ends after a pause, not at a click or a breath', () => {
  const detector = new SpeechDetector();
  const feed = (level: number, times: number) => Array.from({ length: times }, () => detector.push(level, 50)).filter(Boolean);
  assert.deepEqual(feed(0.005, 20), []);
  assert.deepEqual(feed(0.3, 1), []);
  assert.deepEqual(feed(0.005, 5), []);
  assert.deepEqual(feed(0.1, 10), ['start']);
  assert.deepEqual(feed(0.005, 10), []);
  assert.deepEqual(feed(0.1, 5), []);
  assert.deepEqual(feed(0.005, 30), ['end']);
});
