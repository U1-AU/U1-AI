import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { createServer as tcpServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.AETHER_DATA_DIR = mkdtempSync(join(tmpdir(), 'u1-connector-data-'));
const { findConnectors, readTarget, splitCommand } = await import('../server/connectors.js');

test('a command is split like in a terminal, without running a shell', () => {
  assert.deepEqual(splitCommand(`npx -y "@scope/a b" 'x $HOME' c\\ d ""`), ['npx', '-y', '@scope/a b', 'x $HOME', 'c d', '']);
  assert.throws(() => splitCommand('npx "open'), /never closed/);
  assert.deepEqual(readTarget(' uvx mcp-server-time; rm -rf x '), { command: 'uvx', args: ['mcp-server-time;', 'rm', '-rf', 'x'] });
  assert.deepEqual(readTarget('http://localhost:3000/mcp'), { url: 'http://localhost:3000/mcp' });
  assert.throws(() => readTarget('http://example.com/mcp'), /https/);
  assert.throws(() => readTarget('https://192.168.1.4/mcp'), /local network/);
  assert.throws(() => readTarget('file:///etc/passwd'), /https/);
});

test('connectors of other apps are found, with their keys kept apart', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'u1-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, '.codex'));
  mkdirSync(join(home, '.cursor'));
  writeFileSync(
    join(home, '.claude.json'),
    JSON.stringify({ mcpServers: { files: { command: 'npx', args: ['-y', 'files', '/a b'], env: { KEY: '${U1_TEST_KEY:-other}' } } } }),
  );
  writeFileSync(
    join(home, '.codex/config.toml'),
    '[mcp_servers.docs]\nurl = "https://example.com/mcp"\n[mcp_servers.docs.http_headers]\nX-Key = "secret"\n[mcp_servers.files]\ncommand = "npx"\nargs = ["-y", "files", "/a b"]\n',
  );
  writeFileSync(join(home, '.cursor/mcp.json'), '{ not json');
  const found = findConnectors(home);
  assert.deepEqual(
    found.map(({ app, name, target, keys }) => ({ app, name, target, keys })),
    [
      { app: 'Claude Code', name: 'files', target: `npx -y files '/a b'`, keys: { KEY: 'other' } },
      { app: 'Codex', name: 'docs', target: 'https://example.com/mcp', keys: { 'X-Key': 'secret' } },
    ],
  );
});

/** A connector that adds numbers, says which key it got, and fails when asked to. */
const TOOLS = [
  { name: 'add', description: 'Adds two numbers', inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } } } },
  { name: 'key', description: 'Says its key', inputSchema: { type: 'object', properties: {} } },
  { name: 'fail', description: 'Always fails', inputSchema: { type: 'object', properties: {} } },
];
const PROGRAM = `
import { createInterface } from 'node:readline';
import { writeFileSync } from 'node:fs';
writeFileSync(process.argv[2], String(process.pid));
const tools = ${JSON.stringify(TOOLS)};
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) continue;
  const text = (text, isError) => ({ content: [{ type: 'text', text }], isError });
  const result =
    method === 'initialize' ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'numbers', version: '1' } }
    : method === 'tools/list' ? { tools }
    : params.name === 'add' ? text('Sum: ' + (params.arguments.a + params.arguments.b))
    : params.name === 'key' ? text('Key: ' + process.env.NUMBERS_KEY + ', other: ' + process.env.U1_PRIVATE)
    : text('No such luck', true);
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
}`;

const body = async (req: IncomingMessage) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw;
};

