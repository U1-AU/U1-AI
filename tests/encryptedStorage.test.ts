import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { ChatDatabase } from '../server/chats.js';
import type { KeyHolder } from '../server/secrets.js';
import {
  EncryptedChatStore,
  EncryptedStateFile,
  StorageCorruptedError,
  StorageKeyMismatchError,
  StorageLockedError,
  conversationAad,
  createRecoveryKey,
  decryptJson,
  deriveKeyId,
  encryptJson,
  generateMasterKey,
  isEncryptedEnvelope,
  migratePlaintextChatDb,
  rollbackMigration,
  unwrapMasterKey,
  wrapMasterKey,
  type KeyProvider,
} from '../server/encryptedStorage.js';
import type { Conversation } from '../shared/types.js';

function makeTempDir(t: { after: (fn: () => void) => void }, prefix = 'u1-enc-storage-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeConversation(id: string, content: string, updatedAt = 1000): Conversation {
  return {
    id,
    title: `Title ${id}`,
    pinned: false,
    model: 'qwen3.5:4b',
    mode: 'chat',
    workspacePath: null,
    messages: [
      { id: `${id}-u1`, role: 'user', content, createdAt: updatedAt - 10 },
      { id: `${id}-a1`, role: 'assistant', content: `Reply to ${content}`, createdAt: updatedAt },
    ],
    createdAt: updatedAt - 20,
    updatedAt,
  };
}

