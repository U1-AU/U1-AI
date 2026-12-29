import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { KeyHolder } from './secrets.js';
import type { Conversation } from '../shared/types.js';

const AES_ALGORITHM = 'aes-256-gcm' as const;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const SALT_BYTES = 32;
const RECOVERY_KEY_BYTES = 32;
const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const DEFAULT_SCRYPT_N = 32768;
const DEFAULT_SCRYPT_R = 8;
const DEFAULT_SCRYPT_P = 1;
const DEFAULT_SCRYPT_MAXMEM = 128 * 1024 * 1024;

const CHAT_SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  PRAGMA secure_delete = ON;
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    updated_at INTEGER NOT NULL,
    body TEXT NOT NULL
  ) STRICT;
`;

export interface EncryptedEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  kid: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export type RecoveryKey = string;

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
  maxmem: number;
}

export interface WrappedMasterKey {
  v: 1;
  alg: 'aes-256-gcm';
  kdf: 'scrypt';
  kid: string;
  salt: string;
  scrypt: ScryptParams;
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface KeyProvider {
  getKey(kid?: string): Buffer | undefined;
  getActiveKey?(): { key: Buffer; kid: string } | undefined;
}

export interface EncryptedChatStoreOptions {
  key?: Buffer;
  kid?: string;
  keyHolder?: KeyHolder;
  keyProvider?: KeyProvider;
}

export interface IntegrityIssue {
  id: string;
  reason: 'locked' | 'key_mismatch' | 'corrupted' | 'id_mismatch';
  message: string;
}

export interface IntegrityReport {
  ok: boolean;
  sqliteOk: boolean;
  totalRows: number;
  verifiedRows: number;
  issues: IntegrityIssue[];
}

export interface MigratePlaintextChatDbOptions {
  sourceFile: string;
  targetFile: string;
  backupDir: string;
  key: Buffer;
  kid?: string;
}

export interface BackupFileEntry {
  name: string;
  suffix: '' | '-wal' | '-shm';
  originalPath: string;
  backupFile: string;
  sizeBytes: number;
  sha256: string;
}

export interface MigrationBackupManifest {
  v: 1;
  createdAt: string;
  sourceFile: string;
  targetFile: string;
  kid: string;
  sourceRowCount: number;
  files: BackupFileEntry[];
}

export interface MigrationResult {
  migratedCount: number;
  verifiedCount: number;
  manifestPath: string;
  manifest: MigrationBackupManifest;
  targetFile: string;
}

export interface RollbackMigrationOptions {
  targetFile: string;
  backupDir: string;
}

export interface RollbackResult {
  targetFile: string;
  restoredFiles: string[];
  sha256: string;
  verified: boolean;
}

export interface EncryptedStateFileOptions {
  key?: Buffer;
  kid?: string;
  keyHolder?: KeyHolder;
  keyProvider?: KeyProvider;
  /** Additional authenticated data bound to this state file. Defaults to `state:<basename>`. */
  aad?: string;
}

/** Thrown when encrypted storage exists on disk but no encryption key is available. */
export class StorageLockedError extends Error {
  readonly code = 'STORAGE_LOCKED' as const;

  constructor(message = 'Encrypted storage is locked: encryption key is unavailable.', options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'StorageLockedError';
  }
}

/** Thrown when decryption or authentication fails due to a wrong key, tampered data, or AAD mismatch. */
export class StorageKeyMismatchError extends Error {
  readonly code = 'STORAGE_KEY_MISMATCH' as const;

  constructor(
    message = 'Encrypted storage could not be decrypted: key mismatch, AAD mismatch, or tampered ciphertext.',
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'StorageKeyMismatchError';
  }
}

/** Thrown when an envelope, database row, state file, or backup manifest is structurally corrupted. */
export class StorageCorruptedError extends Error {
  readonly code = 'STORAGE_CORRUPTED' as const;

  constructor(message = 'Encrypted storage data is malformed or corrupted.', options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'StorageCorruptedError';
  }
}

/** Generates a cryptographically strong 256-bit master key. */
export function generateMasterKey(): Buffer {
  return crypto.randomBytes(KEY_BYTES);
}

/** Derives a non-secret key identifier fingerprint from a 32-byte master key. */
export function deriveKeyId(key: Buffer): string {
  assertValidKey(key, 'deriveKeyId');
  const digest = crypto.createHash('sha256').update('u1-ai:kid:v1:').update(key).digest('hex');
  return `kid-${digest.slice(0, 16)}`;
}

/** Canonical AAD string binding a conversation ciphertext to its row ID. */
export function conversationAad(id: string): string {
  return `conversation:${id}`;
}

function assertValidKey(key: Buffer, context: string): void {
  if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) {
    throw new RangeError(`${context}: encryption key must be a ${KEY_BYTES}-byte Buffer.`);
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function decodeBase64Strict(value: string, label: string): Buffer {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4 !== 0) {
    throw new StorageCorruptedError(`Malformed base64 encoding in envelope field "${label}".`);
  }
  return Buffer.from(value, 'base64');
}

function buildEnvelopeAad(version: number, alg: string, kid: string, aad?: string | Buffer): Buffer {
  const aadBytes = aad === undefined ? Buffer.alloc(0) : Buffer.isBuffer(aad) ? aad : Buffer.from(aad, 'utf8');
  const header = `u1-ai:envelope:v${version}:${alg}:kid(${Buffer.byteLength(kid, 'utf8')}):${kid}:aad(${aadBytes.length}):`;
  return Buffer.concat([Buffer.from(header, 'utf8'), aadBytes]);
}

function buildWrapAad(
  version: number,
  alg: string,
  kdf: string,
  kid: string,
  salt: Buffer,
  scrypt: ScryptParams,
): Buffer {
  const header = `u1-ai:wrap:v${version}:${alg}:${kdf}:kid(${Buffer.byteLength(kid, 'utf8')}):${kid}:N=${scrypt.N}:r=${scrypt.r}:p=${scrypt.p}:salt(${salt.length}):`;
  return Buffer.concat([Buffer.from(header, 'utf8'), salt]);
}

/** Type guard checking whether an unknown value has the structure of an EncryptedEnvelope. */
export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.v === 1 &&
    candidate.alg === AES_ALGORITHM &&
    isNonEmptyString(candidate.kid) &&
    isNonEmptyString(candidate.iv) &&
    isNonEmptyString(candidate.tag) &&
    typeof candidate.ciphertext === 'string'
  );
}

/**
 * Encrypts a JSON-serializable value into an authenticated AES-256-GCM envelope.
 * Uses a fresh 12-byte random IV and binds envelope metadata + optional AAD (such as `conversation:<id>`).
 */
export function encryptJson(value: unknown, key: Buffer, kid: string, aad?: string | Buffer): EncryptedEnvelope {
  assertValidKey(key, 'encryptJson');
  if (!isNonEmptyString(kid)) {
    throw new TypeError('encryptJson: kid must be a non-empty string.');
  }
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new TypeError('encryptJson: value is not JSON-serializable.');
  }

  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(AES_ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(buildEnvelopeAad(1, AES_ALGORITHM, kid, aad));
  const ciphertext = Buffer.concat([cipher.update(serialized, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    v: 1,
    alg: AES_ALGORITHM,
    kid,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

/**
 * Authenticates and decrypts an EncryptedEnvelope back to its JSON value.
 * Throws `StorageCorruptedError` for malformed envelopes and `StorageKeyMismatchError` on auth failure.
 */
export function decryptJson<T = unknown>(envelope: EncryptedEnvelope, key: Buffer, aad?: string | Buffer): T {
  if (!isEncryptedEnvelope(envelope)) {
    throw new StorageCorruptedError('Invalid encrypted envelope structure.');
  }
  if (!Buffer.isBuffer(key) || key.length !== KEY_BYTES) {
    throw new StorageKeyMismatchError('Encryption key is invalid or wrong length.');
  }

  const iv = decodeBase64Strict(envelope.iv, 'iv');
  const tag = decodeBase64Strict(envelope.tag, 'tag');
  const ciphertext = decodeBase64Strict(envelope.ciphertext, 'ciphertext');

  if (iv.length !== IV_BYTES) {
    throw new StorageCorruptedError(`Invalid IV length: expected ${IV_BYTES} bytes, got ${iv.length}.`);
  }
  if (tag.length !== TAG_BYTES) {
    throw new StorageCorruptedError(`Invalid authentication tag length: expected ${TAG_BYTES} bytes, got ${tag.length}.`);
  }

  let plaintext: string;
  try {
    const decipher = crypto.createDecipheriv(AES_ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(buildEnvelopeAad(envelope.v, envelope.alg, envelope.kid, aad));
    decipher.setAuthTag(tag);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch (error) {
    throw new StorageKeyMismatchError(
      'Decryption failed: wrong encryption key, AAD mismatch, or tampered envelope.',
      { cause: error },
    );
  }

  try {
    return JSON.parse(plaintext) as T;
  } catch (error) {
    throw new StorageCorruptedError('Decrypted payload is not valid JSON.', { cause: error });
  }
}

function encodeCrockfordBase32(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += CROCKFORD_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

/** Normalizes a human-entered recovery key by stripping whitespace/hyphens and uppercasing. */
export function normalizeRecoveryKey(recoveryKey: RecoveryKey): string {
  return recoveryKey.trim().replace(/[\s-]+/g, '').toUpperCase();
}

/**
 * Generates a high-entropy (256-bit) human-readable Crockford Base32 recovery key
 * formatted in 4-character groups separated by hyphens.
 */
export function createRecoveryKey(): RecoveryKey {
  const raw = encodeCrockfordBase32(crypto.randomBytes(RECOVERY_KEY_BYTES));
  const groups: string[] = [];
  for (let i = 0; i < raw.length; i += 4) {
    groups.push(raw.slice(i, i + 4));
  }
  return groups.join('-');
}

function deriveWrappingKey(recoveryKey: RecoveryKey, salt: Buffer, params: ScryptParams): Buffer {
  const normalized = normalizeRecoveryKey(recoveryKey);
  if (normalized.length < 16) {
    throw new TypeError('Recovery key is too short.');
  }
  return crypto.scryptSync(normalized, salt, KEY_BYTES, {
    N: params.N,
    r: params.r,
    p: params.p,
    maxmem: params.maxmem,
  });
}

function isWrappedMasterKey(value: unknown): value is WrappedMasterKey {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const w = value as Record<string, unknown>;
  const scrypt = w.scrypt as Record<string, unknown> | undefined;
  return (
    w.v === 1 &&
    w.alg === AES_ALGORITHM &&
    w.kdf === 'scrypt' &&
    isNonEmptyString(w.kid) &&
    isNonEmptyString(w.salt) &&
    isNonEmptyString(w.iv) &&
    isNonEmptyString(w.tag) &&
    isNonEmptyString(w.ciphertext) &&
    Boolean(scrypt) &&
    typeof scrypt?.N === 'number' &&
    typeof scrypt?.r === 'number' &&
    typeof scrypt?.p === 'number' &&
    typeof scrypt?.maxmem === 'number'
  );
}

/**
 * Wraps a 32-byte master key using a key derived from `recoveryKey` via `crypto.scryptSync`
 * and authenticated encryption via AES-256-GCM.
 */
export function wrapMasterKey(
  masterKey: Buffer,
  recoveryKey: RecoveryKey,
  kid = deriveKeyId(masterKey),
): WrappedMasterKey {
  assertValidKey(masterKey, 'wrapMasterKey');
  if (!isNonEmptyString(kid)) {
    throw new TypeError('wrapMasterKey: kid must be a non-empty string.');
  }
  const salt = crypto.randomBytes(SALT_BYTES);
  const scrypt: ScryptParams = {
    N: DEFAULT_SCRYPT_N,
    r: DEFAULT_SCRYPT_R,
    p: DEFAULT_SCRYPT_P,
    maxmem: DEFAULT_SCRYPT_MAXMEM,
  };
  const wrappingKey = deriveWrappingKey(recoveryKey, salt, scrypt);
  const iv = crypto.randomBytes(IV_BYTES);

  try {
    const cipher = crypto.createCipheriv(AES_ALGORITHM, wrappingKey, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(buildWrapAad(1, AES_ALGORITHM, 'scrypt', kid, salt, scrypt));
    const ciphertext = Buffer.concat([cipher.update(masterKey), cipher.final()]);
    const tag = cipher.getAuthTag();

    return {
      v: 1,
      alg: AES_ALGORITHM,
      kdf: 'scrypt',
      kid,
      salt: salt.toString('base64'),
      scrypt,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
  } finally {
    wrappingKey.fill(0);
  }
}

/**
 * Unwraps a master key protected by `wrapMasterKey`.
 * Throws `StorageKeyMismatchError` when the recovery key is wrong or the wrapped blob was tampered with.
 */
export function unwrapMasterKey(wrapped: WrappedMasterKey, recoveryKey: RecoveryKey): Buffer {
  if (!isWrappedMasterKey(wrapped)) {
    throw new StorageCorruptedError('Invalid wrapped master key structure.');
  }
  const salt = decodeBase64Strict(wrapped.salt, 'salt');
  const iv = decodeBase64Strict(wrapped.iv, 'iv');
  const tag = decodeBase64Strict(wrapped.tag, 'tag');
  const ciphertext = decodeBase64Strict(wrapped.ciphertext, 'ciphertext');

  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES || salt.length < 16) {
    throw new StorageCorruptedError('Wrapped master key has invalid cryptographic parameter lengths.');
  }

  let wrappingKey: Buffer;
  try {
    wrappingKey = deriveWrappingKey(recoveryKey, salt, wrapped.scrypt);
  } catch (error) {
    throw new StorageKeyMismatchError('Invalid recovery key.', { cause: error });
  }

  try {
    const decipher = crypto.createDecipheriv(AES_ALGORITHM, wrappingKey, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(buildWrapAad(wrapped.v, wrapped.alg, wrapped.kdf, wrapped.kid, salt, wrapped.scrypt));
    decipher.setAuthTag(tag);
    const masterKey = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    if (masterKey.length !== KEY_BYTES) {
      throw new StorageCorruptedError(`Unwrapped master key has invalid length ${masterKey.length}.`);
    }
    return masterKey;
  } catch (error) {
    if (error instanceof StorageCorruptedError) throw error;
    throw new StorageKeyMismatchError(
      'Failed to unwrap master key: incorrect recovery key or tampered key material.',
      { cause: error },
    );
  } finally {
    wrappingKey.fill(0);
  }
}

function atomicWritePrivate(file: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  let fd: number | undefined;
  try {
    fd = fs.openSync(temp, 'wx', 0o600);
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    let offset = 0;
    while (offset < data.length) {
      offset += fs.writeSync(fd, data, offset, data.length - offset);
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.chmodSync(temp, 0o600);
    fs.renameSync(temp, file);
  } catch (error) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close error during cleanup.
      }
    }
    try {
      if (fs.existsSync(temp)) fs.unlinkSync(temp);
    } catch {
      // Ignore cleanup failure.
    }
    throw error;
  }
}

function sha256File(file: string): { sha256: string; sizeBytes: number } {
  const bytes = fs.readFileSync(file);
  return {
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    sizeBytes: bytes.length,
  };
}

function enforceSqlitePermissions(file: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    const candidate = file + suffix;
    if (fs.existsSync(candidate)) {
      fs.chmodSync(candidate, 0o600);
    }
  }
}

function resolveReadKey(options: EncryptedChatStoreOptions | EncryptedStateFileOptions, kid?: string): Buffer | undefined {
  if (options.keyProvider) {
    return options.keyProvider.getKey(kid);
  }
  if (options.key) {
    return options.key;
  }
  if (options.keyHolder) {
    return options.keyHolder.read();
  }
  return undefined;
}

function resolveWriteKey(
  options: EncryptedChatStoreOptions | EncryptedStateFileOptions,
  allowCreate: boolean,
): { key: Buffer; kid: string } | undefined {
  if (options.keyProvider) {
    if (options.keyProvider.getActiveKey) {
      return options.keyProvider.getActiveKey();
    }
    const key = options.keyProvider.getKey(options.kid);
    return key ? { key, kid: options.kid ?? deriveKeyId(key) } : undefined;
  }
  if (options.key) {
    return { key: options.key, kid: options.kid ?? deriveKeyId(options.key) };
  }
  if (options.keyHolder) {
    const existing = options.keyHolder.read();
    if (existing) return { key: existing, kid: options.kid ?? deriveKeyId(existing) };
    if (allowCreate) {
      const created = options.keyHolder.create();
      if (created) return { key: created, kid: options.kid ?? deriveKeyId(created) };
    }
  }
  return undefined;
}

function parseEnvelopeText(raw: string, context: string): EncryptedEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new StorageCorruptedError(`${context}: stored body is not valid JSON.`, { cause: error });
  }
  if (!isEncryptedEnvelope(parsed)) {
    throw new StorageCorruptedError(`${context}: stored body is not a valid encrypted envelope.`);
  }
  return parsed;
}

/**
 * Authenticated-encryption SQLite chat store using `node:sqlite` (`DatabaseSync`),
 * WAL mode, `synchronous = FULL`, `secure_delete = ON`, and `0o600` file permissions.
 *
 * Every row is encrypted with AES-256-GCM and AAD = `conversation:<id>`, preventing
 * ciphertext substitution between rows. Missing or mismatched keys throw typed errors
 * without modifying or discarding ciphertext on disk.
 */
export class EncryptedChatStore {
  readonly filePath: string;
  private readonly options: EncryptedChatStoreOptions;
  private db: DatabaseSync;
  private closed = false;

  constructor(file: string, options: EncryptedChatStoreOptions = {}) {
    this.filePath = file;
    this.options = options;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    try {
      db.exec(CHAT_SCHEMA);
      enforceSqlitePermissions(file);
      this.db = db;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error('EncryptedChatStore is closed.');
    }
  }

  private decryptRow(id: string, bodyText: string): Conversation {
    const envelope = parseEnvelopeText(bodyText, `Conversation ${id}`);
    const key = resolveReadKey(this.options, envelope.kid);
    if (!key) {
      throw new StorageLockedError(`Conversation ${id} is locked: encryption key is unavailable.`);
    }
    const conversation = decryptJson<Conversation>(envelope, key, conversationAad(id));
    if (!conversation || typeof conversation !== 'object' || conversation.id !== id) {
      throw new StorageCorruptedError(`Conversation ${id} decrypted payload ID mismatch.`);
    }
    return conversation;
  }

  /**
   * Ensures existing ciphertext can be unlocked before mutating the store, preventing
   * a locked or wrong-key session from overwriting or mixing keys into existing data.
   */
  private verifyAccessBeforeMutation(targetId?: string): void {
    if (targetId !== undefined) {
      const existing = this.db
        .prepare('SELECT id, body FROM conversations WHERE id = ?')
        .get(targetId) as { id: string; body: string } | undefined;
      if (existing) {
        this.decryptRow(String(existing.id), String(existing.body));
        return;
      }
    }
    const sample = this.db
      .prepare('SELECT id, body FROM conversations LIMIT 1')
      .get() as { id: string; body: string } | undefined;
    if (sample) {
      this.decryptRow(String(sample.id), String(sample.body));
    }
  }

  /** Returns the total number of stored conversation rows (without decrypting). */
  count(): number {
    this.assertOpen();
    const row = this.db.prepare('SELECT count(*) AS count FROM conversations').get() as { count: number };
    return Number(row.count);
  }

  /** Encrypts and upserts a conversation bound to AAD `conversation:<id>`. */
  save(conversation: Conversation): void {
    this.assertOpen();
    if (!conversation || !isNonEmptyString(conversation.id)) {
      throw new TypeError('Conversation must have a non-empty string id.');
    }
    const existingCount = this.count();
    if (existingCount > 0) {
      this.verifyAccessBeforeMutation(conversation.id);
    }

    const active = resolveWriteKey(this.options, existingCount === 0);
    if (!active) {
      throw new StorageLockedError('Cannot save conversation: encryption key is unavailable.');
    }
    assertValidKey(active.key, 'EncryptedChatStore.save');

    const envelope = encryptJson(conversation, active.key, active.kid, conversationAad(conversation.id));
    this.db
      .prepare(
        `INSERT INTO conversations (id, updated_at, body) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at, body = excluded.body`,
      )
      .run(conversation.id, Math.trunc(conversation.updatedAt) || 0, JSON.stringify(envelope));
    enforceSqlitePermissions(this.filePath);
  }

  /** Reads and decrypts a single conversation by ID. Returns `undefined` if not present. */
  get(id: string): Conversation | undefined {
    this.assertOpen();
    const row = this.db
      .prepare('SELECT id, body FROM conversations WHERE id = ?')
      .get(id) as { id: string; body: string } | undefined;
    if (!row) return undefined;
    return this.decryptRow(String(row.id), String(row.body));
  }

  /**
   * Reads and decrypts all conversations newest-first.
   * Never silently discards unreadable rows — throws `StorageLockedError`,
   * `StorageKeyMismatchError`, or `StorageCorruptedError` while keeping disk intact.
   */
  all(): Conversation[] {
    this.assertOpen();
    const rows = this.db
      .prepare('SELECT id, body FROM conversations ORDER BY updated_at DESC')
      .all() as Array<{ id: string; body: string }>;
    return rows.map((row) => this.decryptRow(String(row.id), String(row.body)));
  }

  /**
   * Deletes a conversation and flushes/truncates the WAL so deleted ciphertext
   * is overwritten with zeros (`secure_delete = ON`) and purged from `-wal`.
   */
  delete(id: string): boolean {
    this.assertOpen();
    const existing = this.db
      .prepare('SELECT id, body FROM conversations WHERE id = ?')
      .get(id) as { id: string; body: string } | undefined;
    if (!existing) return false;

    // Require valid key access before deleting an existing encrypted row.
    this.decryptRow(String(existing.id), String(existing.body));

    const result = this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    enforceSqlitePermissions(this.filePath);
    return Number(result.changes) > 0;
  }

  /**
   * Verifies SQLite B-tree integrity and decrypts/authenticates every stored row
   * against its bound AAD (`conversation:<id>`) without modifying any rows on disk.
   */
  verifyIntegrity(): IntegrityReport {
    this.assertOpen();
    const checkRows = this.db.prepare('PRAGMA integrity_check').all() as Array<Record<string, unknown>>;
    const sqliteOk =
      checkRows.length === 1 && String(Object.values(checkRows[0])[0]).toLowerCase() === 'ok';

    const rows = this.db
      .prepare('SELECT id, body FROM conversations ORDER BY updated_at DESC')
      .all() as Array<{ id: string; body: string }>;

    const issues: IntegrityIssue[] = [];
    let verifiedRows = 0;

    for (const row of rows) {
      const id = String(row.id);
      try {
        const envelope = parseEnvelopeText(String(row.body), `Conversation ${id}`);
        const key = resolveReadKey(this.options, envelope.kid);
        if (!key) {
          issues.push({ id, reason: 'locked', message: `Missing key for kid "${envelope.kid}".` });
          continue;
        }
        const conversation = decryptJson<Conversation>(envelope, key, conversationAad(id));
        if (!conversation || typeof conversation !== 'object' || conversation.id !== id) {
          issues.push({ id, reason: 'id_mismatch', message: `Decrypted payload id does not match row id "${id}".` });
          continue;
        }
        verifiedRows += 1;
      } catch (error) {
        if (error instanceof StorageLockedError) {
          issues.push({ id, reason: 'locked', message: error.message });
        } else if (error instanceof StorageKeyMismatchError) {
          issues.push({ id, reason: 'key_mismatch', message: error.message });
        } else {
          issues.push({
            id,
            reason: 'corrupted',
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

    return {
      ok: sqliteOk && issues.length === 0 && verifiedRows === rows.length,
      sqliteOk,
      totalRows: rows.length,
      verifiedRows,
      issues,
    };
  }

  /** Flushes pending WAL frames cleanly and closes the SQLite connection. */
  close(): void {
    if (this.closed) return;
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      enforceSqlitePermissions(this.filePath);
    } finally {
      this.db.close();
      this.closed = true;
    }
  }
}

/**
 * Migrates a plaintext SQLite chat database (`conversations(id, updated_at, body)`)
 * into an encrypted `EncryptedChatStore` database:
 * 1. Atomically snapshots the original DB files into `backupDir` with a SHA-256 manifest.
 * 2. Encrypts every row into a staging SQLite DB with AAD = `conversation:<id>`.
 * 3. Verifies round-trip decryption, integrity, and exact record/payload equality.
 * 4. Atomically installs the encrypted DB at `targetFile`.
 */
export function migratePlaintextChatDb(options: MigratePlaintextChatDbOptions): MigrationResult {
  const { sourceFile, targetFile, backupDir, key } = options;
  assertValidKey(key, 'migratePlaintextChatDb');
  const kid = options.kid ?? deriveKeyId(key);
  if (!isNonEmptyString(kid)) {
    throw new TypeError('migratePlaintextChatDb: kid must be a non-empty string.');
  }
  if (!fs.existsSync(sourceFile)) {
    throw new Error(`Plaintext chat database not found: ${sourceFile}`);
  }

  // 1. Atomic pre-migration backup snapshot of original source files before opening SQLite.
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  fs.chmodSync(backupDir, 0o700);

  const sourceBase = path.basename(sourceFile);
  const backupFiles: BackupFileEntry[] = [];
  const suffixes: Array<'' | '-wal' | '-shm'> = ['', '-wal', '-shm'];

  for (const suffix of suffixes) {
    const src = sourceFile + suffix;
    if (!fs.existsSync(src)) continue;
    const backupName = `${sourceBase}${suffix}.bak`;
    const backupPath = path.join(backupDir, backupName);
    const bytes = fs.readFileSync(src);
    atomicWritePrivate(backupPath, bytes);
    const { sha256, sizeBytes } = sha256File(backupPath);
    backupFiles.push({
      name: backupName,
      suffix,
      originalPath: path.resolve(src),
      backupFile: backupName,
      sizeBytes,
      sha256,
    });
  }

  if (!backupFiles.some((entry) => entry.suffix === '')) {
    throw new Error(`Failed to back up primary source file: ${sourceFile}`);
  }

  // 2. Read all plaintext rows from source SQLite DB.
  const sourceRows: Array<{ id: string; updatedAt: number; conversation: Conversation }> = [];
  const sourceDb = new DatabaseSync(sourceFile);
  try {
    const tableRow = sourceDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'conversations'")
      .get() as { name?: string } | undefined;
    if (!tableRow?.name) {
      throw new StorageCorruptedError(`Source database "${sourceFile}" does not contain a "conversations" table.`);
    }

    const rows = sourceDb
      .prepare('SELECT id, updated_at, body FROM conversations ORDER BY updated_at DESC')
      .all() as Array<{ id: string; updated_at: number; body: string }>;

    for (const row of rows) {
      const id = String(row.id);
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(row.body));
      } catch (error) {
        throw new StorageCorruptedError(`Source conversation "${id}" contains invalid JSON.`, { cause: error });
      }
      if (isEncryptedEnvelope(parsed)) {
        throw new StorageCorruptedError(`Source conversation "${id}" is already encrypted.`);
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new StorageCorruptedError(`Source conversation "${id}" is not a valid object.`);
      }
      const conversation = parsed as Conversation;
      if (conversation.id !== id) {
        throw new StorageCorruptedError(`Source conversation "${id}" payload id mismatch.`);
      }
      sourceRows.push({
        id,
        updatedAt: Math.trunc(conversation.updatedAt) || Number(row.updated_at) || 0,
        conversation,
      });
    }
  } finally {
    sourceDb.close();
  }

  // Write atomic SHA-256 backup manifest.
  const manifest: MigrationBackupManifest = {
    v: 1,
    createdAt: new Date().toISOString(),
    sourceFile: path.resolve(sourceFile),
    targetFile: path.resolve(targetFile),
    kid,
    sourceRowCount: sourceRows.length,
    files: backupFiles,
  };
  const manifestPath = path.join(backupDir, 'manifest.json');
  atomicWritePrivate(manifestPath, JSON.stringify(manifest, null, 2));

  // 3. Migrate rows into a staging encrypted SQLite database and verify round-trip equality.
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  const stagingFile = `${targetFile}.migrating-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  const cleanupStaging = () => {
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(stagingFile + suffix)) fs.unlinkSync(stagingFile + suffix);
      } catch {
        // Ignore cleanup failure.
      }
    }
  };

  let verifiedCount = 0;
  try {
    const stagingStore = new EncryptedChatStore(stagingFile, { key, kid });
    try {
      for (const entry of sourceRows) {
        stagingStore.save(entry.conversation);
      }

      const integrity = stagingStore.verifyIntegrity();
      if (!integrity.ok || integrity.verifiedRows !== sourceRows.length) {
        throw new StorageCorruptedError(
          `Staging encrypted DB failed integrity verification (${integrity.verifiedRows}/${sourceRows.length} rows verified).`,
        );
      }

      const roundTripped = stagingStore.all();
      if (roundTripped.length !== sourceRows.length) {
        throw new StorageCorruptedError(
          `Migration record count mismatch: expected ${sourceRows.length}, got ${roundTripped.length}.`,
        );
      }

      const expectedById = new Map(sourceRows.map((entry) => [entry.id, JSON.stringify(entry.conversation)]));
      for (const item of roundTripped) {
        const expected = expectedById.get(item.id);
        if (expected === undefined || JSON.stringify(item) !== expected) {
          throw new StorageCorruptedError(`Migration round-trip content mismatch for conversation "${item.id}".`);
        }
      }
      verifiedCount = roundTripped.length;
    } finally {
      stagingStore.close();
    }

    // Remove staging WAL/SHM after clean TRUNCATE checkpoint + close.
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(stagingFile + suffix)) fs.unlinkSync(stagingFile + suffix);
    }

    // 4. Atomically install encrypted DB at targetFile and remove stale WAL/SHM siblings.
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(targetFile + suffix)) fs.unlinkSync(targetFile + suffix);
    }
    fs.chmodSync(stagingFile, 0o600);
    fs.renameSync(stagingFile, targetFile);
    enforceSqlitePermissions(targetFile);

    // Final verification directly against installed targetFile.
    const installed = new EncryptedChatStore(targetFile, { key, kid });
    try {
      const report = installed.verifyIntegrity();
      if (!report.ok || report.verifiedRows !== sourceRows.length) {
        throw new StorageCorruptedError('Installed encrypted database failed final verification.');
      }
    } finally {
      installed.close();
    }
  } catch (error) {
    cleanupStaging();
    throw error;
  }

  return {
    migratedCount: sourceRows.length,
    verifiedCount,
    manifestPath,
    manifest,
    targetFile,
  };
}

