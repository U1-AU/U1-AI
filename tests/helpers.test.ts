import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkFigures } from '../server/research.js';
import { mayRunAlone } from '../server/rules.js';
import type { ToolCallRecord } from '../shared/types.js';

test('"work by itself" builds and tests alone, and asks before work or secrets can be lost', () => {
  for (const command of ['npm test', 'npm run build 2>&1 | tail -20', 'node --test tests/a.test.js', 'git status && git diff', 'git log --oneline -5', 'ls -la src > /dev/null', 'python3 -m pytest -q'])
    assert.ok(mayRunAlone(command), command);
  for (const command of ['rm src/app.ts', 'npm test && rm -f a.txt', 'mv a b', 'git commit -m x', 'git checkout main', 'git branch -d old', 'echo hi > src/app.ts', 'sed -i s/a/b/ x.ts', 'cat .env', 'printenv', 'env', 'cat config/secrets.json', '/bin/rm a'])
    assert.ok(!mayRunAlone(command), command);
});

test('the figures of a report are looked up in the sources beside them', () => {
  const sources = [{ text: 'The panel costs 1,290 dollars and lasts 25 years.' }, { text: 'It loses 0.5 percent a year, or 12 in all.' }];
  assert.deepEqual(checkFigures('It costs $1290 [1]. It lasts 25 years. [1]\nIt loses 0.5% a year [2].', sources), { checked: 3, missing: [] });
  assert.deepEqual(checkFigures('It costs $1,390 [1] and loses 12% [2]. It lasts 25 years [2].', sources), { checked: 3, missing: ['1390', '25'] });
  assert.deepEqual(checkFigures('Nobody said 77 here.', sources), { checked: 0, missing: [] });
});

test('helpers work side by side, only look, and one failure keeps the rest', async (t) => {
  const { runHelpers, readJobs } = await import('../server/helpers.js');
  const { store } = await import('../server/store.js');
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'u1-help-')));
  fs.writeFileSync(path.join(root, 'a.txt'), 'alpha is 41');
  let together = 0;
  let most = 0;
  const seen: any[] = [];
  const engine = http.createServer(async (request, response) => {
    let raw = '';
    for await (const part of request) raw += part;
    if (request.url !== '/api/chat') return void response.end('{}');
    together += 1;
    most = Math.max(most, together);
    await new Promise((resolve) => setTimeout(resolve, 60));
    together -= 1;
    const body = JSON.parse(raw);
    seen.push(body);
    const task = body.messages[1].content;
    const last = body.messages.at(-1).content;
    if (task.includes('break')) return void response.writeHead(500).end('no');
    const call = (name: string, args: object) => ({ content: '', tool_calls: [{ function: { name, arguments: args } }] });
    const message = task.includes('write')
      ? last.startsWith('Tool results') ? { content: 'I may not write.' } : call('write_file', { path: 'b.txt', content: 'x' })
      : last.startsWith('Tool results') ? { content: `Found: ${last.match(/alpha is \d+/)?.[0]}` } : call('read_file', { path: 'a.txt' });
    response.end(`${JSON.stringify({ message, done: true })}\n`);
  });
  await new Promise<void>((resolve) => engine.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    engine.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const settings = { ...store.getSettings(), ollamaUrl: `http://127.0.0.1:${(engine.address() as AddressInfo).port}`, contextLimit: 8192 as const };
  const conversation: any = { id: 'h1', title: '', model: 'm', mode: 'agent', workspacePath: root, messages: [], createdAt: 1, updatedAt: 1 };
  const jobs = [{ title: 'Read', task: 'What is alpha?' }, { title: 'Write', task: 'Please write a file' }, { task: 'break' }];
  const updates: ToolCallRecord[] = [];
  const { record } = await runHelpers({
    record: { id: 'r', conversationId: 'h1', messageId: 'm1', name: 'ask_helpers', args: { jobs }, status: 'running', requiresApproval: false, riskLevel: 'safe', summary: '', createdAt: 1 },
    conversation, settings, web: false, signal: new AbortController().signal, onUpdate: (item) => updates.push(item),
  });
  assert.equal(record.status, 'completed');
  assert.match(record.result!, /## Read\nFound: alpha is 41/);
  assert.match(record.result!, /## Write\nI may not write\./);
  assert.match(record.result!, /This helper failed/);
  assert.ok(!fs.existsSync(path.join(root, 'b.txt')));
  assert.ok(most >= 2, 'They run at the same time');
  assert.ok(updates.some((item) => /Read: Read a\.txt/i.test(item.result ?? '')), 'The person sees what each one does');
  assert.deepEqual(seen[0].tools.map((tool: any) => tool.function.name).sort(), ['list_files', 'read_file', 'search_files']);
  assert.deepEqual(conversation.messages, []);
  assert.equal(readJobs('[{"task":"x"}]').length, 1);
  assert.deepEqual(readJobs('nonsense'), []);
});
