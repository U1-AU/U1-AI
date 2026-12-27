import type { ChatMessage, ToolCallRecord } from './types.js';

export interface Proof {
  /** Files that were changed */
  files: string[];
  /** Commands that ran after the last change */
  checks: Array<{ command: string; passed: boolean }>;
}

const CHANGES = new Set<ToolCallRecord['name']>(['write_file', 'edit_file', 'delete_file']);
// Looking at files says nothing about whether a change works.
const LOOKS = /^\s*(ls|cat|pwd|echo|head|tail|find|grep|rg|which|mkdir|git (status|diff|log|add|show))\b/;

/** What a coding task changed, and what was run after the last change to check it. */
export function proofOf(messages: ChatMessage[]): Proof | undefined {
  const start = messages.findLastIndex((message) => message.role === 'user');
  const calls = messages.slice(start + 1).flatMap((message) => message.toolCalls ?? []);
  const lastChange = calls.findLastIndex((call) => CHANGES.has(call.name) && call.status === 'completed');
  if (lastChange < 0) return undefined;
  return {
    files: [...new Set(calls.filter((call) => CHANGES.has(call.name) && call.status === 'completed').map((call) => call.targetPath ?? ''))].filter(Boolean),
    checks: calls
      .slice(lastChange + 1)
      .filter((call) => call.name === 'run_command' && call.command && !LOOKS.test(call.command) && (call.status === 'completed' || call.status === 'failed'))
      .map((call) => ({ command: call.command!, passed: call.status === 'completed' && !call.exitCode })),
  };
}
