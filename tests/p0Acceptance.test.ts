import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPrivateAddress } from '../server/addresses.ts';
import { assertSafeMcpUrl, isSafeMcpUrl } from '../server/security.ts';
import { inspectOutboundFlow, redactSensitiveText } from '../server/trustCenter.ts';

// Independent acceptance checks for P0 security requirements. Each test names the requirement it
// verifies, so the ledger audit (docs/phase0/ledger-audit.md) can tell an ID-specific test from a shared one.
// Secret-shaped strings are split so that no real-looking secret sits in the repository.

const join = (...parts: string[]) => parts.join('');

const SECRETS: Array<[string, string]> = [
  ['Stripe secret key', join('sk_live_', '51H8xYzAbCdEfGhIjKlMnOpQr')],
  ['Stripe restricted key', join('rk_test_', '51H8xYzAbCdEfGhIjKlMnOpQr')],
  ['Anthropic key', join('sk-ant-api03-', 'AbCdEfGhIjKlMnOpQrStUvWxYz012345')],
  ['OpenAI key', join('sk-proj-', 'AbCdEfGhIjKlMnOpQrStUvWx')],
  ['Google API key', join('AIza', 'SyA1234567890abcdefghijklmnopqrstuv')],
  ['Hugging Face token', join('hf_', 'AbCdEfGhIjKlMnOpQrStUvWxYz01234567')],
  ['Groq key', join('gsk_', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcd')],
  ['Slack bot token', join('xoxb-', '123456789012-1234567890123-AbCdEfGhIjKlMnOpQrStUvWx')],
  ['GitHub token', join('ghp_', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789')],
  ['AWS access key ID', join('AKIA', 'IOSFODNN7EXAMPLE')],
  ['AWS secret access key', join('aws_secret_access_key = ', 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY')],
  ['Discord webhook', join('https://discord.com/api/webhooks/', '123456789012345678/', 'AbCdEfGhIjKlMnOpQrStUvWxYz')],
  ['Slack webhook', join('https://hooks.slack.com/services/', 'T00000000/B00000000/', 'XXXXXXXXXXXXXXXXXXXXXXXX')],
  ['Postgres URL with password', join('postgres://admin:', 'SuperSecret123', '@db.example.com:5432/app')],
  ['PEM private key', '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----'],
];

test('U1-0135 U1-0121 the outbound gateway redacts every common secret format', () => {
  for (const [name, secret] of SECRETS) {
    const { redactedPreview, findings } = redactSensitiveText(`please use ${secret} for this`);
    assert.ok(findings.length >= 1, `${name} was not detected`);
    assert.ok(!redactedPreview.includes(secret), `${name} survived redaction`);
  }
});

test('U1-0135 ordinary text and public URLs are not mistaken for secrets', () => {
  for (const text of [
    'The meeting is at 10:30 on 2026-12-30 in room 4.',
    'See https://discord.com/channels/123/456 and https://example.com/docs',
    'postgres://db.example.com:5432/app has no password in it',
    'skeleton keys and sk-short are fine',
  ]) {
    assert.deepEqual(redactSensitiveText(text).findings, [], text);
  }
});

test('U1-0121 a cloud request that carries a secret is denied unless the person overrides it', () => {
  const payloadText = `deploy with ${join('sk_live_', '51H8xYzAbCdEfGhIjKlMnOpQr')}`;
  const denied = inspectOutboundFlow({ destination: 'api.example.com', isLocal: false, payloadText });
  assert.equal(denied.decision, 'deny');
  const local = inspectOutboundFlow({ destination: 'localhost', isLocal: true, payloadText });
  assert.notEqual(local.decision, 'deny', 'a model on this computer may see local secrets');
});

test('U1-0126 U1-0132 SSRF guard: addresses that hide a private IPv4 inside IPv6 are private', () => {
  for (const address of [
    '::ffff:127.0.0.1',
    '::ffff:a9fe:a9fe',
    '::127.0.0.1',
    '2002:a9fe:a9fe::',
    '2002:7f00:1::',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2',
    'fd00::1',
    'fe80::1',
    '::',
  ]) {
    assert.equal(isPrivateAddress(address), true, address);
  }
  for (const address of ['8.8.8.8', '2001:4860:4860::8888', '1.1.1.1']) {
    assert.equal(isPrivateAddress(address), false, address);
  }
});

test('U1-0131 connector URLs: metadata and private hosts are refused, also with a trailing dot', async () => {
  for (const url of [
    'http://169.254.169.254/latest/meta-data/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://metadata.google.internal./computeMetadata/v1/',
    'http://[2002:a9fe:a9fe::]/',
    'http://[::ffff:10.0.0.1]/',
    'http://192.168.1.1/',
    'file:///etc/passwd',
  ]) {
    assert.equal(isSafeMcpUrl(url), false, url);
  }
  assert.equal(isSafeMcpUrl('http://localhost:3000/mcp'), true, 'a local MCP server stays allowed');
  // A public name that resolves to a private address is refused (DNS rebinding).
  await assert.rejects(
    assertSafeMcpUrl('https://mcp.example.com/', async () => [{ address: '10.1.2.3', family: 4 }]),
  );
  await assert.rejects(
    assertSafeMcpUrl('https://mcp.example.com/', async () => [{ address: '2002:a00:1::', family: 6 }]),
  );
  const ok = await assertSafeMcpUrl('https://mcp.example.com/', async () => [{ address: '93.184.216.34', family: 4 }]);
  assert.equal(ok.hostname, 'mcp.example.com');
});
