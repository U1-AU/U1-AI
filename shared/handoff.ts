import { costOf } from './prices.js';
import type { Conversation } from './types.js';

const clip = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit)}\n[Shortened]`);

/**
 * A question for another model, written from the last task in a chat. The person reads and changes
 * it first, and nothing else is sent.
 */
export function handoffText(conversation: Conversation): string {
  const { messages } = conversation;
  const start = messages.findLastIndex((message) => message.role === 'user' && !message.askedModel);
  const task = messages[start]?.content.trim() ?? '';
  const answers = messages.slice(start + 1).filter((message) => message.role === 'assistant' && !message.askedModel);
  const answer = answers.map((message) => message.content.trim()).filter(Boolean).at(-1) ?? '';
  const calls = answers.flatMap((message) => message.toolCalls ?? []);
  const diffs = calls.filter((call) => call.diff && call.status === 'completed').slice(-4);
  const failed = calls.findLast((call) => call.status === 'failed');
  return [
    'Another model worked on this task. Work it out on your own first. Then say what it got right and wrong, and give the best answer, or the exact next steps if files have to change.',
    `The task:\n${clip(task, 6000)}`,
    answer && `What the other model answered:\n${clip(answer, 4000)}`,
    diffs.length > 0 && `Changes so far:\n${diffs.map((call) => clip(call.diff!, 3000)).join('\n')}`,
    failed && `What failed: ${failed.command ?? failed.summary}\n${clip((failed.result || failed.error || '').slice(-3000), 3000)}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** A rough price before anything is sent: four characters to a token, and an answer of about 1,500 tokens. */
export function likelyCost(model: string, text: string): number | undefined {
  return costOf(model, { read: Math.ceil(text.length / 4), written: 1500 });
}
