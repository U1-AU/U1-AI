import type { Conversation, Project, TurnInfo } from '../../shared/types';
import { taskStatus } from './taskStatus';
import { shortFolderName } from './utils';

export interface ChatRow {
  chat: Conversation;
  state: 'needs' | 'running' | 'done';
  detail: string;
}
/** A project the person made, or a folder that coding tasks work in. */
export interface ChatFolder {
  key: string;
  name: string;
  project?: Project;
  path?: string;
  rows: ChatRow[];
}

const newest = (a: ChatRow, b: ChatRow) => b.chat.updatedAt - a.chat.updatedAt;

/** Sorts chats into the parts of the sidebar. Each chat is in one part only. */
export function groupChats(chats: Conversation[], turns: Record<string, TurnInfo>, projects: Project[], hasDraft: (id: string) => boolean) {
  const needs: ChatRow[] = [];
  const pinned: ChatRow[] = [];
  const recent: ChatRow[] = [];
  const archived: ChatRow[] = [];
  const folders = new Map<string, ChatFolder>(projects.map((project) => [project.id, { key: project.id, name: project.name, project, rows: [] }]));
  for (const chat of chats) {
    // A new chat that nothing was typed into is not worth a row.
    if (!chat.messages.length && !chat.pinned && chat.title === 'New Conversation' && !hasDraft(chat.id)) continue;
    const { group, detail } = taskStatus(chat, turns[chat.id]);
    const row: ChatRow = { chat, state: group, detail };
    const path = chat.mode !== 'chat' ? chat.workspacePath : null;
    if (group === 'needs') needs.push(row);
    else if (chat.archived && group !== 'running') archived.push(row);
    else if (chat.pinned) pinned.push(row);
    else if (chat.projectId && folders.has(chat.projectId)) folders.get(chat.projectId)!.rows.push(row);
    else if (path) {
      if (!folders.has(path)) folders.set(path, { key: path, name: shortFolderName(path), path, rows: [] });
      folders.get(path)!.rows.push(row);
    } else recent.push(row);
  }
  for (const rows of [needs, pinned, recent, archived, ...[...folders.values()].map((folder) => folder.rows)]) rows.sort(newest);
  return { needs, pinned, recent, archived, folders: [...folders.values()] };
}

/** How long ago, as short as it can be: now, 5m, 2h, 3d, 4w. */
export function age(time: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - time) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 10_080) return `${Math.floor(minutes / 1440)}d`;
  return `${Math.floor(minutes / 10_080)}w`;
}
