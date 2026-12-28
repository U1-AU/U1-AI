import type { ChatRecord } from './chats.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import express from 'express';
import { strFromU8, strToU8, unzip, zip, type AsyncZippable, type Unzipped } from 'fflate';
import { z } from 'zod';
import type { BackupState } from '../shared/types.js';
import { beforeFolder, manifestOf, nextFolder, PICTURES, readStaged, SAVED_FILES, type Staged } from './restore.js';
import { DATA_DIR, store } from './store.js';

/** A locked backup starts with this, then salt (16), nonce (12) and tag (16). An open one is a zip file. */
const LOCKED = Buffer.from('U1-BACKUP-LOCKED-1');
const HEAD = LOCKED.length + 16 + 12 + 16;
const MAX = 2_000_000_000;
const PICTURE = /^images\/[0-9a-f-]{36}\.(image|json)$/;

const keyFrom = (password: string, salt: Buffer) =>
  promisify<string, Buffer, number, crypto.ScryptOptions, Buffer>(crypto.scrypt)(password.normalize('NFKC'), salt, 32, { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 });

/** A copy of a database that is in use, complete at one moment. */
function databaseCopy(file: string): Buffer {
  const folder = fs.mkdtempSync(path.join(DATA_DIR, '.backup-'));
  const copy = path.join(folder, 'snapshot.sqlite');
  let database: DatabaseSync | undefined;
  try {
    database = new DatabaseSync(file, { readOnly: true });
    database.prepare('VACUUM INTO ?').run(copy);
    return fs.readFileSync(copy);
  } finally {
    database?.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

export async function makeBackup(password?: string): Promise<Buffer> {
  store.flush(true);
  const files: AsyncZippable = {};
  let size = 0;
  const add = (name: string, data: Buffer, level: 0 | 6) => {
    size += data.length;
    if (size > MAX) throw new Error('Your pictures are too large for one backup. Delete some in Library, Pictures, and try again.');
    files[name] = [data, { level }];
  };
  const portableChats = store.chatsEncrypted;
  if (portableChats && !password) throw new Error('Enter a password to export encrypted chats.');
  if (portableChats) add('chats.json', Buffer.from(JSON.stringify(store.portableChats())), 6);
  for (const name of SAVED_FILES) {
    if (portableChats && name === 'chats.sqlite') continue;
    const file = path.join(DATA_DIR, name);
    if (fs.existsSync(file)) add(name, name.endsWith('.sqlite') ? databaseCopy(file) : fs.readFileSync(file), 6);
  }
  const pictures = path.join(DATA_DIR, PICTURES);
  for (const name of fs.existsSync(pictures) ? fs.readdirSync(pictures) : []) {
    if (PICTURE.test(`${PICTURES}/${name}`)) add(`${PICTURES}/${name}`, fs.readFileSync(path.join(pictures, name)), 0);
  }
  files['backup.json'] = strToU8(JSON.stringify({ app: 'U1 AI', format: portableChats ? 2 : 1, madeAt: Date.now() }));
  const open = Buffer.from(await promisify<AsyncZippable, Uint8Array>(zip)(files));
  if (!password) return open;
  const salt = crypto.randomBytes(16);
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', await keyFrom(password, salt), nonce);
  const data = Buffer.concat([cipher.update(open), cipher.final()]);
  return Buffer.concat([LOCKED, salt, nonce, cipher.getAuthTag(), data]);
}

export class NeedsPassword extends Error {}

async function unlocked(backup: Buffer, password?: string): Promise<Buffer> {
  if (!backup.subarray(0, LOCKED.length).equals(LOCKED)) return backup;
  if (!password) throw new NeedsPassword('This backup is locked. Type its password.');
  const part = (from: number, length: number) => backup.subarray(LOCKED.length + from, LOCKED.length + from + length);
  const cipher = crypto.createDecipheriv('aes-256-gcm', await keyFrom(password, part(0, 16)), part(16, 12));
  cipher.setAuthTag(part(28, 16));
  try {
    return Buffer.concat([cipher.update(backup.subarray(HEAD)), cipher.final()]);
  } catch {
    throw new NeedsPassword('That is not the password of this backup, or the file is damaged.');
  }
}

async function readFiles(open: Buffer): Promise<Unzipped> {
  let size = 0;
  const read = promisify<Uint8Array, { filter: (file: { name: string; originalSize: number }) => boolean }, Unzipped>(unzip);
  try {
    return await read(open, {
      // Nothing else in the file is even unpacked.
      filter: ({ name, originalSize }) => {
        if (name !== 'backup.json' && name !== 'chats.json' && !SAVED_FILES.includes(name) && !PICTURE.test(name)) return false;
        size += originalSize;
        if (size > MAX) throw new Error('too large');
        return true;
      },
    });
  } catch {
    throw new Error('This is not a backup of U1 AI, or the file is damaged.');
  }
}

/** Checks a backup and keeps it ready. It is put in place when U1 starts again. */
export async function stageBackup(backup: Buffer, password?: string): Promise<Staged> {
  const files = await readFiles(await unlocked(backup, password));
  const wrong = new Error('This is not a backup of U1 AI, or the file is damaged.');
  let madeAt: number;
  let chats: ChatRecord[] | undefined;
  try {
    const about = z.object({ app: z.literal('U1 AI'), format: z.number(), madeAt: z.number() }).parse(JSON.parse(strFromU8(files['backup.json'])));
    if (![1, 2].includes(about.format)) throw new Error('This backup was made by a newer U1 AI. Update U1 first.');
    madeAt = about.madeAt;
    for (const [name, data] of Object.entries(files)) {
      if (name.endsWith('.json')) JSON.parse(strFromU8(data));
      if (name.endsWith('.sqlite') && strFromU8(data.subarray(0, 15)) !== 'SQLite format 3') throw wrong;
    }
    if (!files['state.json']) throw wrong;
    if (about.format === 1 && !files['chats.sqlite']) throw wrong;
    if (about.format === 2) {
      if (files['chats.sqlite'] || !files['chats.json']) throw wrong;
      const data: unknown = JSON.parse(strFromU8(files['chats.json']));
      chats = z.array(z.object({
        id: z.string().min(1),
        updatedAt: z.number(),
        messages: z.array(z.unknown()),
      }).passthrough()).parse(data);
      if (new Set(chats.map((chat) => chat.id)).size !== chats.length) throw wrong;
    }
  } catch (error) {
    throw error instanceof Error && error.message.includes('newer') ? error : wrong;
  }
  return stage(madeAt, (folder) => {
    fs.mkdirSync(path.join(folder, PICTURES), { mode: 0o700 });
    for (const [name, data] of Object.entries(files)) {
      if (name === 'backup.json' || name === 'chats.json') continue;
      fs.writeFileSync(path.join(folder, name), name === 'state.json' ? cautious(data) : data, { mode: 0o600 });
    }
    const chatFile = path.join(folder, 'chats.sqlite');
    if (chats) store.writePortableChats(chatFile, chats);
    else store.protectRestoredChats(chatFile);
  });
}

/** What listens, watches or was waiting for a yes stays off until the person turns it on again. */
function cautious(data: Uint8Array): string {
  const state = JSON.parse(strFromU8(data)) as { settings?: object; pendingApprovals?: unknown[] };
  return JSON.stringify({ ...state, pendingApprovals: [], settings: { ...state.settings, wakeWord: false, screenLook: false, screenToCloud: false, browserUse: 'off', macUse: 'off' } });
}

/** The list is written last. Without it, U1 leaves the folder alone. */
function finish(folder: string, madeAt: number): Staged {
  const files = fs.readdirSync(folder);
  const staged: Staged = { madeAt, stagedAt: Date.now(), pid: process.pid, files };
  fs.writeFileSync(manifestOf(folder), JSON.stringify(staged), { mode: 0o600 });
  return staged;
}

/** Publish a complete restore in one rename. Cancel an existing restore explicitly first. */
function stage(madeAt: number, prepare: (folder: string) => void): Staged {
  const next = nextFolder(DATA_DIR);
  if (fs.existsSync(next)) throw new Error('Cancel the pending backup restore before preparing another one.');
  const scratch = fs.mkdtempSync(path.join(DATA_DIR, '.restore-'));
  try {
    prepare(scratch);
    const staged = finish(scratch, madeAt);
    fs.renameSync(scratch, next);
    return staged;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

/** Makes the data from before the last restore ready again. */
export function stageUndo(): Staged {
  const before = beforeFolder(DATA_DIR);
  const earlier = readStaged(before);
  if (!earlier) throw new Error('There is nothing to go back to.');
  return stage(earlier.madeAt, (folder) => {
    fs.cpSync(before, folder, { recursive: true });
    fs.rmSync(manifestOf(folder));
    for (const name of fs.readdirSync(folder).filter((file) => file.endsWith('.sqlite'))) {
      const database = new DatabaseSync(path.join(folder, name));
      try {
        database.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;');
      } finally {
        database.close();
      }
    }
    for (const name of fs.readdirSync(folder)) if (/-(wal|shm)$/.test(name)) fs.rmSync(path.join(folder, name));
  });
}

export function backupState(): BackupState {
  return { waiting: readStaged(nextFolder(DATA_DIR))?.madeAt, before: readStaged(beforeFolder(DATA_DIR))?.madeAt };
}

const Password = z.string().min(12).max(200).refine((value) => Boolean(value.trim()));

export function backupRoutes() {
  const router = express.Router();
  router.get('/', (_req, res) => void res.json(backupState()));
  router.post('/', async (req, res) => {
    const password = Password.safeParse(req.body?.password);
    if (!password.success) {
      res.status(400).json({ error: 'Enter a backup password with 12 to 200 characters.' });
      return;
    }
    try {
      const backup = await makeBackup(password.data);
      res.set('Cache-Control', 'no-store').type('application/octet-stream').send(backup);
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });
  router.post('/restore', express.raw({ type: 'application/octet-stream', limit: MAX + 1000 }), async (req, res) => {
    try {
      const given = req.headers['x-backup-password'];
      await stageBackup(req.body as Buffer, typeof given === 'string' && given ? decodeURIComponent(given) : undefined);
      res.json(backupState());
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error), locked: error instanceof NeedsPassword });
    }
  });
  router.post('/undo', (_req, res) => {
    try {
      stageUndo();
      res.json(backupState());
    } catch (error) {
      res.status(409).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });
  router.delete('/waiting', (_req, res) => {
    fs.rmSync(nextFolder(DATA_DIR), { recursive: true, force: true });
    res.json(backupState());
  });
  return router;
}
