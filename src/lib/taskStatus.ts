import { turnProgress } from '../../shared/progress';
import type { Conversation, ToolCallRecord, TurnInfo } from '../../shared/types';
import { shortFolderName } from './utils';

export type TaskGroup = 'needs' | 'running' | 'done';

const EDITS = new Set(['write_file', 'edit_file', 'delete_file']);

export function isEdit(call: ToolCallRecord): boolean {
  return EDITS.has(call.name);
}

export function pendingCalls(conversation: Conversation | null): ToolCallRecord[] {
  return (conversation?.messages ?? []).flatMap((message) =>
    (message.toolCalls ?? []).filter((call) => call.status === 'pending_approval'),
  );
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** "Review 2 file changes, then run 1 command" */
export function describePending(calls: ToolCallRecord[]): string {
  const edits = new Set(calls.filter(isEdit).map((call) => call.targetPath)).size;
  const commands = calls.filter((call) => call.name === 'run_command').length;
  const connectors = calls.filter((call) => call.name === 'mcp_call').length;
  const other = calls.filter((call) => !isEdit(call) && !['run_command', 'mcp_call', 'browser', 'computer'].includes(call.name)).length;
  const parts = [
    edits && `review ${plural(edits, 'file change')}`,
    commands && `run ${plural(commands, 'command')}`,
    connectors && `use ${plural(connectors, 'connector tool')}`,
    calls.some((call) => call.name === 'browser') && 'use the browser',
    calls.some((call) => call.name === 'computer') && 'use your Mac',
    other && `allow ${plural(other, 'other action')}`,
  ].filter(Boolean) as string[];
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')}, then ${parts.at(-1)}` : (parts[0] ?? '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function taskStatus(conversation: Conversation, turn?: TurnInfo): { group: TaskGroup; detail: string } {
  const isCode = conversation.mode !== 'chat' && Boolean(conversation.workspacePath);
  const place = isCode ? shortFolderName(conversation.workspacePath!) : 'Chat';
  if (turn) {
    return { group: 'running', detail: turnProgress(conversation, turn).now };
  }
  const waiting = pendingCalls(conversation);
  if (waiting.length) return { group: 'needs', detail: `${place} · ${describePending(waiting).toLowerCase()}` };
  const last = conversation.messages.at(-1);
  if (last?.error) return { group: 'done', detail: `${place} · failed` };
  if (last?.interrupted) return { group: 'done', detail: `${place} · stopped early` };
  return { group: 'done', detail: place };
}