function sha256Of(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function mockKeyHolder(initialKey?: Buffer): KeyHolder & { key?: Buffer; locked: boolean } {
  return {
    key: initialKey,
    locked: false,
    read() {
      return this.locked ? undefined : this.key;
    },
    create() {
      if (this.locked) return undefined;
      this.key = generateMasterKey();
      return this.key;
    },
  };
}

test('encryptJson / decryptJson round-trip, random IV uniqueness, and tamper rejection', () => {
  const key = generateMasterKey();
  const wrongKey = generateMasterKey();
  const kid = deriveKeyId(key);
  const payload = { secret: 'aurora-vault-42', nested: [1, 2, { ok: true }], unicode: '🔐 日本語' };

  const env1 = encryptJson(payload, key, kid, 'record:1');
  const env2 = encryptJson(payload, key, kid, 'record:1');

  assert.equal(env1.v, 1);
  assert.equal(env1.alg, 'aes-256-gcm');
  assert.equal(env1.kid, kid);
  assert.equal(Buffer.from(env1.iv, 'base64').length, 12);
  assert.equal(Buffer.from(env1.tag, 'base64').length, 16);
  assert.ok(isEncryptedEnvelope(env1));
  assert.notEqual(env1.iv, env2.iv, 'each encryption must generate a fresh random 12-byte IV');
  assert.notEqual(env1.ciphertext, env2.ciphertext, 'identical plaintext must produce distinct ciphertexts');
  assert.ok(!env1.ciphertext.includes('aurora-vault-42'));

  assert.deepEqual(decryptJson(env1, key, 'record:1'), payload);
  assert.deepEqual(decryptJson(env2, key, 'record:1'), payload);

  // Without optional AAD also round-trips cleanly.
  const noAadEnv = encryptJson(payload, key, kid);
  assert.deepEqual(decryptJson(noAadEnv, key), payload);
  assert.throws(() => decryptJson(noAadEnv, key, 'record:1'), StorageKeyMismatchError);

  // Wrong key fails authentication.
  assert.throws(() => decryptJson(env1, wrongKey, 'record:1'), StorageKeyMismatchError);

  // Wrong AAD fails authentication.
  assert.throws(() => decryptJson(env1, key, 'record:2'), StorageKeyMismatchError);
  assert.throws(() => decryptJson(env1, key), StorageKeyMismatchError);

  // Tampering with ciphertext fails authentication.
  const tamperedCipher = Buffer.from(env1.ciphertext, 'base64');
  tamperedCipher[0] ^= 0xff;
  assert.throws(
    () => decryptJson({ ...env1, ciphertext: tamperedCipher.toString('base64') }, key, 'record:1'),
    StorageKeyMismatchError,
  );

  // Tampering with tag or kid fails authentication.
  const tamperedTag = Buffer.from(env1.tag, 'base64');
  tamperedTag[0] ^= 0x01;
  assert.throws(
    () => decryptJson({ ...env1, tag: tamperedTag.toString('base64') }, key, 'record:1'),
    StorageKeyMismatchError,
  );
  assert.throws(() => decryptJson({ ...env1, kid: 'kid-forged' }, key, 'record:1'), StorageKeyMismatchError);

  // Truncated auth tag is rejected as corrupted.
  assert.throws(
    () => decryptJson({ ...env1, tag: Buffer.alloc(8).toString('base64') }, key, 'record:1'),
    StorageCorruptedError,
  );
});

test('recovery key generation, scrypt+AES-256-GCM master key wrap/unwrap, and tamper rejection', () => {
  const masterKey = generateMasterKey();
  const recoveryKey = createRecoveryKey();
  const otherRecoveryKey = createRecoveryKey();

  assert.notEqual(recoveryKey, otherRecoveryKey);
  assert.match(recoveryKey, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4})+$/);
  assert.ok(recoveryKey.replace(/-/g, '').length >= 52, 'recovery key must carry >= 256 bits of entropy');

  const wrapped = wrapMasterKey(masterKey, recoveryKey, 'master-k1');
  assert.equal(wrapped.v, 1);
  assert.equal(wrapped.alg, 'aes-256-gcm');
  assert.equal(wrapped.kdf, 'scrypt');
  assert.equal(wrapped.kid, 'master-k1');
  assert.ok(!JSON.stringify(wrapped).includes(masterKey.toString('hex')));
  assert.ok(!JSON.stringify(wrapped).includes(masterKey.toString('base64')));

  // Unwrap with exact recovery key and with normalized human input (lowercase / spaces / no hyphens).
  const unwrapped = unwrapMasterKey(wrapped, recoveryKey);
  assert.deepEqual(unwrapped, masterKey);
  const forgiving = recoveryKey.toLowerCase().replace(/-/g, ' ');
  assert.deepEqual(unwrapMasterKey(wrapped, forgiving), masterKey);

  // Wrong recovery key fails with StorageKeyMismatchError.
  assert.throws(() => unwrapMasterKey(wrapped, otherRecoveryKey), StorageKeyMismatchError);

  // Tampering with KDF metadata or ciphertext fails authentication.
  assert.throws(() => unwrapMasterKey({ ...wrapped, kid: 'master-k2' }, recoveryKey), StorageKeyMismatchError);
  assert.throws(
    () => unwrapMasterKey({ ...wrapped, scrypt: { ...wrapped.scrypt, r: wrapped.scrypt.r + 1 } }, recoveryKey),
    StorageKeyMismatchError,
  );
});

