import assert from 'node:assert/strict';
import test from 'node:test';
import type { Conversation, Project } from '../shared/types.js';
import { age, groupChats } from '../src/lib/chatGroups.js';

const chat = (id: string, more: Partial<Conversation> = {}): Conversation => ({
  id,
  title: id,
  pinned: false,
  model: 'm',
  mode: 'chat',
  workspacePath: null,
  messages: [{ id: `${id}-1`, role: 'user', content: 'Hello', createdAt: 1 }],
  createdAt: 1,
  updatedAt: 1,
  ...more,
});

test('each chat is in one part of the sidebar', () => {
  const projects = [{ id: 'p', name: 'Launch', instructions: '' }] as Project[];
  const chats = [
    chat('plain'),
    chat('pinned', { pinned: true, projectId: 'p' }),
    chat('inside', { projectId: 'p' }),
    chat('code', { mode: 'agent', workspacePath: '/work/site' }),
    chat('lost', { projectId: 'deleted' }),
  ];
  const groups = groupChats(chats, {}, projects, () => false);
  assert.deepEqual(groups.pinned.map((row) => row.chat.id), ['pinned']);
  assert.deepEqual(groups.folders.map((folder) => [folder.name, folder.rows.map((row) => row.chat.id)]), [['Launch', ['inside']], ['site', ['code']]]);
  assert.deepEqual(groups.recent.map((row) => row.chat.id).sort(), ['lost', 'plain']);
  const all = [...groups.needs, ...groups.pinned, ...groups.recent, ...groups.folders.flatMap((folder) => folder.rows)];
  assert.equal(all.length, chats.length);
});

test('ages are short', () => {
  const ago = (ms: number) => age(Date.now() - ms);
  assert.deepEqual([ago(5_000), ago(5 * 60_000), ago(2 * 3600_000), ago(3 * 86_400_000), ago(28 * 86_400_000)], ['now', '5m', '2h', '3d', '4w']);
});
