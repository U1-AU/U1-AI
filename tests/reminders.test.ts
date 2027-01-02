import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRelativeReminder, reminderDraft } from '../shared/reminders.ts';

test('explicit relative reminders are deterministic and private by construction', () => {
 const now=1700000000000;
 assert.deepEqual(parseRelativeReminder('Remind me to check the oven in 20 minutes.', now), {kind:'reminder',name:'check the oven',prompt:'check the oven',model:'reminder (no model)',repeat:'once',nextRun:now+1200000,enabled:true});
 assert.equal(parseRelativeReminder('Remind me to pay the bill tomorrow', now),undefined);
 assert.equal(parseRelativeReminder('Can you explain how to remind me in 5 minutes?', now),undefined);
 assert.equal(parseRelativeReminder('Build a bot to remind me to check the oven in 20 minutes', now),undefined);
 assert.equal(parseRelativeReminder('Remind me to check the oven in 0 minutes', now),undefined);
 assert.throws(()=>reminderDraft('Water',now,'once',now));
});