/**
 * Rolls back a chat DB migration by verifying every backup artifact in `backupDir`
 * against its SHA-256 digest in `manifest.json`, then atomically restoring the exact
 * original bytes onto `targetFile` and re-verifying the restored SHA-256 digest.
 */
export function rollbackMigration(options: RollbackMigrationOptions): RollbackResult {
  const { targetFile, backupDir } = options;
  const manifestPath = path.join(backupDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new StorageCorruptedError(`Migration backup manifest not found: ${manifestPath}`);
  }

  let manifest: MigrationBackupManifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as MigrationBackupManifest;
  } catch (error) {
    throw new StorageCorruptedError('Migration backup manifest is not valid JSON.', { cause: error });
  }

  if (manifest?.v !== 1 || !Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new StorageCorruptedError('Migration backup manifest has an invalid structure.');
  }

  const primaryEntry = manifest.files.find((entry) => entry.suffix === '');
  if (!primaryEntry) {
    throw new StorageCorruptedError('Migration backup manifest is missing the primary database entry.');
  }

  // Verify every backup file's SHA-256 BEFORE modifying targetFile.
  const verifiedPayloads: Array<{ entry: BackupFileEntry; bytes: Buffer }> = [];
  for (const entry of manifest.files) {
    const backupPath = path.join(backupDir, entry.backupFile);
    if (!fs.existsSync(backupPath)) {
      throw new StorageCorruptedError(`Backup file missing: ${backupPath}`);
    }
    const bytes = fs.readFileSync(backupPath);
    const actualHash = crypto.createHash('sha256').update(bytes).digest('hex');
    if (actualHash !== entry.sha256 || bytes.length !== entry.sizeBytes) {
      throw new StorageCorruptedError(
        `Backup integrity check failed for "${entry.backupFile}": expected SHA-256 ${entry.sha256}, got ${actualHash}.`,
      );
    }
    verifiedPayloads.push({ entry, bytes });
  }

  // Remove stale WAL/SHM siblings not present in the backup so SQLite never replays encrypted WAL frames.
  const backedUpSuffixes = new Set(manifest.files.map((entry) => entry.suffix));
  for (const suffix of ['-wal', '-shm'] as const) {
    if (!backedUpSuffixes.has(suffix) && fs.existsSync(targetFile + suffix)) {
      fs.unlinkSync(targetFile + suffix);
    }
  }

  // Atomically restore each backed-up file to targetFile + suffix.
  const restoredFiles: string[] = [];
  for (const { entry, bytes } of verifiedPayloads) {
    const dest = targetFile + entry.suffix;
    atomicWritePrivate(dest, bytes);
    const { sha256 } = sha256File(dest);
    if (sha256 !== entry.sha256) {
      throw new StorageCorruptedError(
        `Restored file "${dest}" SHA-256 verification failed after write.`,
      );
    }
    restoredFiles.push(dest);
  }

  return {
    targetFile,
    restoredFiles,
    sha256: primaryEntry.sha256,
    verified: true,
  };
}

