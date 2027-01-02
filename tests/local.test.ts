import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as httpServer } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { sandboxAvailable } from '../server/sandbox.js';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('Connections, terminal and races', { timeout: 60000 }, async (t) => {
  const root = realpathSync(mkdtempSync(join(process.cwd(), '.tmp-u1-')));
  const project = join(root, 'project');
  mkdirSync(project);
  const git = (...args: string[]) =>
    execFileSync('/usr/bin/git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: project, encoding: 'utf8' });
  writeFileSync(join(project, 'sum.txt'), '1 - 1\n');
  writeFileSync(join(project, 'package.json'), '{"scripts":{"test":"grep -q + sum.txt"}}\n');
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'Start');

  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = (probe.address() as { port: number }).port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  const base = `http://127.0.0.1:${port}/api/`;

  // The engine edits the file well as "good", and badly as "bad".
  const received: any[] = [];
  let seenModels: string[] = [];
  const setupProbes: any[] = [];
  const deleted: string[] = [];
  const engine = httpServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    if (req.url === '/moved') return void res.writeHead(302, { Location: 'http://example.com/' }).end();
    if (req.url === '/api/delete' && req.method === 'DELETE') { deleted.push(JSON.parse(raw).model); return void res.end('{}'); }
    if (req.url === '/api/tags') return void res.end(JSON.stringify({ models: [
      { name: 'good', capabilities: ['completion'] },
      { name: 'bad', capabilities: ['completion'] },
      { name: 'search', capabilities: ['embedding'] },
      { name: 'remote', remote_host: 'https://example.com', capabilities: ['completion'] },
    ].filter(m=>!deleted.includes(m.name)) }));
    if (req.url === '/api/generate') {
      const body = JSON.parse(raw);
      setupProbes.push(body);
      return void res.end(JSON.stringify({ done: true, response: body.model === 'good' ? 'OK' : '' }));
    }
    if (req.url !== '/api/chat') return void res.end('{}');
    const body = JSON.parse(raw);
    received.push(body);
    const first = !seenModels.includes(body.model);
    seenModels.push(body.model);
    const call = (name: string, args: object) => ({ function: { name, arguments: args } });
    const newText = body.model === 'good' ? '1 + 1' : '1 * 1';
    res.end(
      JSON.stringify({
        message: {
          content: first ? 'Fixing it.' : ' Done.',
          tool_calls: first
            ? [call('edit_file', { path: 'sum.txt', oldText: '1 - 1', newText }), call('run_command', { command: 'touch ran' })]
            : undefined,
        },
        done: true,
        eval_count: 10,
        eval_duration: 1e9,
      }) + '\n',
    );
  }).listen(0, '127.0.0.1');
  await once(engine, 'listening');
  const engineUrl = `http://127.0.0.1:${(engine.address() as { port: number }).port}`;
  writeFileSync(join(root, 'state.json'), JSON.stringify({ settings: { ollamaUrl: engineUrl, defaultModel: 'good' } }));
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    env: { ...process.env, PORT: String(port), AETHER_DATA_DIR: root },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  t.after(async () => {
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, 'exit');
    engine.closeAllConnections();
    engine.close();
    rmSync(root, { recursive: true, force: true });
  });
  for (let i = 0; i < 150; i++) {
    if (await fetch(base + 'turns').then((r) => r.ok, () => false)) break;
    await wait(100);
  }
  const send = (method: string, path: string, body: object = {}, headers = {}) =>
    fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const get = async (path: string) => (await fetch(base + path)).json();
  const at = encodeURIComponent(project);
  const until = async <T,>(read: () => Promise<T>, done: (value: T) => boolean) => {
    for (let i = 0; i < 200; i++) {
      const value = await read();
      if (done(value)) return value;
      await wait(50);
    }
    throw new Error('Timed out');
  };

  await t.test('the switch blocks and records requests, cloud models and downloads', async () => {
    await send('PATCH', 'settings', { blockOutside: true });
    assert.equal((await fetch(base + 'hf/search?q=qwen')).ok, false);
    const stream = await (await send('POST', 'chat/stream', { content: 'Hello', model: 'big:480b-cloud', mode: 'chat' })).text();
    assert.match(stream, /Outside connections are blocked/);
    assert.equal(received.length, 0);
    const { connections } = await get('connections');
    const blocked = connections.filter((item: any) => item.result === 'blocked').map((item: any) => item.host);
    assert.ok(blocked.includes('huggingface.co'));
    assert.ok(blocked.includes('ollama.com'));
    assert.ok(connections.every((item: any) => item.result === 'blocked'));
    // The query can contain private text, so it is not stored.
    assert.doesNotMatch(readFileSync(join(root, 'connections.jsonl'), 'utf8'), /q=qwen/);
  });

  await t.test('a command never goes online while connections are blocked', async () => {
    const response = await send('POST', 'terminal', { root: project, command: 'echo hi' });
    // The next tests need the connection, also when this one fails.
    await send('PATCH', 'settings', { blockOutside: false });
    // Only a Mac has the sandbox that keeps a command offline, and it cannot start a second one inside it.
    assert.equal(response.status, sandboxAvailable() ? 201 : 400);
  });

  await t.test('the terminal streams output, reports the exit code and can be stopped', async () => {
    const events = new AbortController();
    const reader = (await fetch(`${base}terminal/events?root=${at}`, { signal: events.signal })).body!.getReader();
    let text = '';
    void (async () => {
      for (let part = await reader.read(); !part.done; part = await reader.read()) text += Buffer.from(part.value);
    })().catch(() => {});
    await send('POST', 'terminal', { root: project, command: 'printf one; sleep 0.2; printf two; exit 3' });
    await until(async () => text, (value) => /"exitCode":3/.test(value));
    assert.match(text, /"chunk":"one"/);
    assert.match(text, /"chunk":"two"/);
    const run = await (await send('POST', 'terminal', { root: project, command: 'sleep 30' })).json();
    await send('POST', `terminal/${run.id}/stop`);
    await until(async () => text, (value) => (value.match(/"exitCode"/g) ?? []).length >= 2);
    // Turning the switch on ends commands that can go online.
    await send('POST', 'terminal', { root: project, command: 'sleep 30' });
    await send('PATCH', 'settings', { blockOutside: true });
    await until(async () => text, (value) => (value.match(/"stopped":true/g) ?? []).length >= 2);
    await send('PATCH', 'settings', { blockOutside: false });
    events.abort();
  });

  await t.test("a page on Vite's port cannot control U1", async () => {
    const response = await send('POST', 'terminal', { root: project, command: 'touch hacked' }, { Origin: 'http://localhost:5173' });
    assert.equal(response.status, 403);
    assert.equal(existsSync(join(project, 'hacked')), false);
  });

  await t.test('setup checks one installed local chat model with a bounded synthetic prompt', async () => {
    assert.equal((await send('POST', 'setup/probe-model', { model: 'remote' })).status, 409);
    assert.equal((await send('POST', 'setup/probe-model', { model: 'search' })).status, 409);
    assert.equal((await send('POST', 'setup/probe-model', { model: 'online:cloud' })).status, 400);
    assert.equal(setupProbes.length, 0);
    assert.equal((await send('POST', 'setup/probe-model', { model: 'bad' })).status, 502);
    const probe = await send('POST', 'setup/probe-model', { model: 'good' });
    assert.equal(probe.status, 200);
    assert.equal((await probe.json()).ok, true);
    assert.equal(setupProbes.at(-1).options.num_predict, 16);
    assert.equal(setupProbes.at(-1).prompt, 'Reply with OK.');
    assert.equal((await get('state')).settings.defaultModel, 'good');
  });

  await t.test('U1 safely deletes only explicitly confirmed local models and never remote or missing models', async () => {
    const inventory = await get('models');
    assert.ok(inventory.models.some((model: { name: string }) => model.name === 'search'));
    assert.equal((await send('POST', 'models/delete', { model: 'search' })).status, 400);
    assert.equal((await send('POST', 'models/delete', { model: 'remote', confirm: 'remote' })).status, 409);
    assert.equal((await send('POST', 'models/delete', { model: 'missing', confirm: 'missing' })).status, 404);
    assert.equal(deleted.length,0);
    assert.equal((await send('POST', 'models/delete', { model: 'search', confirm: 'search' })).status, 200);
    assert.deepEqual(deleted,['search']);
    assert.ok(!(await get('models')).models.some((model: { name: string }) => model.name === 'search'));
    assert.equal((await send('DELETE', 'models/search')).status, 405);
    assert.equal((await send('POST', 'models/rename', { source: 'good', destination: 'different' })).status, 405);
  });

  await t.test('a race works in copies, runs the tests, and copies only the result you keep', async () => {
    seenModels = [];
    received.length = 0;
    const started = await send('POST', 'races', { root: project, task: 'Fix the sum', models: ['good', 'bad'], testCommand: 'npm test' });
    if (!sandboxAvailable()) {
      assert.equal(started.status, 400);
      assert.match(await started.text(), /sandbox/);
      assert.equal(git('status', '--porcelain'), '');
      return;
    }
    assert.equal(started.status, 201);
    assert.equal((await get('races?root=' + at)).testCommand, 'npm test');
    const race = await until(
      async () => (await get('races?root=' + at)).races[0],
      (value) => value.entries.every((entry: any) => ['done', 'failed'].includes(entry.state)),
    );
    assert.deepEqual(race.entries.map((entry: any) => [entry.state, entry.test?.exitCode, entry.files.length]), [
      ['done', 0, 1],
      ['done', 1, 1],
    ]);
    assert.deepEqual(race.entries.map((entry: any) => entry.baselineTest?.exitCode), [1, 1]);
    assert.ok(received.every((body) => body.tools.every((tool: any) => !/command|mcp|web|url/.test(tool.function.name))));
    assert.equal(readFileSync(join(project, 'sum.txt'), 'utf8'), '1 - 1\n');
    assert.equal(git('status', '--porcelain'), '');
    assert.equal(git('worktree', 'list').trim().split('\n').length, 1);
    assert.deepEqual(await get('conversations').then((list: any[]) => list.filter((item) => item.id.startsWith('race'))), []);

    writeFileSync(join(project, 'sum.txt'), 'my own edit\n');
    assert.equal((await send('POST', `races/${race.id}/keep`, { index: 0 })).status, 409);
    assert.equal(readFileSync(join(project, 'sum.txt'), 'utf8'), 'my own edit\n');
    writeFileSync(join(project, 'sum.txt'), '1 - 1\n');
    assert.equal((await send('POST', `races/${race.id}/keep`, { index: 0 })).status, 200);
    assert.equal(readFileSync(join(project, 'sum.txt'), 'utf8'), '1 + 1\n');
    const stats = Object.fromEntries((await get('state')).modelStats.map((item: any) => [item.model, item]));
    assert.equal(stats.good.racesWon, 1);

    const exported = await get(`races/${race.id}/passport`);
    assert.equal(exported.manifestFormat, 'u1-evidence-passport');
    assert.equal(exported.evidence.isolation, 'macos-seatbelt');
    assert.match(exported.sha256, /^[a-f0-9]{64}$/);
    const exportedText = JSON.stringify(exported);
    assert.ok(!exportedText.includes('Fix the sum'));
    assert.ok(!exportedText.includes('npm test'));
    assert.equal((await fetch(base + 'races/does-not-exist/passport')).status, 404);
    assert.equal(stats.good.testsPassed, 1);
    assert.equal(stats.bad.racesLost, 1);
    assert.equal(stats.bad.testsFailed, 1);
  });
});
