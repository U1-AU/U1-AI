import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as httpServer } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { TurnManager } from '../server/turns.js';
import { seatbeltProfile } from '../server/sandbox.js';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('turns with the same model overlap and a different model waits in order', async () => {
  const manager = new TurnManager(() => 2);
  const release: Record<string, () => void> = {};
  const work = (id: string) => () => new Promise<void>((resolve) => (release[id] = resolve));
  manager.start('a', 'small', work('a'));
  manager.start('b', 'small', work('b'));
  manager.start('c', 'large', work('c'));
  manager.start('d', 'small', work('d'));
  const states = () => Object.fromEntries(manager.list().map((turn) => [turn.conversationId, turn.state]));
  assert.deepEqual(states(), { a: 'running', b: 'running', c: 'queued', d: 'queued' });
  assert.throws(() => manager.start('a', 'small', work('a')), /still answering/);
  await wait(0);
  release.a();
  release.b();
  await wait(5);
  assert.deepEqual(states(), { c: 'running', d: 'queued' });
  // Stopping a queued turn ends it without waiting for the one ahead.
  const stopped = manager.stop('d');
  await wait(0);
  release.d();
  await stopped;
  assert.deepEqual(states(), { c: 'running' });
  release.c();
});

test('sandbox profile closes the network, U1 data and Git hooks', () => {
  const options = { root: '/tmp/a "b"', tempDir: '/tmp/t', dataDir: '/tmp/data', ownPort: 4321, home: '/Users/u' };
  const closed = seatbeltProfile({ ...options, network: false });
  assert.match(closed, /\(deny network\*\)/);
  assert.match(closed, /subpath "\/tmp\/a \\"b\\""/);
  assert.match(closed, /\.git\/hooks/);
  assert.match(closed, /deny file-read\* file-write\* .*\/Users\/u\/\.ssh.*\/tmp\/data/);
  const open = seatbeltProfile({ ...options, network: true });
  assert.doesNotMatch(open, /\(deny network\*\)/);
  assert.match(open, /\\*:4321/);
  // A command must not see the screen or click for itself: only the tools that ask may do that.
  for (const profile of [open, closed]) assert.match(profile, /deny mach-lookup[^\n]*[\s\S]*windowserver/);
});

