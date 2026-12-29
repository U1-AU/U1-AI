import test from 'node:test';
import assert from 'node:assert/strict';
import { applySecurityHeaders, assertSafeMcpUrl, isSafeMcpUrl, isAllowedHostHeader } from '../server/security.js';
import { assessCommandRisk } from '../server/risk.js';
import { isSensitiveFile } from '../server/workspace.js';
import { isOpen, modelTags, searchesOnly } from '../shared/modelTags.js';
import { pickSmartModel } from '../src/lib/smartRouter.js';
import type { InstalledModel } from '../shared/types.js';

test('SSRF guard allows loopback + public HTTPS and blocks metadata/LAN', () => {
  assert.equal(isSafeMcpUrl('http://127.0.0.1:3001/mcp'), true);
  assert.equal(isSafeMcpUrl('http://localhost:8080/mcp'), true);
  assert.equal(isSafeMcpUrl('https://mcp.example.com/rpc'), true);
  assert.equal(isSafeMcpUrl('http://169.254.169.254/latest/meta-data'), false);
  assert.equal(isSafeMcpUrl('http://metadata.google.internal/'), false);
  assert.equal(isSafeMcpUrl('http://192.168.1.10/admin'), false);
  assert.equal(isSafeMcpUrl('http://10.0.0.5/internal'), false);
  assert.equal(isSafeMcpUrl('http://172.16.0.4/internal'), false);
  assert.equal(isSafeMcpUrl('http://0.0.0.0:4321/'), false);
  assert.equal(isSafeMcpUrl('file:///etc/passwd'), false);
  for (const host of ['[::ffff:169.254.169.254]', '[::ffff:10.0.0.1]', '[fd12::1]', '[feb0::1]', '100.64.0.1', '127.0.0.2']) {
    assert.equal(isSafeMcpUrl(`https://${host}/`), false, host);
  }
  assert.equal(isSafeMcpUrl('https://[2606:4700::1111]/mcp'), true);
});

test('MCP DNS-rebinding guard rejects public hostnames resolving to private or metadata IPs', async () => {
  await assert.rejects(
    assertSafeMcpUrl('https://rebind.example.com/mcp', async () => [{ address: '169.254.169.254', family: 4 }]),
    /private|local/i,
  );
  await assert.rejects(
    assertSafeMcpUrl('https://rebind.example.com/mcp', async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.5', family: 4 },
    ]),
    /private|local/i,
  );
  await assert.rejects(
    assertSafeMcpUrl('https://rebind.example.com/mcp', async () => [{ address: '127.0.0.1', family: 4 }]),
    /private|local/i,
  );
  const okPublic = await assertSafeMcpUrl('https://mcp.example.com/rpc', async () => [{ address: '93.184.216.34', family: 4 }]);
  assert.equal(okPublic.hostname, 'mcp.example.com');
  const okLocal = await assertSafeMcpUrl('http://127.0.0.1:3001/mcp', async () => {
    throw new Error('should not DNS-lookup explicit loopback');
  });
  assert.equal(okLocal.hostname, '127.0.0.1');
});

test('Security headers enforce frame-ancestors none and form-action self without breaking Canvas srcDoc', () => {
  const headers = new Map<string, string>();
  const fakeRes = {
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
    },
    removeHeader(name: string) {
      headers.delete(name.toLowerCase());
    },
  } as unknown as Parameters<typeof applySecurityHeaders>[0];
  applySecurityHeaders(fakeRes);
  const csp = headers.get('content-security-policy') ?? '';
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /form-action 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'self'/);
});

test('DNS rebinding Host guard permits only local hosts', () => {
  assert.equal(isAllowedHostHeader('127.0.0.1:4321', 4321), true);
  assert.equal(isAllowedHostHeader('localhost:4321', 4321), true);
  assert.equal(isAllowedHostHeader('evil-rebind.example.com:4321', 4321), false);
});

test('Sensitive file & dangerous command guards catch secrets and risky commands', () => {
  assert.equal(isSensitiveFile('.env'), true);
  assert.equal(isSensitiveFile('id_ed25519'), true);
  assert.equal(isSensitiveFile('src/App.tsx'), false);
  assert.equal(assessCommandRisk('sudo rm -rf /').riskLevel, 'danger');
  assert.equal(assessCommandRisk('ls -la').riskLevel, 'modify');
});

test('Model tags tell embedding, standard and changed models apart', () => {
  const ids = (name: string) => modelTags({ name }).map((tag) => tag.id);
  const changed = (name: string) => isOpen(modelTags({ name }));
  assert.equal(changed('qwen3.5:4b'), false);
  assert.ok(searchesOnly(modelTags({ name: 'nomic-embed-text:latest' })));
  assert.ok(changed('AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF'));
  assert.ok(ids('0bserverx/Qwen3.8-27B-Heretic-Abliterated-GGUF').includes('heretic'));
  assert.ok(ids('0bserverx/Qwen3.8-27B-Heretic-Abliterated-GGUF').includes('abliterated'));
  assert.ok(changed('user/model-jailbroken'));
});

const model = (name: string, gb: number, more: Partial<InstalledModel> = {}): InstalledModel => ({ name, sizeBytes: gb * 1e9, modifiedAt: '', loaded: false, capabilities: ['tools'], ...more });
const route = (prompt: string, installed: InstalledModel[], more: Partial<Parameters<typeof pickSmartModel>[0]> = {}) =>
  pickSmartModel({ prompt, attachments: [], mode: 'chat', installed, currentModel: '', memoryBytes: 32 * 2 ** 30, powerSource: 'AC', cpuSpeedLimit: 100, ...more }).model;

test('Auto picks by what a model can do, not by its name', () => {
  const search = model('nomic-embed-text:latest', 0.3, { capabilities: ['embedding'] });
  const older = [search, model('qwen3.5:4b', 3.3), model('qwen3.5:9b', 6.6, { capabilities: ['tools', 'vision'] }), model('qwen3-coder:30b', 18, { capabilities: ['tools', 'moe'] })];
  assert.equal(route('Refactor this TypeScript API', older), 'qwen3-coder:30b');
  assert.equal(route('hi', older), 'qwen3.5:4b');
  assert.equal(route('What is this?', older, { attachments: [{ kind: 'image' } as never] }), 'qwen3.5:9b');

  // Models that came out after this was written
  const newer = [search, model('qwen4:35b-a3b', 22, { capabilities: ['tools', 'vision', 'thinking'] }), model('qwen3.8:27b', 17), model('gemma4:26b', 18), model('qwen3.5:4b', 3.3)];
  assert.equal(route('Compare these two pricing strategies step by step', newer), 'qwen4:35b-a3b');
  assert.equal(route('Fix the bug in this Python script', newer), 'qwen4:35b-a3b');
  assert.equal(route('hi', newer), 'qwen3.5:4b');
  // On battery a large model that uses all of itself is too slow.
  assert.equal(route('Fix the bug in this Python script', [newer[2], newer[4]], { powerSource: 'Battery' }), 'qwen3.5:4b');
  // It never sends a message to another company, or starts a model that doesn't fit.
  assert.equal(route('Prove this', [model('big:480b', 0, { remote: true }), model('claude', 0, { cloud: 'anthropic' }), newer[4]]), 'qwen3.5:4b');
  assert.equal(route('Prove this', [model('huge:120b', 70), newer[4]]), 'qwen3.5:4b');
  assert.equal(route('hi', [search], { currentModel: 'mine' }), 'mine');
});
