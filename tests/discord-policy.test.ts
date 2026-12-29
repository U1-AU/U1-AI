import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const workflow = readFileSync(new URL('../.github/workflows/discord-sync.yml', import.meta.url), 'utf8');
const script = workflow.split("node <<'NODE'\n")[1].split('\n          NODE')[0];
const project = 'https://discord.com/api/webhooks/111/project-test';
const global = 'https://discord.com/api/webhooks/222/global-test';
const secret = 'PRIVATE_CONTENT_MUST_NOT_APPEAR';
const repo = { full_name: 'U1-AU/U1-AI', private: true };
async function run(kind: string, event: object) {
  const sent: {url: string; body: string}[] = [];
  const logs: string[] = [];
  const process = { env: { GITHUB_EVENT_PATH: 'fixture', GITHUB_EVENT_NAME: kind, PROJECT_WEBHOOK: project, GLOBAL_WEBHOOK: global }, exitCode: 0 };
  await vm.runInNewContext(script, {
    require: () => ({ readFileSync: () => JSON.stringify(event) }),
    process, console: { log: (s: string) => logs.push(s), error: (s: string) => logs.push(s) },
    AbortSignal, fetch: async (url: string, init: {body: string}) => { sent.push({ url, body: init.body }); return { ok: true }; },
  });
  assert.ok(!JSON.stringify({ sent, logs }).includes(secret));
  return { sent, exitCode: process.exitCode };
}

test('Private PR notifications exclude free text and never mirror globally', async () => {
  const { sent } = await run('pull_request', { repository: repo, action: 'closed', pull_request: { number: 7, merged: true, title: secret, body: secret, html_url: secret }, sender: { login: secret } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, project + '?wait=true');
  assert.equal(JSON.parse(sent[0].body).embeds[0].title, 'U1 AI · PR #7 Merged');
});

test('Public release mirrors metadata only; unknown visibility never mirrors', async () => {
  for (const [visibility, count] of [[false, 2], [undefined, 1]] as const) {
    const { sent } = await run('release', { repository: { ...repo, private: visibility }, action: 'published', release: { body: secret, tag_name: secret, name: secret, html_url: secret } });
    assert.equal(sent.length, count);
    assert.equal(JSON.parse(sent[0].body).embeds[0].url, 'https://github.com/U1-AU/U1-AI/releases');
  }
});

test('Push sends a validated commit reference, not source metadata or images', async () => {
  const { sent } = await run('push', { repository: repo, ref: 'refs/heads/main', after: 'a'.repeat(40), commits: [{ message: secret, added: [secret] }], images: [secret] });
  assert.equal(sent.length, 1);
  assert.equal(JSON.parse(sent[0].body).embeds[0].title, 'U1 AI · Main updated (aaaaaaa)');
  assert.equal((await run('push', { repository: repo, ref: 'refs/heads/main', after: secret })).sent.length, 0);
});

test('Unexpected events, malformed IDs and foreign repositories send nothing', async () => {
  assert.equal((await run('pull_request', { repository: repo, action: 'toString', pull_request: { number: 1 } })).sent.length, 0);
  assert.equal((await run('pull_request', { repository: repo, action: 'opened', pull_request: { number: secret } })).sent.length, 0);
  assert.equal((await run('release', { repository: { full_name: secret }, action: 'published' })).sent.length, 0);
});
