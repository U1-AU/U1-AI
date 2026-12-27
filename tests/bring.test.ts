import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';

const data = realpathSync(mkdtempSync(join(tmpdir(), 'u1-bring-')));
process.env.AETHER_DATA_DIR = join(data, 'state');
// The Git settings of this computer may send GitHub addresses elsewhere.
for (const name of Object.keys(process.env)) if (/^GIT_/.test(name)) delete process.env[name];
Object.assign(process.env, { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
process.on('exit', () => rmSync(data, { recursive: true, force: true }));
const { gitHubRepo, publish, publishable } = await import('../server/publish.js');
const { listConnections } = await import('../server/connections.js');
const { store } = await import('../server/store.js');
const { openExport, readExport } = await import('../src/lib/importChats.js');

const node = (id: string, parent: string | null, role: string, text: string, extra = {}) => ({
  [id]: { id, parent, message: { author: { role }, create_time: 10, recipient: 'all', content: { content_type: 'text', parts: [text] }, ...extra } },
});
const CHATGPT = JSON.stringify([
  {
    conversation_id: 'c1',
    title: 'Trip',
    create_time: 1,
    update_time: 2,
    current_node: 'e',
    mapping: {
      root: { id: 'root', parent: null, message: null },
      ...node('s', 'root', 'system', 'hidden rules'),
      ...node('a', 's', 'user', 'Plan a trip'),
      ...node('old', 'a', 'assistant', 'The first version'),
      ...node('tool', 'a', 'assistant', 'search()', { recipient: 'web' }),
      ...node('e', 'tool', 'assistant', 'Go to Rome\ue200cite\ue202turn0\ue201.'),
    },
  },
  { conversation_id: 'c2', title: 'Empty', mapping: {}, current_node: 'x' },
]);
const CLAUDE = JSON.stringify([
  {
    uuid: 'd1',
    name: '',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
    chat_messages: [
      { sender: 'human', text: 'Hi', content: [{ type: 'text', text: 'Hi' }], created_at: '2026-01-01T00:00:00Z', attachments: [{ file_name: 'a.pdf' }] },
      { sender: 'assistant', text: 'old field', content: [{ type: 'thinking', thinking: 'hm' }, { type: 'text', text: 'Hello' }], created_at: '2026-01-01T00:00:01Z' },
    ],
  },
]);

/** A small ZIP file, made by hand */
function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  const [parts, list]: Buffer[][] = [[], []];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const packed = deflateRawSync(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(Buffer.byteLength(text), 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), packed);
    list.push(entry, Buffer.from(name));
    at += 30 + name.length + packed.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, directory, end]));
}

test('chats of ChatGPT are read as they were last seen', () => {
  const { from, chats } = readExport([CHATGPT]);
  assert.equal(from, 'ChatGPT');
  assert.deepEqual(chats.map((chat) => [chat.id, chat.title, chat.updatedAt]), [['c1', 'Trip', 2000]]);
  assert.deepEqual(chats[0].messages.map(({ role, content }) => [role, content]), [['user', 'Plan a trip'], ['assistant', 'Go to Rome.']]);
});

test('chats of Claude are read from the ZIP file, and other files in it are left alone', async () => {
  const file = new File([zip({ 'users.json': 'not json', 'conversations.json': CLAUDE })], 'export.zip');
  const { from, chats } = await openExport(file);
  assert.equal(from, 'Claude');
  assert.equal(chats[0].title, 'Untitled chat');
  assert.deepEqual(chats[0].messages.map((message) => message.content), ['Hi\n\n[Not in the export: a.pdf]', 'Hello']);
  await assert.rejects(openExport(new File([zip({ 'users.json': '[]' })], 'x.zip')), /no conversations\.json/);
  await assert.rejects(openExport(new File(['PK nonsense'], 'x.zip')), /damaged/);
  await assert.rejects(openExport(new File(['{oops'], 'conversations.json')), /cannot be read/);
  await assert.rejects(openExport(new File(['[{"a":1}]'], 'conversations.json')), /no chats/);
});

