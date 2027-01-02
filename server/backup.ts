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
import { backupPassword, BackupPolicyError } from './backupPolicy.js';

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

export async function makeBackup(options: unknown): Promise<Buffer> {
  const password = backupPassword(options);
  store.flush(true);
  const files: AsyncZippable = {};
  let size = 0;
  const add = (name: string, data: Buffer, level: 0 | 6) => {
    size += data.length;
    if (size > MAX) throw new Error('Your pictures are too large for one backup. Delete some in Library, Pictures, and try again.');
    files[name] = [data, { level }];
  };
  const portableChats = store.chatsEncrypted;
  if (portableChats && !password) throw new BackupPolicyError('Enter a password to export encrypted chats.');
  if (portableChats) add('chats.json', Buffer.from(JSON.stringify(store.portableChats())), 6);
  for (const name of SAVED_FILES) {
    if (portableChats && name === 'chats.sqlite') continue;
    const file = path.join(DATA_DIR, name);
    if (fs.existsSync(file)) add(name, name === 'state.json' ? Buffer.from(withoutCredential(fs.readFileSync(file))) : name.endsWith('.sqlite') ? databaseCopy(file) : fs.readFileSync(file), 6);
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
    const studio = path.join(folder, 'studio.sqlite');
    if (fs.existsSync(studio)) pauseRestoredTasks(studio);
    const chatFile = path.join(folder, 'chats.sqlite');
    if (chats) store.writePortableChats(chatFile, chats);
    else store.protectRestoredChats(chatFile);
  });
}

/** A portable archive must not carry the separate configured API credential. */
function withoutCredential(data: Uint8Array): string {
  const state = JSON.parse(strFromU8(data)) as { settings?: Record<string, unknown> };
  return JSON.stringify({ ...state, settings: { ...state.settings, localApiKey: '' } });
}

/** An imported task is data, not fresh permission to execute work. Verify the
 * staged copy and pause every restored definition, not the currently running DB. */
function pauseRestoredTasks(file: string): void {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA trusted_schema=OFF;');
    const check = db.prepare('PRAGMA integrity_check').all();
    if (check.length!==1 || Object.values(check[0])[0]!=='ok') throw new Error('The backup task database is damaged.');
    const table=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tasks'").get();
    if (!table) return; // Old compatible backups may predate scheduled work.
    const rows=db.prepare('SELECT id, definition FROM tasks').all() as {id:string;definition:string}[];
    const update=db.prepare('UPDATE tasks SET definition=? WHERE id=?');
    db.exec('BEGIN');
    try {
      for(const row of rows) {
        const task=JSON.parse(row.definition) as Record<string,unknown>;
        if (!task || typeof task!=='object' || task.id!==row.id) throw new Error('Invalid scheduled task in backup.');
        update.run(JSON.stringify({...task, enabled:false, running:false}),row.id);
      }
      db.exec('COMMIT');
    } catch(error) {db.exec('ROLLBACK');throw error;}
  } finally {db.close();}
}

/** What listens, watches or was waiting for a yes stays off until the person turns it on again. */
function cautious(data: Uint8Array): string {
  const state = JSON.parse(withoutCredential(data)) as { settings?: object; pendingApprovals?: unknown[] };
  return JSON.stringify({ ...state, pendingApprovals: [], settings: { ...state.settings, wakeWord: false, screenLook: false, screenToCloud: false, browserUse: 'off', macUse: 'off', morningSummary: false, autoInstallUpdates: false, dailyChecks: false } });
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

const VAULT_FORMAT = 'u1-encrypted-vault-v1' as const;
const VAULT_ALGORITHM = 'aes-256-gcm' as const;
const VAULT_KDF = 'scrypt' as const;
const VAULT_MIN_PASSPHRASE_LENGTH = 8;
const VAULT_SALT_BYTES = 16;
const VAULT_IV_BYTES = 12;
const VAULT_TAG_BYTES = 16;
const VAULT_KEY_BYTES = 32;
const VAULT_SCRYPT_OPTIONS: crypto.ScryptOptions = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024,
};
const VAULT_AAD = Buffer.from(VAULT_FORMAT, 'utf8');
const VAULT_ARCHIVE_FORMAT = 'u1-backup-zip-v1' as const;

export interface EncryptedBackupEnvelope {
  format: typeof VAULT_FORMAT;
  algorithm: typeof VAULT_ALGORITHM;
  kdf: typeof VAULT_KDF;
  saltB64: string;
  ivB64: string;
  tagB64: string;
  ciphertextB64: string;
  checksumSha256: string;
  createdAt: string;
}

