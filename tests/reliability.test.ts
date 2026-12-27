import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitContext, readShape, shortenOldResults } from '../server/contextSize.js';
import { findWrittenCalls, RepeatGuard } from '../server/toolCalls.js';
import { computerWarnings, planPercent } from '../shared/progress.js';
import { proofOf } from '../shared/proof.js';
import { parseSkill } from '../src/lib/starters.js';

const GB = 1024 ** 3;
const known = new Set(['read_file', 'edit_file', 'run_command']);

test('The context is as large as the model and the memory allow', () => {
  const info = {
    'qwen3.context_length': 262144,
    'qwen3.block_count': 48,
    'qwen3.attention.head_count': 32,
    'qwen3.attention.head_count_kv': 4,
    'qwen3.attention.key_length': 128,
  };
  const shape = readShape(info, 19 * GB);
  assert.equal(shape.bytesPerToken, 4 * 48 * 4 * 128);
  assert.equal(fitContext(shape, 32 * GB), 32768);
  assert.equal(fitContext(shape, 64 * GB), 65536);
  assert.equal(fitContext(shape, 16 * GB), 8192);
  assert.equal(fitContext({ ...shape, maxTokens: 4096 }, 64 * GB), 4096);
});

test('Tool calls written as text are found only at the end of an answer', () => {
  const json = findWrittenCalls('I will read it.\n```json\n{"name":"read_file","arguments":{"path":"a.ts"}}\n```', known);
  assert.deepEqual(json, { calls: [{ name: 'read_file', args: { path: 'a.ts' } }], text: 'I will read it.' });
  const two = findWrittenCalls(
    '<tool_call>{"name":"read_file","arguments":{"path":"a"}}</tool_call>\n<tool_call>{"name":"read_file","arguments":{"path":"b"}}</tool_call>',
    known,
  );
  assert.deepEqual(two.calls.map((call) => call.args.path), ['a', 'b']);
  const tags = findWrittenCalls('<tool_call>\n<function=edit_file>\n<parameter=path>\na.ts\n</parameter>\n<parameter=newText>\n  x\n</parameter>\n</function>\n</tool_call>', known);
  assert.deepEqual(tags.calls, [{ name: 'edit_file', args: { path: 'a.ts', newText: '  x' } }]);
  for (const text of [
    '```json\n{"name":"read_file","arguments":{"path":"a.ts"}}\n```\nThis is an example.',
    '```json\n{"name":"delete_everything","arguments":{}}\n```',
    'The config is {"name":"read_file"',
    '{"name":"u1","version":"1"}',
  ]) {
    assert.deepEqual(findWrittenCalls(text, known), { calls: [], text });
  }
});

test('A repeated action counts only when the result is the same', () => {
  const guard = new RepeatGuard();
  assert.equal(guard.count('run_command', { command: 'npm test' }, 'fail 1'), 1);
  assert.equal(guard.count('run_command', { command: 'npm test' }, 'fail 2'), 1);
  assert.equal(guard.count('run_command', { command: 'npm test' }, 'fail 2'), 2);
});

test('Old tool results are cut before the task itself is lost', () => {
  const messages = [
    { role: 'system', content: 'rules' },
    { role: 'user', content: 'the task' },
    { role: 'user', content: 'Tool results:' + 'x'.repeat(30_000) },
    { role: 'assistant', content: 'next' },
    { role: 'user', content: 'Tool results:' + 'y'.repeat(9_000) },
  ];
  shortenOldResults(messages, 8192);
  assert.equal(messages[1].content, 'the task');
  assert.ok(messages[2].content.length < 600);
  assert.equal(messages[4].content.length, 9_013);
});

test('A coding task shows what was checked after the last change', () => {
  const call = (name: string, extra: object = {}) => ({ name, status: 'completed', targetPath: 'a.ts', ...extra });
  const run = (command: string, exitCode = 0) => call('run_command', { command, exitCode, status: exitCode ? 'failed' : 'completed' });
  const proof = (...toolCalls: object[]) => proofOf([{ role: 'user' }, { role: 'assistant', toolCalls }] as never);
  assert.equal(proof(run('npm test')), undefined);
  assert.deepEqual(proof(run('npm test'), call('edit_file')), { files: ['a.ts'], checks: [] });
  assert.deepEqual(proof(call('edit_file'), run('cat a.ts'), run('npm test', 1))?.checks, [{ command: 'npm test', passed: false }]);
});

test('Plans, warnings and skill files are read correctly', () => {
  assert.equal(planPercent([{ title: 'a', state: 'done' }, { title: 'b', state: 'doing' }]), 75);
  const calm = { ramUsedBytes: 5, ramTotalBytes: 10, diskFreeBytes: 90 * GB, diskTotalBytes: 100 * GB, runningModels: [] };
  assert.deepEqual(computerWarnings(calm as never), []);
  assert.deepEqual(computerWarnings({ ...calm, ramUsedBytes: 9.5, diskFreeBytes: GB } as never).map((item) => item.id), ['memory', 'disk']);
  assert.deepEqual(parseSkill('---\nname: "Reviews"\ndescription: Checks code\n---\nDo it.', 'x.md'), { name: 'Reviews', description: 'Checks code', instructions: 'Do it.' });
  assert.equal(parseSkill('Just text', 'my-skill.md').name, 'my-skill');
});
