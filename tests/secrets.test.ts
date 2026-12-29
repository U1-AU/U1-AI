import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SecretFile, type KeyHolder } from '../server/secrets.js';
import { rebuildSearchIndex, runSearch } from '../server/search.js';
import { lightChat } from '../server/routes/system.js';
import { seatbeltProfile } from '../server/sandbox.js';
import type { Conversation } from '../shared/types.js';

const place = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'u1-secrets-')), 'keys.json');

function holder(): KeyHolder & { key?: Buffer; open: boolean } {
  return {
    open: true,
    read() {
      return this.open ? this.key : undefined;
    },
    create() {
      return (this.key = crypto.randomBytes(32));
    },
  };
}

test('keys are locked on disk and open again after a restart', () => {
  const file = place();
  const chain = holder();
  new SecretFile<Record<string, string>>(file, chain).write({ openai: 'sk-secret' });
  assert.ok(!fs.readFileSync(file, 'utf8').includes('sk-secret'));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(new SecretFile(file, chain).read(), { openai: 'sk-secret' });
});

test('a readable file from an older version is locked when it is first used', () => {
  const file = place();
  fs.writeFileSync(file, JSON.stringify({ openai: 'sk-old' }));
  const keys = new SecretFile<Record<string, string>>(file, holder());
  assert.deepEqual(keys.read(), { openai: 'sk-old' });
  assert.ok(keys.isLocked);
  assert.ok(!fs.readFileSync(file, 'utf8').includes('sk-old'));
});

test('a locked Keychain never leads to lost keys', () => {
  const file = place();
  const chain = holder();
  new SecretFile<Record<string, string>>(file, chain).write({ openai: 'sk-secret' });
  chain.open = false;
  const later = new SecretFile<Record<string, string>>(file, chain);
  assert.deepEqual(later.read(), {});
  assert.throws(() => later.write({ anthropic: 'new' }), /Keychain is locked/);
  chain.open = true;
  assert.deepEqual(later.read(), { openai: 'sk-secret' });
});

test('without a Keychain the file stays private and readable', () => {
  const file = place();
  const keys = new SecretFile<Record<string, string>>(file);
  keys.write({ openai: 'sk-plain' });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(new SecretFile(file).read(), { openai: 'sk-plain' });
});

test('an encrypted file moved to a profile with no key is never replaced', () => {
  const file = place();
  const chain = holder();
  new SecretFile<Record<string, string>>(file, chain).write({ openai: 'original' });
  const before = fs.readFileSync(file);
  const moved = new SecretFile<Record<string, string>>(file);
  assert.deepEqual(moved.read(), {});
  assert.throws(() => moved.write({ anthropic: 'new' }), /original encryption key is unavailable/);
  assert.deepEqual(fs.readFileSync(file), before);
  assert.deepEqual(new SecretFile(file, chain).read(), { openai: 'original' });
});

test('a wrong key cannot overwrite an encrypted file and recovery can retry', () => {
  const file = place();
  const original = holder();
  new SecretFile<Record<string, string>>(file, original).write({ openai: 'original' });
  const before = fs.readFileSync(file);
  const other = holder();
  other.create();
  const recovered = new SecretFile<Record<string, string>>(file, other);
  assert.deepEqual(recovered.read(), {});
  assert.throws(() => recovered.write({ anthropic: 'new' }), /could not be unlocked/);
  assert.deepEqual(fs.readFileSync(file), before);
  other.key = original.key;
  assert.deepEqual(recovered.read(), { openai: 'original' });
  recovered.write({ openai: 'original', anthropic: 'new' });
  assert.deepEqual(new SecretFile(file, original).read(), { openai: 'original', anthropic: 'new' });
});

test('a malformed existing credential file is preserved', () => {
  const file = place();
  const original = '{"interrupted":';
  fs.writeFileSync(file, original);
  const keys = new SecretFile<Record<string, string>>(file);
  assert.throws(() => keys.write({ openai: 'new' }), /existing credential file could not be read/);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
});

const chat = (id: string, text: string, updatedAt = 1): Conversation => ({
  id,
  title: `Chat ${id}`,
  pinned: false,
  model: 'm',
  mode: 'chat',
  workspacePath: null,
  messages: [
    { id: `${id}u`, role: 'user', content: text, createdAt: 1 },
    { id: `${id}a`, role: 'assistant', content: 'x'.repeat(500), createdAt: 1, thinking: 'long' },
  ],
  createdAt: 1,
  updatedAt,
});

test('search follows changed and deleted chats', () => {
  const ids = (word: string) => runSearch(word, [], []).hits.map((hit) => hit.id);
  rebuildSearchIndex([chat('a', 'walnut cake'), chat('b', 'train times')], []);
  assert.deepEqual(ids('walnut'), ['a']);
  rebuildSearchIndex([chat('a', 'lemon cake', 2), chat('b', 'train times')], []);
  assert.deepEqual(ids('walnut'), []);
  assert.deepEqual(ids('lemon'), ['a']);
  rebuildSearchIndex([chat('b', 'train times')], []);
  assert.deepEqual(ids('lemon'), []);
  assert.deepEqual(ids('train'), ['b']);
});

test('the chat list carries only the end of each chat', () => {
  const light = lightChat(chat('a', 'hello'));
  assert.equal(light.partial, true);
  assert.equal(light.messages.length, 1);
  assert.equal(light.messages[0].content.length, 200);
  assert.equal(light.messages[0].thinking, undefined);
});

test('commands cannot read saved sign-ins, unless the project itself is inside', () => {
  const profile = (root: string) => seatbeltProfile({ root, tempDir: '/tmp/t', dataDir: '/data', network: false, ownPort: 4321, home: '/Users/u' });
  assert.match(profile('/Users/u/site'), /"\/Users\/u\/\.claude"/);
  assert.match(profile('/Users/u/site'), /\/usr\/bin\/security/);
  assert.ok(!profile('/Users/u/.claude/skills').includes('"/Users/u/.claude")'));
});