test('EncryptedChatStore rejects AAD row-swap tampering while keeping ciphertext untouched', (t) => {
  const dir = makeTempDir(t);
  const dbFile = path.join(dir, 'chats.sqlite');
  const key = generateMasterKey();
  const kid = 'k-chat-1';

  const store = new EncryptedChatStore(dbFile, { key, kid });
  const c1 = makeConversation('chat-alpha', 'Top secret alpha blueprint', 100);
  const c2 = makeConversation('chat-beta', 'Top secret beta roadmap', 200);
  store.save(c1);
  store.save(c2);

  // Verify permissions and no plaintext on disk.
  assert.equal(fs.statSync(dbFile).mode & 0o777, 0o600);
  assert.deepEqual(store.get('chat-alpha'), c1);
  assert.deepEqual(store.get('chat-beta'), c2);
  assert.deepEqual(
    store.all().map((c) => c.id),
    ['chat-beta', 'chat-alpha'],
  );
  assert.equal(store.verifyIntegrity().ok, true);
  store.close();

  const rawBytes = fs.readFileSync(dbFile);
  assert.ok(!rawBytes.includes(Buffer.from('Top secret alpha blueprint')));
  assert.ok(!rawBytes.includes(Buffer.from('Top secret beta roadmap')));

  // Simulate an attacker swapping encrypted bodies between rows in SQLite directly.
  const rawDb = new DatabaseSync(dbFile);
  const rowA = rawDb.prepare('SELECT body FROM conversations WHERE id = ?').get('chat-alpha') as { body: string };
  const rowB = rawDb.prepare('SELECT body FROM conversations WHERE id = ?').get('chat-beta') as { body: string };
  rawDb.prepare('UPDATE conversations SET body = ? WHERE id = ?').run(rowB.body, 'chat-alpha');
  rawDb.prepare('UPDATE conversations SET body = ? WHERE id = ?').run(rowA.body, 'chat-beta');
  rawDb.close();

  const reopened = new EncryptedChatStore(dbFile, { key, kid });
  t.after(() => reopened.close());

  assert.throws(() => reopened.get('chat-alpha'), StorageKeyMismatchError);
  assert.throws(() => reopened.get('chat-beta'), StorageKeyMismatchError);
  assert.throws(() => reopened.all(), StorageKeyMismatchError);

  const report = reopened.verifyIntegrity();
  assert.equal(report.ok, false);
  assert.equal(report.sqliteOk, true);
  assert.equal(report.totalRows, 2);
  assert.equal(report.verifiedRows, 0);
  assert.equal(report.issues.length, 2);
  assert.deepEqual(
    report.issues.map((i) => i.reason),
    ['key_mismatch', 'key_mismatch'],
  );
  assert.equal(reopened.count(), 2, 'tampered rows must never be silently discarded');
});

test('EncryptedChatStore preserves ciphertext on missing or wrong key and unlocks cleanly after recovery', (t) => {
  const dir = makeTempDir(t);
  const dbFile = path.join(dir, 'chats.sqlite');
  const masterKey = generateMasterKey();
  const wrongKey = generateMasterKey();
  const recoveryKey = createRecoveryKey();
  const wrapped = wrapMasterKey(masterKey, recoveryKey, 'k-master');

  const initial = new EncryptedChatStore(dbFile, { key: masterKey, kid: 'k-master' });
  const c1 = makeConversation('chat-1', 'Sensitive medical note', 500);
  const c2 = makeConversation('chat-2', 'Private financial forecast', 600);
  initial.save(c1);
  initial.save(c2);
  initial.close();

  const snapshotRows = () => {
    const db = new DatabaseSync(dbFile);
    try {
      return db.prepare('SELECT id, updated_at, body FROM conversations ORDER BY id').all();
    } finally {
      db.close();
    }
  };
  const beforeRows = snapshotRows();

  // 1. Missing key (locked): all operations throw StorageLockedError without touching rows.
  const lockedStore = new EncryptedChatStore(dbFile);
  assert.throws(() => lockedStore.get('chat-1'), StorageLockedError);
  assert.throws(() => lockedStore.all(), StorageLockedError);
  assert.throws(() => lockedStore.save(makeConversation('chat-1', 'overwrite attempt', 999)), StorageLockedError);
  assert.throws(() => lockedStore.save(makeConversation('chat-3', 'new row attempt', 999)), StorageLockedError);
  assert.throws(() => lockedStore.delete('chat-1'), StorageLockedError);
  const lockedReport = lockedStore.verifyIntegrity();
  assert.equal(lockedReport.ok, false);
  assert.equal(lockedReport.totalRows, 2);
  assert.deepEqual(
    lockedReport.issues.map((i) => i.reason),
    ['locked', 'locked'],
  );
  lockedStore.close();
  assert.deepEqual(snapshotRows(), beforeRows);

  // 2. Wrong key: all operations throw StorageKeyMismatchError without touching rows.
  const wrongStore = new EncryptedChatStore(dbFile, { key: wrongKey, kid: 'k-wrong' });
  assert.throws(() => wrongStore.get('chat-1'), StorageKeyMismatchError);
  assert.throws(() => wrongStore.all(), StorageKeyMismatchError);
  assert.throws(() => wrongStore.save(makeConversation('chat-1', 'overwrite attempt', 999)), StorageKeyMismatchError);
  assert.throws(() => wrongStore.save(makeConversation('chat-3', 'new row attempt', 999)), StorageKeyMismatchError);
  assert.throws(() => wrongStore.delete('chat-1'), StorageKeyMismatchError);
  const wrongReport = wrongStore.verifyIntegrity();
  assert.equal(wrongReport.ok, false);
  assert.deepEqual(
    wrongReport.issues.map((i) => i.reason),
    ['key_mismatch', 'key_mismatch'],
  );
  wrongStore.close();
  assert.deepEqual(snapshotRows(), beforeRows);

  // 3. Recover master key using recovery key and verify full access.
  const recoveredKey = unwrapMasterKey(wrapped, recoveryKey);
  const recoveredStore = new EncryptedChatStore(dbFile, { key: recoveredKey, kid: 'k-master' });
  t.after(() => recoveredStore.close());
  assert.equal(recoveredStore.verifyIntegrity().ok, true);
  assert.deepEqual(recoveredStore.all(), [c2, c1]);
});