test('Answers, approvals and history survive real use', { timeout: 60000 }, async (t) => {
  const root = mkdtempSync(join(process.cwd(), '.tmp-u1-'));
  // Beside U1's data and not in it, because commands cannot read U1's data.
  const project = mkdtempSync(join(process.cwd(), '.tmp-u1-project-'));

  // A scripted engine: tests push replies, and `gate` holds a reply halfway.
  type Reply = { content?: string; rest?: string; tools?: Array<[string, object]>; gate?: Promise<void> };
  const replies: Reply[] = [];
  const received: any[] = [];
  const engine = httpServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    if (req.url !== '/api/chat') return void res.end('{}');
    received.push(JSON.parse(raw));
    const reply = replies.shift() ?? { content: 'Fine.' };
    const line = (value: object) => res.write(JSON.stringify(value) + '\n');
    line({ message: { content: reply.content ?? '' } });
    if (reply.gate) await reply.gate;
    line({
      message: {
        content: reply.rest ?? '',
        tool_calls: reply.tools?.map(([name, args]) => ({ function: { name, arguments: args } })),
      },
      done: true,
    });
    res.end();
  }).listen(0, '127.0.0.1');
  await once(engine, 'listening');
  const engineUrl = `http://127.0.0.1:${(engine.address() as { port: number }).port}`;
  writeFileSync(
    join(root, 'state.json'),
    JSON.stringify({
      settings: { ollamaUrl: engineUrl, defaultModel: 'example' },
      conversations: [
        {
          id: 'crashed',
          title: 'Crashed',
          model: 'example',
          mode: 'chat',
          messages: [{ id: 'm', role: 'assistant', content: 'Half an ans', streaming: true }],
        },
      ],
    }),
  );
  let child: ReturnType<typeof spawn> | undefined;
  t.after(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    engine.closeAllConnections();
    engine.close();
    rmSync(root, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  });
  // Parallel suites can take a free port between the probe and the child binding.
  // Only this child writes the key in our fresh data directory after it listens.
  const startServer = async () => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const probe = createServer().listen(0, '127.0.0.1');
      await once(probe, 'listening');
      const port = (probe.address() as { port: number }).port;
      await new Promise<void>((resolve) => probe.close(() => resolve()));
      const url = `http://127.0.0.1:${port}/api/`;
      child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
        env: { ...process.env, PORT: String(port), AETHER_DATA_DIR: root },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      let collision = false;
      child.stderr!.on('data', (chunk: Buffer) => {
        if (chunk.includes('EADDRINUSE')) collision = true;
        process.stderr.write(chunk);
      });
      for (let i = 0; i < 150; i++) {
        if (child.exitCode !== null || child.signalCode !== null) break;
        if (existsSync(join(root, 'door.key'))) {
          const response = await fetch(url + 'turns', { signal: AbortSignal.timeout(3000) });
          assert.equal(response.status, 200, 'Test server rejected its readiness check');
          await response.text();
          return url;
        }
        await wait(100);
      }
      if (!collision || child.exitCode === null) throw new Error(`Test server failed to start on port ${port} (exit ${child.exitCode})`);
    }
    throw new Error('Could not bind a test server after three port collisions');
  };
  const base = await startServer();
  const post = (path: string, body: object, signal?: AbortSignal) =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  const get = async (path: string) => (await fetch(base + path)).json();
  const chat = async (id: string) => (await get('conversations')).find((c: any) => c.id === id);
  const create = async (body: object = {}) => (await post('conversations', { model: 'example', mode: 'chat', ...body })).json();
  const say = async (id: string, content: string, extra: object = {}) =>
    (await post('chat/stream', { conversationId: id, content, ...extra })).text();
  const hold = () => {
    let open = () => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    return { gate, open };
  };
  const idle = async () => {
    for (let i = 0; i < 100 && (await get('turns')).turns.length; i++) await wait(20);
  };

  await t.test('an answer cut off by a restart is marked as incomplete', async () => {
    assert.equal((await chat('crashed')).messages[0].interrupted, 'restart');
  });

  await t.test('closing the window does not stop the answer, and reopening follows it', async () => {
    const conv = await create();
    const { gate, open } = hold();
    replies.push({ content: 'First half, ', rest: 'second half.', gate });
    const window = new AbortController();
    const response = await post('chat/stream', { conversationId: conv.id, content: 'Go' }, window.signal);
    const reader = response.body!.getReader();
    let shown = '';
    while (!shown.includes('First half')) shown += Buffer.from((await reader.read()).value!);
    window.abort();
    await wait(100);
    assert.equal((await get('turns')).turns.length, 1);
    assert.equal((await post('chat/stream', { conversationId: conv.id, content: 'Again' })).status, 409);
    const events = (await fetch(base + `turns/${conv.id}/events`)).body!.getReader();
    let text = '';
    while (!text.includes('First half')) text += Buffer.from((await events.read()).value!);
    open();
    for (let part = await events.read(); !part.done; part = await events.read()) text += Buffer.from(part.value);
    assert.match(text, /"type":"snapshot".*First half/);
    assert.match(text, /"type":"done"/);
    const [, answer] = (await chat(conv.id)).messages;
    assert.equal(answer.content, 'First half, second half.');
    assert.equal(answer.interrupted, undefined);
  });

  await t.test('Stop keeps the partial text and labels it', async () => {
    const conv = await create();
    replies.push({ content: 'Partial', gate: new Promise(() => {}) });
    const stream = say(conv.id, 'Go');
    for (let i = 0; i < 50 && !(await chat(conv.id)).messages[1]?.content; i++) await wait(20);
    await post('chat/stop', { conversationId: conv.id });
    await stream;
    const [, answer] = (await chat(conv.id)).messages;
    assert.equal(answer.content, 'Partial');
    assert.equal(answer.interrupted, 'stopped');
  });

  await t.test('two chats answer at once, and deleting one does not bring it back', async () => {
    const [one, two] = [await create(), await create()];
    const held = hold();
    replies.push({ content: 'A', gate: held.gate }, { content: 'B' });
    const first = say(one.id, 'Go');
    for (let i = 0; i < 50 && replies.length > 1; i++) await wait(20);
    await say(two.id, 'Go');
    assert.equal((await chat(two.id)).messages[1].content, 'B');
    assert.equal((await get('turns')).turns.length, 1);
    await fetch(base + 'conversations/' + one.id, { method: 'DELETE' });
    held.open();
    await first;
    assert.equal(await chat(one.id), undefined);
  });

  await t.test('Retry keeps both answers and lets the user pick one', async () => {
    const conv = await create();
    replies.push({ content: 'Old' }, { content: 'New' });
    await say(conv.id, 'Question');
    await say(conv.id, 'Question', { retry: true });
    const saved = await chat(conv.id);
    assert.deepEqual(saved.messages.map((m: any) => m.content), ['Question', 'New']);
    assert.deepEqual(saved.messages[1].versions.map((v: any) => v.content), ['Old', 'New']);
    assert.equal(received.at(-1).messages.filter((m: any) => m.role === 'assistant').length, 0);
    const picked = await (await post(`messages/${conv.id}/${saved.messages[1].id}/version`, { index: 0 })).json();
    assert.equal(picked.messages[1].content, 'Old');
    assert.equal((await post(`messages/${conv.id}/${saved.messages[1].id}/version`, { index: 5 })).status, 409);
  });

  await t.test('Compact shortens what the model sees and keeps the chat', async () => {
    const conv = await create();
    for (const word of ['alpha', 'beta', 'gamma', 'delta']) await say(conv.id, word);
    replies.push({ content: 'They listed Greek letters.' });
    const result = await (await post(`conversations/${conv.id}/compact`, {})).json();
    assert.equal(result.conversation.messages.length, 8);
    await say(conv.id, 'epsilon');
    const sent = JSON.stringify(received.at(-1).messages);
    assert.match(sent, /They listed Greek letters/);
    assert.doesNotMatch(sent, /alpha/);
    assert.match(sent, /delta/);
    const branch = await (
      await post(`conversations/${conv.id}/branch`, { messageId: result.conversation.messages[1].id })
    ).json();
    assert.equal(branch.compacted, undefined);
  });

  await t.test('An earlier message can be asked in another way, and the chat as it was stays', async () => {
    const conv = await create();
    for (const word of ['one', 'two', 'three']) await say(conv.id, word);
    const before = await chat(conv.id);
    assert.equal((await post(`conversations/${conv.id}/rewind`, { messageId: before.messages[1].id })).status, 400);
    const { conversation, copy } = await (await post(`conversations/${conv.id}/rewind`, { messageId: before.messages[2].id })).json();
    assert.deepEqual(conversation.messages.map((m: any) => m.id), before.messages.slice(0, 2).map((m: any) => m.id));
    assert.deepEqual((await chat(copy.id)).messages.map((m: any) => m.content), before.messages.map((m: any) => m.content));
    await say(conv.id, 'four');
    const sent = JSON.stringify(received.at(-1).messages);
    assert.match(sent, /four/);
    assert.doesNotMatch(sent, /three/);
    assert.equal((await chat(conv.id)).messages.length, 4);
  });

  const agent = () => create({ mode: 'agent', workspacePath: project });
  const run = (id: string, content = 'Go') => say(id, content, { mode: 'agent', workspacePath: project });
  const calls = async (id: string) => (await chat(id)).messages.flatMap((m: any) => m.toolCalls ?? []);

  await t.test('long files are read in labelled parts and cannot be overwritten from one part', async () => {
    const lines = Array.from({ length: 3000 }, (_, i) => `const value${i + 1} = ${i + 1};`);
    writeFileSync(join(project, 'long.ts'), lines.join('\n'));
    const conv = await agent();
    replies.push(
      { tools: [['read_file', { path: 'long.ts' }]] },
      { tools: [['read_file', { path: 'long.ts', startLine: 2999 }]] },
      { tools: [['write_file', { path: 'long.ts', content: 'const value1 = 1;' }]] },
      { tools: [['edit_file', { path: 'long.ts', oldText: 'const value2999 = 2999;', newText: 'const value2999 = 0;' }]] },
    );
    await run(conv.id);
    const made = await calls(conv.id);
    assert.match(made[0].result, /PARTIAL: lines 1-\d+ of 3000\. Read more with startLine=\d+/);
    assert.match(made[1].result, /value3000 = 3000;$/);
    assert.equal(made[2].status, 'failed');
    assert.match(made[2].error, /edit_file/);
    assert.equal(made[3].status, 'pending_approval');
    await (await post('approvals/' + made[3].id, { approved: true })).text();
    lines[2998] = 'const value2999 = 0;';
    assert.equal(readFileSync(join(project, 'long.ts'), 'utf8'), lines.join('\n'));
  });

  await t.test('unclear edits are refused before the user sees them', async () => {
    writeFileSync(join(project, 'twice.txt'), 'same\nsame\n');
    const conv = await agent();
    replies.push({
      tools: [
        ['edit_file', { path: 'twice.txt', oldText: 'same', newText: 'x' }],
        ['edit_file', { path: 'twice.txt', oldText: 'missing', newText: 'x' }],
      ],
    });
    await run(conv.id);
    assert.deepEqual((await calls(conv.id)).map((c: any) => c.status), ['failed', 'failed']);
    assert.equal(readFileSync(join(project, 'twice.txt'), 'utf8'), 'same\nsame\n');
  });

  await t.test('one decision covers a set of changes and continues once', async () => {
    const conv = await agent();
    replies.push(
      {
        tools: [
          ['write_file', { path: 'one.txt', content: '1' }],
          ['write_file', { path: 'two.txt', content: '2' }],
          ['run_command', { command: 'cat one.txt two.txt' }],
        ],
      },
      { content: 'All done.' },
    );
    await run(conv.id);
    const decisions = (await calls(conv.id)).map((c: any) => ({ id: c.id, approved: true }));
    const stream = await (await post('approvals/batch', { decisions })).text();
    assert.match(stream, /All done\./);
    const made = await calls(conv.id);
    assert.deepEqual(made.map((c: any) => c.status), ['completed', 'completed', 'completed']);
    assert.equal(made[2].result, '12');
    assert.equal((await post('approvals/batch', { decisions })).status, 404);
  });

  await t.test('several edits to one file build on each other', async () => {
    writeFileSync(join(project, 'steps.txt'), 'a b');
    const conv = await agent();
    replies.push({
      tools: [
        ['edit_file', { path: 'steps.txt', oldText: 'a', newText: 'c' }],
        ['edit_file', { path: 'steps.txt', oldText: 'c b', newText: 'c d' }],
      ],
    });
    await run(conv.id);
    const decisions = (await calls(conv.id)).map((c: any) => ({ id: c.id, approved: true }));
    assert.equal(decisions.length, 2);
    await (await post('approvals/batch', { decisions })).text();
    assert.equal(readFileSync(join(project, 'steps.txt'), 'utf8'), 'c d');
  });

  await t.test('accept edits applies files, and still asks for hidden files and commands', async () => {
    const conv = await agent();
    await fetch(base + 'conversations/' + conv.id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoEdits: true }),
    });
    replies.push(
      {
        tools: [
          ['write_file', { path: 'auto.txt', content: 'one\n' }],
          ['edit_file', { path: 'auto.txt', oldText: 'one', newText: 'two' }],
          ['write_file', { path: '.husky/pre-commit', content: 'echo hi\n' }],
          ['write_file', { path: 'after.txt', content: 'later\n' }],
        ],
      },
    );
    await run(conv.id);
    const made = await calls(conv.id);
    assert.deepEqual(made.map((call: any) => call.status), ['completed', 'completed', 'pending_approval', 'pending_approval']);
    assert.equal(readFileSync(join(project, 'auto.txt'), 'utf8'), 'two\n');
    assert.equal(existsSync(join(project, '.husky')), false);

    // A reply rejects the proposals, reaches the model and continues in one step.
    const decisions = made.slice(2).map((call: any) => ({ id: call.id, approved: false }));
    const partial = await post('approvals/batch', { decisions: decisions.slice(1), reply: 'No hooks' });
    assert.equal(partial.status, 400);
    replies.push({ content: 'Understood.' });
    await (await post('approvals/batch', { decisions, reply: 'No hooks please' })).text();
    const after = await chat(conv.id);
    assert.deepEqual(after.messages.slice(-2).map((m: any) => m.content), ['No hooks please', 'Understood.']);
    assert.match(JSON.stringify(received.at(-1).messages), /rejected.*No hooks please/i);
  });

  await t.test('a written tool call runs, the plan shows, and an unchecked change is sent back once', async () => {
    writeFileSync(join(project, 'package.json'), JSON.stringify({ scripts: { test: 'node -e 0' } }));
    const conv = await agent();
    await fetch(base + 'conversations/' + conv.id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoEdits: true }),
    });
    replies.push(
      { tools: [['update_plan', { steps: [{ title: 'Write it', state: 'doing' }, { title: 'Test it', state: 'todo' }] }]] },
      { content: 'Writing.\n<tool_call>{"name":"write_file","arguments":{"path":"new.txt","content":"hi\\n"}}</tool_call>' },
      { content: 'All done.' },
      { tools: [['run_command', { command: 'npm test' }]] },
    );
    await run(conv.id);
    const message = (await chat(conv.id)).messages.at(-1);
    assert.equal(message.plan[0].title, 'Write it');
    assert.doesNotMatch(message.content, /tool_call/);
    assert.deepEqual(message.toolCalls.map((call: any) => [call.name, call.status]), [['write_file', 'completed'], ['run_command', 'pending_approval']]);
    assert.equal(readFileSync(join(project, 'new.txt'), 'utf8'), 'hi\n');
    assert.match(received.at(-1).messages.at(-1).content, /tested nothing after the last change.*npm test/);
    rmSync(join(project, 'package.json'));
  });

  await t.test('a model that repeats itself is stopped', async () => {
    const conv = await agent();
    for (let i = 0; i < 6; i++) replies.push({ tools: [['list_files', {}]] });
    await run(conv.id);
    const message = (await chat(conv.id)).messages.at(-1);
    assert.equal(message.toolCalls.length, 3);
    assert.match(message.content, /repeated the same action/);
    replies.length = 0;
  });

  await t.test('a failed action leaves the later ones waiting', async () => {
    writeFileSync(join(project, 'moved.txt'), 'before');
    const conv = await agent();
    replies.push({
      tools: [
        ['edit_file', { path: 'moved.txt', oldText: 'before', newText: 'after' }],
        ['run_command', { command: 'touch ran.txt' }],
      ],
    });
    await run(conv.id);
    writeFileSync(join(project, 'moved.txt'), 'changed by someone else');
    const decisions = (await calls(conv.id)).map((c: any) => ({ id: c.id, approved: true }));
    await (await post('approvals/batch', { decisions })).text();
    await idle();
    assert.deepEqual((await calls(conv.id)).map((c: any) => c.status), ['failed', 'pending_approval']);
    assert.equal(existsSync(join(project, 'ran.txt')), false);
  });

  await t.test('stopping a command ends everything it started', async () => {
    const conv = await agent();
    replies.push({ tools: [['run_command', { command: '(sleep 2; touch late.txt) & sleep 30' }]] });
    await run(conv.id);
    const [call] = await calls(conv.id);
    const stream = post('approvals/' + call.id, { approved: true }).then((r) => r.text());
    await wait(300);
    await post('chat/stop', { conversationId: conv.id });
    await stream;
    await wait(2200);
    assert.equal(existsSync(join(project, 'late.txt')), false);
    assert.equal((await calls(conv.id))[0].status, 'failed');
  });

  await t.test('security checks report what was tried, without a score', async () => {
    const report = await get('security/status');
    assert.equal(report.score, undefined);
    const ok = Object.fromEntries(report.checks.map((c: any) => [c.id, c.ok]));
    assert.deepEqual({ ...ok, commands: undefined }, { loopback: true, host: true, network: true, files: true, commands: undefined });
    if (process.platform !== 'darwin') assert.equal(ok.commands, false);
  });
});
