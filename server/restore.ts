import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Puts a backup in place while U1 starts, before anything opens the saved data. What was there moves
 * to its own folder, so that a restore can be undone.
 */

/** Everything a backup holds, besides the pictures. Keys, sign-ins and paired phones are never in it. */
export const SAVED_FILES = ['state.json', 'chats.sqlite', 'studio.sqlite', 'analytics.sqlite', 'cards.json', 'practice.json', 'spending.json'];
export const PICTURES = 'images';
const PARTS = [...SAVED_FILES, PICTURES];

export interface Staged {
  /** When the backup was made */
  madeAt: number;
  stagedAt: number;
  /** The U1 that prepared it. While that one runs, its files must stay */
  pid: number;
  files: string[];
  /** The earlier data was set aside, so a second try must not touch it again */
  begun?: boolean;
}

export const nextFolder = (data: string) => path.join(data, 'restore-next');
export const beforeFolder = (data: string) => path.join(data, 'before-restore');
export const manifestOf = (folder: string) => path.join(folder, 'restore.json');

export function readStaged(folder: string): Staged | undefined {
  try {
    const staged = JSON.parse(fs.readFileSync(manifestOf(folder), 'utf8')) as Staged;
    return Array.isArray(staged.files) ? staged : undefined;
  } catch {
    return undefined;
  }
}

function stillRuns(staged: Staged): boolean {
  if (staged.pid === process.pid || staged.stagedAt < Date.now() - os.uptime() * 1000) return false;
  try {
    process.kill(staged.pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Stopping at any point is safe: the next start goes on where this one stopped. */
export function applyRestore(data: string): boolean {
  const next = nextFolder(data);
  const staged = readStaged(next);
  if (!staged || stillRuns(staged)) return false;
  const before = beforeFolder(data);
  if (!staged.begun) {
    fs.rmSync(before, { recursive: true, force: true });
    fs.mkdirSync(before, { recursive: true, mode: 0o700 });
    staged.begun = true;
    fs.writeFileSync(manifestOf(next), JSON.stringify(staged), { mode: 0o600 });
  }
  for (const part of PARTS) {
    const from = path.join(next, part);
    const to = path.join(data, part);
    // A part that is in the list but no longer waiting was put in place before U1 stopped.
    if (staged.files.includes(part) && !fs.existsSync(from)) continue;
    for (const suffix of part.endsWith('.sqlite') ? ['-wal', '-shm', ''] : ['']) {
      if (fs.existsSync(to + suffix)) fs.renameSync(to + suffix, path.join(before, part + suffix));
    }
    if (fs.existsSync(from)) fs.renameSync(from, to);
  }
  const files = PARTS.filter((part) => fs.existsSync(path.join(before, part)));
  fs.writeFileSync(manifestOf(before), JSON.stringify({ madeAt: Date.now(), stagedAt: 0, pid: 0, files } satisfies Staged), { mode: 0o600 });
  fs.rmSync(next, { recursive: true, force: true });
  return true;
}
