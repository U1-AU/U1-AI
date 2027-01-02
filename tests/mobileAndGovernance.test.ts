import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const FAKE_SECRETS = {
  openai: 'sk-proj-FakeOpenAIKey1234567890abcdef',
  github: 'ghp_FakeGitHubToken1234567890abcdef',
  google: 'AIzaSyFakeGoogleApiKey1234567890xyz',
  slack: 'xoxb-1234567890-9876543210-FakeSlackTok',
  discordWebhook: 'https://discord.com/api/webhooks/123456789012345678/FakeWebhookTokenAbcDef',
  postgres: 'postgres://u1user:SuperSecretPass@db.internal:5432/u1prod',
  bearer: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.FakePayload',
};

test('scripts/log-update.mjs --dry-run redacts secrets and emits valid JSON without network calls', () => {
  const stdout = execFileSync(
    process.execPath,
    [
      path.join(root, 'scripts', 'log-update.mjs'),
      '--project',
      'u1-ai',
      '--version',
      'v3.0.0',
      '--title',
      `Release check with ${FAKE_SECRETS.openai}`,
      '--added',
      `Webhook ${FAKE_SECRETS.discordWebhook} and token ${FAKE_SECRETS.github}`,
      '--changed',
      `DB ${FAKE_SECRETS.postgres} and ${FAKE_SECRETS.google}`,
      '--fixed',
      `Slack ${FAKE_SECRETS.slack} and ${FAKE_SECRETS.bearer}`,
      '--source',
      'Antigravity',
      '--dry-run',
    ],
    { cwd: root, encoding: 'utf8' },
  );

  for (const [label, secret] of Object.entries(FAKE_SECRETS)) {
    assert.equal(stdout.includes(secret), false, `log-update leaked ${label}`);
  }
  assert.match(stdout, /\[REDACTED\]/);

  const parsed = JSON.parse(stdout);
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.project, 'u1-ai');
  assert.equal(parsed.version, 'v3.0.0');
  assert.equal(Array.isArray(parsed.payload.embeds), true);
  assert.equal(parsed.payload.embeds[0].fields.length, 3);
  assert.match(parsed.payload.embeds[0].title, /\[REDACTED\]/);
});

test('scripts/log-update.mjs gracefully no-ops when DISCORD_WEBHOOK_PROJECT is unset and supports --from-git', () => {
  const cleanEnv = { ...process.env };
  delete cleanEnv.DISCORD_WEBHOOK_PROJECT;
  delete cleanEnv.DISCORD_WEBHOOK_MIRROR;

  const noopOut = execFileSync(
    process.execPath,
    [path.join(root, 'scripts', 'log-update.mjs'), '--from-git', '--repo', root, '--source', 'Antigravity'],
    { cwd: root, env: cleanEnv, encoding: 'utf8' },
  );
  assert.match(noopOut, /DISCORD_WEBHOOK_PROJECT is unset/i);

  const gitDry = execFileSync(
    process.execPath,
    [path.join(root, 'scripts', 'log-update.mjs'), '--from-git', '--repo', root, '--dry-run'],
    { cwd: root, env: cleanEnv, encoding: 'utf8' },
  );
  const parsed = JSON.parse(gitDry);
  assert.equal(parsed.dryRun, true);
  assert.ok(parsed.version.length >= 7);
});

