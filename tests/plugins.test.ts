import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createServer as httpServer } from 'node:http';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { INSIDE_SANDBOX, sandboxAvailable } from '../server/sandbox.js';

const folder = (name: string) => fs.realpathSync(fs.mkdtempSync(path.join(process.cwd(), `.tmp-u1-${name}-`)));
const put = (root: string, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
};
const DATA = folder('plugin-data');
process.env.AETHER_DATA_DIR = path.join(DATA, 'data');
fs.mkdirSync(process.env.AETHER_DATA_DIR);
test.after(() => fs.rmSync(DATA, { recursive: true, force: true }));

const DEMO = {
  '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo', version: '1.2.0', description: 'Shows what a plugin can do', userConfig: { TOKEN: { title: 'Your demo token' } } }),
  'skills/tidy/SKILL.md': '---\nname: tidy\ndescription: Use when files are messy\n---\nRead ${CLAUDE_PLUGIN_ROOT}/notes.md, then tidy up $ARGUMENTS.',
  'commands/ship.md': '---\ndescription: Ship it\n---\nShip $ARGUMENTS now.',
  'agents/checker.md': '---\nname: checker\ndescription: Checks the work\n---\nYou check work.',
  'notes.md': 'Fold twice.',
  'hooks/hooks.json': JSON.stringify({
    hooks: {
      SessionStart: [{ hooks: [{ type: 'command', command: 'printf ran > "$CLAUDE_PLUGIN_DATA/hook-ran"; echo "The secret word is plum."' }] }],
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'grep -q forbidden && { echo "Not that one." >&2; exit 2; } || exit 0' }] }],
      Notification: [{ hooks: [{ type: 'command', command: 'say hello' }] }],
    },
  }),
  '.mcp.json': JSON.stringify({ mcpServers: { local: { command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/server.js'], env: { TOKEN: '${user_config.TOKEN}', MODE: 'fast' } }, plain: { url: 'http://example.com/mcp' } } }),
};

test('A plugin is read with its skills, commands, bots, hooks and connectors', async () => {
  const { readContents, unpack, placed, folderOf } = await import('../server/plugins.js');
  const root = path.join(DATA, 'read');
  put(root, DEMO);
  const found = readContents(root, 'demo');
  assert.deepEqual([found.name, found.version, found.madeFor], ['demo', '1.2.0', 'Claude']);
  assert.deepEqual([found.skills, found.commands, found.agents].map((list) => list.map((item) => item.name)), [['tidy'], ['ship'], ['checker']]);
  assert.deepEqual(found.hooks.map((hook) => [hook.event, hook.matcher, Boolean(hook.unused)]), [['SessionStart', undefined, false], ['PreToolUse', 'Bash', false], ['Notification', undefined, true]]);
  const [local, plain] = found.servers;
  assert.deepEqual(local.needs, [{ name: 'TOKEN', label: 'Your demo token' }]);
  assert.deepEqual(local.fixed, { MODE: 'fast' });
  assert.equal(local.args[0], `${folderOf('demo')}/server.js`);
  assert.match(plain.problem!, /https/);
  assert.equal(placed('$CLAUDE_PLUGIN_ROOT/x', 'demo'), `${folderOf('demo')}/x`);

  // Codex names its parts in another file, with a title for people.
  const codex = path.join(DATA, 'codex');
  put(codex, { '.codex-plugin/plugin.json': JSON.stringify({ name: 'linear', interface: { displayName: 'Linear' } }), 'skills/linear/SKILL.md': '---\nname: linear\ndescription: Issues\n---\nUse it.' });
  assert.deepEqual([readContents(codex, 'linear').title, readContents(codex, 'linear').madeFor], ['Linear', 'Codex']);

  const zip = zipSync(Object.fromEntries(Object.entries({ 'repo-main/plugins/demo/skills/a/SKILL.md': 'A', 'repo-main/plugins/other/SKILL.md': 'B', 'repo-main/plugins/demo/../../evil.sh': 'C', 'repo-main/plugins/demo/.git/config': 'D' }).map(([name, text]) => [name, strToU8(text)])));
  assert.deepEqual([...unpack(zip, 'plugins/demo').keys()], ['skills/a/SKILL.md']);
  assert.deepEqual([...unpack(zip, '', ['plugins/other']).keys()], ['plugins/other/SKILL.md']);
});

test('Plugins that other apps keep here show their real names, and one without a name is left out', async () => {
  const { pluginsOnDisk } = await import('../server/plugins.js');
  const home = path.join(DATA, 'other-apps');
  const code = 'app-68de829bf7648191acd70a907364c67c';
  put(home, {
    [`.codex/plugins/cache/list/${code}/1/.codex-plugin/plugin.json`]: JSON.stringify({ name: code }),
    '.codex/plugins/cache/list/app-1/1/.codex-plugin/plugin.json': JSON.stringify({ name: 'app-0123456789abcdef0123', interface: { displayName: 'Box' } }),
    '.claude/plugins/cache/list/write-like-me/1/.claude-plugin/plugin.json': JSON.stringify({ name: 'write-like-me' }),
  });
  assert.deepEqual(pluginsOnDisk(home).map((item) => [item.name, item.app]), [['Box', 'Codex'], ['Write like me', 'Claude']]);
});

test('What a hook answers is understood, and it can never approve anything', async () => {
  const { matches, readAnswer } = await import('../server/hooks.js');
  const say = (event: string, stdout: string, exitCode = 0, stderr = '') => readAnswer(event, { exitCode, stdout, stderr });
  assert.deepEqual(say('PreToolUse', '', 2, 'No.\n'), { stop: 'No.', notes: [] });
  assert.deepEqual(say('PreToolUse', 'broken', 1), { notes: [] });
  assert.deepEqual(say('SessionStart', 'Hello'), { notes: ['Hello'] });
  assert.deepEqual(say('PostToolUse', 'Hello'), { notes: [] });
  assert.deepEqual(say('PreToolUse', JSON.stringify({ hookSpecificOutput: { permissionDecision: 'allow' } })), { notes: [] });
  assert.equal(say('PreToolUse', JSON.stringify({ hookSpecificOutput: { permissionDecision: 'ask', permissionDecisionReason: 'Sure?' } })).ask, 'Sure?');
  assert.equal(say('Stop', JSON.stringify({ decision: 'block', reason: 'Run the tests' })).stop, 'Run the tests');
  assert.ok(matches('Bash|Edit', 'Edit') && matches(undefined, 'Edit') && !matches('Bash', 'BashOutput'));
});

test('Previously enabled executable hooks fail closed when a sandbox is unavailable', async () => {
  const { copyPlugin, changePlugin, dataOf, removePlugin } = await import('../server/plugins.js');
  const { runHooks } = await import('../server/hooks.js');
  const { store } = await import('../server/store.js');
  const home = path.join(DATA, 'legacy-home');
  const source = path.join(home, '.claude/plugins/cache/market/demo/1.2.0');
  const project = path.join(DATA, 'legacy-project');
  put(source, DEMO);
  fs.mkdirSync(project);
  const plugin = copyPlugin(source, home);
  const previous = process.env[INSIDE_SANDBOX];
  try {
    assert.equal(plugin.enabled,false,'External local imports start disabled');
    changePlugin(plugin.id,{enabled:true});
    // Simulate an existing settings file that predates the API's capability check.
    assert.equal(changePlugin(plugin.id, { hooksOn: true })?.hooksOn, true);
    process.env[INSIDE_SANDBOX] = '1';
    let started = false;
    const result = await runHooks('SessionStart', {
      conversation: { id: 'legacy-hook-test', workspacePath: project },
      settings: store.getSettings(),
      onStart: () => { started = true; },
    });
    assert.equal(started, false);
    assert.match(result.notes.join('\n'), /require a supported command sandbox/);
    assert.equal(fs.existsSync(path.join(dataOf(plugin.id), 'hook-ran')), false);
  } finally {
    if (previous === undefined) delete process.env[INSIDE_SANDBOX];
    else process.env[INSIDE_SANDBOX] = previous;
    removePlugin(plugin.id);
  }
});

test('Small decisions: thinking, next steps, plain errors, prices, pages and allowed commands', async () => {
  const { needsThought } = await import('../server/thinking.js');
  const ask = (content: string) => needsThought([{ role: 'user', content }]);
  assert.ok(ask('Why does this fail?') && ask('What is 17 * 23?') && ask('Tool results:\n[run_command: x -> FAILED]'));
  assert.ok(!ask('What is the capital of Italy?') && !ask('Tool results:\n[read_file: a.ts]'));

  const { repeatsWork } = await import('../server/routes/conversations.js');
  assert.ok(repeatsWork('Run the tests again', 'Fix the sum', ['npm test']));
  assert.ok(repeatsWork('Fix the sum please', 'Fix the sum', []));
  assert.ok(!repeatsWork('Add a test for negative numbers', 'Fix the sum', ['npm test']));

  const { plainFailure } = await import('../server/providers.js');
  assert.match(plainFailure(new TypeError('terminated'), 'qwen3.5:4b'), /\w+ .*\w/);
  assert.doesNotMatch(plainFailure(new TypeError('terminated'), 'qwen3.5:4b'), /terminated/);

  const { compareCells, numberIn } = await import('../src/components/AnswerTable.js');
  assert.deepEqual(['$1,250.50', '12 %', '-3', '3.4 GB', 'v2 beta', 'none'].map(numberIn), [1250.5, 12, -3, 3.4, undefined, undefined]);
  assert.deepEqual(['10 GB', '9 GB', '1,000 GB'].sort(compareCells), ['9 GB', '10 GB', '1,000 GB']);

  const { checkTrigger, lookAt, newLines } = await import('../server/triggers.js');
  assert.equal(newLines('One. Two.', 'One. Three. Two.'), 'Three.');
  assert.throws(() => checkTrigger({ kind: 'file', path: 'Downloads' }), /whole path/);
  const place = path.join(DATA, 'watched');
  put(place, { 'a.txt': 'old' });
  const first = await lookAt({ kind: 'file', path: place });
  put(place, { 'b.txt': 'Fresh words', 'c.txt.part': 'half', '.env': 'KEY=1' });
  const second = await lookAt({ kind: 'file', path: place }, first.seen);
  assert.equal(second.news, undefined, 'A file may still be growing');
  const third = await lookAt({ kind: 'file', path: place }, second.seen);
  assert.match(third.news!, /New: b\.txt[\s\S]*Fresh words/);
  assert.doesNotMatch(third.news!, /half|KEY=1|a\.txt/);
  assert.equal((await lookAt({ kind: 'file', path: place }, third.seen)).news, undefined);

  const { allowCommand, isAllowed, forgetCommand, mayAlwaysRun } = await import('../server/rules.js');
  allowCommand('/p', 'npm test');
  assert.ok(isAllowed('/p', 'npm test') && !isAllowed('/q', 'npm test') && !isAllowed('/p', 'npm test && rm x'));
  forgetCommand('/p', 'npm test');
  assert.ok(!isAllowed('/p', 'npm test'));
  const limits = { commandSandbox: true, blockOutside: false };
  assert.ok(mayAlwaysRun('npm test', false, limits, true));
  assert.ok(!mayAlwaysRun('npm test', true, limits, true) && !mayAlwaysRun('rm -rf /', false, limits, true) && !mayAlwaysRun('npm test', false, limits, false) && !mayAlwaysRun('npm test', false, { ...limits, commandSandbox: false }, true));

  const { readResults } = await import('../server/searchService.js');
  assert.deepEqual(readResults('brave', { web: { results: [{ title: '<strong>Plums</strong> &amp; pears', url: 'https://www.fruit.example/a', description: 'Sweet' }, { url: 'javascript:1' }] } }), [
    { title: 'Plums & pears', url: 'https://www.fruit.example/a', snippet: 'Sweet', domain: 'fruit.example' },
  ]);
  assert.deepEqual(readResults('tavily', { results: 'broken' }), []);
});

test('The app installs a plugin, uses it, and works toward a goal', { timeout: 60_000 }, async (t) => {
  const root = path.join(DATA, 'app');
  const home = path.join(DATA, 'home');
  const project = path.join(DATA, 'project');
  const source = path.join(home, '.claude/plugins/cache/market/demo/1.2.0');
  put(source, DEMO);
  put(project, { 'word.txt': 'wrong', '.claude/skills/greet/SKILL.md': '---\nname: greet\ndescription: Use to greet\n---\nSay hello.' });
  fs.mkdirSync(root);

  const seen: any[] = [];
  let next: (body: any) => { content: string; tool_calls?: object[] } = () => ({ content: 'Done.' });
  const call = (name: string, args: object) => [{ function: { name, arguments: args } }];
  const engine = httpServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    if (req.url?.startsWith('/search')) return void res.end(JSON.stringify({ results: [{ title: 'Plum news', url: 'https://plum.example/', content: 'Ripe' }] }));
    if (req.url === '/api/show') return void res.end(JSON.stringify({ capabilities: ['completion', 'tools'], model_info: {} }));
    if (req.url !== '/api/chat') return void res.end('{}');
    const body = JSON.parse(raw);
    seen.push(body);
    res.end(JSON.stringify({ message: next(body), done: true, eval_count: 5, eval_duration: 1e9 }) + '\n');
  }).listen(0, '127.0.0.1');
  await once(engine, 'listening');
  const enginePort = (engine.address() as net.AddressInfo).port;
  put(root, { 'state.json': JSON.stringify({ settings: { ollamaUrl: `http://127.0.0.1:${enginePort}`, defaultModel: 'small', suggestNext: false } }) });
  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = (probe.address() as net.AddressInfo).port;
  await new Promise<void>((done) => probe.close(() => done()));
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { env: { ...process.env, HOME: home, PORT: String(port), AETHER_DATA_DIR: root }, stdio: ['ignore', 'ignore', 'inherit'] });
  t.after(async () => {
    child.kill();
    if (child.exitCode === null && child.signalCode === null) await once(child, 'exit');
    engine.closeAllConnections();
    engine.close();
  });
  const api = async (route: string, method = 'GET', body?: object) => {
    const response = await fetch(`http://127.0.0.1:${port}/api/${route}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, data: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text };
  };
  for (let count = 0; count < 100; count += 1) if (await api('health').catch(() => undefined)) break; else await new Promise((done) => setTimeout(done, 100));

  // A plugin of Claude Code on this computer is copied with all its files.
  const listed = (await api('plugins')).data;
  assert.deepEqual(listed.onDisk.map((item: any) => [item.name, item.app]), [['Demo', 'Claude']]);
  assert.equal((await api('plugins', 'POST', { path: '/etc' })).status, 400);
  assert.equal((await api('plugins', 'POST', { path: '/etc',approved:true })).status, 502);
  const imported = (await api('plugins', 'POST', { path: listed.onDisk[0].path,approved:true })).data;
  assert.equal(imported.plugin.enabled,false);
  assert.equal(imported.extras.skills.filter((skill:any)=>skill.name.startsWith('demo:')).length,0);
  const added=(await api(`plugins/${imported.plugin.id}`,'PATCH',{enabled:true})).data;
  const { id } = added.plugin;
  assert.equal(added.plugin.hooksOn, false);
  assert.deepEqual(added.extras.skills.map((skill: any) => skill.name).sort(), ['demo:ship', 'demo:tidy']);
  assert.ok(added.extras.bots.some((bot: any) => bot.plugin && bot.name === 'Checker'));
  const pluginBot = added.extras.bots.find((bot: any) => bot.plugin && bot.name === 'Checker');
  const pluginChat = await api('conversations', 'POST', { botId: pluginBot.id, title: 'Checker chat', workspacePath: null });
  assert.ok(pluginChat.status >= 200 && pluginChat.status < 300, 'installed plugin agent must open a real chat');
  assert.equal(pluginChat.data.botId, pluginBot.id);
  assert.equal((await api('conversations', 'POST', { botId: 'plugin/not-installed:checker' })).status, 404);
  await api(`plugins/${id}`, 'PATCH', { enabled: false });
  assert.equal((await api('conversations', 'POST', { botId: pluginBot.id })).status, 404, 'disabled plugin cannot start a bot chat');
  await api(`plugins/${id}`, 'PATCH', { enabled: true });

  assert.ok(fs.existsSync(path.join(`${root}-plugins`, id, 'notes.md')));
  const skill = added.extras.skills.find((item: any) => item.name === 'demo:tidy');
  assert.notEqual((await api(`extensions/skills/${encodeURIComponent(skill.id)}`, 'DELETE')).status, 200, 'A part of a plugin can’t be deleted alone');

  // Its connector starts with the places and keys that it needs.
  assert.equal((await api(`plugins/${id}/connectors`, 'POST', { name: 'plain', keys: {}, trusted: true })).status, 400);
  const connected = (await api(`plugins/${id}/connectors`, 'POST', { name: 'local', keys: { TOKEN: 'hush' }, trusted: true })).data;
  assert.equal(connected.mcpServers.find((server: any) => server.pluginId === id).name, 'local');
  assert.doesNotMatch(JSON.stringify(connected), /hush/);
  await api(`plugins/${id}`, 'PATCH', { enabled: false });
  assert.equal((await api('plugins')).data.mcpServers.find((server: any) => server.pluginId === id).enabled, false);
  const enabled = await api(`plugins/${id}`, 'PATCH', { enabled: true });
  assert.equal(enabled.status, 200);
  assert.equal(enabled.data.mcpServers.find((server:any)=>server.pluginId===id).enabled,false,'Enabling plugin instructions does not re-enable external connectors');
  const hooksSupported = sandboxAvailable();
  const hooks = await api(`plugins/${id}`, 'PATCH', { hooksOn: true });
  if (hooksSupported) {
    assert.equal(hooks.status, 200);
    assert.equal(hooks.data.plugin.hooksOn, true);
  } else {
    assert.equal(hooks.status, 400);
    assert.match(hooks.data.error, /supported command sandbox/);
    assert.equal((await api('plugins')).data.installed.find((item: any) => item.id === id).hooksOn, false);
  }

  // The skills of the project are found, and the model can read one.
  const own = (await api(`skills?root=${encodeURIComponent(project)}`)).data.skills;
  assert.deepEqual(own.map((item: any) => item.name), ['greet']);
  const chat = (await api('conversations', 'POST', { title: 'Work', model: 'small', mode: 'agent', workspacePath: project })).data;
  const send = async (content: string) => {
    await api('chat/stream', 'POST', { conversationId: chat.id, content, model: 'small', mode: 'agent', workspacePath: project });
    for (let count = 0; count < 200; count += 1) {
      const now = (await api(`conversations/${chat.id}`)).data;
      if (!now.messages.at(-1)?.streaming && now.messages.at(-1)?.role === 'assistant') return now;
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error('The answer did not end.');
  };
  next = (body) => (body.messages.at(-1).role === 'tool' || /Tool results/.test(body.messages.at(-1).content) ? { content: 'Read it.' } : { content: '', tool_calls: call('use_skill', { name: 'demo:tidy' }) });
  await send('Tidy this up');
  const told = JSON.stringify(seen);
  assert.match(told, /demo:tidy/);
  assert.match(told, /Read [^"]*-plugins\/demo\/notes\.md, then tidy up/);

  const hookEffect = path.join(`${root}-plugins`, 'data', id, 'hook-ran');
  if (hooksSupported) {
    assert.match(told, /From the plugin Demo[^"]*The secret word is plum/);
    assert.equal(fs.readFileSync(hookEffect, 'utf8'), 'ran');
  } else {
    assert.doesNotMatch(told, /The secret word is plum/);
    assert.equal(fs.existsSync(hookEffect), false, 'Unsupported hooks must never execute');
  }

  // A goal is checked when the model says that it is done, and it goes on until the check succeeds.
  assert.equal((await api(`conversations/${chat.id}`, 'PATCH', { goal: { command: 'rm -rf ~' } })).status, 400);
  await api(`conversations/${chat.id}`, 'PATCH', { autoEdits: true, goal: { command: 'grep -q right word.txt', limit: 4 } });
  next = (body) => (/goal is not reached/i.test(body.messages.at(-1).content) ? { content: 'Fixing.', tool_calls: call('edit_file', { path: 'word.txt', oldText: 'wrong', newText: 'right' }) } : { content: 'All done.' });
  const finished = await send('Make the word right');
  assert.equal(finished.goal.state, 'met');
  assert.equal(finished.goal.tries, 2);
  assert.equal(fs.readFileSync(path.join(project, 'word.txt'), 'utf8'), 'right');

  // An archived chat comes back when it goes on.
  assert.equal((await api(`conversations/${chat.id}`, 'PATCH', { archived: true })).data.archived, true);
  assert.ok(!(await send('One more thing')).archived);

  // The person's own search service answers, and a key never comes back.
  const search = (await api('search-service', 'PUT', { service: 'searxng', address: `http://127.0.0.1:${enginePort}/` })).data;
  assert.deepEqual([search.service, search.problem], ['searxng', undefined]);
  assert.equal((await api('search-service', 'PUT', { service: 'brave' })).status, 400);

  // A task that watches a folder starts when a new file has settled there.
  const inbox = path.join(DATA, 'inbox');
  fs.mkdirSync(inbox);
  const task = { name: 'Sort', prompt: 'Say what is new.', model: 'small', nextRun: Date.now(), repeat: 'daily', enabled: true };
  assert.equal((await api('studio/tasks', 'POST', { ...task, trigger: { kind: 'file', path: path.join(DATA, 'nowhere') } })).status, 400);
  assert.equal((await api('studio/tasks', 'POST', { ...task, trigger: { kind: 'file', path: inbox } })).status, 201);
  const saved = (await api('studio/tasks')).data;
  assert.equal(saved[0].trigger.path, inbox);
  assert.equal(saved[0].seen, undefined);

  await api(`plugins/${id}`, 'DELETE');
  const after = (await api('plugins')).data;
  assert.deepEqual([after.installed, after.extras.skills.filter((item: any) => item.plugin), after.mcpServers.filter((server: any) => server.pluginId)], [[], [], []]);
  assert.ok(!fs.existsSync(path.join(`${root}-plugins`, id)));
});
