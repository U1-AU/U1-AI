import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { createServer as tcpServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONNECTOR_GROUPS, startsProgram, SUGGESTED_CONNECTORS } from '../shared/connectors.js';
import { MORE_PLUGINS } from '../src/lib/more.js';
import { ONLINE_SKILLS, parseSkill, SKILL_LIMIT, STARTER_BOTS } from '../src/lib/starters.js';
import { SUPERPOWERS } from '../src/lib/superpowers.js';

process.env.AETHER_DATA_DIR = mkdtempSync(join(tmpdir(), 'u1-more-data-'));
const { downloadSkill, fromRegistry, rank, readSkillLink } = await import('../server/directory.js');
const { readTarget } = await import('../server/connectors.js');

test('everything on offer is complete, has its own name and fits what the server accepts', () => {
  for (const names of [SUGGESTED_CONNECTORS, MORE_PLUGINS, STARTER_BOTS, ONLINE_SKILLS, SUPERPOWERS.map((skill) => ({ name: skill.id }))].map((list) => list.map((item) => item.name))) {
    assert.equal(new Set(names).size, names.length);
  }
  for (const item of SUGGESTED_CONNECTORS) {
    assert.ok(readTarget(item.target));
    assert.ok(CONNECTOR_GROUPS.includes(item.group!));
    assert.ok(!(item.signIn && (item.keys || startsProgram(item.target))), item.name);
  }
  for (const { name, description, instruction } of MORE_PLUGINS) assert.ok(name.length <= 60 && description.length <= 200 && instruction.length <= 2400);
  for (const { name, description, instructions } of STARTER_BOTS) assert.ok(name.length <= 60 && description.length <= 200 && instructions.length <= 12_000);
  for (const skill of ONLINE_SKILLS) assert.ok(readSkillLink(skill.link).file?.endsWith('/SKILL.md'));
});

test('an entry of the public directory becomes a command or an address, or is left out', () => {
  const base = { name: 'com.example/mcp', title: 'Example', description: 'Does things', version: '1.0.0' };
  assert.deepEqual(fromRegistry({ ...base, remotes: [{ type: 'streamable-http', url: 'https://mcp.example.com/mcp', headers: [{ name: 'Authorization', value: 'Bearer {token}', isRequired: true, description: 'Your token. Secret.' }] }] }), {
    name: 'Example',
    about: 'Does things',
    maker: 'example.com',
    page: undefined,
    target: 'https://mcp.example.com/mcp',
    keys: [{ name: 'Authorization', label: 'Your token', prefix: 'Bearer ' }],
  });
  const program = (more: object) => fromRegistry({ ...base, packages: [{ registryType: 'npm', identifier: '@example/mcp', version: '2.1.0', transport: { type: 'stdio' }, ...more }] });
  assert.equal(program({ packageArguments: [{ type: 'named', name: '--mode', value: 'read only' }] })?.target, "npx -y @example/mcp@2.1.0 --mode 'read only'");
  assert.equal(program({ registryType: 'pypi', identifier: 'example-mcp' })?.target, 'uvx example-mcp@2.1.0');
  assert.equal(program({ packageArguments: [{ type: 'positional', isRequired: true }] }), undefined, 'the person would have to fill in a value');
  assert.equal(program({ identifier: 'x; rm -rf ~' }), undefined);
  assert.equal(program({ registryType: 'oci' }), undefined);
  assert.equal(fromRegistry({ ...base, remotes: [{ type: 'streamable-http', url: 'https://{tenant}.example.com/mcp' }] }), undefined);
  assert.equal(fromRegistry({ ...base, title: undefined, remotes: [{ type: 'streamable-http', url: 'https://mcp.example.com' }] })?.name, 'example');
  const official = { name: 'Notion', about: '', target: '', maker: 'notion.com' };
  assert.ok(rank('notion', official) < rank('notion', { ...official, maker: 'notionfan.app' }));
});

test('links to skills are read, and only GitHub is asked', () => {
  assert.deepEqual(readSkillLink('https://github.com/a/b/blob/main/skills/x/SKILL.md'), { owner: 'a', repo: 'b', ref: 'main', file: 'skills/x/SKILL.md' });
  assert.deepEqual(readSkillLink('github.com/a/b.git'), { owner: 'a', repo: 'b', ref: 'HEAD', folder: '' });
  assert.deepEqual(readSkillLink('https://github.com/a/b/tree/main/skills'), { owner: 'a', repo: 'b', ref: 'main', folder: 'skills' });
  for (const bad of ['https://example.com/a/b', 'https://github.com/a', 'https://github.com.evil.com/a/b', 'nonsense']) {
    assert.throws(() => readSkillLink(bad), /github\.com/, bad);
  }
});

test('a link to a repository lists its skills', async (t) => {
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    asked.push(url);
    if (url.startsWith('https://raw.')) return new Response('', { status: 404 });
    const tree = ['README.md', 'skills/red-green/SKILL.md', 'other/x/SKILL.md'].map((path) => ({ path, type: 'blob' }));
    return Response.json({ tree });
  });
  assert.deepEqual(await downloadSkill('https://github.com/a/b/tree/main/skills'), { skills: [{ name: 'red green', link: 'https://github.com/a/b/blob/main/skills/red-green/SKILL.md' }] });
  assert.deepEqual(asked, ['https://raw.githubusercontent.com/a/b/main/skills/SKILL.md', 'https://api.github.com/repos/a/b/git/trees/main?recursive=1']);
  await assert.rejects(downloadSkill('https://github.com/a/b/tree/main/none'), /no skills at this link/);
});

