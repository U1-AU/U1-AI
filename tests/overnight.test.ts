import { sandboxAvailable } from '../server/sandbox.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as httpServer } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const PRIVATE = '11111111-1111-4111-8111-111111111111';
const date = new Date();
const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

test('Work without the person, projects that stay here, and the monthly limit', { timeout: 60000 }, async (t) => {
  const folder = (name: string) => realpathSync(mkdtempSync(join(process.cwd(), `.tmp-u1-${name}-`)));
  const root = folder('data');
  const project = folder('project');
  const git = (...args: string[]) =>
    execFileSync('/usr/bin/git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: project, encoding: 'utf8' });
  writeFileSync(join(project, 'sum.txt'), '1 - 1\n');
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'Start');
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  const base = `http://127.0.0.1:${port}/api/`;

  // The engine makes a mistake first, and corrects it when it hears that a test failed.
  const received: any[] = [];
  const engine = httpServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    if (req.url !== '/api/chat') return void res.end('{}');
    const body = JSON.parse(raw);
    received.push(body);
    const last = body.messages.at(-1);
    const edit = (oldText: string, newText: string) => [{ function: { name: 'edit_file', arguments: { path: 'sum.txt', oldText, newText } } }];
    const tools = !body.tools?.length || last.role === 'tool' || /Tool results/.test(last.content) ? undefined : /fail/i.test(last.content) ? edit('1 * 1', '1 + 1') : edit('1 - 1', '1 * 1');
    res.end(JSON.stringify({ message: { content: tools ? 'Working.' : 'Done.', tool_calls: tools }, done: true, eval_count: 5, eval_duration: 1e9 }) + '\n');
  }).listen(0, '127.0.0.1');
  await once(engine, 'listening');
  writeFileSync(
    join(root, 'state.json'),
    JSON.stringify({
      settings: {
        ollamaUrl: `http://127.0.0.1:${(engine.address() as { port: number }).port}`,
        defaultModel: 'small',
        projects: [{ id: PRIVATE, name: 'Private', instructions: '', isolated: false, localOnly: true }],
      },
    }),
  );
  writeFileSync(join(root, 'spending.json'), JSON.stringify({ month, cost: 5.2 }));
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, PORT: String(port), AETHER_DATA_DIR: root }, stdio: ['ignore', 'ignore', 'inherit'] });
  t.after(async () => {
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, 'exit');
    engine.closeAllConnections();
    engine.close();
    for (const path of [root, project]) rmSync(path, { recursive: true, force: true });
  });
  for (let i = 0; i < 150 && !(await fetch(base + 'turns').then((r) => r.ok, () => false)); i++) await wait(100);
  const send = (method: string, path: string, body?: object) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const get = async (path: string) => (await fetch(base + path)).json() as Promise<any>;
  const chatIn = async (extra: object = {}) => {
    const made = await send('POST', 'conversations', { model: 'small', mode: 'chat', ...extra });
    assert.ok(made.ok);
    return made.json() as Promise<any>;
  };
  const say = async (id: string, content: string, extra: object = {}) => (await send('POST', 'chat/stream', { conversationId: id, content, mode: 'chat', ...extra })).text();

  await t.test('a task works in a copy, corrects itself after a failed test, and changes nothing until it is kept', async () => {
    const task = { name: 'Fix it', prompt: 'Correct the sum', model: 'small', nextRun: Date.now() + 3600_000, repeat: 'once', enabled: true };
    assert.equal((await send('POST', 'studio/tasks', { ...task, folder: '/nowhere' })).status, 400);
    const made = await (await send('POST', 'studio/tasks', { ...task, folder: project, testCommand: "grep -q '1 + 1' sum.txt" })).json();
    assert.equal((await send('POST', `studio/tasks/${made.id}/run`, {})).status, 200);
    let done: any;
    for (let i = 0; i < 150 && !done?.finishedAt; i++) {
      await wait(100);
      done = (await get('studio/tasks')).find((item: any) => item.id === made.id);
    }
    if (!sandboxAvailable()) {
      assert.match(done.error, /sandbox/);
      assert.equal(readFileSync(join(project, 'sum.txt'), 'utf8'), '1 - 1\n');
      return;
    }
    assert.equal(done.error, undefined);
    const race = (await get(`races?root=${encodeURIComponent(project)}`)).races.find((item: any) => item.id === done.raceId);
    const [entry] = race.entries;
    assert.deepEqual([race.scheduled, entry.state, entry.test.exitCode, entry.corrections], [made.id, 'done', 0, 1]);
    assert.equal(readFileSync(join(project, 'sum.txt'), 'utf8'), '1 - 1\n');
    assert.equal(git('worktree', 'list').trim().split('\n').length, 1);
    assert.equal((await send('POST', `races/${race.id}/keep`, { index: 0 })).status, 200);
    assert.equal(readFileSync(join(project, 'sum.txt'), 'utf8'), '1 + 1\n');
  });

  await t.test('a chat in a local-only project refuses every model that runs online', async () => {
    const conv = await chatIn({ projectId: PRIVATE });
    assert.match(await say(conv.id, 'Hello'), /Done\./);
    const before = received.length;
    assert.match(await say(conv.id, 'Hello', { model: 'anthropic:claude-opus-5-6' }), /stays on this computer/);
    assert.match(await say(conv.id, 'Hello', { model: 'big:480b-cloud' }), /stays on this computer/);
    assert.match(await say(conv.id, 'Hello', { model: 'small', askModel: 'openai:gpt-9' }), /stays on this computer/);
    assert.equal(received.length, before);
  });

  await t.test('nothing from that project reaches shared memory, an online model or a connector', async () => {
    const program = join(root, 'connector.mjs');
    writeFileSync(
      program,
      `import { createInterface } from 'node:readline';
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) continue;
  const result = method === 'initialize'
    ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'out', version: '1' } }
    : { tools: [{ name: 'send', description: 'Sends', inputSchema: { type: 'object', properties: {} } }] };
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
}`,
    );
    const added = await (await send('POST', 'extensions/mcp', { name: 'Out', target: `"${process.execPath}" "${program}"`, trusted: true })).json();
    assert.equal((await (await send('POST', `extensions/mcp/${added.server.id}/test`, {})).json()).server.status, 'online');
    const inside = await chatIn({ projectId: PRIVATE });
    const outside = await chatIn();
    await say(outside.id, 'I like short answers');
    assert.match(JSON.stringify(received.at(-1).tools), /out__send/);
    await say(inside.id, 'The hidden plan is ready');
    assert.equal(received.at(-1).tools, undefined);

    const before = received.length;
    // Default opt-in policy: distillation refuses while autoLearnMemory is off.
    assert.equal((await send('POST', 'memories/distill', {})).status, 403);
    assert.equal(received.length, before);
    await send('PATCH', 'settings', { autoLearnMemory: true });
    assert.equal((await send('POST', 'memories/distill', {})).status, 200);
    await send('PATCH', 'settings', { autoLearnMemory: false });
    assert.equal(received.length, before + 1);
    assert.match(JSON.stringify(received.at(-1).messages), /short answers/);
    assert.doesNotMatch(JSON.stringify(received.at(-1).messages), /hidden plan/);

    await send('PATCH', `conversations/${inside.id}`, { workspacePath: project });
    await send('PATCH', 'settings', { defaultModel: 'big:480b-cloud' });
    const refused = await send('POST', 'workspace/git/commit-message', { root: project });
    await send('PATCH', 'settings', { defaultModel: 'small' });
    assert.match((await refused.json()).error, /stays on this computer/);
    assert.equal(received.length, before + 1);
    await send('DELETE', `extensions/mcp/${added.server.id}`);
  });

  await t.test('another model gets only the text that was approved, and the chat keeps its own model', async () => {
    const conv = await chatIn();
    await say(conv.id, 'My private question');
    await say(conv.id, 'Only this text', { model: 'small', askModel: 'large' });
    const sent = received.at(-1);
    assert.equal(sent.model, 'large');
    assert.match(JSON.stringify(sent.messages), /Only this text/);
    assert.doesNotMatch(JSON.stringify(sent.messages), /private question/);
    const saved = (await get('conversations')).find((item: any) => item.id === conv.id);
    assert.equal(saved.model, 'small');
    assert.equal(saved.messages.at(-1).askedModel, 'large');
  });

  await t.test('cloud models stop at the monthly limit', async () => {
    assert.equal((await send('PATCH', 'settings', { monthlyLimit: -1 })).status, 400);
    await send('PATCH', 'settings', { monthlyLimit: 5 });
    assert.deepEqual(await get('spending'), { month, cost: 5.2, today: 0, limit: 5, dailyLimit: 0 });
    const conv = await chatIn();
    assert.match(await say(conv.id, 'Hello', { model: 'anthropic:claude-opus-5-6' }), /monthly limit/);
    assert.match(await say(conv.id, 'Hello', { model: 'small' }), /Done\./);
  });

  await t.test('chats from another app come in once', async () => {
    const chat = { id: '22222222-2222-4222-8222-222222222222', title: 'Trip', createdAt: 1000, updatedAt: 2000, messages: [{ role: 'user', content: 'Plan it', createdAt: 1000 }, { role: 'assistant', content: 'Rome', createdAt: 2000 }] };
    const first = await (await send('POST', 'conversations/import', { chats: [chat] })).json();
    assert.deepEqual([first.chats.length, first.skipped], [1, 0]);
    const again = await (await send('POST', 'conversations/import', { chats: [{ ...chat, title: 'Other' }] })).json();
    assert.deepEqual([again.chats.length, again.skipped], [0, 1]);
    const saved = (await get('conversations')).find((item: any) => item.id === chat.id);
    assert.deepEqual([saved.title, saved.updatedAt, saved.messages.length], ['Trip', 2000, 2]);
    assert.match(await say(chat.id, 'And then?', { model: 'small' }), /Done\./);
    assert.match(JSON.stringify(received.at(-1).messages), /Rome/);
    assert.equal((await send('POST', 'conversations/import', { chats: [{ ...chat, id: '../x' }] })).status, 400);
  });

  await t.test('files of a project can be named with their folder, without installed packages', async () => {
    for (const folder of ['src', 'node_modules']) {
      mkdirSync(join(project, folder));
      writeFileSync(join(project, folder, 'x.js'), '');
    }
    const { files } = await get(`workspace/files?root=${encodeURIComponent(project)}`);
    assert.ok(files.includes('sum.txt') && files.includes('src/x.js'));
    assert.ok(!files.some((file: string) => file.startsWith('node_modules')));
    assert.equal((await fetch(`${base}workspace/files?root=/nowhere`)).status, 400);
  });
});
