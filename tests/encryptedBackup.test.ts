import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import express from 'express';
import type { EncryptedBackupEnvelope } from '../server/backup.js';

const isolatedDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-encrypted-backup-test-'));
process.env.AETHER_DATA_DIR = isolatedDataDir;

const { backupRoutes, decryptBackupEnvelope, encryptBackupEnvelope } = await import('../server/backup.js');
const { store } = await import('../server/store.js');

after(() => {
  try {
    store.flush(true);
  } catch {
    // Ignore cleanup flush errors when temp directory is already tearing down.
  }
  fs.rmSync(isolatedDataDir, { recursive: true, force: true });
});

function flipFirstByteBase64(b64: string): string {
  const buf = Buffer.from(b64, 'base64');
  assert.ok(buf.length > 0, 'Expected non-empty base64 buffer');
  buf[0] ^= 0xff;
  return buf.toString('base64');
}

describe('AES-256-GCM encrypted backup vault (server/backup.ts)', () => {
  it('round-trips JSON payloads with valid envelope metadata, fresh randomness, and no plaintext leakage', () => {
    const passphrase = 'correct-horse-battery-staple';
    const payload = {
      app: 'U1 AI',
      version: 3,
      secretMarker: 'TOP-SECRET-VAULT-PAYLOAD-987654',
      unicode: 'café 🚀 日本語',
      nested: { items: [1, 2, 3], active: true, empty: null },
    };

    const envelope = encryptBackupEnvelope(payload, passphrase);
    assert.equal(envelope.format, 'u1-encrypted-vault-v1');
    assert.equal(envelope.algorithm, 'aes-256-gcm');
    assert.equal(envelope.kdf, 'scrypt');
    assert.equal(Buffer.from(envelope.saltB64, 'base64').length, 16);
    assert.equal(Buffer.from(envelope.ivB64, 'base64').length, 12);
    assert.equal(Buffer.from(envelope.tagB64, 'base64').length, 16);
    assert.match(envelope.checksumSha256, /^[0-9a-f]{64}$/);
    assert.ok(!Number.isNaN(Date.parse(envelope.createdAt)), 'createdAt must be a valid ISO timestamp');

    const expectedSha256 = crypto
      .createHash('sha256')
      .update(Buffer.from(JSON.stringify(payload), 'utf8'))
      .digest('hex');
    assert.equal(envelope.checksumSha256, expectedSha256);

    const serializedEnvelope = JSON.stringify(envelope);
    assert.equal(serializedEnvelope.includes(payload.secretMarker), false);

    const decrypted = decryptBackupEnvelope<typeof payload>(envelope, passphrase);
    assert.deepEqual(decrypted, payload);

    // Semantic security: encrypting the same payload again produces fresh salt, IV, and ciphertext.
    const secondEnvelope = encryptBackupEnvelope(payload, passphrase);
    assert.notEqual(secondEnvelope.saltB64, envelope.saltB64);
    assert.notEqual(secondEnvelope.ivB64, envelope.ivB64);
    assert.notEqual(secondEnvelope.ciphertextB64, envelope.ciphertextB64);
    assert.deepEqual(decryptBackupEnvelope<typeof payload>(secondEnvelope, passphrase), payload);
  });

  it('rejects short (< 8 char) passphrases and accepts 8-char boundary passphrases', () => {
    const sample = { ok: true };
    const validEnvelope = encryptBackupEnvelope(sample, '12345678');
    assert.deepEqual(decryptBackupEnvelope<typeof sample>(validEnvelope, '12345678'), sample);

    for (const shortPass of ['', 'a', 'short', '1234567']) {
      assert.throws(
        () => encryptBackupEnvelope(sample, shortPass),
        /Passphrase must be at least 8 characters long/,
      );
      assert.throws(
        () => decryptBackupEnvelope(validEnvelope, shortPass),
        /Passphrase must be at least 8 characters long/,
      );
    }

    assert.throws(
      () => encryptBackupEnvelope(sample, null as unknown as string),
      /Passphrase must be at least 8 characters long/,
    );
  });

  it('fails decryption with a wrong passphrase', () => {
    const envelope = encryptBackupEnvelope({ secret: 'alpha-omega' }, 'vault-passphrase-1');
    assert.throws(
      () => decryptBackupEnvelope(envelope, 'vault-passphrase-2'),
      /Wrong passphrase or tampered encrypted backup vault/,
    );
  });

  it('fails decryption on tampered ciphertext, authTag, IV, checksum, or envelope headers', () => {
    const passphrase = 'tamper-proof-passphrase';
    const envelope = encryptBackupEnvelope({ records: ['a', 'b', 'c'] }, passphrase);

    const tamperedCiphertext: EncryptedBackupEnvelope = {
      ...envelope,
      ciphertextB64: flipFirstByteBase64(envelope.ciphertextB64),
    };
    assert.throws(
      () => decryptBackupEnvelope(tamperedCiphertext, passphrase),
      /Wrong passphrase or tampered encrypted backup vault/,
    );

    const tamperedTag: EncryptedBackupEnvelope = {
      ...envelope,
      tagB64: flipFirstByteBase64(envelope.tagB64),
    };
    assert.throws(
      () => decryptBackupEnvelope(tamperedTag, passphrase),
      /Wrong passphrase or tampered encrypted backup vault/,
    );

    const tamperedIv: EncryptedBackupEnvelope = {
      ...envelope,
      ivB64: flipFirstByteBase64(envelope.ivB64),
    };
    assert.throws(
      () => decryptBackupEnvelope(tamperedIv, passphrase),
      /Wrong passphrase or tampered encrypted backup vault/,
    );

    const tamperedChecksum: EncryptedBackupEnvelope = {
      ...envelope,
      checksumSha256: (envelope.checksumSha256[0] === 'a' ? 'b' : 'a') + envelope.checksumSha256.slice(1),
    };
    assert.throws(
      () => decryptBackupEnvelope(tamperedChecksum, passphrase),
      /SHA-256 checksum mismatch/,
    );

    assert.throws(
      () => decryptBackupEnvelope({ ...envelope, format: 'u1-unknown-v99' as EncryptedBackupEnvelope['format'] }, passphrase),
      /Unsupported encrypted backup vault format/,
    );

    assert.throws(
      () => decryptBackupEnvelope({ ...envelope, tagB64: Buffer.alloc(8).toString('base64') }, passphrase),
      /unexpected salt, IV, or auth tag length/,
    );
  });

  it('serves /api/backup/export-encrypted and /api/backup/import-encrypted end-to-end over Express HTTP', async (t) => {
    store.saveConversation({
      id: 'vault-e2e-chat',
      title: 'Encrypted Vault E2E Marker',
      model: 'demo-model',
      mode: 'chat',
      createdAt: 1000,
      updatedAt: 2000,
      messages: [
        { id: 'msg-1', role: 'user', content: 'Preserve this secret vault conversation', createdAt: 1000 },
      ],
    });
    store.flush(true);

    const app = express();
    app.use('/api/backup', backupRoutes());
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    t.after(async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    });

    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}/api/backup`;
    const passphrase = 'executive-vault-passphrase-2026';

    // 1. Reject short passphrase on export
    const shortExportRes = await fetch(`${baseUrl}/export-encrypted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase: 'short' }),
    });
    assert.equal(shortExportRes.status, 400);
    const shortExportJson = (await shortExportRes.json()) as { error: string };
    assert.match(shortExportJson.error, /Passphrase must be at least 8 characters long/);

    // 2. Export encrypted backup vault
    const exportRes = await fetch(`${baseUrl}/export-encrypted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase }),
    });
    assert.equal(exportRes.status, 200);
    assert.equal(exportRes.headers.get('cache-control'), 'no-store');
    const rawBody = await exportRes.text();
    assert.equal(rawBody.includes('Encrypted Vault E2E Marker'), false);
    assert.equal(rawBody.includes('Preserve this secret vault conversation'), false);

    const envelope = JSON.parse(rawBody) as EncryptedBackupEnvelope;
    assert.equal(envelope.format, 'u1-encrypted-vault-v1');
    assert.equal(envelope.algorithm, 'aes-256-gcm');
    assert.equal(envelope.kdf, 'scrypt');

    // 3. Reject wrong passphrase on import
    const wrongImportRes = await fetch(`${baseUrl}/import-encrypted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase: 'not-the-right-passphrase', envelope }),
    });
    assert.equal(wrongImportRes.status, 400);
    const wrongImportJson = (await wrongImportRes.json()) as { error: string };
    assert.match(wrongImportJson.error, /Wrong passphrase or tampered encrypted backup vault/);

    // 4. Reject tampered ciphertext on import
    const tamperedImportRes = await fetch(`${baseUrl}/import-encrypted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passphrase,
        envelope: { ...envelope, ciphertextB64: flipFirstByteBase64(envelope.ciphertextB64) },
      }),
    });
    assert.equal(tamperedImportRes.status, 400);
    const tamperedImportJson = (await tamperedImportRes.json()) as { error: string };
    assert.match(tamperedImportJson.error, /Wrong passphrase or tampered encrypted backup vault/);

    // 5. Reject tampered authTag on import
    const tamperedTagRes = await fetch(`${baseUrl}/import-encrypted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passphrase,
        envelope: { ...envelope, tagB64: flipFirstByteBase64(envelope.tagB64) },
      }),
    });
    assert.equal(tamperedTagRes.status, 400);

    // 6. Valid import stages the restore cleanly
    const importRes = await fetch(`${baseUrl}/import-encrypted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase, envelope }),
    });
    assert.equal(importRes.status, 200);
    const importJson = (await importRes.json()) as {
      ok: boolean;
      restored: { waiting?: number; madeAt: number; files: string[] };
    };
    assert.equal(importJson.ok, true);
    assert.equal(typeof importJson.restored.madeAt, 'number');
    assert.equal(importJson.restored.waiting, importJson.restored.madeAt);
    assert.ok(importJson.restored.files.includes('state.json'));
    assert.ok(importJson.restored.files.includes('chats.sqlite'));

    // 7. Backup status endpoint shows pending restore and DELETE /waiting clears it
    const statusRes = await fetch(baseUrl);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { waiting?: number };
    assert.equal(statusJson.waiting, importJson.restored.madeAt);

    const clearRes = await fetch(`${baseUrl}/waiting`, { method: 'DELETE' });
    assert.equal(clearRes.status, 200);
    const clearedJson = (await clearRes.json()) as { waiting?: number };
    assert.equal(clearedJson.waiting, undefined);
  });
});
