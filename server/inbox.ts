import { Router } from 'express';
import type { Inbox, InboxItem, LocalTask } from '../shared/types.js';
import { runningJobs, stopJobs } from './jobs.js';
import { spending } from './limits.js';
import { store } from './store.js';
import type { TurnManager } from './turns.js';

const DAYS = 7;

/** The first words of an answer, without the marks that only a page would draw. */
const gist = (text: string) =>
  text
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[#>\-*\s]+|[*_`]{1,3}/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260);

/** What finished, what waits for the person and what still runs. Everything is read from saved work, so nothing here can be lost. */
export function readInbox(tasks: LocalTask[], running: string[], now = Date.now()): Inbox {
  const since = now - DAYS * 86_400_000;
  const chats = store.listConversations();
  const results: InboxItem[] = [];
  const taskChats = new Set(tasks.map((task) => task.resultId));
  for (const task of tasks) {
    if (task.running || !task.finishedAt || task.finishedAt < since) continue;
    const chat = chats.find((item) => item.id === task.resultId);
    results.push({
      id: `task:${task.id}:${task.finishedAt}`,
      kind: 'task',
      title: task.name,
      at: task.finishedAt,
      about: task.error ?? (task.raceId ? 'The changes wait in a copy of the project. Look at them before you keep them.' : gist(chat?.messages.at(-1)?.content ?? '')),
      failed: Boolean(task.error),
      taskId: task.id,
    });
  }
  const needs: InboxItem[] = [];
  for (const chat of chats) {
    const last = chat.messages.at(-1);
    if (!last || running.includes(chat.id)) continue;
    const waiting = last.toolCalls?.filter((call) => call.status === 'pending_approval') ?? [];
    if (waiting.length) {
      needs.push({ id: `needs:${last.id}`, kind: 'approval', title: chat.title, at: chat.updatedAt, about: waiting.map((call) => call.summary).join(', ').slice(0, 260), chatId: chat.id });
      continue;
    }
    const long = last.research || (chat.workspacePath && last.toolCalls?.length);
    if (last.role !== 'assistant' || last.streaming || !long || chat.updatedAt < since || taskChats.has(chat.id)) continue;
    results.push({
      id: `chat:${last.id}`,
      kind: last.research ? 'research' : 'work',
      title: chat.title,
      at: chat.updatedAt,
      about: last.error ?? gist(last.content),
      failed: Boolean(last.error),
      chatId: chat.id,
    });
  }
  const newest = (a: InboxItem, b: InboxItem) => b.at - a.at;
  return {
    needs: needs.sort(newest),
    results: results.sort(newest).slice(0, 60),
    running: [
      ...running.map((id) => ({ id, title: chats.find((chat) => chat.id === id)?.title ?? 'Work in the background', chatId: chats.some((chat) => chat.id === id) ? id : undefined })),
      ...tasks.filter((task) => task.running).map((task) => ({ id: task.id, title: task.name })),
      ...runningJobs().filter((job) => job.by === 'Agent').map((job) => ({ id: job.id, title: job.command, chatId: job.conversationId })),
    ],
    next: tasks.filter((task) => task.enabled && !task.running && !task.trigger).sort((a, b) => a.nextRun - b.nextRun).slice(0, 3).map((task) => ({ id: task.id, title: task.name, at: task.nextRun })),
    spending: spending(now),
  };
}

export function inboxRoutes(turns: TurnManager, tasks: { list: () => LocalTask[]; stop: () => boolean }): Router {
  const router = Router();
  router.get('/api/inbox', (_req, res) => {
    res.json(readInbox(tasks.list(), turns.list().map((turn) => turn.conversationId)));
  });
  /** Everything that U1 does by itself. What the person typed in the terminal, and downloads, go on. */
  router.post('/api/stop-everything', (_req, res) => {
    const list = turns.list();
    const stopped = list.length + stopJobs() + Number(tasks.stop());
    for (const turn of list) void turns.stop(turn.conversationId);
    res.json({ stopped });
  });
  return router;
}
