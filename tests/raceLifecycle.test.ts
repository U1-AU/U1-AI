import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { startRace, stopRace } from '../server/races.js';
import { DATA_DIR } from '../server/store.js';
import { TurnManager } from '../server/turns.js';

test('queued races persist terminal states after cancellation or workspace loss', async (t) => {
  const scratch = realpathSync(mkdtempSync(join(process.cwd(), '.tmp-u1-race-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const root = join(scratch, 'project');
  mkdirSync(root);
  const git = (...args: string[]) => execFileSync('/usr/bin/git', [
    '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args,
  ], { cwd: root });
  git('init', '-q');
  git('commit', '--allow-empty', '-qm', 'Baseline');

  const turns = new TurnManager(() => 1);
  const { promise, resolve } = Promise.withResolvers<void>();
  turns.start('blocker', 'local', () => promise);
  try {
    const input = { root, task: 'Review this fixture', models: ['first', 'second'], testCommand: '' };
    const cancelled = startRace(turns, input);
    stopRace(turns, cancelled.race);
    assert.deepEqual((await cancelled.finished).entries.map((entry) => entry.state), ['stopped', 'stopped']);

    const missing = startRace(turns, input);
    renameSync(root, join(scratch, 'moved'));
    resolve();
    const result = await missing.finished;
    assert.deepEqual(result.entries.map((entry) => entry.state), ['failed', 'failed']);

    const saved = JSON.parse(readFileSync(join(DATA_DIR, 'races.json'), 'utf8'));
    assert.deepEqual(saved.map((race: typeof result) => race.entries.map((entry) => entry.state)), [
      ['failed', 'failed'],
      ['stopped', 'stopped'],
    ]);
  } finally {
    resolve();
  }
});
