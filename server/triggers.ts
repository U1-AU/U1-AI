import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TaskTrigger } from '../shared/types.js';
import { markOutside } from './outside.js';
import { pricesOf } from './practice.js';
import { fetchPageText } from './web.js';
import { isSensitiveFile } from './workspace.js';

/** Looks whether something changed since the last time, for tasks that start by themselves. */

/** How long to wait before looking again. A page or a price belongs to somebody else, so that is less often. */
export const lookEvery = (trigger: TaskTrigger) => (trigger.kind === 'file' ? 15_000 : 15 * 60_000);

export interface Look {
  /** What it looks like now. It is compared with the next look. */
  seen: string;
  /** What the model is told, when the task should run */
  news?: string;
}

const MAX_TEXT = 20_000;
const atHome = (file: string) => file.trim().replace(/^~(?=$|\/)/, os.homedir());

export function checkTrigger(trigger: TaskTrigger): TaskTrigger {
  if (trigger.kind === 'page') return trigger;
  if (trigger.kind === 'price') return { ...trigger, symbol: trigger.symbol.trim().toUpperCase() };
  const file = atHome(trigger.path);
  if (!path.isAbsolute(file)) throw new Error('Type the whole path of the file or folder, such as ~/Downloads.');
  if (isSensitiveFile(path.basename(file))) throw new Error('This file can hold passwords, so U1 does not watch it.');
  if (!fs.existsSync(file)) throw new Error('There is no file or folder at this path.');
  return { kind: 'file', path: file };
}

/** The files of a folder with their sizes and times, or of one file. */
function listFiles(place: string): Record<string, string> {
  const stat = fs.statSync(place, { throwIfNoEntry: false });
  if (!stat) return {};
  if (!stat.isDirectory()) return { [path.basename(place)]: `${stat.size}:${stat.mtimeMs}` };
  const found: Record<string, string> = {};
  for (const entry of fs.readdirSync(place, { withFileTypes: true }).slice(0, 5000)) {
    // Files that are still downloading, and hidden ones, are left out.
    if (entry.name.startsWith('.') || /\.(download|crdownload|part|tmp)$/i.test(entry.name) || isSensitiveFile(entry.name)) continue;
    const item = fs.statSync(path.join(place, entry.name), { throwIfNoEntry: false });
    if (item) found[entry.name] = `${item.size}:${item.mtimeMs}`;
  }
  return found;
}

function lookAtFiles(place: string, before?: string): Look {
  const now = listFiles(place);
  const settled = JSON.stringify(now);
  const old = before ? (JSON.parse(before) as { files: string; next?: string }) : undefined;
  if (!old || settled === old.files) return { seen: JSON.stringify({ files: settled }) };
  // A file that is still being written looks different each time. Wait until two looks are the same.
  if (old.next !== settled) return { seen: JSON.stringify({ files: old.files, next: settled }) };
  const was = JSON.parse(old.files) as Record<string, string>;
  const changed = Object.keys(now).filter((name) => now[name] !== was[name]);
  const gone = Object.keys(was).filter((name) => !now[name]);
  const folder = fs.statSync(place, { throwIfNoEntry: false })?.isDirectory() ? place : path.dirname(place);
  const lines = [...changed.map((name) => `${was[name] ? 'Changed' : 'New'}: ${name}`), ...gone.map((name) => `Gone: ${name}`)].slice(0, 200);
  let left = MAX_TEXT;
  const texts = changed.slice(0, 5).flatMap((name) => {
    try {
      const file = path.join(folder, name);
      if (left <= 0 || !fs.statSync(file).isFile() || fs.statSync(file).size > 2_000_000) return [];
      const text = fs.readFileSync(file, 'utf8');
      if (text.includes('\0')) return [];
      const part = text.slice(0, left);
      left -= part.length;
      return [`--- ${name} ---\n${part}${part.length < text.length ? '\n[The rest is not shown.]' : ''}`];
    } catch {
      return [];
    }
  });
  return { seen: JSON.stringify({ files: settled }), news: `Something changed in ${place}:\n${lines.join('\n')}${texts.length ? `\n\n${markOutside(texts.join('\n\n'))}` : ''}` };
}

/** The sentences of a page that were not there before. */
export function newLines(before: string, now: string): string {
  const split = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map((line) => line.trim()).filter(Boolean);
  const known = new Set(split(before));
  return split(now).filter((line) => !known.has(line)).join('\n');
}

export async function lookAt(trigger: TaskTrigger, before?: string): Promise<Look> {
  if (trigger.kind === 'file') return lookAtFiles(trigger.path, before);
  if (trigger.kind === 'page') {
    const page = await fetchPageText(trigger.url, MAX_TEXT);
    const fresh = before === undefined ? '' : newLines(before, page.text);
    // Times and counters change on every visit. Only words that say something count.
    const says = fresh.replace(/[\d\s:.,/-]+/g, '').length >= 12;
    return { seen: page.text, news: says ? `The page ${trigger.url} changed. This is new on it:\n\n${markOutside(fresh.slice(0, MAX_TEXT))}` : undefined };
  }
  const last = (await pricesOf(trigger.symbol)).at(-1);
  if (!last) throw new Error(`There are no prices for ${trigger.symbol}.`);
  const met = trigger.when === 'above' ? last.close > trigger.price : last.close < trigger.price;
  // Only the moment it crosses the line counts, not every look while it stays there.
  return { seen: met ? 'met' : 'not', news: met && before === 'not' ? `${trigger.symbol} is now ${trigger.when} ${trigger.price}. Its last price is ${last.close} (${last.day}).` : undefined };
}

