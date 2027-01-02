#!/usr/bin/env node
import { parseArgs, stripVTControlCharacters } from 'node:util';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';

const port = Number(process.env.U1_PORT || 4321);
const base = 'http://127.0.0.1:' + port + '/api/';
/** The key that U1 made when it started. It is in the app's data folder, or in this project's when U1 runs from here. */
function key() {
  const places = [
    process.env.AETHER_DATA_DIR,
    resolve(homedir(), 'Library/Application Support/Aether/data'),
    resolve(dirname(fileURLToPath(import.meta.url)), 'data'),
  ].filter(Boolean);
  const files = places.map((place) => resolve(place, 'door.key')).filter((file) => existsSync(file));
  // The last one that started is the one that runs.
  files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!files.length) throw new Error('Start U1 AI first.');
  return readFileSync(files[0], 'utf8').trim();
}
const safe = (text) => stripVTControlCharacters(String(text)).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');
async function request(route, body) {
  const result = await fetch(base + route, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', 'X-U1-Key': key() },
    body: body && JSON.stringify(body),
  });
  if (!result.ok)
    throw new Error((await result.json().catch(() => ({}))).error ?? 'Request failed: ' + result.status);
  return result;
}

async function readTurn(response) {
  if (!response.headers.get('content-type')?.includes('event-stream'))
    return (await response.json()).conversation;
  let pending = '';
  let latest;
  for await (const data of response.body.pipeThrough(new TextDecoderStream())) {
    pending += data;
    const frames = pending.split('\n\n');
    pending = frames.pop();
    for (const frame of frames) {
      if (!frame.startsWith('data:')) continue;
      const event = JSON.parse(frame.slice(5));
      if (event.type === 'token') process.stdout.write(safe(event.delta));
      if (event.type === 'error') throw new Error(event.error);
      if (event.type === 'tool_call') console.error('\n' + safe(event.toolCall.summary));
      if (event.type === 'snapshot') latest = event.conversation;
      if (event.type === 'done') {
        console.log();
        return event.conversation;
      }
    }
  }
  // A turn that was stopped, or that only applied a decision, ends with a snapshot.
  if (latest && !latest.messages.some((message) => message.streaming)) return latest;
  throw new Error('Stream closed before completion');
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      model: { type: 'string' },
      folder: { type: 'string' },
      resume: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  const [command, ...words] = positionals;
  if (values.help || !command) {
    console.log(
      'u1 ask|plan|code [--model name] [--folder path] [--resume id] "prompt"\nu1 list\nu1 open\nPlan and code use the current folder by default. Code asks before changes. Prompts and results are saved in local chat history.',
    );
    return;
  }
  if (command === 'open') {
    const url = `http://127.0.0.1:${port}/?key=${encodeURIComponent(key())}`;
    if (process.platform === 'win32') execFileSync('rundll32.exe', ['url.dll,FileProtocolHandler', url]);
    else execFileSync(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
    return;
  }
  if (command === 'list') {
    const rows = await (await request('conversations')).json();
    for (const row of rows) console.log(safe(row.id + '  ' + row.title));
    return;
  }
  const mode = new Map([
    ['ask', 'chat'],
    ['plan', 'plan'],
    ['code', 'agent'],
  ]).get(command);
  if (!mode) throw new Error('Use ask, plan, code, list or open.');
  let content = words.join(' ');
  if (!content && !process.stdin.isTTY) for await (const data of process.stdin) content += data;
  if (!content.trim()) throw new Error('Supply a prompt.');
  const workspacePath = command === 'ask' ? null : resolve(values.folder || '.');
  if (values.resume) {
    const rows = await (await request('conversations')).json();
    const current = rows.find((c) => c.id === values.resume);
    if (!current) throw new Error('Unknown session.');
    if (
      current.messages.some((m) => m.streaming || m.toolCalls?.some((t) => t.status === 'pending_approval'))
    )
      throw new Error('Finish the active turn in the app first.');
  }
  let conv = await readTurn(
    await request('chat/stream', {
      conversationId: values.resume,
      model: values.model,
      content,
      mode,
      workspacePath,
      webResearch: false,
      selfCritique: false,
    }),
  );
  console.error('Session ' + safe(conv.id));
  for (;;) {
    const tool = conv.messages.flatMap((m) => m.toolCalls ?? []).find((t) => t.status === 'pending_approval');
    if (!tool) return;
    if (!process.stdin.isTTY || !process.stderr.isTTY) {
      console.error('Approval pending in U1 AI. No action taken.');
      process.exitCode = 2;
      return;
    }
    console.error(
      safe(JSON.stringify({ folder: conv.workspacePath, name: tool.name, args: tool.args }, null, 2)),
    );
    if (tool.diff) console.error(safe(tool.diff));
    const rl = createInterface({ input: process.stdin, output: process.stderr });
    let approved = false;
    try {
      approved = (await rl.question('Type yes to approve this action: ')) === 'yes';
    } finally {
      rl.close();
    }
    conv = await readTurn(
      await request('approvals/' + encodeURIComponent(tool.id), { approved, continueTurn: approved }),
    );
    if (!approved) return;
  }
}
main().catch((error) => {
  console.error(safe(error.cause?.code === 'ECONNREFUSED' ? 'Start U1 AI first.' : error.message));
  process.exitCode = 1;
});
