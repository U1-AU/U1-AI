import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Conversation, LocalTask, TurnInfo, ToolCallRecord } from '../shared/types.ts';
import { choosePriority, chooseResume, approvalCount, headline, homeChatActivity, readPreference, writePreference } from '../src/lib/homePolicy.ts';

function chat(id: string, changes: Partial<Conversation> = {}): Conversation {
  return { id, title: id, model: 'test', pinned: false, mode: 'chat', workspacePath: null, messages: [], createdAt: 0, updatedAt: 1, ...changes };
}
function task(id: string, changes: Partial<LocalTask> = {}): LocalTask {
  return { id, name: id, model: 'test', prompt: '', nextRun: 100, repeat: 'once', enabled: false, ...changes };
}
const pending: ToolCallRecord = { id: 'p', conversationId: 'review', messageId: 'm', name: 'run_command', args: {}, status: 'pending_approval', requiresApproval: true, riskLevel: 'modify', summary: 'review', createdAt: 1 };
const review = chat('review', { messages: [{ id: 'm', role: 'assistant', content: '', createdAt: 1, toolCalls: [pending] }] });
const failure = chat('failure', { updatedAt: 5, messages: [{ id: 'm', role: 'assistant', content: '', createdAt: 5, error: 'failed' }] });
const running: TurnInfo = { conversationId: 'review', model: 'test', state: 'running', startedAt: 1 };

test('An approval takes precedence even during a turn and ahead of a newer failure', () => {
  assert.equal(approvalCount(review), 1);
  assert.deepEqual(choosePriority([failure, review], { review: running }, [task('late', { error: 'failed', finishedAt: 10 })]), { kind: 'approval', chat: review, count: 1 });
});
test('Failure routing prefers the most recent finished failure, skips archived or ongoing work', () => {
  const failed = task('schedule', { error: 'failed', finishedAt: 9 });
  assert.deepEqual(choosePriority([{ ...review, archived: true }, failure], {}, [failed]), { kind: 'task-error', task: failed });
  assert.deepEqual(choosePriority([failure], {}, [{ ...failed, running: true }]), { kind: 'chat-error', chat: failure });
  assert.equal(choosePriority([failure], { failure: { ...running, conversationId: 'failure' } }, []), undefined);
  assert.equal(choosePriority([{ ...failure, archived: true }], {}, []), undefined);
});
test('A stopped turn does not become a failure, and resolved approvals are not pending', () => {
  assert.equal(choosePriority([{ ...failure, messages: [{ ...failure.messages[0], interrupted: 'stopped' }] }], {}, []), undefined);
  assert.equal(approvalCount({ ...review, messages: [{ ...review.messages[0], toolCalls: [{ ...pending, status: 'denied' }] }] }), 0);
});
test('Resume only selects existing non-archived project conversations and never silently substitutes a deleted target', () => {
  const first = chat('first', { projectId: 'project', updatedAt: 2 });
  const latest = chat('latest', { projectId: 'project', updatedAt: 3 });
  const archived = chat('archived', { projectId: 'project', updatedAt: 4, archived: true });
  const list = [chat('ordinary', { updatedAt: 5 }), first, latest, archived];
  assert.equal(chooseResume(list, null)?.id, 'latest');
  assert.equal(chooseResume(list, 'first')?.id, 'first');
  assert.equal(chooseResume(list, 'archived'), undefined);
  assert.equal(chooseResume(list, 'deleted'), undefined);
  assert.equal(chooseResume(list, 'ordinary'), undefined);
});
test('Storage-unavailable clients continue without failure', () => {
  assert.equal(readPreference('resume'), null);
  assert.doesNotThrow(() => writePreference('resume', 'on'));
});

test('Home counts waiting approvals once and exposes failures instead of claiming all is quiet', () => {
  const active = chat('active', { updatedAt: 2 });
  const archived = chat('hidden', { archived: true });
  const activity = homeChatActivity([active, review, archived, failure], {
    review: running,
    active: { ...running, conversationId: 'active' },
    hidden: { ...running, conversationId: 'hidden' },
  });
  assert.deepEqual(activity.waiting.map((item) => item.id), ['review']);
  assert.deepEqual(activity.running.map((item) => item.id), ['active']);
  assert.deepEqual(activity.failed.map((item) => item.id), ['failure']);
  assert.equal(headline(0, 0, 0, 1), '1 job has failed.');
  assert.equal(headline(1, 1, 0, 1), '1 thing needs you, 1 job has failed and 1 job is running.');
});
