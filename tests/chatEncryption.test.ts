import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { ChatDatabase } from '../server/chats.js';
import { createChatCipher } from '../server/chatCipher.js';
import type { Conversation } from '../shared/types.js';
import type { KeyHolder } from '../server/secrets.js';

function keychain(): KeyHolder {
  let key: Buffer | undefined;
  return { read: () => key, create: () => key ??= randomBytes(32) };
}

const existing: Conversation = {
  id: 'historic-chat',
  title: 'Fictional migration marker',
  messages: [{ id: 'm', role: 'user', content: 'Preserve this demo message', createdAt: 10 }],
  pinned: true,
  model: 'demo',
  mode: 'chat',
  createdAt: 10,
  updatedAt: 20,
};

test('legacy chat migration preserves data, scrubs SQLite and WAL, and refuses wrong keys', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'u1-chat-protection-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, 'chats.sqlite');
  const settings = join(directory, 'state.json');
  const state = '{"settings":{"theme":"dark","defaultModel":"demo"}}';
  writeFileSync(settings, state);
  const old = new ChatDatabase(file);
  old.save(existing);
  old.close();

  const holder = keychain();
  const unavailable = createChatCipher({ read: () => undefined, create: () => undefined });
  assert.throws(() => new ChatDatabase(file, unavailable), /cannot unlock chats/);
  const intact = new ChatDatabase(file);
  assert.deepEqual(intact.all(), [existing]);
  intact.close();

  const protectedDb = new ChatDatabase(file, createChatCipher(holder));
  assert.deepEqual(protectedDb.all(), [existing]);
  protectedDb.save({ ...existing, updatedAt: 30 });
  const snapshot = protectedDb.portableRows();
  for (const name of readdirSync(directory).filter((name) => name.startsWith('chats.sqlite'))) {
    assert.ok(!readFileSync(join(directory, name)).includes(existing.title), name);
  }
  protectedDb.close();

  assert.throws(() => new ChatDatabase(file), /original Keychain/);
  assert.throws(() => new ChatDatabase(file, createChatCipher(keychain())), /cannot unlock chats/);
  assert.equal(readFileSync(settings, 'utf8'), state);
  const reopened = new ChatDatabase(file, createChatCipher(holder));
  assert.deepEqual(reopened.all(), snapshot);
  reopened.close();

  const portable = new ChatDatabase(join(directory, 'second.sqlite'), createChatCipher(keychain()));
  portable.import(snapshot);
  assert.deepEqual(portable.all(), snapshot);
  portable.close();

  // A ciphertext sealed for another row must never open.
  const raw = new DatabaseSync(file);
  raw.prepare('UPDATE conversations SET id = ?').run('different');
  raw.close();
  assert.throws(() => new ChatDatabase(file, createChatCipher(holder)));
});
