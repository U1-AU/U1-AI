import { useCallback, useEffect, useState } from 'react';
import type { DailyBriefing, Inbox } from '../../shared/types';
import { every } from './every';
import { request } from './local';

const DONE = 'u1-inbox-done';
const BRIEFING = 'u1-briefing-notified';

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

/** A brief notification per saved receipt on this device; the full digest stays in Inbox. */
export function isNewBriefing(receipt: DailyBriefing): boolean {
  try {
    const last = localStorage.getItem(BRIEFING);
    if (last === receipt.id) return false;
    localStorage.setItem(BRIEFING, receipt.id);
    return true;
  } catch { return false; }
}
