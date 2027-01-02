import type { LocalTask } from './types.js';

export type ReminderDraft = Pick<LocalTask, 'kind' | 'name' | 'prompt' | 'model' | 'repeat' | 'nextRun' | 'enabled'>;
export function reminderDraft(text: string, at: number, repeat: LocalTask['repeat'] = 'once', now = Date.now()): ReminderDraft {
  const message = text.trim();
  if (!message || message.length > 1000 || !Number.isFinite(at) || at <= now || at > 4102444800000) throw new Error('Enter a reminder and a future time.');
  return {kind:'reminder', name:message.slice(0,90), prompt:message, model:'reminder (no model)', repeat, nextRun:Math.round(at), enabled:true};
}

/** Only explicit, unambiguous relative reminder requests are acted on. Other wording remains an ordinary chat. */
export function parseRelativeReminder(text: string, now = Date.now()): ReminderDraft | undefined {
  const match = /^remind me (?:to )?(.+?) in (\d+) (minute|hour|day|week)s?[.!]?$/i.exec(text.trim());
  if (!match) return undefined;
  const count = Number(match[2]);
  if (!Number.isSafeInteger(count) || count < 1) return undefined;
  const ms = {minute:60_000,hour:3_600_000,day:86_400_000,week:604_800_000}[match[3].toLowerCase() as 'minute'|'hour'|'day'|'week'];
  try { return reminderDraft(match[1], now+count*ms, 'once', now); } catch { return undefined; }
}