test('scripts/log-prompt.mjs --dry-run redacts secrets and does not mutate docs/prompt-log.md', () => {
  const promptLogPath = path.join(root, 'docs', 'prompt-log.md');
  const before = fs.readFileSync(promptLogPath, 'utf8');

  const stdout = execFileSync(
    process.execPath,
    [
      path.join(root, 'scripts', 'log-prompt.mjs'),
      '--project',
      'u1-ai',
      '--title',
      `Test prompt ${FAKE_SECRETS.github}`,
      '--prompt',
      `Keys: ${FAKE_SECRETS.openai} ${FAKE_SECRETS.google} ${FAKE_SECRETS.slack} ${FAKE_SECRETS.discordWebhook} ${FAKE_SECRETS.postgres} ${FAKE_SECRETS.bearer}`,
      '--tool',
      'Antigravity',
      '--result',
      `Verified redaction of ${FAKE_SECRETS.discordWebhook}`,
      '--dry-run',
    ],
    { cwd: root, encoding: 'utf8' },
  );

  for (const [label, secret] of Object.entries(FAKE_SECRETS)) {
    assert.equal(stdout.includes(secret), false, `log-prompt leaked ${label}`);
  }
  assert.match(stdout, /\[REDACTED\]/);
  assert.match(stdout, /^## \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC — Test prompt \[REDACTED\]/m);
  assert.match(stdout, /- \*\*Tool:\*\* Antigravity/);
  assert.match(stdout, /- \*\*Outcome:\*\* Verified redaction of \[REDACTED\]/);

  const after = fs.readFileSync(promptLogPath, 'utf8');
  assert.equal(after, before, '--dry-run must not mutate docs/prompt-log.md');

  // Verify non-dry-run writing to an isolated temporary file also redacts cleanly
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-prompt-log-'));
  const tmpLog = path.join(tmpDir, 'prompt-log.md');
  try {
    execFileSync(
      process.execPath,
      [
        path.join(root, 'scripts', 'log-prompt.mjs'),
        '--title',
        'Temp write test',
        '--prompt',
        `Secret: ${FAKE_SECRETS.openai}`,
        '--file',
        tmpLog,
      ],
      { cwd: root, encoding: 'utf8' },
    );
    const written = fs.readFileSync(tmpLog, 'utf8');
    assert.equal(written.includes(FAKE_SECRETS.openai), false);
    assert.match(written, /Secret: \[REDACTED\]/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('public/phone-sw.js strictly bypasses /api/* and handles offline navigation gracefully', async () => {
  const swSource = fs.readFileSync(path.join(root, 'public', 'phone-sw.js'), 'utf8');

  const listeners = new Map<string, Array<(event: any) => void>>();
  const cacheStore = new Map<string, Map<string, Response>>();
  const deletedKeys: string[] = [];

  const getCache = (name: string) => {
    let bucket = cacheStore.get(name);
    if (!bucket) {
      bucket = new Map();
      cacheStore.set(name, bucket);
    }
    return {
      async addAll(urls: string[]) {
        for (const u of urls) bucket!.set(u, new Response(`cached:${u}`, { status: 200 }));
      },
      async put(req: { url: string } | string, res: Response) {
        const key = typeof req === 'string' ? req : new URL(req.url).pathname;
        bucket!.set(key, res);
      },
      async match(req: { url: string } | string) {
        const key = typeof req === 'string' ? req : new URL(req.url).pathname;
        return bucket!.get(key);
      },
    };
  };

  // Seed both stale caches to confirm branding refresh purges old versions.
  cacheStore.set('u1-phone-shell-v1', new Map([['/phone.html', new Response('old')]]));
  cacheStore.set('u1-phone-shell-v2', new Map([['/u1-mark.svg', new Response('old logo')]]));
  cacheStore.set('u1-phone-shell-v3', new Map([['/u1-mark.svg', new Response('prior logo')]]));

  let failNetwork = false;
  const sandboxSelf: any = {
    location: { origin: 'https://192.168.1.50:48443' },
    addEventListener(type: string, fn: (event: any) => void) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
  };

  const cachesApi = {
    open: async (name: string) => getCache(name),
    keys: async () => Array.from(cacheStore.keys()),
    delete: async (key: string) => {
      deletedKeys.push(key);
      return cacheStore.delete(key);
    },
    match: async (req: { url: string } | string) => {
      const key = typeof req === 'string' ? req : new URL(req.url).pathname;
      for (const bucket of cacheStore.values()) {
        if (bucket.has(key)) return bucket.get(key);
      }
      return undefined;
    },
  };

  const context = vm.createContext({
    self: sandboxSelf,
    caches: cachesApi,
    URL,
    Response,
    fetch: async () => {
      if (failNetwork) throw new Error('offline');
      return new Response('<html>online</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    },
  });

  vm.runInContext(swSource, context);

  // Run install & activate lifecycle
  for (const type of ['install', 'activate']) {
    for (const fn of listeners.get(type) ?? []) {
      let pending: Promise<unknown> | undefined;
      fn({ waitUntil: (p: Promise<unknown>) => { pending = p; } });
      await pending;
    }
  }
  assert.ok(deletedKeys.includes('u1-phone-shell-v1'), 'activate should purge stale v1 cache');
  assert.ok(deletedKeys.includes('u1-phone-shell-v2'), 'activate should purge stale v2 branding cache');
  assert.ok(deletedKeys.includes('u1-phone-shell-v3'), 'activate should purge prior branding cache');
  assert.ok(cacheStore.has('u1-phone-shell-v4'), 'install should populate v4 cache');

  const dispatchFetch = (pathname: string, options: { method?: string; mode?: string; accept?: string } = {}) => {
    let responded: Promise<Response> | null = null;
    const event = {
      request: {
        method: options.method ?? 'GET',
        mode: options.mode ?? 'cors',
        url: `https://192.168.1.50:48443${pathname}`,
        headers: { get: (name: string) => (name.toLowerCase() === 'accept' ? options.accept ?? '' : null) },
      },
      respondWith(promise: Promise<Response>) {
        responded = promise;
      },
    };
    for (const fn of listeners.get('fetch') ?? []) fn(event);
    return responded;
  };

  // /api/* and /phone/* API routes must NEVER be intercepted or cached
  for (const apiPath of ['/api', '/api/health', '/api/state', '/api/settings', '/phone/view', '/phone/ask']) {
    assert.equal(dispatchFetch(apiPath), null, `SW must strictly bypass ${apiPath}`);
  }

  for (const route of ['/phone/view', '/api/state', '/?key=demo', '/other.html', '/private.svg', '/assets/app.js?token=demo']) {
    assert.equal(dispatchFetch(route, { mode: 'navigate', accept: 'text/html' }), null, route);
  }
  assert.equal(dispatchFetch('/phone.html', { method: 'POST', mode: 'navigate' }), null);
  assert.equal(dispatchFetch('/phone-manifest.webmanifest', { method: 'POST' }), null);

  // Offline navigation falls back to cached /phone.html
  failNetwork = true;
  const offlineCachedNav = dispatchFetch('/phone.html', { mode: 'navigate', accept: 'text/html' });
  assert.ok(offlineCachedNav, 'navigation request should be handled by SW');
  const cachedResp = await offlineCachedNav;
  assert.equal(cachedResp.status, 200);
  assert.equal(await cachedResp.text(), 'cached:/phone.html');

  // Offline navigation with empty cache falls back gracefully to inline offline HTML shell
  cacheStore.clear();
  const offlineBareNav = dispatchFetch('/', { mode: 'navigate', accept: 'text/html' });
  assert.ok(offlineBareNav);
  const bareResp = await offlineBareNav;
  assert.equal(bareResp.status, 503);
  assert.match(bareResp.headers.get('content-type') || '', /text\/html/);
  assert.match(await bareResp.text(), /Offline/i);
});

test('.github/workflows/mac-package.yml supports conditional Developer ID + notarytool and preserves ad-hoc fallback & SHA-256 checks', () => {
  const workflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'mac-package.yml'), 'utf8');

  // Pinned runner & action versions preserved
  assert.match(workflow, /runs-on:\s*macos-15-intel/);
  assert.match(workflow, /uses:\s*actions\/checkout@v7/);
  assert.match(workflow, /uses:\s*actions\/setup-node@v7/);
  assert.match(workflow, /uses:\s*actions\/upload-artifact@v7/);
  assert.match(workflow, /uses:\s*actions\/download-artifact@v8/);

  // Secrets passed cleanly via env:
  assert.match(workflow, /MACOS_CERT_P12:\s*\$\{\{\s*secrets\.MACOS_CERT_P12\s*\}\}/);
  assert.match(workflow, /MACOS_CERT_PASSWORD:\s*\$\{\{\s*secrets\.MACOS_CERT_PASSWORD\s*\}\}/);
  assert.match(workflow, /APPLE_ID:\s*\$\{\{\s*secrets\.APPLE_ID\s*\}\}/);
  assert.match(workflow, /APPLE_TEAM_ID:\s*\$\{\{\s*secrets\.APPLE_TEAM_ID\s*\}\}/);
  assert.match(workflow, /APPLE_APP_SPECIFIC_PASSWORD:\s*\$\{\{\s*secrets\.APPLE_APP_SPECIFIC_PASSWORD\s*\}\}/);

  // Conditional Apple Developer ID signing + notarytool + stapler
  assert.match(workflow, /Developer ID Application/);
  assert.match(workflow, /xcrun notarytool submit/);
  assert.match(workflow, /xcrun stapler staple/);

  // Verified ad-hoc fallback preserved when secrets are absent
  assert.match(workflow, /codesign --force --deep --sign - "\$APP_PATH"/);
  assert.match(workflow, /codesign --verify --deep --strict "\$APP_PATH"/);

  // Electron SHA-256 verification preserved (Wave 14 moved the download into scripts/assemble-mac-app.sh)
  assert.match(workflow, /scripts\/assemble-mac-app\.sh/);
  const assemble = fs.readFileSync(path.join(root, 'scripts', 'assemble-mac-app.sh'), 'utf8');
  assert.match(assemble, /shasum -a 256 "\$ZIP_PATH"/);
  assert.match(assemble, /Electron SHA-256 mismatch/);
  assert.match(assemble, /4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e/);
  assert.match(assemble, /5f24b6b10fdc4c40ca1ff4927cc4f7f29a3743f63230a4970d10c282f5b8ab2f/);
  // The release refuses an Intel build that does not open and serve its window
  assert.match(workflow, /scripts\/smoke-mac-app\.sh "\$APP_PATH"/);

  // Never echoes secrets
  assert.equal(/echo[^\n]*\$(?:MACOS_CERT_P12|MACOS_CERT_PASSWORD|APPLE_APP_SPECIFIC_PASSWORD)/.test(workflow), false);
});

test('src/phone/Phone.tsx includes PWA install, offline queue, SHA-256 PIN lock, and zero forbidden copy', async () => {
  const source = fs.readFileSync(path.join(root, 'src', 'phone', 'Phone.tsx'), 'utf8');

  assert.match(source, /beforeinstallprompt/);
  assert.match(source, /Install App/);
  assert.match(source, /u1:phone:offline-queue/);
  assert.match(source, /u1:phone:pin-hash/);
  assert.match(source, /navigator\.onLine/);
  assert.match(source, /crypto\.subtle/);
  assert.equal(/PLANET U1|Ask U1/i.test(source), false, 'Must not contain PLANET U1 or Ask U1 copy');

  const { hashPhonePin } = await import('../src/phone/Phone.tsx');
  const pin = '246810';
  const expected = crypto.createHash('sha256').update(`u1:phone:pin:${pin}`).digest('hex');
  const digest = await hashPhonePin(pin);
  assert.equal(digest, expected);
  assert.equal(digest.length, 64);
  assert.notEqual(digest, pin);
});

test('offline sync requires a confirmed matching phone pairing, including after reconnect', async () => {
  const { messagesForPairing } = await import('../src/phone/Phone.tsx');
  const draft = { id: 'draft', text: 'local', queuedAt: 1 };
  const queue = [draft, { ...draft, id: 'a', pairingId: 'first' }, { ...draft, id: 'b', pairingId: 'second' }];
  assert.deepEqual(messagesForPairing(queue, undefined), []);
  assert.deepEqual(messagesForPairing(queue, 'third'), []);
  assert.deepEqual(messagesForPairing(queue, 'second'), [queue[2]]);
  assert.deepEqual(messagesForPairing(queue, 'first'), [queue[1]]);
});