/**
 * Atomic encrypted JSON state file (e.g. `state.json`).
 *
 * - Writes via `0o600` temp file + `fsync` + atomic `rename`.
 * - Backward-compatibly reads legacy plaintext JSON state files without losing data.
 * - Never overwrites or discards an encrypted file when the key is missing or mismatched;
 *   throws typed `StorageLockedError` or `StorageKeyMismatchError` while preserving disk bytes.
 */
export class EncryptedStateFile<T extends object> {
  readonly filePath: string;
  readonly aad: string;
  private readonly options: EncryptedStateFileOptions;

  constructor(file: string, options: EncryptedStateFileOptions = {}) {
    this.filePath = file;
    this.options = options;
    this.aad = options.aad ?? `state:${path.basename(file)}`;
  }

  private readParsedDisk(): unknown | undefined {
    let raw: string;
    try {
      raw = fs.readFileSync(this.filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new StorageCorruptedError(`State file "${path.basename(this.filePath)}" contains invalid JSON.`, {
        cause: error,
      });
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new StorageCorruptedError(`State file "${path.basename(this.filePath)}" must contain a JSON object.`);
    }
    return parsed;
  }

  /** Returns true when the file exists on disk and contains an `EncryptedEnvelope`. */
  isEncryptedOnDisk(): boolean {
    try {
      const parsed = this.readParsedDisk();
      return parsed !== undefined && isEncryptedEnvelope(parsed);
    } catch {
      return false;
    }
  }

  /** Returns true when the file exists on disk and contains legacy plaintext JSON. */
  isPlaintextOnDisk(): boolean {
    try {
      const parsed = this.readParsedDisk();
      return parsed !== undefined && !isEncryptedEnvelope(parsed);
    } catch {
      return false;
    }
  }

  read(): T | undefined;
  read(fallback: T): T;
  read(fallback?: T): T | undefined {
    const parsed = this.readParsedDisk();
    if (parsed === undefined) return fallback;

    // Backward-compatible detection of plaintext state.json.
    if (!isEncryptedEnvelope(parsed)) {
      return parsed as T;
    }

    const key = resolveReadKey(this.options, parsed.kid);
    if (!key) {
      throw new StorageLockedError(
        `State file "${path.basename(this.filePath)}" is locked: encryption key is unavailable.`,
      );
    }

    const decrypted = decryptJson<T>(parsed, key, this.aad);
    if (!decrypted || typeof decrypted !== 'object' || Array.isArray(decrypted)) {
      throw new StorageCorruptedError(`Decrypted state file "${path.basename(this.filePath)}" is not a JSON object.`);
    }
    return decrypted;
  }

  write(value: T): void {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('EncryptedStateFile.write: value must be a non-null JSON object.');
    }

    // Non-destructive guard: never replace an encrypted or corrupted file we cannot unlock.
    const existing = this.readParsedDisk();
    const existingWasEncrypted = existing !== undefined && isEncryptedEnvelope(existing);
    if (existingWasEncrypted) {
      const existingKey = resolveReadKey(this.options, existing.kid);
      if (!existingKey) {
        throw new StorageLockedError(
          `Cannot overwrite locked state file "${path.basename(this.filePath)}": encryption key is unavailable.`,
        );
      }
      decryptJson<T>(existing, existingKey, this.aad);
    }

    const active = resolveWriteKey(this.options, !existingWasEncrypted);
    if (!active) {
      throw new StorageLockedError(
        `Cannot write encrypted state file "${path.basename(this.filePath)}": encryption key is unavailable.`,
      );
    }
    assertValidKey(active.key, 'EncryptedStateFile.write');

    const envelope = encryptJson(value, active.key, active.kid, this.aad);
    // Self-verify round-trip decryption before replacing the file on disk.
    decryptJson<T>(envelope, active.key, this.aad);

    atomicWritePrivate(this.filePath, JSON.stringify(envelope));
  }

  /**
   * Upgrades a legacy plaintext state file on disk into an encrypted envelope in place.
   * Returns `{ migrated: false }` if the file does not exist or is already encrypted.
   */
  migratePlaintextToEncrypted(): { migrated: boolean; kid?: string } {
    const parsed = this.readParsedDisk();
    if (parsed === undefined) return { migrated: false };
    if (isEncryptedEnvelope(parsed)) {
      // Verify it can be unlocked rather than silently succeeding on a locked file.
      this.read();
      return { migrated: false, kid: parsed.kid };
    }
    this.write(parsed as T);
    const updated = this.readParsedDisk();
    return {
      migrated: true,
      kid: isEncryptedEnvelope(updated) ? updated.kid : undefined,
    };
  }
}