test('a skill says when a part of it is missing', () => {
  const skill = parseSkill('---\nname: x\ndescription: >\n  Two lines\n  of text\nlicense: MIT\n---\nRun `scripts/go.py` first.', 'x.md');
  assert.equal(skill.description, 'Two lines of text');
  assert.match(skill.note!, /extra files/);
  const long = parseSkill('a'.repeat(SKILL_LIMIT + 1), 'long.md');
  assert.equal(long.instructions.length, SKILL_LIMIT);
  assert.match(long.note!, /end was left out/);
  assert.equal(parseSkill('Be kind.', 'kind.md').note, undefined);
});

const read = async (req: IncomingMessage) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw;
};
const freePort = async () => {
  const probe = tcpServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as { port: number };
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
};

test('a connector can be signed in to in the browser, stays signed in, and is forgotten', { timeout: 60000 }, async (t) => {
  const root = mkdtempSync(join(process.cwd(), '.tmp-u1-'));
  const port = await freePort();
  let pass = 'first-pass';
  let renewals = 0;
  let registered: any;
  let challenge = '';
  // A connector and its sign-in service in one
  const service = createServer(async (req, res) => {
    const here = `http://127.0.0.1:${(service.address() as { port: number }).port}`;
    const url = new URL(req.url!, here);
    const raw = await read(req);
    const json = (value: unknown, status = 200) => void res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
    if (url.pathname === '/details') return json({ resource: `${here}/mcp`, authorization_servers: [here] });
    if (url.pathname === '/.well-known/oauth-authorization-server') {
      return json({ issuer: here, authorization_endpoint: `${here}/authorize`, token_endpoint: `${here}/token`, registration_endpoint: `${here}/register`, response_types_supported: ['code'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] });
    }
    if (url.pathname === '/register') {
      registered = JSON.parse(raw);
      return json({ ...registered, client_id: 'u1' }, 201);
    }
    if (url.pathname === '/token') {
      const form = new URLSearchParams(raw);
      if (form.get('grant_type') === 'refresh_token' && form.get('refresh_token') === 'again') {
        renewals += 1;
        pass = 'second-pass';
      } else if (form.get('code') !== 'one-time' || createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== challenge) {
        return json({ error: 'invalid_grant' }, 400);
      }
      return json({ access_token: pass, refresh_token: 'again', token_type: 'Bearer', expires_in: 3600 });
    }
    if (url.pathname !== '/mcp') return void res.writeHead(404).end();
    if (req.headers.authorization !== `Bearer ${pass}`) return void res.writeHead(401, { 'WWW-Authenticate': `Bearer resource_metadata="${here}/details"` }).end();
    if (req.method !== 'POST') return void res.writeHead(405).end();
    const { id, method, params } = JSON.parse(raw);
    if (id === undefined) return void res.writeHead(202).end();
    if (method === 'initialize') return json({ jsonrpc: '2.0', id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'web', version: '1' } } });
    if (method === 'tools/list') return json({ jsonrpc: '2.0', id, result: { tools: [{ name: 'look', inputSchema: { type: 'object' } }] } });
    json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Unknown' } });
  }).listen(0, '127.0.0.1');
  await once(service, 'listening');
  const target = `http://127.0.0.1:${(service.address() as { port: number }).port}/mcp`;

  writeFileSync(join(root, 'state.json'), JSON.stringify({ settings: { defaultModel: 'example' }, conversations: [] }));
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    env: { ...process.env, PORT: String(port), AETHER_DATA_DIR: root, HOME: root },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit');
    }
    service.close();
    rmSync(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}/api/extensions/mcp`;
  const post = async (path: string, body: unknown = {}, method = 'POST') => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  for (let i = 0; i < 150; i += 1) {
    if (await fetch(`http://127.0.0.1:${port}/api/extensions`).then((r) => r.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const logins = join(root, 'connector-logins.json');

  const { id } = (await post('', { name: 'Web', target })).body.server;
  const refused = (await post(`/${id}/test`)).body.server;
  assert.equal(refused.needsSignIn, true);
  assert.equal(registered, undefined, 'a check alone does not make U1 known to the service');

  const page = new URL((await post(`/${id}/sign-in`)).body.page);
  challenge = page.searchParams.get('code_challenge')!;
  assert.equal(page.searchParams.get('redirect_uri'), `${base}/signed-in`);
  assert.equal(registered.client_name, 'U1 AI');

  const back = (state: string, code = 'one-time') => fetch(`${base}/signed-in?${new URLSearchParams({ code, state })}`);
  const forged = await back('made-up');
  assert.equal(forged.status, 400);
  assert.match(await forged.text(), /no longer waiting/);
  assert.equal(existsSync(logins) && /first-pass/.test(readFileSync(logins, 'utf8')), false);

  const state = page.searchParams.get('state')!;
  assert.match(await (await back(state)).text(), /You are signed in/);
  assert.equal((await back(state)).status, 400, 'a link works once');
  const seen = await (await fetch(`http://127.0.0.1:${port}/api/extensions`)).text();
  assert.match(seen, /"signedIn":true/);
  assert.doesNotMatch(seen, /first-pass|one-time/);
  assert.equal(statSync(logins).mode & 0o777, 0o600);

  // The pass runs out
  pass = 'expired-on-the-service';
  await post(`/${id}`, { enabled: false }, 'PATCH');
  await post(`/${id}`, { enabled: true }, 'PATCH');
  const renewed = (await post(`/${id}/test`)).body.server;
  assert.equal(renewed.status, 'online', renewed.lastError);
  assert.equal(renewals, 1);

  await post(`/${id}`, {}, 'DELETE');
  assert.doesNotMatch(readFileSync(logins, 'utf8'), /pass/);
});
