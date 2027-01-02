import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatMessage, Conversation, StreamEvent, ToolCallRecord } from '../shared/types';
import { classifyTurnOutcome, createTurnEventGate } from '../src/lib/turnOutcome';

const message: ChatMessage = { id: 'answer', role: 'assistant', content: 'answer', createdAt: 1 };
const done: StreamEvent = { type: 'done', message, conversation: {} as Conversation };
const error: StreamEvent = { type: 'error', error: 'failed' };

test('outcome distinguishes stopped, interrupted, failed, approval and success', () => {
  const toolCalls = [{ status: 'pending_approval' } as ToolCallRecord];
  assert.equal(classifyTurnOutcome({}), 'finished');
  assert.equal(classifyTurnOutcome({ toolCalls }), 'approval');
  assert.equal(classifyTurnOutcome({botProposal:{goal:'monitor daily',domain:'research',model:'local',webAllowed:false,status:'pending'}}),'approval');
  assert.equal(classifyTurnOutcome({ error: 'network', toolCalls }), 'failed');
  assert.equal(classifyTurnOutcome({ interrupted: 'restart', toolCalls }), 'interrupted');
  assert.equal(classifyTurnOutcome({ interrupted: 'stopped', error: 'cancelled' }), 'stopped');
});

test('canonical failure snapshot replaces preceding error, duplicates ignored', () => {
  const seen: StreamEvent[] = [];
  const gate = createTurnEventGate(event => seen.push(event));
  const failed = { ...done, message: { ...message, error: 'failed' } };
  gate.push(error);
  gate.push(failed);
  gate.push(failed);
  gate.push(error);
  gate.flush();
  assert.deepEqual(seen, [failed]);
  assert.equal(gate.finished, true);
});

test('standalone error delivered once; new turn can reuse message id', () => {
  const seen: StreamEvent[] = [];
  const gate = createTurnEventGate(event => seen.push(event));
  gate.push(error);
  gate.push(error);
  gate.flush();
  gate.flush();
  assert.deepEqual(seen, [error]);
  const next = createTurnEventGate(event => seen.push(event));
  next.push(done);
  assert.deepEqual(seen, [error, done]);
});