test('only addresses on github.com count as GitHub', () => {
  for (const address of ['https://github.com/a/b.git', 'https://me:key@github.com/a/b', 'git@github.com:a/b.git', 'ssh://git@github.com/a/b']) assert.equal(gitHubRepo(address), 'a/b');
  for (const address of ['https://github.com.evil.example/a/b', 'ext::sh -c x github.com/a/b', '/tmp/github.com/a/b', 'https://gitlab.com/a/b']) assert.equal(gitHubRepo(address), undefined);
});

test('commits go to their own branch on GitHub, never to the main one', async () => {
  const [root, remote] = [join(data, 'project'), join(data, 'hub/a/b.git')];
  mkdirSync(root);
  mkdirSync(remote, { recursive: true });
  const git = (...args: string[]) => execFileSync('/usr/bin/git', args, { cwd: root, encoding: 'utf8' }).trim();
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', '-b', 'main', remote]);
  // Stands in for the connection to GitHub: runs what Git asks for on the folder above.
  const ssh = join(data, 'ssh.sh');
  writeFileSync(ssh, `#!/bin/sh\nfor last; do :; done\ncd '${join(data, 'hub')}' && eval "$last"\n`);
  chmodSync(ssh, 0o700);
  git('init', '-q', '-b', 'main');
  for (const [key, value] of [['user.name', 'T'], ['user.email', 't@example.com'], ['core.sshCommand', `'${ssh}'`]]) git('config', key, value);
  const commit = (name: string, message: string) => {
    writeFileSync(join(root, name), message);
    git('add', '-f', name);
    git('commit', '-qm', message);
  };
  commit('a.txt', 'Start');
  assert.equal(publishable(root), undefined);
  git('remote', 'add', 'origin', 'git@github.com:a/b.git');
  git('push', '-q', 'origin', 'main');
  assert.deepEqual(publishable(root), { repo: 'a/b', base: 'main', branch: undefined, titles: [], waiting: 0, secrets: [] });

  commit('b.txt', 'Add b');
  commit('.env', 'Add settings');
  assert.deepEqual(publishable(root), { repo: 'a/b', base: 'main', branch: undefined, titles: ['Add settings', 'Add b'], waiting: 2, secrets: ['.env'] });
  const send = (branch: string) => publish(root, { branch, title: 'Add b & more', text: '- one' });
  await assert.rejects(send('main'), /never sends work straight to main/);
  await assert.rejects(send('--force'), /cannot be used/);
  store.updateSettings({ blockOutside: true });
  await assert.rejects(send('u1/add-b'), /blocked/);
  store.updateSettings({ blockOutside: false });

  const project = '11111111-1111-4111-8111-111111111111';
  store.updateSettings({ projects: [{ id: project, name: 'P', instructions: '', isolated: false, localOnly: true }] } as never);
  store.saveConversation({ id: 'x', projectId: project, title: '', pinned: false, model: 'm', mode: 'agent', workspacePath: root, messages: [], createdAt: 1, updatedAt: 1 });
  await assert.rejects(send('u1/add-b'), /never leaves this computer/);
  store.deleteConversation('x');

  const before = git('rev-parse', 'HEAD');
  const { url } = await send('u1/add-b');
  assert.equal(url, 'https://github.com/a/b/compare/main...u1/add-b?expand=1&title=Add+b+%26+more&body=-+one');
  const hub = (name: string) => execFileSync('/usr/bin/git', ['rev-parse', name], { cwd: remote, encoding: 'utf8' }).trim();
  assert.equal(hub('u1/add-b'), before);
  assert.notEqual(hub('main'), before);
  assert.equal(listConnections()[0].purpose, 'Sent commits to a/b');
  assert.equal(publishable(root)!.branch, 'u1/add-b');
  assert.equal(publishable(root)!.waiting, 0);

  // Someone else added to the branch, so sending again must not overwrite it.
  git('commit', '-q', '--amend', '-m', 'Changed');
  await assert.rejects(send('u1/add-b'), /newer work/);
  assert.equal(hub('u1/add-b'), before);
});
