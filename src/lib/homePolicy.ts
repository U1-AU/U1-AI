import type { Conversation, LocalTask, TurnInfo } from '../../shared/types';

export type HomePriority =
  | { kind: 'approval' | 'chat-error'; chat: Conversation; count?: number }
  | { kind: 'task-error'; task: LocalTask };

export const approvalCount = (chat: Conversation): number =>
  chat.messages.reduce((total, message) => total + (message.toolCalls?.filter((call) => call.status === 'pending_approval').length ?? 0), 0);

export const isFailedChat = (chat: Conversation, turns: Record<string, TurnInfo>): boolean =>
  !chat.archived && !turns[chat.id] && Boolean(chat.messages.at(-1)?.error) && !chat.messages.at(-1)?.interrupted;

export const isFailedTask = (task: LocalTask): boolean => !task.running && Boolean(task.error);

/** Count each conversation only once, even if its active turn has not disconnected yet. */
export function homeChatActivity(chats: Conversation[], turns: Record<string, TurnInfo>) {
  const eligible = chats.filter((chat) => !chat.archived).sort((a, b) => b.updatedAt - a.updatedAt);
  const waiting = eligible.filter((chat) => approvalCount(chat) > 0);
  const waitingIds = new Set(waiting.map((chat) => chat.id));
  return {
    waiting,
    running: eligible.filter((chat) => turns[chat.id] && !waitingIds.has(chat.id)),
    failed: eligible.filter((chat) => !waitingIds.has(chat.id) && isFailedChat(chat, turns)),
  };
}

/** One sentence that says how things are. */
export function headline(waiting: number, running: number, downloading: number, failed = 0): string {
  const parts = [
    waiting && `${waiting} ${waiting === 1 ? 'thing needs' : 'things need'} you`,
    failed && `${failed} ${failed === 1 ? 'job has' : 'jobs have'} failed`,
    running && `${running} ${running === 1 ? 'job is' : 'jobs are'} running`,
    downloading && `${downloading} ${downloading === 1 ? 'model is' : 'models are'} on the way`,
  ].filter(Boolean) as string[];
  if (!parts.length) return 'All quiet.';
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  return `${text}.`;
}

/** Approvals take precedence over failures, and a running task is not a failed task. */
export function choosePriority(chats: Conversation[], turns: Record<string, TurnInfo>, tasks: LocalTask[]): HomePriority | undefined {
  const eligible = chats.filter((chat) => !chat.archived).sort((a, b) => b.updatedAt - a.updatedAt);
  for (const chat of eligible) {
    const count = approvalCount(chat);
    if (count) return { kind: 'approval', chat, count };
  }
  const failedChat = eligible.find((chat) => isFailedChat(chat, turns));
  const failedTask = tasks.filter(isFailedTask).sort((a, b) => (b.finishedAt ?? b.lastRun ?? 0) - (a.finishedAt ?? a.lastRun ?? 0))[0];
  if (failedTask && (!failedChat || (failedTask.finishedAt ?? failedTask.lastRun ?? 0) > failedChat.updatedAt)) return { kind: 'task-error', task: failedTask };
  if (failedChat) return { kind: 'chat-error', chat: failedChat };
}

export const isProjectConversation = (chat: Conversation): boolean =>
  !chat.archived && (Boolean(chat.projectId) || (chat.mode !== 'chat' && Boolean(chat.workspacePath)));

export function chooseResume(chats: Conversation[], lastId: string | null): Conversation | undefined {
  const projects = chats.filter(isProjectConversation);
  return lastId ? projects.find((chat) => chat.id === lastId) : projects.sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/** Private-mode and storage-disabled browsers must keep working. No paths or content are persisted here. */
export function readPreference(key: string): string | null {
  try { return localStorage.getItem('u1:home:' + key); } catch { return null; }
}
export function writePreference(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem('u1:home:' + key);
    else localStorage.setItem('u1:home:' + key, value);
  } catch { /* browser may prohibit storage */ }
}