test('Connectors work in chats, ask first, and keep their keys', { timeout: 60000 }, async (t) => {
  const root = mkdtempSync(join(process.cwd(), '.tmp-u1-'));
  const program = join(root, 'numbers.mjs');
  const pidFile = join(root, 'pid');
  writeFileSync(program, PROGRAM);
  const probe = tcpServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));

  const replies: Array<{ content?: string; tool?: [string, object] }> = [];
  const received: any[] = [];
  const engine = createServer(async (req, res) => {
    const raw = await body(req);
    if (req.url !== '/api/chat') return void res.end('{}');
    received.push(JSON.parse(raw));
    const reply = replies.shift() ?? { content: 'Fine.' };
    const tool_calls = reply.tool && [{ function: { name: reply.tool[0], arguments: reply.tool[1] } }];
    res.end(JSON.stringify({ message: { content: reply.content ?? '', tool_calls }, done: true }) + '\n');
  }).listen(0, '127.0.0.1');
  await once(engine, 'listening');

  // The same kind of connector, at a web address that wants a key.
  const online = createServer(async (req, res) => {
    const raw = await body(req);
    if (req.headers.authorization !== 'Bearer right') return void res.writeHead(401).end();
    if (req.method !== 'POST') return void res.writeHead(405).end();
    const { id, method, params } = JSON.parse(raw);
    if (id === undefined) return void res.writeHead(202).end();
    const answer =
      method === 'initialize'
        ? { result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'web', version: '1' } } }
        : method === 'tools/list'
          ? { result: { tools: [TOOLS[0]] } }
          : { error: { code: -32601, message: 'Unknown' } };
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, ...answer }));
  }).listen(0, '127.0.0.1');
  await once(online, 'listening');
  const address = (server: typeof engine) => `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  writeFileSync(join(root, 'state.json'), JSON.stringify({ settings: { ollamaUrl: address(engine), defaultModel: 'example' }, conversations: [] }));
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    env: { ...process.env, PORT: String(port), AETHER_DATA_DIR: root, HOME: root, U1_PRIVATE: 'leaked' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const running = (pid: number) => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit');
    }
    engine.close();
    online.close();
    rmSync(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}/api/`;
  const request = async (path: string, value: unknown, method = 'POST') => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    const text = await res.text();
    return { status: res.status, text, json: () => JSON.parse(text) };
  };
  for (let i = 0; i < 150; i += 1) {
    if (await fetch(base + 'conversations').then((r) => r.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  const target = `"${process.execPath}" "${program}" "${pidFile}"`;
  let id = '';
  await t.test('a program needs a clear yes, and its key never comes back', async () => {
    assert.equal((await request('extensions/mcp', { name: 'Numbers', target })).status, 400);
    const added = await request('extensions/mcp', { name: 'Numbers', target, keys: { NUMBERS_KEY: 'hidden-value' }, trusted: true });
    assert.equal(added.status, 201);
    id = added.json().server.id;
    const tested = await request(`extensions/mcp/${id}/test`, {});
    assert.equal(tested.json().server.status, 'online', tested.text);
    assert.deepEqual(tested.json().server.tools.map((tool: { name: string }) => tool.name), ['add', 'key', 'fail']);
    const state = await (await fetch(base + 'state')).text();
    assert.match(state, /NUMBERS_KEY/);
    assert.doesNotMatch(added.text + tested.text + state, /hidden-value/);
    assert.equal(statSync(join(root, 'connector-keys.json')).mode & 0o777, 0o600);
  });

  const chat = (await request('conversations', { model: 'example' })).json();
  const send = (content: string) => request('chat/stream', { conversationId: chat.id, content, model: 'example' });
  const last = async () => (await (await fetch(base + 'conversations')).json()).find((item: { id: string }) => item.id === chat.id).messages.at(-1);
  const waiting = async () => (await last()).toolCalls?.filter((call: { status: string }) => call.status === 'pending_approval') ?? [];

  await t.test('a chat without a folder asks before it uses a tool, then goes on', async () => {
    replies.push({ tool: ['numbers__add', { a: 2, b: 3 }] }, { content: 'It is five.' });
    await send('Add 2 and 3');
    assert.deepEqual(received.at(-1).tools.map((tool: any) => tool.function.name), ['numbers__add', 'numbers__key', 'numbers__fail']);
    const [call] = await waiting();
    assert.equal(call.summary, 'Numbers: add');
    assert.deepEqual(call.args.arguments, { a: 2, b: 3 });
    await request('approvals/batch', { decisions: [{ id: call.id, approved: true, always: true }] });
    assert.match(JSON.stringify(received.at(-1).messages), /Sum: 5/);
    assert.equal((await last()).content, 'It is five.');
  });

  await t.test('a tool that is always allowed runs at once, and gets only its own key', async () => {
    replies.push({ tool: ['numbers__add', { a: 4, b: 4 }] }, { tool: ['numbers__key', {}] });
    await send('Again');
    assert.match(JSON.stringify(received.at(-1).messages), /Sum: 8/);
    const [call] = await waiting();
    assert.equal(call.summary, 'Numbers: key');
    await request('approvals/batch', { decisions: [{ id: call.id, approved: true }] });
    assert.match(JSON.stringify(received.at(-1).messages), /Key: hidden-value, other: undefined/);
  });

  await t.test('an error of a tool reaches the model', async () => {
    replies.push({ tool: ['numbers__fail', {}] });
    await send('Fail');
    const [call] = await waiting();
    await request('approvals/batch', { decisions: [{ id: call.id, approved: true }] });
    assert.match(JSON.stringify(received.at(-1).messages), /No such luck/);
  });

  await t.test('a connector on the web works with its key, and says when the key is wrong', async () => {
    const wrong = (await request('extensions/mcp', { name: 'Web', target: address(online) })).json().server;
    assert.match((await request(`extensions/mcp/${wrong.id}/test`, {})).json().server.lastError, /sign in or add a key/);
    await request(`extensions/mcp/${wrong.id}`, {}, 'DELETE');
    const right = (await request('extensions/mcp', { name: 'Web', target: address(online), keys: { Authorization: 'Bearer right' } })).json().server;
    const tested = (await request(`extensions/mcp/${right.id}/test`, {})).json().server;
    assert.equal(tested.status, 'online', tested.lastError);
    await request(`extensions/mcp/${right.id}`, {}, 'DELETE');
    assert.doesNotMatch(readFileSync(join(root, 'connector-keys.json'), 'utf8'), /right/);
  });

  await t.test('blocking outside connections ends the program, and a removed one stays away', async () => {
    const pid = Number(readFileSync(pidFile, 'utf8'));
    assert.ok(running(pid));
    await request('settings', { blockOutside: true }, 'PATCH');
    for (let i = 0; i < 60 && running(pid); i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(running(pid), false);
    await send('Hello');
    assert.equal(received.at(-1).tools, undefined);
    await request('settings', { blockOutside: false }, 'PATCH');
    await request(`extensions/mcp/${id}/test`, {});
    const again = Number(readFileSync(pidFile, 'utf8'));
    assert.ok(running(again));
    child.kill();
    await once(child, 'exit');
    for (let i = 0; i < 60 && running(again); i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(running(again), false, 'the program ends with U1');
    assert.ok(existsSync(join(root, 'connector-keys.json')));
  });
});
