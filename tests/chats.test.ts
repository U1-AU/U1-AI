import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Opens the store in a new process, as a restart does, and returns what `code` gives. */
function withStore(root: string, code: string) {
  const script = `const { store } = await import('./server/store.ts'); console.log('RESULT' + JSON.stringify((() => { ${code} })() ?? null));`;
  const output = execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
    env: { ...process.env, AETHER_DATA_DIR: root },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return JSON.parse(output.slice(output.indexOf('RESULT') + 6));
}

const chat = (id: string, updatedAt: number, content = 'Hello') => ({
  id,
  title: id,
  model: 'm',
  mode: 'chat',
  workspacePath: null,
  pinned: false,
  createdAt: 1,
  updatedAt,
  messages: [{ id: `${id}-1`, role: 'user', content, createdAt: 1 }],
});

const ALL = 'return store.listConversations();';
const read = (root: string, name: string) => readFileSync(join(root, name), 'utf8');

function folder(t: { after: (fn: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), 'u1-chats-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('Existing chats move to the database and the original file is kept', (t) => {
  const root = folder(t);
  const original = JSON.stringify({
    settings: { defaultModel: 'mine' },
    memories: [{ id: 'x', text: 'Likes tea' }],
    conversations: [chat('a', 10), chat('b', 20)],
  });
  writeFileSync(join(root, 'state.json'), original);

  assert.deepEqual(withStore(root, ALL).map((c: any) => [c.id, c.messages[0].content]), [['b', 'Hello'], ['a', 'Hello']]);
  assert.equal(read(root, 'state-before-database.json'), original);
  const state = JSON.parse(read(root, 'state.json'));
  assert.equal(state.conversations, undefined);
  assert.equal(state.settings.defaultModel, 'mine');
  assert.equal(state.memories[0].text, 'Likes tea');

  // A deleted chat stays deleted, and the other one keeps its changes.
  withStore(root, `store.deleteConversation('a'); const b = store.getConversation('b'); b.title = 'New name'; store.saveConversation(b);`);
  assert.deepEqual(withStore(root, ALL).map((c: any) => c.title), ['New name']);
  assert.equal(readdirSync(root).filter((name) => name.startsWith('state-before')).length, 1);
});

test('Chats written by an older version are added without losing newer ones', (t) => {
  const root = folder(t);
  writeFileSync(join(root, 'state.json'), JSON.stringify({ conversations: [chat('a', 50, 'Newer')] }));
  withStore(root, ALL);
  writeFileSync(join(root, 'state.json'), JSON.stringify({ conversations: [chat('a', 10, 'Older'), chat('c', 60)] }));
  const chats = withStore(root, ALL);
  assert.deepEqual(chats.map((c: any) => [c.id, c.messages[0].content]), [['c', 'Hello'], ['a', 'Newer']]);
  assert.equal(readdirSync(root).filter((name) => name.startsWith('state-before')).length, 2);
});

test('A damaged settings file is kept, and the chats are still there', (t) => {
  const root = folder(t);
  writeFileSync(join(root, 'state.json'), JSON.stringify({ conversations: [chat('a', 10)] }));
  withStore(root, ALL);
  writeFileSync(join(root, 'state.json'), '{"settings": {"defaultMo');
  const result = withStore(root, `store.updateSettings({ temperature: 1 }); return { notice: store.notice, ids: store.listConversations().map((c) => c.id) };`);
  assert.deepEqual(result.ids, ['a']);
  assert.match(result.notice, /damaged/);
  assert.equal(read(root, 'state-damaged.json'), '{"settings": {"defaultMo');
  assert.equal(withStore(root, 'return store.notice;'), null);
});

test('A damaged chat database is kept and does not stop the app', (t) => {
  const root = folder(t);
  writeFileSync(join(root, 'chats.sqlite'), 'not a database '.repeat(100));
  const result = withStore(root, `store.saveConversation(${JSON.stringify(chat('n', 5))}); return store.notice;`);
  assert.match(result, /chat database was damaged/);
  const copy = readdirSync(root).find((name) => name.startsWith('chats.sqlite.damaged'));
  assert.match(read(root, copy!), /^not a database/);
  assert.deepEqual(withStore(root, ALL).map((c: any) => c.id), ['n']);
});

test('An answer cut off by a restart is marked as interrupted', (t) => {
  const root = folder(t);
  const cut = chat('a', 10) as any;
  cut.messages.push({ id: 'r', role: 'assistant', content: 'Half', createdAt: 2, streaming: true, toolCalls: [{ id: 't', status: 'running' }] });
  withStore(root, `store.saveConversation(${JSON.stringify(cut)});`);
  const message = withStore(root, ALL)[0].messages[1];
  assert.equal(message.interrupted, 'restart');
  assert.equal(message.toolCalls[0].status, 'failed');
});