test('EncryptedChatStore supports key rotation via KeyProvider', (t) => {
  const dir = makeTempDir(t);
  const dbFile = path.join(dir, 'rotated.sqlite');
  const keyV1 = generateMasterKey();
  const keyV2 = generateMasterKey();

  const keys = new Map<string, Buffer>([
    ['k-v1', keyV1],
    ['k-v2', keyV2],
  ]);
  let activeKid = 'k-v1';
  const provider: KeyProvider = {
    getKey: (kid) => (kid ? keys.get(kid) : keys.get(activeKid)),
    getActiveKey: () => ({ key: keys.get(activeKid)!, kid: activeKid }),
  };

  const store = new EncryptedChatStore(dbFile, { keyProvider: provider });
  t.after(() => store.close());

  const c1 = makeConversation('c1', 'Encrypted under v1', 10);
  store.save(c1);

  activeKid = 'k-v2';
  const c2 = makeConversation('c2', 'Encrypted under v2', 20);
  store.save(c2);

  assert.equal(store.verifyIntegrity().ok, true);
  assert.deepEqual(store.all(), [c2, c1]);
});

test('migratePlaintextChatDb creates SHA-256 backup, verifies encrypted round-trip, and supports exact rollback', (t) => {
  const dir = makeTempDir(t);
  const plainFile = path.join(dir, 'chats.sqlite');
  const backupDir = path.join(dir, 'backup-inplace');
  const key = generateMasterKey();

  // Seed a real plaintext SQLite database via production ChatDatabase.
  const c1 = makeConversation('mig-1', 'Plaintext history entry one', 100);
  const c2 = makeConversation('mig-2', 'Plaintext history entry two — émoji 🚀', 250);
  const c3 = makeConversation('mig-3', 'Plaintext history entry three', 175);
  {
    const plainDb = new ChatDatabase(plainFile);
    plainDb.save(c1);
    plainDb.save(c2);
    plainDb.save(c3);
  }
  // Checkpoint plaintext DB cleanly before capturing baseline hash.
  {
    const raw = new DatabaseSync(plainFile);
    raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    raw.close();
  }
  const originalPlainHash = sha256Of(plainFile);
  const originalPlainBytes = fs.readFileSync(plainFile);

  // In-place migration (sourceFile === targetFile).
  const result = migratePlaintextChatDb({
    sourceFile: plainFile,
    targetFile: plainFile,
    backupDir,
    key,
    kid: 'mig-kid-1',
  });

  assert.equal(result.migratedCount, 3);
  assert.equal(result.verifiedCount, 3);
  assert.equal(result.manifest.sourceRowCount, 3);
  assert.equal(fs.statSync(backupDir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(result.manifestPath).mode & 0o777, 0o600);
  assert.equal(fs.statSync(plainFile).mode & 0o777, 0o600);

  const primaryBackup = result.manifest.files.find((f) => f.suffix === '');
  assert.ok(primaryBackup);
  assert.equal(primaryBackup.sha256, originalPlainHash);

  // Verify no plaintext remains in migrated DB on disk.
  const migratedBytes = fs.readFileSync(plainFile);
  assert.notEqual(sha256Of(plainFile), originalPlainHash);
  assert.ok(!migratedBytes.includes(Buffer.from('Plaintext history entry one')));
  assert.ok(!migratedBytes.includes(Buffer.from('Plaintext history entry two')));

  // Verify encrypted store opens and decrypts every row identically.
  const encStore = new EncryptedChatStore(plainFile, { key, kid: 'mig-kid-1' });
  assert.equal(encStore.verifyIntegrity().ok, true);
  assert.deepEqual(encStore.all(), [c2, c3, c1]);
  encStore.close();

  // Roll back and verify exact original bytes & SHA-256 match.
  const rolledBack = rollbackMigration({ targetFile: plainFile, backupDir });
  assert.equal(rolledBack.verified, true);
  assert.equal(rolledBack.sha256, originalPlainHash);
  assert.equal(sha256Of(plainFile), originalPlainHash);
  assert.deepEqual(fs.readFileSync(plainFile), originalPlainBytes);

  // Restored plaintext DB is readable again by ChatDatabase.
  const restoredPlain = new ChatDatabase(plainFile);
  assert.deepEqual(restoredPlain.all(), [c2, c3, c1]);
});

test('rollbackMigration rejects tampered backup and leaves targetFile untouched', (t) => {
  const dir = makeTempDir(t);
  const sourceFile = path.join(dir, 'source.sqlite');
  const targetFile = path.join(dir, 'encrypted.sqlite');
  const backupDir = path.join(dir, 'backup-tamper');
  const key = generateMasterKey();

  const plainDb = new ChatDatabase(sourceFile);
  plainDb.save(makeConversation('row-1', 'Tamper check conversation', 50));

  const res = migratePlaintextChatDb({
    sourceFile,
    targetFile,
    backupDir,
    key,
    kid: 'k-cross',
  });
  const targetBefore = fs.readFileSync(targetFile);

  // Corrupt the backup file in backupDir.
  const primaryBackupPath = path.join(backupDir, res.manifest.files.find((f) => f.suffix === '')!.backupFile);
  const bytes = fs.readFileSync(primaryBackupPath);
  bytes[bytes.length - 1] ^= 0xff;
  fs.writeFileSync(primaryBackupPath, bytes);

  assert.throws(() => rollbackMigration({ targetFile, backupDir }), StorageCorruptedError);
  assert.deepEqual(fs.readFileSync(targetFile), targetBefore, 'targetFile must remain intact if backup fails SHA-256');
});

test('EncryptedChatStore delete zeroes deleted ciphertext and truncates WAL on disk', (t) => {
  const dir = makeTempDir(t);
  const dbFile = path.join(dir, 'zeroing.sqlite');
  const key = generateMasterKey();
  const kid = 'k-zero';

  const store = new EncryptedChatStore(dbFile, { key, kid });
  const deletedId = 'unique-ephemeral-chat-id-987654321';
  const keptId = 'retained-chat-id-123456789';
  const ephemeral = makeConversation(deletedId, 'ULTRA_SENSITIVE_EPHEMERAL_PAYLOAD_'.repeat(30), 100);
  const retained = makeConversation(keptId, 'Keep this safe forever', 200);

  store.save(ephemeral);
  store.save(retained);

  // Read the raw encrypted envelope before deletion so we know the exact ciphertext/IV/tag bytes.
  const inspectDb = new DatabaseSync(dbFile);
  const rawRow = inspectDb.prepare('SELECT body FROM conversations WHERE id = ?').get(deletedId) as { body: string };
  inspectDb.close();
  const envelope = JSON.parse(rawRow.body) as { iv: string; tag: string; ciphertext: string };
  const ciphertextSlice = envelope.ciphertext.slice(0, 64);

  // Close & reopen? First confirm the ciphertext/IV/ID actually appeared in DB or WAL prior to delete.
  const readAllDiskBytes = () => {
    const chunks: Buffer[] = [];
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(dbFile + suffix)) {
        chunks.push(fs.readFileSync(dbFile + suffix));
      }
    }
    return Buffer.concat(chunks);
  };
  const beforeDeleteDisk = readAllDiskBytes();
  assert.ok(beforeDeleteDisk.includes(Buffer.from(ciphertextSlice)), 'ciphertext should exist on disk before delete');
  assert.ok(beforeDeleteDisk.includes(Buffer.from(deletedId)), 'deletedId should exist on disk before delete');

  // Delete the conversation (secure_delete = ON + PRAGMA wal_checkpoint(TRUNCATE)).
  const removed = store.delete(deletedId);
  assert.equal(removed, true);
  assert.equal(store.delete(deletedId), false);
  assert.equal(store.get(deletedId), undefined);
  assert.deepEqual(store.all(), [retained]);
  assert.equal(store.verifyIntegrity().ok, true);

  // WAL must be truncated to 0 bytes (or removed).
  const walFile = dbFile + '-wal';
  if (fs.existsSync(walFile)) {
    assert.equal(fs.statSync(walFile).size, 0, 'WAL file must be truncated to 0 bytes after delete');
  }

  // Raw bytes on disk across .sqlite, -wal, -shm must not retain ciphertext, IV, tag, or deleted ID.
  const afterDeleteDisk = readAllDiskBytes();
  assert.ok(!afterDeleteDisk.includes(Buffer.from(ciphertextSlice)), 'deleted ciphertext must be zeroed on disk');
  assert.ok(!afterDeleteDisk.includes(Buffer.from(envelope.iv)), 'deleted IV must be zeroed on disk');
  assert.ok(!afterDeleteDisk.includes(Buffer.from(envelope.tag)), 'deleted tag must be zeroed on disk');
  assert.ok(!afterDeleteDisk.includes(Buffer.from(deletedId)), 'deleted conversation id must be zeroed on disk');

  store.close();
});

