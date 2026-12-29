import { useEffect, useState } from 'react';
import type { InboxItem } from '../../shared/types';
import { every } from './every';

export type AlertOutcome = 'finished' | 'failed' | 'stopped' | 'interrupted' | 'approval';
export type AlertRecord = {
  id: string;
  target: 'chat' | 'task';
  targetId: string;
  outcome: AlertOutcome;
  at: number;
  seen: boolean;
  dismissed?: boolean;
  snoozeUntil?: number;
};
const KEY = 'u1-alert-history-v1';
const RETENTION = 7 * 86_400_000;
const LIMIT = 200;
const outcomes = new Set(['finished', 'failed', 'stopped', 'interrupted', 'approval']);
const validId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9:_-]{1,240}$/.test(value);

/** Persist only bounded routing metadata, never titles, prompts, errors or callback bodies. */
export function sanitizeAlerts(value: unknown, now = Date.now()): AlertRecord[] {
  if (!Array.isArray(value)) return [];
  const byId = new Map<string, AlertRecord>();
  for (const entry of value) {
    if (!entry || !validId(entry.id) || !validId(entry.targetId) || !['chat', 'task'].includes(entry.target)
      || !outcomes.has(entry.outcome) || !Number.isFinite(entry.at) || entry.at < now - RETENTION || entry.at > now + 60_000) continue;
    const record: AlertRecord = { id: entry.id, target: entry.target, targetId: entry.targetId, outcome: entry.outcome, at: entry.at, seen: entry.seen === true };
    if (entry.dismissed === true && entry.outcome !== 'approval') record.dismissed = true;
    if (Number.isFinite(entry.snoozeUntil) && entry.snoozeUntil > now && entry.snoozeUntil <= now + RETENTION) record.snoozeUntil = entry.snoozeUntil;
    byId.set(record.id, record);
  }
  return [...byId.values()].sort((a, b) => b.at - a.at).slice(0, LIMIT);
}
export function addAlert(records: AlertRecord[], record: AlertRecord, now = Date.now()): AlertRecord[] {
  if (records.some(item => item.id === record.id)) return records;
  return sanitizeAlerts([record, ...records], now);
}

/** Server inbox is authoritative about pending approvals; never resurrect resolved ones. */
export function reconcileApprovals(records: AlertRecord[], needs: InboxItem[], now = Date.now()): AlertRecord[] {
  const pending = needs.filter(item => item.kind === 'approval' && item.chatId).map(item => ({
    id: item.id, target: 'chat' as const, targetId: item.chatId!, outcome: 'approval' as const,
    at: item.at < now - RETENTION ? now : item.at, seen: false,
  }));
  const ids = new Set(pending.map(item => item.id));
  let next = sanitizeAlerts(records, now).filter(item => item.outcome !== 'approval' || ids.has(item.id));
  for (const record of pending) next = addAlert(next, record, now);
  return next;
}
export function reconcileTaskResults(records: AlertRecord[], results: InboxItem[], now = Date.now()): AlertRecord[] {
  let next = records;
  for (const item of results) {
    if (item.kind !== 'task' || !item.taskId) continue;
    next = addAlert(next, { id: item.id, target: 'task', targetId: item.taskId, outcome: item.failed ? 'failed' : 'finished', at: item.at, seen: false }, now);
  }
  return next;
}
export function markAlertsSeen(records: AlertRecord[], ids: Set<string>): AlertRecord[] {
  return records.map(item => ids.has(item.id) ? {...item, seen: true} : item);
}
export function snoozeAlert(records: AlertRecord[], id: string, now = Date.now()): AlertRecord[] {
  return records.map(item => item.id === id ? {...item, seen: false, snoozeUntil: now + 3_600_000} : item);
}
export function clearFinishedAlerts(records: AlertRecord[]): AlertRecord[] {
  return records.map(item => item.outcome === 'approval' ? item : {...item, dismissed: true, seen: true});
}
export function visibleAlerts(records: AlertRecord[], now = Date.now()): AlertRecord[] {
  return records.filter(item => !item.dismissed && (!item.snoozeUntil || item.snoozeUntil <= now));
}
export function readAlertHistory(): AlertRecord[] {
  try { return sanitizeAlerts(JSON.parse(localStorage.getItem(KEY) ?? '[]')); }
  catch { return []; }
}
export function useAlertHistory(needs?: InboxItem[], results?: InboxItem[]) {
  const [records, setRecords] = useState(readAlertHistory);
  const [now, setNow] = useState(Date.now);
  useEffect(() => every(() => setNow(Date.now()), 30_000), []);
  useEffect(() => {
    if (needs) setRecords(previous => reconcileApprovals(previous, needs));
  }, [needs]);
  useEffect(() => { if (results) setRecords(previous => reconcileTaskResults(previous, results)); }, [results]);
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(sanitizeAlerts(records))); } catch { /* storage unavailable */ }
  }, [records]);
  return {
    records: visibleAlerts(records, now).filter(item => item.outcome !== 'approval' || needs !== undefined),
    add: (record: AlertRecord) => setRecords(previous => addAlert(previous, record)),
    seen: (ids: Set<string>) => setRecords(previous => markAlertsSeen(previous, ids)),
    snooze: (id: string) => setRecords(previous => snoozeAlert(previous, id)),
    clear: () => setRecords(clearFinishedAlerts),
  };
}
