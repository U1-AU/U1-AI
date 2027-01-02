import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { redactForCloud } from '../server/cloudGuard.ts';

// U1-0121 U1-0135: secrets in a chat never reach a model that runs online.
const join = (...parts: string[]) => parts.join('');
const stripe = join('sk_live_', '51H8xYzAbCdEfGhIjKlMnOpQr');
const github = join('ghp_', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789');

test('U1-0121 U1-0135 secrets are removed from every message before a cloud model sees them', () => {
  const { messages, redacted } = redactForCloud([
    { role: 'system', content: 'You are helpful.' },
    { role: 'user', content: `Deploy with ${stripe} please` },
    { role: 'assistant', content: 'Running it', tool_calls: [{ function: { name: 'run', arguments: { command: `GITHUB_TOKEN=${github} npm publish`, nested: [{ env: stripe }] } } }] },
    { role: 'tool', content: `postgres://admin:${join('Super', 'Secret123')}@db.example.com/app` },
  ]);
  assert.equal(redacted, 4);
  const sent = JSON.stringify(messages);
  assert.ok(!sent.includes(stripe));
  assert.ok(!sent.includes(github));
  assert.ok(!sent.includes('SuperSecret123'));
  assert.match(messages[1].content, /Deploy with \[REDACTED:API_KEY\] please/);
  assert.equal(messages[0].content, 'You are helpful.');
});

test('U1-0135 ordinary conversation passes through unchanged', () => {
  const input = [{ role: 'user' as const, content: 'What time is it in Melbourne? Call 0412 345 678.' }];
  const { messages, redacted } = redactForCloud(input);
  assert.equal(redacted, 0);
  assert.strictEqual(messages[0], input[0]);
});

test('U1-0121 the filter sits on the path every online model takes', () => {
  const source = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'server', 'providers.ts'), 'utf8');
  const body = source.slice(source.indexOf('export async function streamProviderChat'));
  assert.match(body, /if \(modelTransportLeavesComputer\(params\.model, params\.settings\)\) \{\s*const \{ messages, redacted \} = redactForCloud\(params\.messages\)/);
  assert.ok(body.indexOf('redactForCloud') < body.indexOf('countedCloudChat(params)'), 'redaction happens before the request');
});

test('remote compatible and Ollama endpoints redact even ordinary model names; only true loopback is local', async()=>{
 const { modelTransportLeavesComputer } = await import('../server/limits.js');
 const settings={provider:'local_api' as const,localApiUrl:'https://gateway.example.invalid',ollamaUrl:'http://127.0.0.1:11434'};
 assert.equal(modelTransportLeavesComputer('plain-model',settings),true);
 assert.equal(modelTransportLeavesComputer('local',settings),true);
 assert.equal(modelTransportLeavesComputer('plain-model',{...settings,localApiUrl:'http://127.0.0.1:9999'}),false);
 assert.equal(modelTransportLeavesComputer('plain-model',{...settings,provider:'ollama',ollamaUrl:'https://gateway.example.invalid'}),true);
});
