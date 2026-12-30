import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exclusivePoll } from '../src/lib/pollGate.js';
import { nextBuildNotice, canReloadUI } from '../src/lib/buildNoticePolicy.js';

const stamp = (buildId: string) => ({ buildId, updatedAt: '2026-12-29T00:00:00Z' });

test('first observed build establishes a baseline, never asks to reload', () => {
  assert.deepEqual(nextBuildNotice(undefined, stamp('a')), { loaded: 'a' });
  assert.deepEqual(nextBuildNotice('a', stamp('a')), { loaded: 'a' });
  assert.deepEqual(nextBuildNotice(undefined, stamp('')), { loaded: undefined });
});

test('new local build is a notice against the loaded renderer, not an automatic install', () => {
  assert.deepEqual(nextBuildNotice('a', stamp('b')), { loaded: 'a', pending: stamp('b') });
  assert.deepEqual(nextBuildNotice('a', stamp('c')), { loaded: 'a', pending: stamp('c') });
  assert.deepEqual(nextBuildNotice('a', stamp('initial')), { loaded: 'a' });
  assert.deepEqual(nextBuildNotice('initial', stamp('b')), { loaded: 'initial', pending: stamp('b') });
});

test('all known active renderer work prevents reload', () => {
  const idle = { turns: false, downloads: false, queued: false, approvals: false, voice: false, taskRunning: false, temporary: false, compacting: false };
  assert.equal(canReloadUI(idle), true);
  for (const key of Object.keys(idle)) assert.equal(canReloadUI({ ...idle, [key]: true }), false, key);
});

test('slow polls never overlap and disposal suppresses late data', async () => {
  let calls = 0;
  let resolve!: (value: number) => void;
  const seen: number[] = [];
  const poll = exclusivePoll(() => {
    calls++;
    return new Promise<number>(done => { resolve = done; });
  }, value => seen.push(value));
  const first = poll.run();
  await poll.run();
  assert.equal(calls, 1);
  resolve(1);
  await first;
  assert.deepEqual(seen, [1]);
  const second = poll.run();
  poll.stop();
  resolve(2);
  await second;
  await poll.run();
  assert.equal(calls, 2);
  assert.deepEqual(seen, [1]);
});

test('a failed poll releases its lock and next poll can recover', async () => {
  let calls = 0;
  const seen: number[] = [];
  const poll = exclusivePoll(async () => {
    if (++calls === 1) throw new Error('offline');
    return 42;
  }, value => seen.push(value));
  await poll.run();
  await poll.run();
  assert.deepEqual(seen, [42]);
});
