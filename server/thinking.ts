import type { ProviderMessage } from './providers.js';

const HARD =
  /\b(?:why|prove|proof|derive|compare|trade-?offs?|debug|refactor|optimi[sz]e|calculate|compute|solve|equation|integral|probability|algorithm|architecture|strategy|plan|design|analy[sz]e|review|audit|evaluate|step by step|think (?:hard|carefully|it through)|puzzle|riddle|logic|how many|how much|which is better|pros and cons|bug|error|exception|stack trace|regex|sql|tests?)\b|```|\d\s*[-+*/^×÷%=]\s*\d/i;

const ASKED = /\b(?:think (?:hard|carefully|it through|about it)|step by step|take your time|reason (?:it )?through|prove|proof|puzzle|riddle)\b/i;

/**
 * Whether a question is worth thinking about. On a computer without a fast graphics chip, thinking
 * takes minutes, and "What is the capital of Italy?" does not get better from it.
 * There, only a question that asks for thought gets it. High effort always thinks.
 */
export function needsThought(messages: Array<Pick<ProviderMessage, 'role' | 'content'>>, fast = true): boolean {
  const last = messages.findLast((message) => message.role === 'user')?.content ?? '';
  // What a tool gave back mostly asks for the next small step.
  if (last.startsWith('Tool results:')) return /FAILED\]|-> failed\]|You already did this/.test(last);
  if (!fast) return ASKED.test(last);
  return last.length > 600 || HARD.test(last);
}
