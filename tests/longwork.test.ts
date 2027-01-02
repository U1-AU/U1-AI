import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.AETHER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-longwork-'));
const { createToolRecord, executeToolRecord } = await import('../server/agent.js');
const { runningJobs, stopJobs } = await import('../server/jobs.js');
const { readInbox } = await import('../server/inbox.js');
const { addSpending, assertWithinLimit, spending } = await import('../server/limits.js');
const { store } = await import('../server/store.js');
type Conversation = import('../shared/types.js').Conversation;
type LocalTask = import('../shared/types.js').LocalTask;

const zsh = fs.existsSync('/bin/zsh');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-project-'));
const chat = (id: string, more: Partial<Conversation> = {}): Conversation => ({ id, title: id, mode: 'agent', model: 'm', workspacePath: root, pinned: false, createdAt: 1, updatedAt: Date.now(), messages: [], ...more });
const settings = { ...store.getSettings(), commandSandbox: false, commandTimeoutSec: 1 };
const use = (conversation: Conversation, name: 'run_command' | 'check_command' | 'stop_command', args: Record<string, unknown>, signal?: AbortSignal) =>
  executeToolRecord(createToolRecord(conversation, 'm1', name, args, settings), root, settings, signal);

test('a slow command goes on in the background, and only its own chat can reach it', { skip: !zsh }, async () => {
  const mine = chat('mine');
  const first = await use(mine, 'run_command', { command: 'echo one; sleep 2; echo two; exit 3' });
  assert.equal(first.status, 'completed');
  assert.match(first.result!, /^one\n\n\[Still running after \d+ seconds\. Its id is (\w+)/);
  assert.equal(first.exitCode, undefined);
  const id = first.jobId!;
  assert.equal(createToolRecord(chat('other'), 'm1', 'check_command', { id }, settings).status, 'failed');
  const later = await use(mine, 'check_command', { id, wait_seconds: 10 });
  assert.equal(later.exitCode, 3);
  assert.equal(later.status, 'failed');
  assert.equal(later.result, 'two', 'only what is new');
});

test('a quick command answers at once, and stopping works', { skip: !zsh }, async () => {
  const mine = chat('mine');
  const quick = await use(mine, 'run_command', { command: 'echo done' });
  assert.deepEqual([quick.status, quick.result, quick.exitCode], ['completed', 'done', 0]);
  const server = await use(mine, 'run_command', { command: 'echo up; sleep 60', background: true });
  assert.equal(runningJobs().length, 1);
  const stopped = await use(mine, 'stop_command', { id: server.jobId });
  assert.match(stopped.result!, /^Stopped/);
  assert.equal(runningJobs().length, 0);
  // Stopping the answer also stops the command that it waits for.
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 200);
  await use(mine, 'run_command', { command: 'sleep 60' }, stop.signal);
  assert.equal(runningJobs().length, 0);
  await use(mine, 'run_command', { command: 'sleep 60' });
  assert.equal(stopJobs(), 1);
});

test('the inbox shows what waits, what finished and what failed', () => {
  const now = Date.now();
  const call = (status: string) => [{ id: 'c', name: 'run_command', status, summary: 'Run the tests' }];
  store.saveConversation(chat('waits', { messages: [{ id: '1', role: 'assistant', content: '', createdAt: now, toolCalls: call('pending_approval') }] as never }));
  store.saveConversation(chat('built', { messages: [{ id: '2', role: 'assistant', content: '## Done\n**All** tests pass. ```x```', createdAt: now, toolCalls: call('completed') }] as never }));
  store.saveConversation(chat('talk', { workspacePath: null, messages: [{ id: '3', role: 'assistant', content: 'Hello', createdAt: now }] as never }));
  const task = { id: 't', name: 'Nightly', prompt: 'x', model: 'm', nextRun: now + 1000, repeat: 'daily', enabled: true, finishedAt: now - 5, error: 'The model is gone.' } as LocalTask;
  const inbox = readInbox([task], []);
  assert.deepEqual(inbox.needs.map((item) => [item.title, item.about]), [['waits', 'Run the tests']]);
  assert.deepEqual(inbox.results.map((item) => [item.title, item.about, item.failed]).sort(), [['Nightly', 'The model is gone.', true], ['built', 'Done All tests pass.', false]]);
  assert.equal(inbox.next[0].title, 'Nightly');
  assert.deepEqual(readInbox([], ['waits']).needs, []);
  store.saveConversation(chat('interrupted-inbox', { messages: [{ id: '4', role: 'assistant', content: 'Partial response', createdAt: now, interrupted: 'restart', toolCalls: call('completed') }] as never }));
  const interrupted = readInbox([], []).results.find(item => item.title === 'interrupted-inbox');
  assert.equal(interrupted?.failed, true);
  assert.match(interrupted?.about ?? '', /interrupted/);
  store.saveConversation(chat('stopped-inbox', { messages: [{ id: '5', role: 'assistant', content: 'Stopped voluntarily', createdAt: now, interrupted: 'stopped', toolCalls: call('completed') }] as never }));
  assert.equal(readInbox([], []).results.some(item => item.title === 'stopped-inbox'), false, 'A user-stopped turn is neither success nor failure');
});

test('the limit for a day stops cloud models, and starts again the next day', () => {
  const day = 86_400_000;
  store.updateSettings({ dailyLimit: 1, monthlyLimit: 0 });
  const noon = new Date(2026, 5, 10, 12).getTime();
  addSpending('anthropic:claude-opus-5-6', { read: 1_000_000, written: 100_000 }, Date.now());
  assert.ok(spending().today > 1);
  assert.throws(() => assertWithinLimit('anthropic:claude-opus-5-6'), /limit for today/);
  assertWithinLimit('qwen3.5:4b');
  addSpending('anthropic:claude-opus-5-6', { read: 1000, written: 1000 }, noon);
  const before = spending(noon);
  const after = spending(noon + day);
  assert.ok(before.today > 0);
  assert.equal(after.today, 0);
  assert.equal(after.cost, before.cost);
});
