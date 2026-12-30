import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { taskReceipts } from '../server/taskReceipts.js';

test('scheduled task claims and terminal states are atomic and survive reopening the receipt table', (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE fixture (timestamp INTEGER)');
  const write = (timestamp: number) => db.prepare('INSERT INTO fixture VALUES (?)').run(timestamp);
  const read = () => db.prepare('SELECT timestamp FROM fixture').all().map((row) => row.timestamp);
  const first = taskReceipts(db);
  const run = {
    id: 'run-1', taskId: 'demo', model: 'local', trigger: 'schedule', status: 'running',
    startedAt: 1, resultId: 'chat-1',
  } as const;
  first.claim(run, () => write(1));
  assert.throws(() => first.claim(run, () => write(2)));
  assert.deepEqual(read(), [1]);

  const reopened = taskReceipts(db);
  assert.equal(reopened.unfinished()[0].resultId, 'chat-1');
  assert.throws(() => reopened.finish(run.id, 'interrupted', 3, () => {
    write(3);
    throw new Error('Could not save task');
  }));
  assert.deepEqual(read(), [1]);
  assert.equal(reopened.unfinished().length, 1);

  reopened.finish(run.id, 'interrupted', 4, () => write(4));
  reopened.finish(run.id, 'succeeded', 5, () => write(5));
  assert.deepEqual(read(), [1, 4]);
  assert.deepEqual(reopened.unfinished(), []);
  assert.equal(reopened.history(run.taskId)[0].status, 'interrupted');
});

test('scheduler startup reconciles saved replies and marks missing replies interrupted without rerunning', async (t) => {
  const { join } = await import('node:path');
  const { DATA_DIR, store } = await import('../server/store.js');
  const { studioRoutes } = await import('../server/studio.js');
  const { TurnManager } = await import('../server/turns.js');
  const db = new DatabaseSync(join(DATA_DIR, 'studio.sqlite'));
  t.after(() => db.close());
  db.exec('CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, definition TEXT NOT NULL)');
  const receipts = taskReceipts(db);
  const lastRun = 10;
  const nextRun = 4102444800000;
  const task = { name: 'Demo', prompt: 'Private fixture prompt', model: 'local', repeat: 'once', nextRun,
    enabled: false, lastRun, error: 'Interrupted before completion.' };
  for (const id of ['recovered', 'missing']) {
    receipts.claim({
      id: 'run-' + id, taskId: id, model: 'local', trigger: 'schedule', status: 'running',
      resultId: 'chat-' + id, startedAt: lastRun,
    }, () => db.prepare('INSERT INTO tasks VALUES (?, ?)').run(id, JSON.stringify({ ...task, id })));
  }
  store.saveConversation({
    id: 'chat-recovered', title: 'Demo reply', model: 'local', mode: 'chat', workspacePath: null,
    createdAt: 10, updatedAt: 20, pinned: false, messages: [],
  });
  const scheduler = studioRoutes(new TurnManager());
  const recovered = scheduler.tasks.list().find((item) => item.id === 'recovered');
  const missing = scheduler.tasks.list().find((item) => item.id === 'missing');
  assert.deepEqual([recovered?.resultId, recovered?.finishedAt, recovered?.error], ['chat-recovered', 20, undefined]);
  assert.equal(missing?.error, 'Interrupted before completion.');
  assert.ok(scheduler.tasks.list().every((item) => !item.running && !item.enabled && item.nextRun === nextRun));
  assert.deepEqual([receipts.history('recovered')[0].status, receipts.history('missing')[0].status], ['succeeded', 'interrupted']);
  assert.equal(receipts.unfinished().length, 0);
});
