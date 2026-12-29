import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import {
  detectSandboxCapabilities,
  findAvailableLoopbackPort,
  OfflineActionQueue,
  probeLoopbackPort,
} from '../server/startupGuard.js';

test('probeLoopbackPort and findAvailableLoopbackPort detect occupied ports and fall back cleanly', async (t) => {
  const blocker = net.createServer();
  await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  t.after(() => blocker.close());
  const occupiedPort = (blocker.address() as net.AddressInfo).port;

  const occupied = await probeLoopbackPort(occupiedPort);
  assert.equal(occupied.available, false);

  const chosen = await findAvailableLoopbackPort(occupiedPort, 10);
  assert.equal(chosen.fallbackUsed, true);
  assert.notEqual(chosen.port, occupiedPort);
  assert.ok(chosen.port > 0);
});

test('detectSandboxCapabilities reports honest platform sandbox status and fail-closed enforcement', () => {
  const caps = detectSandboxCapabilities();
  assert.equal(caps.platform, process.platform);
  assert.equal(caps.failClosedBehavior, 'enforced');
  assert.ok(caps.notes.length > 0);
  if (process.platform === 'linux') {
    assert.equal(caps.seatbeltAvailable, false);
  }
});

test('OfflineActionQueue deduplicates by idempotencyKey, applies exponential backoff, and guards low bandwidth', async () => {
  const queue = new OfflineActionQueue({
    baseDelayMs: 500,
    maxDelayMs: 4000,
    maxAttempts: 2,
    maxPayloadBytesForLowBandwidth: 512,
  });

  const first = queue.enqueue({ idempotencyKey: 'sync-1', kind: 'message', payload: { text: 'hi' } }, 1000);
  const dup = queue.enqueue({ idempotencyKey: 'sync-1', kind: 'message', payload: { text: 'hi' } }, 1005);
  assert.equal(first.deduplicated, false);
  assert.equal(dup.deduplicated, true);
  assert.equal(dup.item.id, first.item.id);

  // Large payload deferred under low bandwidth
  queue.enqueue({ idempotencyKey: 'large-1', kind: 'upload', payload: { blob: 'x'.repeat(1200) } }, 1000);

  // Offline flush processes nothing
  const offlineRes = await queue.flush(async () => {}, { online: false, nowMs: 1000 });
  assert.equal(offlineRes.processed, 0);
  assert.equal(offlineRes.remaining, 2);

  // Fail first attempt on small item, defer large item on low bandwidth
  let calls = 0;
  const retryRes = await queue.flush(
    async () => {
      calls += 1;
      if (calls === 1) throw new Error('transient');
    },
    { online: true, lowBandwidth: true, nowMs: 1000 },
  );
  assert.equal(retryRes.retrying, 1);
  assert.equal(retryRes.deferredBandwidth, 1);

  // Too early for retry backoff (500ms)
  const earlyRes = await queue.flush(async () => {}, { online: true, lowBandwidth: false, nowMs: 1200 });
  assert.equal(earlyRes.succeeded, 1); // large-1 succeeds now that lowBandwidth is false
  assert.equal(earlyRes.remaining, 1); // sync-1 still waiting for backoff

  // After backoff passes, sync-1 succeeds
  const finalRes = await queue.flush(async () => {}, { online: true, lowBandwidth: false, nowMs: 1600 });
  assert.equal(finalRes.succeeded, 1);
  assert.equal(finalRes.remaining, 0);
});