function assertValidPassphrase(passphrase: unknown): string {
  if (typeof passphrase !== 'string' || passphrase.length < VAULT_MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${VAULT_MIN_PASSPHRASE_LENGTH} characters long.`);
  }
  return passphrase.normalize('NFKC');
}

function deriveVaultKey(normalizedPassphrase: string, salt: Buffer): Buffer {
  return crypto.scryptSync(normalizedPassphrase, salt, VAULT_KEY_BYTES, VAULT_SCRYPT_OPTIONS);
}

export function encryptBackupEnvelope(payload: unknown, passphrase: string): EncryptedBackupEnvelope {
  const normalizedPassphrase = assertValidPassphrase(passphrase);
  if (payload === undefined) {
    throw new Error('Backup payload cannot be undefined.');
  }
  const serialized = JSON.stringify(payload);
  if (typeof serialized !== 'string') {
    throw new Error('Backup payload must be JSON-serializable.');
  }
  const plaintext = Buffer.from(serialized, 'utf8');
  const salt = crypto.randomBytes(VAULT_SALT_BYTES);
  const iv = crypto.randomBytes(VAULT_IV_BYTES);
  const key = deriveVaultKey(normalizedPassphrase, salt);
  const cipher = crypto.createCipheriv(VAULT_ALGORITHM, key, iv);
  cipher.setAAD(VAULT_AAD);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  const checksumSha256 = crypto.createHash('sha256').update(plaintext).digest('hex');

  return {
    format: VAULT_FORMAT,
    algorithm: VAULT_ALGORITHM,
    kdf: VAULT_KDF,
    saltB64: salt.toString('base64'),
    ivB64: iv.toString('base64'),
    tagB64: tag.toString('base64'),
    ciphertextB64: ciphertext.toString('base64'),
    checksumSha256,
    createdAt: new Date().toISOString(),
  };
}

export function decryptBackupEnvelope<T = unknown>(envelope: EncryptedBackupEnvelope, passphrase: string): T {
  const normalizedPassphrase = assertValidPassphrase(passphrase);
  if (!envelope || typeof envelope !== 'object') {
    throw new Error('Invalid encrypted backup vault: envelope must be an object.');
  }
  if (envelope.format !== VAULT_FORMAT) {
    throw new Error('Unsupported encrypted backup vault format.');
  }
  if (envelope.algorithm !== VAULT_ALGORITHM || envelope.kdf !== VAULT_KDF) {
    throw new Error('Unsupported encrypted backup vault cipher or KDF.');
  }
  if (
    typeof envelope.saltB64 !== 'string' ||
    typeof envelope.ivB64 !== 'string' ||
    typeof envelope.tagB64 !== 'string' ||
    typeof envelope.ciphertextB64 !== 'string' ||
    typeof envelope.checksumSha256 !== 'string' ||
    !/^[0-9a-f]{64}$/i.test(envelope.checksumSha256)
  ) {
    throw new Error('Invalid encrypted backup vault: missing or malformed cryptographic fields.');
  }

  const salt = Buffer.from(envelope.saltB64, 'base64');
  const iv = Buffer.from(envelope.ivB64, 'base64');
  const tag = Buffer.from(envelope.tagB64, 'base64');
  const ciphertext = Buffer.from(envelope.ciphertextB64, 'base64');

  if (salt.length !== VAULT_SALT_BYTES || iv.length !== VAULT_IV_BYTES || tag.length !== VAULT_TAG_BYTES) {
    throw new Error('Invalid encrypted backup vault: unexpected salt, IV, or auth tag length.');
  }

  const key = deriveVaultKey(normalizedPassphrase, salt);
  const decipher = crypto.createDecipheriv(VAULT_ALGORITHM, key, iv);
  decipher.setAAD(VAULT_AAD);
  decipher.setAuthTag(tag);

  let plaintext: Buffer;
  try {
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error('Wrong passphrase or tampered encrypted backup vault.');
  }

  const actualChecksum = crypto.createHash('sha256').update(plaintext).digest();
  const expectedChecksum = Buffer.from(envelope.checksumSha256, 'hex');
  if (actualChecksum.length !== expectedChecksum.length || !crypto.timingSafeEqual(actualChecksum, expectedChecksum)) {
    throw new Error('Encrypted backup vault integrity check failed (SHA-256 checksum mismatch).');
  }

  try {
    return JSON.parse(plaintext.toString('utf8')) as T;
  } catch {
    throw new Error('Decrypted backup vault payload is not valid JSON.');
  }
}

export function backupRoutes() {
  const router = express.Router();
  const vaultJson = express.json({ limit: '50mb' });
  router.get('/', (_req, res) => void res.json(backupState()));
  router.post('/', async (req, res) => {
    try {
      const backup = await makeBackup(req.body);
      res.set('Cache-Control', 'no-store').type('application/octet-stream').send(backup);
    } catch (error) {
      res.status(error instanceof BackupPolicyError ? 400 : 500).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });
  router.post('/export-encrypted', vaultJson, async (req, res) => {
    try {
      const body = (req.body ?? {}) as { passphrase?: unknown };
      assertValidPassphrase(body.passphrase);
      const rawBackup = await makeBackup({ allowUnencrypted: true });
      const envelope = encryptBackupEnvelope(
        { format: VAULT_ARCHIVE_FORMAT, backupZipB64: rawBackup.toString('base64') },
        body.passphrase as string,
      );
      res.set('Cache-Control', 'no-store').json(envelope);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const status = message.includes('Passphrase') || error instanceof BackupPolicyError ? 400 : 500;
      res.status(status).json({ error: message });
    }
  });
  router.post('/import-encrypted', vaultJson, async (req, res) => {
    try {
      const body = (req.body ?? {}) as { passphrase?: unknown; envelope?: EncryptedBackupEnvelope };
      const decrypted = decryptBackupEnvelope<{ format?: string; backupZipB64?: string }>(
        body.envelope as EncryptedBackupEnvelope,
        body.passphrase as string,
      );
      if (!decrypted || decrypted.format !== VAULT_ARCHIVE_FORMAT || typeof decrypted.backupZipB64 !== 'string' || !decrypted.backupZipB64) {
        throw new Error('Decrypted vault does not contain a valid U1 AI backup archive.');
      }
      const staged = await stageBackup(Buffer.from(decrypted.backupZipB64, 'base64'));
      res.json({
        ok: true,
        restored: {
          ...backupState(),
          madeAt: staged.madeAt,
          files: staged.files,
        },
      });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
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
