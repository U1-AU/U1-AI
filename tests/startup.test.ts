import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { createHmac } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const require = createRequire(import.meta.url);
const { createStartupGate } = require('../electron/startup.cjs');
const createDoor = require('../electron/door.cjs');

test('Concurrent startup entry points share one backend start and wait for authenticated readiness', async () => {
  const states = ['none', 'none', 'ours'];
  let starts = 0;
  const gate = createStartupGate({ check: async () => states.shift(), start: async () => { starts++; return true; }, wait: async () => {} });
  const first = gate(), second = gate();
  assert.equal(first, second);
  assert.deepEqual(await Promise.all([first, second]), ['ready', 'ready']);
  assert.equal(starts, 1);
});

test('Warm readiness does not restart the backend; occupied ports never launch or load', async () => {
  let starts = 0;
  for (const [state, expected] of [['ours', 'ready'], ['stranger', 'occupied']]) {
    const gate = createStartupGate({ check: async () => state, start: async () => { starts++; return true; } });
    assert.equal(await gate(), expected);
  }
  assert.equal(starts, 0);
});

test('A failed or timed-out runtime is retryable; cancellation does not continue', async () => {
  let ready = false;
  const gate = createStartupGate({ check: async () => ready ? 'ours' : 'none', start: async () => true, attempts: 2, wait: async () => {} });
  assert.equal(await gate(), 'timeout');
  ready = true;
  assert.equal(await gate(), 'ready');
  assert.equal(await createStartupGate({ check: async () => 'none', start: async () => false })(), 'unavailable');
  assert.equal(await createStartupGate({ check: async () => 'none', start: async () => true, alive: () => false })(), 'unavailable');
  assert.equal(await createStartupGate({ check: async () => 'none', start: async () => { throw Error('missing'); } })(), 'unavailable');
  assert.equal(await createStartupGate({ check: async () => 'none', start: async () => true, stopping: () => true })(), 'stopped');
});

test('Door credentials are only available after an authenticated response and are revoked on failure', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'u1-door-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const keyFile = join(dir, 'door.key'), secret = 'synthetic-test-key';
  writeFileSync(keyFile, secret);
  let mode = 'honest';
  let hook: Function;
  const door = createDoor({ appUrl: 'http://127.0.0.1:4321', keyFile, get: (url: string, _options: object, callback: Function) => {
    const req = Object.assign(new EventEmitter(), { destroy() {} });
    queueMicrotask(() => {
      if (mode === 'refused') { req.emit('error', { code: 'ECONNREFUSED' }); return; }
      const res = Object.assign(new EventEmitter(), { statusCode: 200, setEncoding() {} });
      callback(res);
      res.emit('data', JSON.stringify({ answer: mode === 'honest' ? createHmac('sha256', secret).update(new URL(url).searchParams.get('challenge')!).digest('hex') : 'wrong' }));
      res.emit('end');
    });
    return req;
  } });
  door.open({ webRequest: { onBeforeSendHeaders: (_filter: object, fn: Function) => { hook = fn; } } });
  const headers = () => { let result; hook({ resourceType: 'mainFrame', requestHeaders: {} }, (r: unknown) => result = r); return result; };
  assert.equal(door.key(), '');
  assert.deepEqual(headers(), { requestHeaders: {} });
  assert.equal(await door.check(), 'ours');
  assert.deepEqual(headers(), { requestHeaders: { 'X-U1-Key': secret } });
  door.revoke();
  assert.equal(door.key(), '');
  assert.equal(await door.check(), 'ours');
  mode = 'wrong';
  assert.equal(await door.check(), 'stranger');
  assert.deepEqual(headers(), { requestHeaders: {} });
  mode = 'refused';
  assert.equal(await door.check(), 'none');
});
