import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import { turns } from '../server/answers.js';
import { isLocalOnly, sharedChats } from '../server/limits.js';
import { conversationsRoutes } from '../server/routes/conversations.js';
import { systemRoutes } from '../server/routes/system.js';
import { store } from '../server/store.js';
import type { Conversation, Project, ToolCallRecord } from '../shared/types.js';

function project(name: string, attrs: Partial<Project> = {}): Project {
  return { id: randomUUID(), name, instructions: '', ...attrs };
}
function chat(projectId?: string): Conversation {
  const now = Date.now();
  return store.saveConversation({ id: randomUUID(), projectId, model: 'synthetic', mode: 'chat', workspacePath: null, title: 'Fixture', pinned: false, createdAt: now, updatedAt: now, messages: [{ id: randomUUID(), content: 'Only a synthetic test record', role: 'user', createdAt: now }] });
}
async function api(t: test.TestContext) {
  const app = express();
  app.use(express.json());
  app.use(systemRoutes, conversationsRoutes);
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  t.after(async () => { await turns.stopAll(); for (const row of store.getPendingApprovals()) store.removePendingApproval(row.id); for (const c of store.listConversations()) store.deleteConversation(c.id); store.updateSettings({ projects: [] }); await new Promise<void>((resolve) => server.close(() => resolve())); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/`;
  return (route: string, value: unknown, method = 'PATCH') => fetch(base + route, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
}

test('a private project with saved chats cannot be removed or have its privacy downgraded', async (t) => {
  const request = await api(t);
  const local = project('Local', { localOnly: true });
  const isolated = project('Isolated', { isolated: true });
  const ordinary = project('Ordinary');
  store.updateSettings({ projects: [local, isolated, ordinary] });
  chat(local.id); chat(isolated.id); chat(ordinary.id);
  for (const next of [ [isolated, ordinary], [{ ...local, localOnly: false }, isolated, ordinary], [local, { ...isolated, isolated: false }, ordinary], [local, isolated] ]) {
    assert.equal((await request('settings', { projects: next })).status, 409);
    assert.deepEqual(store.getSettings().projects, [local, isolated, ordinary]);
  }
  const renamed = { ...isolated, name: 'Renamed safely' };
  assert.equal((await request('settings', { projects: [local, renamed, ordinary] })).status, 200);
  assert.equal((await request('settings', { projects: [local, local, renamed, ordinary] })).status, 400);
  assert.equal(store.getSettings().projects?.length, 3);
});

test('moving a private chat is not a silent declassification, and moving a public chat into privacy clears automation grants', async (t) => {
  const request = await api(t);
  const local = project('Local', { localOnly: true });
  const isolated = project('Isolated', { isolated: true });
  const ordinary = project('Ordinary');
  store.updateSettings({ projects: [local, isolated, ordinary] });
  const privateChat = chat(local.id);
  const isolatedChat = chat(isolated.id);
  for (const from of [privateChat, isolatedChat]) {
    for (const next of [null, ordinary.id, from.projectId === local.id ? isolated.id : local.id]) {
      assert.equal((await request(`conversations/${from.id}`, { projectId: next })).status, 409);
      assert.equal(store.getConversation(from.id)?.projectId, from.projectId);
    }
  }
  const publicChat = chat(ordinary.id);
  store.saveConversation({ ...publicChat, autoRun: true, autoEdits: true });
  const moved = await request(`conversations/${publicChat.id}`, { projectId: local.id, autoRun: true, autoEdits: true });
  assert.equal(moved.status, 200);
  const state = store.getConversation(publicChat.id)!;
  assert.equal(state.projectId, local.id);
  assert.equal(state.autoRun, false);
  assert.equal(state.autoEdits, false);
});

test('active turns and pending approvals lock project membership and definitions', async (t) => {
  const request = await api(t);
  const ordinary = project('Ordinary');
  const privateProject = project('Private', { isolated: true });
  store.updateSettings({ projects: [ordinary, privateProject] });
  const c = chat(ordinary.id);
  turns.start(c.id, c.model, async (_emit, signal) => { if (!signal.aborted) await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true })); });
  const revised = { ...ordinary, instructions: 'Changed while answering' };
  assert.equal((await request(`conversations/${c.id}`, { projectId: privateProject.id })).status, 409);
  assert.equal((await request('settings', { projects: [revised, privateProject] })).status, 409);
  assert.equal((await request(`conversations/${c.id}`, { title: 'Rename only', projectId: ordinary.id })).status, 200);
  assert.equal((await request('settings', { projects: [ordinary, { ...privateProject, name: 'Unrelated change' }] })).status, 200);
  await turns.stop(c.id);
  const approval: ToolCallRecord = { id: randomUUID(), conversationId: c.id, messageId: c.messages[0].id, name: 'write_file', args: {}, summary: 'Fixture approval', status: 'pending_approval', requiresApproval: true, riskLevel: 'modify', createdAt: Date.now() };
  store.addPendingApproval(approval);
  assert.equal((await request(`conversations/${c.id}`, { projectId: privateProject.id })).status, 409);
  assert.equal((await request('settings', { projects: [revised, privateProject] })).status, 409);
  store.removePendingApproval(approval.id);
  assert.equal((await request(`conversations/${c.id}`, { projectId: privateProject.id })).status, 200);
});

test('legacy orphan project IDs stay local and out of shared context until explicitly recovered under equally strict privacy', async (t) => {
  const request = await api(t);
  const id = randomUUID();
  const orphan = chat(id);
  const publicChat = chat();
  assert.equal(isLocalOnly(orphan), true);
  assert.ok(!sharedChats().some((c) => c.id === orphan.id));
  assert.ok(sharedChats().some((c) => c.id === publicChat.id));
  assert.equal((await request('conversations', { projectId: randomUUID() }, 'POST')).status, 400);
  assert.equal((await request(`conversations/${publicChat.id}`, { projectId: randomUUID() })).status, 400);
  assert.equal((await request(`conversations/${orphan.id}`, { projectId: null })).status, 409);
  const recovered = project('Recovered', { id });
  assert.equal((await request('settings', { projects: [recovered] })).status, 409);
  assert.equal((await request('settings', { projects: [{ ...recovered, localOnly: true }] })).status, 200);
  assert.equal(isLocalOnly(orphan), true);
  assert.ok(!sharedChats().some((c) => c.id === orphan.id));
});

test('legacy duplicate project IDs are ambiguous and stay protected until explicitly recovered local-only', async (t) => {
  const request = await api(t);
  const id = randomUUID();
  const publicDefinition = project('Public', { id });
  const localDefinition = project('Private', { id, localOnly: true });
  store.updateSettings({ projects: [publicDefinition, localDefinition] });
  const c = chat(id);
  assert.equal(isLocalOnly(c), true);
  assert.ok(!sharedChats().some(item => item.id === c.id));
  assert.equal((await request('conversations', { projectId: id }, 'POST')).status, 400);
  assert.equal((await request('settings', { projects: [publicDefinition] })).status, 409);
  assert.equal((await request('settings', { projects: [] })).status, 409);
  assert.equal((await request('settings', { projects: [localDefinition] })).status, 200);
});

test('private instructions and reference files cannot be declassified before a first chat', async (t) => {
  const request = await api(t);
  const p = project('Private source', { localOnly: true, sources: [{ name: 'fixture.txt', text: 'Synthetic data' }] });
  const q = project('Private instructions', { isolated: true, instructions: 'Synthetic instructions' });
  store.updateSettings({ projects: [p, q] });
  assert.equal((await request('settings', { projects: [{ ...p, localOnly: false }, q] })).status, 409);
  assert.equal((await request('settings', { projects: [p, { ...q, isolated: false }] })).status, 409);
  // Removing an unused project does not expose its content.
  assert.equal((await request('settings', { projects: [] })).status, 200);
});