test('EncryptedStateFile atomic 0o600 writes, plaintext backward compatibility, and non-destructive locking', (t) => {
  const dir = makeTempDir(t);
  const statePath = path.join(dir, 'state.json');
  const key = generateMasterKey();
  const wrongKey = generateMasterKey();

  interface SampleState {
    version: number;
    settings: { theme: string; apiHint: string };
    memories: string[];
  }

  // 1. Missing file returns undefined or fallback.
  const fresh = new EncryptedStateFile<SampleState>(statePath, { key, kid: 's-v1' });
  assert.equal(fresh.read(), undefined);
  assert.equal(fresh.isEncryptedOnDisk(), false);
  assert.equal(fresh.isPlaintextOnDisk(), false);
  const fallback: SampleState = { version: 1, settings: { theme: 'dark', apiHint: 'none' }, memories: [] };
  assert.deepEqual(fresh.read(fallback), fallback);

  // 2. Legacy plaintext state.json is detected and read seamlessly.
  const legacy: SampleState = {
    version: 1,
    settings: { theme: 'dark', apiHint: 'legacy-secret-note' },
    memories: ['Prefers concise answers'],
  };
  fs.writeFileSync(statePath, JSON.stringify(legacy), { mode: 0o644 });
  assert.equal(fresh.isPlaintextOnDisk(), true);
  assert.equal(fresh.isEncryptedOnDisk(), false);
  assert.deepEqual(fresh.read(), legacy);

  // 3. Migrating plaintext -> encrypted rewrites atomically with 0o600 and hides plaintext.
  const migrated = fresh.migratePlaintextToEncrypted();
  assert.equal(migrated.migrated, true);
  assert.equal(migrated.kid, 's-v1');
  assert.equal(fresh.isEncryptedOnDisk(), true);
  assert.equal(fresh.isPlaintextOnDisk(), false);
  assert.equal(fs.statSync(statePath).mode & 0o777, 0o600);
  const rawEncrypted = fs.readFileSync(statePath, 'utf8');
  assert.ok(!rawEncrypted.includes('legacy-secret-note'));
  assert.ok(!rawEncrypted.includes('Prefers concise answers'));
  assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.tmp-')).length, 0, 'no temp files left behind');
  assert.deepEqual(fresh.read(), legacy);

  // 4. Missing key throws StorageLockedError on read and write without altering disk bytes.
  const lockedBytes = fs.readFileSync(statePath);
  const lockedState = new EncryptedStateFile<SampleState>(statePath);
  assert.throws(() => lockedState.read(), StorageLockedError);
  assert.throws(() => lockedState.write(fallback), StorageLockedError);
  assert.deepEqual(fs.readFileSync(statePath), lockedBytes);

  // 5. Wrong key throws StorageKeyMismatchError on read and write without altering disk bytes.
  const wrongState = new EncryptedStateFile<SampleState>(statePath, { key: wrongKey, kid: 's-wrong' });
  assert.throws(() => wrongState.read(), StorageKeyMismatchError);
  assert.throws(() => wrongState.write(fallback), StorageKeyMismatchError);
  assert.deepEqual(fs.readFileSync(statePath), lockedBytes);

  // 6. Cross-file AAD substitution is rejected.
  const wrongAadEnvelope = encryptJson(legacy, key, 's-v1', conversationAad('not-state'));
  const swappedPath = path.join(dir, 'swapped-state.json');
  fs.writeFileSync(swappedPath, JSON.stringify(wrongAadEnvelope), { mode: 0o600 });
  const swappedState = new EncryptedStateFile<SampleState>(swappedPath, { key, kid: 's-v1' });
  assert.throws(() => swappedState.read(), StorageKeyMismatchError);

  // 7. KeyHolder integration: locked keychain preserves file and never creates a replacement key.
  const holder = mockKeyHolder(key);
  const holderState = new EncryptedStateFile<SampleState>(statePath, { keyHolder: holder });
  assert.deepEqual(holderState.read(), legacy);
  holder.locked = true;
  assert.throws(() => holderState.read(), StorageLockedError);
  assert.throws(() => holderState.write(fallback), StorageLockedError);
  assert.deepEqual(fs.readFileSync(statePath), lockedBytes);
  holder.locked = false;
  const updated: SampleState = { ...legacy, memories: [...legacy.memories, 'Recovered after unlock'] };
  holderState.write(updated);
  assert.deepEqual(holderState.read(), updated);

  // 8. Corrupted JSON on disk throws StorageCorruptedError and is preserved on write.
  const corruptPath = path.join(dir, 'corrupt-state.json');
  fs.writeFileSync(corruptPath, '{"broken":', { mode: 0o600 });
  const corruptState = new EncryptedStateFile<SampleState>(corruptPath, { key, kid: 's-v1' });
  assert.throws(() => corruptState.read(), StorageCorruptedError);
  assert.throws(() => corruptState.write(fallback), StorageCorruptedError);
  assert.equal(fs.readFileSync(corruptPath, 'utf8'), '{"broken":');
});
