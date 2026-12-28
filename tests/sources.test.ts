import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { normalizeModelPullRef } from '../server/providers.js';
import {
  detectCompanionApps,
  HF_MEDIA_TASKS,
  importLocalGguf,
  normalizeGithubCloneUrl,
} from '../server/sources.js';

test('normalizeModelPullRef handles ollama URLs, CLI commands, and HF repos', () => {
  assert.equal(normalizeModelPullRef('ollama pull qwen3.5:9b'), 'qwen3.5:9b');
  assert.equal(normalizeModelPullRef('ollama run gemma3:4b'), 'gemma3:4b');
  assert.equal(normalizeModelPullRef('https://ollama.com/library/codestral:22b'), 'codestral:22b');
  assert.equal(normalizeModelPullRef('https://huggingface.co/owner/repo', 'Q4_K_M'), 'hf.co/owner/repo:Q4_K_M');
  assert.equal(normalizeModelPullRef('https://hf.co/owner/repo:Q8_0'), 'hf.co/owner/repo:Q8_0');
});

test('normalizeGithubCloneUrl permits clean public repos and blocks injection/paths', () => {
  assert.deepEqual(normalizeGithubCloneUrl('owner/my-app'), {
    url: 'https://github.com/owner/my-app.git',
    owner: 'owner',
    repo: 'my-app',
  });
  assert.deepEqual(normalizeGithubCloneUrl('https://github.com/U1-AU/U1-Ai.git'), {
    url: 'https://github.com/U1-AU/U1-Ai.git',
    owner: 'U1-AU',
    repo: 'U1-Ai',
  });
  assert.throws(() => normalizeGithubCloneUrl('--upload-pack=evil/repo'));
  assert.throws(() => normalizeGithubCloneUrl('http://127.0.0.1/a/b'));
  assert.throws(() => normalizeGithubCloneUrl('../etc/passwd'));
});

test('importLocalGguf rejects non-gguf files and paths outside home', async () => {
  await assert.rejects(() => importLocalGguf('/etc/hosts', 'bad-model'));
  await assert.rejects(() => importLocalGguf('/tmp/not-in-home.gguf', 'bad-model'));
  await assert.rejects(() => importLocalGguf(path.join(os.homedir(), 'missing-file-xyz.gguf'), 'bad-model'));
});

test('detectCompanionApps returns real list and HF_MEDIA_TASKS includes core modalities', () => {
  const apps = detectCompanionApps();
  assert.ok(apps.length >= 6);
  assert.ok(apps.some((a) => a.id === 'ollama'));
  assert.ok(apps.every((a) => typeof a.installed === 'boolean' && a.downloadUrl.startsWith('https://')));
  assert.ok(HF_MEDIA_TASKS.includes('text-to-image'));
  assert.ok(HF_MEDIA_TASKS.includes('text-to-speech'));
});
