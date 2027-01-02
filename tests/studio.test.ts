import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createServer as httpServer } from 'node:http';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

test('Local studio workspace and history', { timeout: 60000 }, async (t) => {
  const root = mkdtempSync(join(process.cwd(), '.tmp-u1-'));
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const base = 'http://127.0.0.1:' + addr.port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  const project = { id: randomUUID(), name: 'Test', instructions: 'Keep replies short.' };
  const conversation = {
    id: randomUUID(),
    title: 'Original',
    model: 'example',
    mode: 'chat',
    projectId: project.id,
    messages: [
      { id: 'first', role: 'user', content: 'Question' },
      {
        id: 'second',
        role: 'assistant',
        content: 'Answer',
        toolCalls: [{ id: 'approval', status: 'pending_approval' }],
      },
      { id: 'third', role: 'user', content: 'Later' },
    ],
  };
  writeFileSync(join(root, 'state.json'), JSON.stringify({ settings: { projects: [project] }, conversations: [conversation] }));
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    env: { ...process.env, PORT: String(addr.port), HOME: join(root, 'home'), AETHER_DATA_DIR: root },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit');
    }
    rmSync(root, { recursive: true, force: true });
  });
  for (let i = 0; i < 150; i++) {
    if (
      await fetch(base + '/api/conversations')
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const request = (path: string, body: unknown, method = 'POST') =>
    fetch(base + '/api/' + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  await t.test('plain reminders need no model, network or tools and deliver a literal inbox result', async () => {
    const reminder = { kind: 'reminder', name: 'Drink water', prompt: 'Drink water now.', model: 'unavailable-model', repeat: 'once', nextRun: Date.now() + 60000, enabled: true };
    assert.equal((await request('studio/tasks', { ...reminder, web: true })).status, 400);
    const createdResponse = await request('studio/tasks', reminder);
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json();
    assert.equal(created.model, 'reminder (no model)');
    assert.equal((await request('studio/tasks/' + created.id + '/run', {})).status, 200);
    const list = await (await fetch(base + '/api/studio/tasks')).json();
    const done = list.find((item: { id: string }) => item.id === created.id);
    assert.ok(done.finishedAt && done.resultId && !done.error);
    const chat = await (await fetch(base + '/api/conversations/' + done.resultId)).json();
    assert.equal(chat.messages.at(-1).content, 'Drink water now.');
    const inbox = await (await fetch(base + '/api/inbox')).json();
    assert.ok(inbox.results.some((item: { taskId: string }) => item.taskId === created.id));
    const history = await (await fetch(base + '/api/studio/tasks/' + created.id + '/history')).json();
    assert.equal(history[0].status, 'succeeded');
    assert.equal(history[0].model, 'reminder (no model)');
    assert.equal((await request('studio/tasks/' + created.id + '/delete', {})).status, 200);
  });
  await t.test('scheduled bots are pinned to reviewed instructions and refuse changed bots before inference', async () => {
    const definition = {name:'Fixture research bot',description:'Research',instructions:'Compare public evidence.',model:'unavailable-model',hue:200};
    const made = await request('library/bots',definition,'PUT');
    assert.equal(made.status,200);
    const { bots } = await made.json();
    const bot = bots.find((item: { name: string }) => item.name === definition.name);
    const task = {botId:bot.id,name:'Research update',prompt:'Read-only update',model:definition.model,repeat:'once',nextRun:Date.now()+60000,enabled:true};
    assert.equal((await request('studio/tasks', {...task,botId:'missing'})).status,400);
    assert.equal((await request('studio/tasks', {...task,folder:root})).status,400);
    const createdResponse = await request('studio/tasks', task);
    assert.equal(createdResponse.status,201);
    const created=await createdResponse.json();
    assert.equal((await request('library/bots/'+bot.id,{...definition,instructions:'Changed scope'},'PUT')).status,200);
    assert.equal((await request('studio/tasks/'+created.id+'/run',{})).status,200);
    let saved:any;
    for(let i=0;i<20;i++) { const rows=await (await fetch(base+'/api/studio/tasks')).json(); saved=rows.find((item: {id:string})=>item.id===created.id); if(saved?.finishedAt&&!saved.running)break; await new Promise(r=>setTimeout(r,25)); }
    assert.match(saved.error, /instructions changed|Review this scheduled bot/i);
    assert.equal(saved.resultId,undefined);
    assert.equal(saved.enabled,false);
    assert.equal((await request('studio/tasks/'+created.id+'/delete',{})).status,200);
    await request('library/bots/'+bot.id,{},'DELETE');
  });
  await t.test('catalogue bot research defaults off and project skill scanning requires attached workspace', async () => {
    const response = await request('bots/build-from-prompt', { prompt: 'Research public software practices', conversationId: randomUUID(), web: true });
    assert.equal(response.status, 404, 'unknown chat cannot establish web consent');
    const skill = await request('skills/discover-and-create', { focus: 'private focus', workspacePath: root });
    assert.equal(skill.status, 400, 'arbitrary path must not become a project inspection');
    const offline = await request('bots/build-from-prompt', { prompt: 'Research public software practices' });
    assert.equal(offline.status, 201);
    assert.equal((await offline.json()).researched, false);
    const privateProject = { ...project, id: randomUUID(), name: 'Private fixture', localOnly: true };
    assert.equal((await request('settings', { projects: [project, privateProject], webResearchEnabled: true }, 'PATCH')).status,200);
    const chatResponse = await request('conversations', { projectId: privateProject.id, workspacePath: null });
    const chat = await chatResponse.json();
    const refusedWeb = await request('bots/build-from-prompt', { prompt: 'Research public software practices', conversationId: chat.id, web: true });
    assert.equal(refusedWeb.status, 201);
    assert.equal((await refusedWeb.json()).researched, false, 'a local-only project cannot opt into web research');
    assert.equal((await request('conversations/'+chat.id,{},'DELETE')).status,200);
    assert.equal((await request('settings', { projects: [project], webResearchEnabled: false }, 'PATCH')).status,200);

  });
  await t.test('GitHub briefing credential stays local, is never echoed, and disconnects without enabling network',async()=>{
    const initial=await request('briefing/github-credential',undefined,'GET');
    assert.equal(initial.status,200);
    const fake='github_pat_'+randomUUID().replaceAll('-','');
    const save=await request('briefing/github-credential',{token:fake},'PUT');
    assert.equal(save.status,200);
    assert.equal((await save.json()).configured,true);
    const status=await request('briefing/github-credential',undefined,'GET');
    const text=await status.text();
    assert.ok(!text.includes(fake));assert.equal(JSON.parse(text).configured,true);
    assert.equal((await request('briefing/github-credential',{},'DELETE')).status,200);
    assert.equal((await (await request('briefing/github-credential',undefined,'GET')).json()).configured,false);
  });
  await t.test('generated bot identity persists and validates editable values',async()=>{
    const built=await (await request('bots/build-from-prompt',{prompt:'Create a bot to analyze crypto markets'})).json();
    const bot=built.bot;
    assert.equal(bot.category,'trading');
    assert.match(bot.artworkSeed,/^[a-f0-9]{12}$/);
    assert.match(bot.jobTitle,/Market/);
    assert.ok(bot.bio.length>0 && bot.bio.length<=280);
    for(const invalid of [{category:'anything'},{artworkSeed:'<svg onload=alert(1)>'},{jobTitle:'x'.repeat(81)},{bio:'x'.repeat(281)}]){
      assert.equal((await request('library/bots/'+bot.id,{...bot,...invalid},'PUT')).status,400);
    }
    const changed=await request('library/bots/'+bot.id,{name:'My market scout',description:bot.description,instructions:bot.instructions,model:'explicit-model',hue:bot.hue,jobTitle:'My analyst',bio:'My custom analyst biography'},'PUT');
    assert.equal(changed.status,200);
    const saved=(await changed.json()).bots.find((b:any)=>b.id===bot.id);
    assert.equal(saved.name,'My market scout');
    assert.equal(saved.jobTitle,'My analyst');
    assert.equal(saved.bio,'My custom analyst biography');
    const retained=await request('library/bots/'+bot.id,{name:saved.name,description:saved.description,instructions:saved.instructions,model:saved.model,hue:saved.hue},'PUT');
    assert.equal((await retained.json()).bots.find((b:any)=>b.id===bot.id).bio,saved.bio);
    assert.equal(saved.model,'explicit-model');
    assert.equal(saved.category,'trading');
    assert.equal(saved.artworkSeed,bot.artworkSeed);
    assert.match(saved.instructions,/Mandatory Trading & Risk Guardrails/);
    await request('library/bots/'+bot.id,{},'DELETE');
  });
  await t.test('project settings and new conversations survive API round trip', async () => {
    assert.equal((await request('settings', { projects: [{ ...project, name: ' ' }] }, 'PATCH')).status, 400);
    const saved = await request('settings', { projects: [project] }, 'PATCH');
    assert.deepEqual((await saved.json()).projects, [project]);
    const created = await request('conversations', { projectId: project.id });
    assert.equal((await created.json()).projectId, project.id);
  });
  await t.test('branches stop at the selected turn and never inherit approvals', async () => {
    const path = 'conversations/' + conversation.id + '/branch';
    assert.equal((await request(path, { messageId: 'missing' })).status, 400);
    const copy = await (await request(path, { messageId: 'second' })).json();
    assert.equal(copy.messages.length, 2);
    assert.equal(copy.projectId, project.id);
    assert.notEqual(copy.messages[1].id, 'second');
    assert.equal(copy.messages[1].toolCalls, undefined);
    const history = await (await fetch(base + '/api/conversations')).json();
    assert.equal(history.find((c) => c.id === conversation.id).messages.length, 3);
  });
  await t.test('edits require attached folder, explicit review and matching contents', async () => {
    const file = join(root, 'sample.txt');
    writeFileSync(file, 'before');
    const edit = { root, path: 'sample.txt', original: 'before', content: 'after', approved: true };
    assert.equal((await request('workspace/edit', edit)).status, 409);
    const attached = await request('workspace/attach', { path: root });
    assert.equal(attached.status, 200);
    const detachedChat = await request('conversations', { title: 'New detached chat', workspacePath: null });
    assert.equal((await detachedChat.json()).workspacePath, null, 'explicit null cannot inherit the attached workspace');
    const inheritedChat = await request('conversations', { title: 'Inherited chat' });
    assert.equal((await inheritedChat.json()).workspacePath, root, 'omitting workspace preserves the existing default');

    assert.equal((await request('workspace/edit', { ...edit, approved: false })).status, 400);
    assert.equal((await request('workspace/edit', { ...edit, path: '../package.json' })).status, 400);
    assert.equal((await request('workspace/edit', edit)).status, 200);
    assert.equal(readFileSync(file, 'utf8'), 'after');
    assert.equal((await request('workspace/edit', edit)).status, 409);
    const { checkpoints } = await (await fetch(base + '/api/checkpoints')).json();
    assert.equal((await request('checkpoints/' + checkpoints[0].id + '/restore', {})).status, 200);
    assert.equal(readFileSync(file, 'utf8'), 'before');
  });
  await t.test('Canvas versions are independent and deleting a version preserves the others', async () => {
    const doc = {
      documentId: randomUUID(),
      kind: 'markdown',
      title: 'Draft',
      language: 'md',
      content: 'one',
    };
    const first = await (await request('studio/versions', doc)).json();
    const second = await (await request('studio/versions', { ...doc, content: 'two' })).json();
    const rows = await (await fetch(base + '/api/studio/versions')).json();
    assert.equal(rows.length, 2);
    assert.equal(rows[0].id, second.id);
    assert.equal(rows[0].content, undefined);
    await fetch(base + '/api/studio/versions/' + second.id, { method: 'DELETE' });
    assert.equal((await (await fetch(base + '/api/studio/versions/' + first.id)).json()).content, 'one');
  });
  await t.test('edit in branch omits the original prompt and following turns', async () => {
    const copy = await (
      await request('conversations/' + conversation.id + '/branch', { messageId: 'third', before: true })
    ).json();
    assert.deepEqual(
      copy.messages.map((m) => m.content),
      ['Question', 'Answer'],
    );
  });
  const received: any[] = [];
  const engine = httpServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    // U1 also asks the engine which models it has and what they can do.
    if (req.url !== '/api/chat') return void res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    const input = JSON.parse(raw || '{}');
    received.push(input);
    const tool_calls =
      received.length === 1
        ? [{ function: { name: 'write_file', arguments: { path: 'sample.txt', content: 'should not run' } } }]
        : undefined;
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    res.end(JSON.stringify({ message: { content: 'Test output', tool_calls }, done: true }) + '\n');
  });
  engine.listen(0, '127.0.0.1');
  await once(engine, 'listening');
  t.after(() => {
    engine.closeAllConnections();
    engine.close();
  });
  const engineAddr = engine.address();
  assert.ok(engineAddr && typeof engineAddr === 'object');
  await t.test('Plan only allows inspection and isolated projects use their own excerpts', async () => {
    const source = await (
      await request('studio/extract', {
        filename: 'notes.txt',
        base64: Buffer.from('The launch is on Thursday.').toString('base64'),
      })
    ).json();
    assert.equal(source.name, 'notes.txt');
    const saved = await request(
      'settings',
      {
        ollamaUrl: 'http://127.0.0.1:' + engineAddr.port,
        projects: [
          { ...project, isolated: true, sources: [source] },
          {
            ...project,
            id: randomUUID(),
            name: 'Other',
            sources: [{ name: 'other.txt', text: 'Other launch is Wednesday.' }],
          },
        ],
      },
      'PATCH',
    );
    assert.equal(saved.status, 200);
    const result = await request('chat/stream', {
      conversationId: conversation.id,
      workspacePath: root,
      mode: 'plan',
      content: 'What day is the launch?',
      webResearch: false,
    });
    const stream = await result.text();
    assert.match(stream, /Test output/);
    assert.equal(received.length, 2);
    // Helpers only read, and are offered only where the computer is fast enough (tests/helpers.test.ts), so this list must hold on any machine.
    const offered = received[0].tools.map((t) => t.function.name).filter((name) => name !== 'ask_helpers');
    assert.deepEqual(offered.sort(), [
      'list_files',
      'read_file',
      'search_files',
      'update_plan',
    ]);
    assert.match(received[0].messages[0].content, /Thursday/);
    assert.doesNotMatch(received[0].messages[0].content, /Wednesday/);
    assert.doesNotMatch(stream, /"type":"tool_call"/);
    assert.equal(readFileSync(join(root, 'sample.txt'), 'utf8'), 'before');
  });
  await t.test(
    'tasks support manual runs, suspension, result chats and removal without tool access',
    async () => {
      const body = {
        name: 'Review',
        model: 'example',
        prompt: 'Start the day',
        nextRun: Date.now() + 3600000,
        enabled: true,
        repeat: 'daily',
      };
      const task = await (await request('studio/tasks', body)).json();
      const path = 'studio/tasks/' + task.id;
      assert.equal((await request(path + '/pause', {})).status, 200);
      assert.equal((await request(path + '/run', {})).status, 200);
      let row;
      for (let i = 0; i < 60; i++) {
        [row] = await (await fetch(base + '/api/studio/tasks')).json();
        if (row.resultId) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(row.enabled, false);
      assert.ok(row.resultId);
      const history = async () => (await fetch(base + '/api/' + path + '/history')).json();
      const [receipt] = await history();
      assert.deepEqual([receipt.status, receipt.trigger, receipt.resultId], ['succeeded', 'manual', row.resultId]);
      assert.ok(receipt.id && receipt.finishedAt >= receipt.startedAt);
      assert.equal(receipt.prompt, undefined);
      assert.equal(receipt.output, undefined);
      const output = (await (await fetch(base + '/api/conversations')).json()).find(
        (c) => c.id === row.resultId,
      );
      assert.equal(output.workspacePath, null);
      assert.equal(output.messages[1].content, 'Test output');
      assert.equal(received.at(-1).tools, undefined);
      assert.equal(received.at(-1).messages.length, 2);
      assert.equal((await request(path + '/delete', {})).status, 200);
      assert.deepEqual(await history(), []);
      assert.deepEqual(await (await fetch(base + '/api/studio/tasks')).json(), []);
    },
  );
  await t.test('temporary prompts never enter app history or memory', async () => {
    const state = async () => await (await fetch(base + '/api/state')).json();
    const before = await state();
    const resp = await request('studio/temporary', {
      model: 'example',
      messages: [{ role: 'user', content: 'I prefer transient test messages' }],
    });
    assert.match(await resp.text(), /Test output/);
    const after = await state();
    assert.deepEqual(after.conversations, before.conversations);
    assert.deepEqual(after.memories, before.memories);
    assert.equal(received.at(-1).tools, undefined);
    assert.equal(received.at(-1).messages.length, 2);
  });
  await t.test(
    'Git worktrees use committed files and preserve uncommitted edits in the original',
    async () => {
      const repo = join(root, 'demo');
      mkdirSync(repo);
      const git = (...args: string[]) => execFileSync('/usr/bin/git', args, { cwd: repo, encoding: 'utf8' });
      git('init', '-q');
      writeFileSync(join(repo, 'file.txt'), 'original');
      git('add', 'file.txt');
      git(
        '-c',
        'user.name=U1 Test',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'core.hooksPath=/dev/null',
        'commit',
        '-qm',
        'Initial',
      );
      writeFileSync(join(repo, 'file.txt'), 'unsaved');
      await request('workspace/attach', { path: repo });
      const input = { root: repo, slug: 'feature', approved: true };
      assert.equal((await request('studio/worktrees', { ...input, approved: false })).status, 409);
      assert.equal((await request('studio/worktrees', { ...input, slug: '../bad' })).status, 400);
      const response = await request('studio/worktrees', input);
      assert.equal(response.status, 201);
      const tree = await response.json();
      assert.equal(tree.branch, 'u1/feature');
      assert.equal(readFileSync(join(tree.folder, 'file.txt'), 'utf8'), 'original');
      assert.equal(readFileSync(join(repo, 'file.txt'), 'utf8'), 'unsaved');
      assert.equal(
        (await (await fetch(base + '/api/studio/worktrees?root=' + encodeURIComponent(repo))).json()).length,
        2,
      );
    },
  );
});
