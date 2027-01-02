import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { X509Certificate } from 'node:crypto';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const free = () => new Promise<number>((resolve) => { const s = net.createServer().listen(0, () => { const { port } = s.address() as net.AddressInfo; s.close(() => resolve(port)); }); });
const nearby = '127.0.0.1';

test('only addresses inside a home network count as nearby', async () => {
  process.env.AETHER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-near-'));
  const { isNearby } = await import('../server/phone.js');
  for (const address of ['192.168.1.4', '::ffff:10.0.0.9', '172.20.1.1']) assert.equal(isNearby(address), true, address);
  for (const address of ['8.8.8.8', '172.40.0.1', '2001:db8::1', '', '100.64.0.1']) assert.equal(isNearby(address), false, address);
});

test('a phone needs a code from the computer, and can only do what it is meant for', async (t) => {
  const [port, phonePort] = [await free(), await free()];
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-phone-'));
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const key = 'k'.repeat(64);
  const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], { cwd: root, env: { ...process.env, PORT: String(port), U1_PHONE_PORT: String(phonePort), AETHER_DATA_DIR: data, U1_DOOR_KEY: key }, stdio: 'pipe' });
  t.after(() => server.kill());
  const mac = async (route: string, method = 'GET', body?: object) =>
    (await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'X-U1-Key': key, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  for (let i = 0; i < 100; i += 1) if (await mac('/api/health').catch(() => undefined)) break; else await new Promise((done) => setTimeout(done, 100));

  let cookie = '';
  const phone = (route: string, body?: object, more: Record<string, string> = {}) =>
    new Promise<{ status: number; body: any; headers: import('node:http').IncomingHttpHeaders }>((resolve, reject) => {
      const host = `${nearby}:${phonePort}`;
      const request = https.request(`https://${host}${route}`, { method: body ? 'POST' : 'GET', rejectUnauthorized: false, headers: { cookie, 'user-agent': 'iPhone', ...(body ? { 'content-type': 'application/json', origin: `https://${host}` } : {}), ...more } }, (res) => {
        let text = '';
        const set = res.headers['set-cookie']?.[0];
        if (set) {
          assert.match(set, /HttpOnly; Secure; SameSite=Strict/);
          cookie = set.split(';')[0];
        }
        res.on('data', (part) => (text += part)).on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: text.startsWith('{') ? JSON.parse(text) : text }));
      });
      request.on('error', reject);
      request.end(body && JSON.stringify(body));
    });

  assert.equal((await mac('/api/phone')).on, false);
  await assert.rejects(phone('/phone/view'), 'nothing listens until it is switched on');
  const on = await mac('/api/phone', 'POST', { on: true });
  assert.equal(on.problem, undefined);
  assert.equal(on.on, true);
  const certificate = fs.readFileSync(path.join(data, 'phone.crt'));
  const identity = new X509Certificate(certificate);
  assert.equal(on.certificateFingerprint, identity.fingerprint256);
  assert.equal(fs.readFileSync(path.join(data, 'phone-cert-profile-v1'), 'utf8').trim(), identity.fingerprint256);
  assert.equal(identity.ca, false, 'nearby certificate is a TLS server leaf, not a CA');
  assert.ok(identity.keyUsage?.includes('1.3.6.1.5.5.7.3.1'), 'desktop certificate has Apple-required server-auth EKU');
  // Normal HTTPS hostname/authentication must work with the desktop certificate as trust anchor.
  const trustedStatus = await new Promise<number>((resolve, reject) => {
    const request = https.get(`https://${nearby}:${phonePort}/phone/view`, { ca: certificate, rejectUnauthorized: true }, (response) => {
      response.resume();
      resolve(response.statusCode!);
    });
    request.on('error', reject);
  });
  assert.equal(trustedStatus, 401, 'certificate verification must succeed but pairing is still required');
  assert.equal(fs.statSync(path.join(data, 'phone.pem')).mode & 0o777, 0o600);
  // An installed companion must start on this listener even before pairing.
  if (fs.existsSync(path.join(root, 'dist', 'phone.html'))) {
    const worker = await phone('/phone-sw.js');
    assert.equal(worker.status, 200);
    assert.match(worker.headers['content-type'] ?? '', /javascript/);
    assert.match(worker.body, /self[.]addEventListener/);
    assert.equal((await fetch(`http://127.0.0.1:${port}/phone-sw.js`)).status, 404);
    const manifest = await phone('/phone-manifest.webmanifest');
    assert.equal(manifest.status, 200);
    assert.match(manifest.headers['content-type'] ?? '', /^application\/manifest\+json/);
    assert.equal(manifest.body.start_url, '/phone.html');
    const home = await phone('/');
    const installed = await phone(manifest.body.start_url);
    assert.equal(installed.status, 200);
    assert.equal(installed.body, home.body);
    assert.match(installed.body, /U1 AI Companion/);
    assert.equal(installed.headers['cache-control'], 'no-store');
    assert.match(installed.headers['content-security-policy'] ?? '', /worker-src 'self'/);
    for (const icon of manifest.body.icons) {
      const image = await phone(icon.src);
      assert.equal(image.status, 200);
      assert.match(image.headers['content-type'] ?? '', /^image\/svg\+xml/);
    }
    for (const route of ['/index.html', '/u1-logo.svg']) assert.equal((await phone(route)).status, 404);
    assert.equal((await phone('/phone.html', undefined, { origin: 'https://example.com' })).status, 403);
  }
  assert.equal((await phone('/phone/view')).status, 401);
  assert.equal((await phone('/phone/pair', { code: '00000000' })).status, 400, 'no code is open');

  // Guessing closes the code.
  const first = (await mac('/api/phone/code', 'POST', {})).code.text;
  for (let i = 0; i < 5; i += 1) await phone('/phone/pair', { code: first === '11111111' ? '22222222' : '11111111' });
  assert.equal((await phone('/phone/pair', { code: first })).status, 400);

  const { text } = (await mac('/api/phone/code', 'POST', {})).code;
  assert.equal((await phone('/phone/pair', { code: text }, { origin: 'https://example.com' })).status, 403);
  assert.equal((await phone('/phone/pair', { code: text }, { host: `example.com:${phonePort}` })).status, 403);
  assert.equal((await phone('/phone/pair', { code: text })).status, 200);
  const kept = cookie;
  assert.equal((await phone('/phone/pair', { code: text })).status, 400, 'a code works once');
  const current = (await phone('/phone/view')).body;
  assert.equal(current.device, 'iPhone');
  assert.match(current.pairingId, /^[a-f0-9-]{36}$/);
  const stale = await phone('/phone/ask', { pairingId: '12345678-1234-4123-8123-123456789abc', chat: 'gone', text: 'old draft' });
  assert.equal(stale.status, 409);
  assert.equal((await phone('/phone/ask', { pairingId: current.pairingId, chat: 'gone', text: 'new draft' })).status, 404);
  assert.ok(!fs.readFileSync(path.join(data, 'phone.json'), 'utf8').includes(kept.split('=')[1]), 'only a fingerprint of the token is kept');

  // The rest of U1 is not there, not even with its key.
  for (const route of ['/api/state', '/api/settings', '/api/phone', '/phone/../api/state']) assert.equal((await phone(route, undefined, { 'x-u1-key': key })).status, 404, route);
  assert.equal((await phone('/phone/decide', { ids: ['nothing'], approved: true })).status, 404);

  const { id } = await mac('/api/conversations', 'POST', { title: 'From the Mac' });
  const view = (await phone(`/phone/view?chat=${id}`)).body;
  assert.equal(view.chat.title, 'From the Mac');
  assert.equal((await phone('/phone/ask', { chat: 'gone', text: 'Hello' })).status, 404);

  const [device] = (await mac('/api/phone')).devices;
  assert.equal(device.hash, undefined);
  await mac(`/api/phone/${device.id}`, 'DELETE');
  assert.equal((await phone('/phone/view')).status, 401, 'a removed phone is out at once');
  const off = await mac('/api/phone', 'POST', { on: false });
  assert.equal(off.certificateFingerprint, undefined);
  await assert.rejects(phone('/phone/view'));
  // The compliant generated certificate survives a normal listener restart.
  const resumed = await mac('/api/phone', 'POST', { on: true });
  assert.equal(resumed.certificateFingerprint, identity.fingerprint256);
  await mac('/api/phone', 'POST', { on: false });
  // A legacy/unprofiled certificate rotates; native clients must re-pair.
  fs.unlinkSync(path.join(data, 'phone-cert-profile-v1'));
  const upgraded = await mac('/api/phone', 'POST', { on: true });
  assert.match(upgraded.certificateFingerprint, /^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/);
  assert.notEqual(upgraded.certificateFingerprint, identity.fingerprint256);
  await mac('/api/phone', 'POST', { on: false });
});
