import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pullOllamaModel } from '../server/providers.js';
import { downloadManager } from '../server/downloads.js';
import { isHaltedRequest, installEmergencyHalt } from '../server/emergencyHalt.js';
import { EmergencyStopController } from '../server/trustCenter.js';
import { runSimulationBacktest } from '../server/tradingLab.js';
import { localAddress } from '../shared/localPreview.js';
import { checkRelease, installedRelease } from '../server/releaseCheck.js';
import { GithubAutoUpdater } from '../server/githubAutoUpdate.js';
import type { AppSettings } from '../shared/types.js';

test('Ollama requires a final success, including after 100% progress, and consumes an unterminated last record', async (t) => {
  const settings = { provider: 'ollama', ollamaUrl: 'http://localhost:11434' } as AppSettings;
  let body = '';
  t.mock.method(globalThis, 'fetch', async () => new Response(body));
  const pull = () => pullOllamaModel(settings, 'example', () => {}, new AbortController().signal);
  await assert.rejects(pull(), /confirmed success/);
  body = '{"status":"downloading","completed":100,"total":100}\n';
  await assert.rejects(pull(), /confirmed success/);
  body += '{"status":"success"}';
  await pull();
  body += '\n{"error":"checksum mismatch"}';
  await assert.rejects(pull(), /checksum mismatch/);
  body = '{"status":"success"}\n';
  await pull();
  assert.throws(() => downloadManager.start({ ...settings, blockOutside: true }, 'example'), /blocked/);
});

test('emergency halt reaches scheduled jobs and downloads, including case and trailing slash variations', () => {
  const events: string[] = [];
  const stop = new EmergencyStopController();
  installEmergencyHalt(stop, {
    stopTurns: () => {}, stopJobs: () => {}, stopCommands: () => {},
    stopTasks: () => { events.push('tasks'); }, stopDownloads: () => { events.push('downloads'); },
  });
  stop.engage('test', 'local');
  assert.deepEqual(events.sort(), ['downloads', 'tasks']);
  for (const route of ['MODELS/pull/start/', 'models/pull', 'voice/transcribe', 'bots/build-from-prompt', 'studio/tasks/a/run']) {
    assert.equal(isHaltedRequest('POST', '/api/' + route), true);
  }
  assert.equal(isHaltedRequest('POST', '/api/models/downloads/cancel/'), false);
});

test('preview allows local dev servers and rejects credentials, off-machine hosts and the U1 port', () => {
  assert.equal(localAddress('localhost:3000/demo?a=b', '4321'), 'http://localhost:3000/demo?a=b');
  assert.equal(localAddress('http://[::1]:8080/', '4321'), 'http://[::1]:8080/');
  for (const addr of ['user:pass@localhost:8000', 'localhost.evil.test', '127.0.0.1:4321', 'file://localhost/a', 'https://localhost@evil.test']) {
    assert.equal(localAddress(addr, '4321'), undefined);
  }
});

test('paper trading rejects impossible prices and duplicate bars before producing results', () => {
  const bar = { time: 1, open: 5, high: 7, low: 3, close: 6 };
  assert.throws(() => runSimulationBacktest([bar, bar], []), /Duplicate/);
  assert.throws(() => runSimulationBacktest([{ ...bar, close: 8 }], []), /price range/);
});

test('standalone Mac checks the exact processor asset and provenance without staging git updates', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-release-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(installedRelease(root), undefined);
  const installed = 'a'.repeat(40);
  fs.writeFileSync(path.join(root, 'build-stamp.json'), JSON.stringify({ kind: 'electron-release', sourceCommit: installed }));
  const local = installedRelease(root, 'x64')!;
  assert.equal(local.installed, installed);
  const latest = 'b'.repeat(40);
  const asset = { name: 'U1-Ai-macos-x64.zip', state: 'uploaded', digest: 'sha256:' + 'd'.repeat(64) };
  const data = { tag_name: 'latest', body: 'Release notes\nBuilt from commit `' + latest + '`.\n', assets: [asset] };
  const request = async (input: Parameters<typeof fetch>[0]) => {
    assert.equal(String(input), 'https://api.github.com/repos/U1-AU/U1-AI/releases/tags/latest');
    return Response.json(data);
  };
  const release = await checkRelease(local, request);
  assert.equal(release.latest, latest);
  await assert.rejects(checkRelease({ ...local, arch: 'arm64' }, request), /no complete/);
  data.tag_name = 'v3.1.0';
  await assert.rejects(checkRelease(local, request), /no complete/);
  data.tag_name = 'latest';
  const body = data.body;
  data.body += `Built from commit \`${'c'.repeat(40)}\`.\n`;
  await assert.rejects(checkRelease(local, request), /no complete/);
  data.body = body;
  asset.digest = 'broken';
  await assert.rejects(checkRelease(local, request), /no complete/);
  let prepared = false;
  const updater = new GithubAutoUpdater({
    getSettings: () => ({ blockOutside: false, autoUpdateFromGithub: true, autoInstallUpdates: true }),
    hasActiveTurns: () => false, runCheck: async () => {},
    getReport: () => ({ release, news: ['Mac release'], missed: [], packages: [], changes: [] }),
    prepareUpdate: () => { prepared = true; },
  });
  assert.equal((await updater.checkNow('manual')).state, 'update_available');
  assert.equal(prepared, false);
});

test('a direct offline bot request creates exactly one saved bot and returns a complete chat response with no model call', async (t) => {
  const { chatRoutes } = await import('../server/routes/chat.js');
  const { store } = await import('../server/store.js');
  const { EventEmitter } = await import('node:events');
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => { calls.push(String(url)); throw new Error('Unexpected fetch'); });
  const before = store.getExtras().bots.length;
  const chunks: string[] = [];
  await new Promise<void>((resolve, reject) => {
    const req = { method: 'POST', url: '/api/chat/stream', headers: {}, body: {
      content: 'Create a science bot that reviews published research', mode: 'chat', webResearch: false,
    } };
    const res = Object.assign(new EventEmitter(), {
      setHeader() {}, write(data: string) { chunks.push(data); }, end() { resolve(); },
    });
    chatRoutes(req as never, res as never, reject);
  });
  const events = chunks.map(line => JSON.parse(line.slice(6)));
  const done = events.find(event => event.type === 'done');
  assert.equal(done.message.streaming, false);
  assert.match(done.message.content, /Saved to Bots/);
  assert.equal(store.getExtras().bots.length, before + 1);
  assert.ok(store.getExtras().bots.some(bot => bot.id === done.createdBot.id));
  assert.deepEqual(calls, []);
});
