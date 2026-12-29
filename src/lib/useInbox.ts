import { useCallback, useEffect, useState } from 'react';
import type { Inbox } from '../../shared/types';
import { every } from './every';
import { request } from './local';

const DONE = 'u1-inbox-done';
const MORNING = 'u1-morning';

export const stopEverything = () => request<{ stopped: number }>('/api/stop-everything', 'POST');

/** What finished and what waits. `working` makes it look again as soon as an answer starts or ends. */
export function useInbox(working: number) {
  const [inbox, setInbox] = useState<Inbox>();
  const [done, setDone] = useState<string[]>(() => {
    try { const value = JSON.parse(localStorage.getItem(DONE) ?? '[]'); return Array.isArray(value) ? value.filter(item => typeof item === 'string').slice(-400) : []; }
    catch { return []; }
  });
  const load = useCallback(async () => {
    const next = await request<Inbox>('/api/inbox').catch(() => undefined);
    if (next) setInbox(next);
  }, []);
  useEffect(() => {
    void load();
    return every(load, 15_000);
  }, [load, working]);
  const finish = (ids: string[], undo = false) => {
    const next = undo ? done.filter((id) => !ids.includes(id)) : [...new Set([...done, ...ids])].slice(-400);
    try { localStorage.setItem(DONE, JSON.stringify(next)); } catch { /* session only */ }
    setDone(next);
  };
  const fresh = inbox?.results.filter((item) => !done.includes(item.id)) ?? [];
  return { inbox, fresh, finish, load, count: (inbox?.needs.length ?? 0) + fresh.length };
}

/** The first look of the day, after 5 in the morning. */
export function isNewMorning(now = new Date()): boolean {
  const today = now.toDateString();
  try {
    const last = localStorage.getItem(MORNING);
    if (now.getHours() < 5 || last === today) return false;
    localStorage.setItem(MORNING, today);
    return last !== null;
  } catch { return false; }
}

const count = (amount: number, one: string, more: string) => `${amount} ${amount === 1 ? one : more}`;

export function morningText(inbox: Inbox, fresh: Inbox['results']): string | undefined {
  const failed = fresh.filter((item) => item.failed).length;
  const parts = [
    fresh.length - failed > 0 && count(fresh.length - failed, 'result is ready', 'results are ready'),
    inbox.needs.length > 0 && count(inbox.needs.length, 'chat waits for your answer', 'chats wait for your answer'),
    failed > 0 && count(failed, 'thing went wrong', 'things went wrong'),
  ].filter(Boolean);
  return parts.length ? `Good morning. ${parts.join(', ')}.` : undefined;
}
