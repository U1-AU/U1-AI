import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../server/store.js';
import { streamProviderChat } from '../server/providers.js';

const ndjson = (line: object) => JSON.stringify(line);
const event = (line: object) => 'data: ' + JSON.stringify(line);
function fixture(t: TestContext, provider: 'ollama' | 'local_api', parts: string[]) {
  const encoded = new TextEncoder().encode(parts.join(''));
  // Split individual UTF-8 bytes deliberately, including the middle of multibyte characters.
  const stream = new ReadableStream<Uint8Array>({ start(controller) { for (const byte of encoded) controller.enqueue(Uint8Array.of(byte)); controller.close(); } });
  t.mock.method(globalThis, 'fetch', async () => new Response(stream));
  let shown = '';
  const run = () => streamProviderChat({
    settings: { ...DEFAULT_SETTINGS, provider, contextLimit: 8192, workloadProfile: 'custom' },
    model: 'fixture', messages: [{ role: 'user', content: 'Synthetic test' }], signal: new AbortController().signal,
    enableThinking: false, onToken: delta => { shown += delta; }, onThinking: () => {}, onThinkingDone: () => {}, uncounted: true,
  });
  return { run, shown: () => shown };
}

test('Ollama consumes final unterminated NDJSON record, preserving UTF-8', async t => {
  const f = fixture(t, 'ollama', [ndjson({ message: { content: 'Hello 🪄' }, done: true })]);
  assert.equal((await f.run()).content, 'Hello 🪄');
  assert.equal(f.shown(), 'Hello 🪄');
});

test('Ollama rejects partial text and tools if the terminal done record never arrives', async t => {
  const f = fixture(t, 'ollama', [ndjson({ message: { content: 'Partial text', tool_calls: [{ function: { name: 'run_command', arguments: { command: 'fixture' } } }] } }) + '\n']);
  await assert.rejects(f.run(), /incomplete|completion|terminated/i);
  assert.equal(f.shown(), 'Partial text');
});

test('Ollama rejects malformed stream records rather than quietly finishing later', async t => {
  const f = fixture(t, 'ollama', ['{bad json}\n', ndjson({ message: { content: 'Final' }, done: true }) + '\n']);
  await assert.rejects(f.run(), /malformed/i);
});

test('Ollama rejects invalid tool arguments instead of producing an empty argument object', async t => {
  const f = fixture(t, 'ollama', [ndjson({ message: { tool_calls: [{ function: { name: 'run_command', arguments: '{bad json' } }] }, done: true }) + '\n']);
  await assert.rejects(f.run(), /tool arguments|tool call/i);
});

test('compatible stream accepts explicit finish_reason even without a final newline', async t => {
  const f = fixture(t, 'local_api', [event({ choices: [{ delta: { content: 'Hello 🪄' }, finish_reason: 'stop' }] })]);
  assert.equal((await f.run()).content, 'Hello 🪄');
  assert.equal(f.shown(), 'Hello 🪄');
});

test('compatible stream accepts the DONE sentinel and reconstructs complete fragmented tool arguments', async t => {
  const f = fixture(t, 'local_api', [
    event({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'search', arguments: '{"q":' } }] } }] }) + '\n\n',
    event({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"fixture"}' } }] } }] }) + '\n\n',
    event({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }) + '\n\n', 'data: [DONE]',
  ]);
  assert.deepEqual((await f.run()).toolCalls, [{ name: 'search', args: { q: 'fixture' } }]);
});

test('compatible stream rejects a graceful EOF without an explicit terminal indication', async t => {
  const f = fixture(t, 'local_api', [event({ choices: [{ delta: { content: 'Partial text' } }] }) + '\n\n']);
  await assert.rejects(f.run(), /incomplete|completion|terminated/i);
  assert.equal(f.shown(), 'Partial text');
});

test('compatible stream rejects invalid tool arguments even when DONE is present', async t => {
  const f = fixture(t, 'local_api', [event({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'search', arguments: '{bad' } }] } }] }) + '\n\n', 'data: [DONE]\n\n']);
  await assert.rejects(f.run(), /tool arguments|tool call/i);
});


test('a length-limited plain answer is explicitly labeled rather than silently complete', async t => {
  const f = fixture(t, 'ollama', [ndjson({ message: { content: 'Partial' }, done: true, done_reason: 'length' })]);
  assert.match((await f.run()).content, /length limit/);
  assert.match(f.shown(), /^Partial/);
});

test('a compatible stream with length limit does not release accumulated tool calls', async t => {
  const f = fixture(t, 'local_api', [event({ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'search', arguments: '{}' } }] }, finish_reason: 'length' }] })]);
  await assert.rejects(f.run(), /length limit.*tool/);
});
