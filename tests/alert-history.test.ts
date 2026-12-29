import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { InboxItem } from '../shared/types';
import { addAlert, sanitizeAlerts, reconcileApprovals, reconcileTaskResults, clearFinishedAlerts, markAlertsSeen, snoozeAlert, visibleAlerts, type AlertRecord } from '../src/lib/alertHistory';
const now = 2_000_000_000_000;
const task: AlertRecord = { id: 'task:a:1', target: 'task', targetId: 'a', outcome: 'finished', at: now, seen: false };
const need: InboxItem = { id: 'needs:msg', kind: 'approval', title: 'private title', at: now, about: 'private prompt', chatId: 'chat-a' };
const result: InboxItem = { id: task.id, kind: 'task', title: 'private task', at: now, about: 'private result', taskId: 'a' };
test('persistent records allow only routing metadata and reject malformed or expired entries', () => {
  const records = sanitizeAlerts([{...task, message: 'secret', open: 'unsafe'}, {...task, id: 'bad/id'}, {...task, id: 'old', at: now - 8*86400000}], now);
  assert.deepEqual(records, [task]);
  assert.deepEqual(sanitizeAlerts(null, now), []);
});
test('deduplicates replay and preserves read state after reload', () => {
  const seen = markAlertsSeen([task], new Set([task.id]));
  assert.deepEqual(addAlert(seen, task, now), seen);
  assert.deepEqual(sanitizeAlerts(JSON.parse(JSON.stringify(seen)), now), seen);
});
test('snooze persists and resurfaces unread after one hour', () => {
  const snoozed = snoozeAlert([task], task.id, now);
  assert.equal(visibleAlerts(snoozed, now + 3599999).length, 0);
  assert.equal(visibleAlerts(snoozed, now + 3600000)[0]?.seen, false);
});
test('pending approvals cannot be cleared; server removes resolved approvals', () => {
  const records = reconcileApprovals([task], [need], now);
  const cleared = clearFinishedAlerts(records);
  assert.deepEqual(visibleAlerts(cleared, now).map(item => item.id), [need.id]);
  assert.equal(reconcileApprovals(cleared, [], now).some(item => item.outcome === 'approval'), false);
  assert.equal(JSON.stringify(records).includes('private'), false);
});
test('recover completed scheduled tasks from server without resurrecting cleared alerts', () => {
  const recovered = reconcileTaskResults([], [result], now);
  assert.deepEqual(recovered, [task]);
  const cleared = clearFinishedAlerts(recovered);
  assert.equal(visibleAlerts(reconcileTaskResults(cleared, [result], now), now).length, 0);
});
