import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import type { MemoryItem } from '../shared/types.js';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-learning-'));
process.env.AETHER_DATA_DIR = scratch;
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

const memories: MemoryItem[] = Array.from({ length: 90 }, (_, i) => ({
  id: String(i), category: 'style', text: 'Preference ' + i, source: 'manual', createdAt: i,
}));
fs.writeFileSync(path.join(scratch, 'state.json'), JSON.stringify({ settings: { autoLearnMemory: true }, memories }));
const { store, DEFAULT_SETTINGS } = await import('../server/store.js');
const { mayLearn, readLearned } = await import('../server/memory.js');

test('learning defaults off and previously saved opt-in and memories survive startup', () => {
  assert.equal(DEFAULT_SETTINGS.autoLearnMemory, false);
  assert.equal(store.getSettings().autoLearnMemory, true);
  assert.deepEqual(store.getMemories(), memories);
});

test('shared learning respects project scope, engine location and revocation', () => {
  const project = { id: 'demo', name: 'Demo', instructions: '' };
  const settings = { ...store.getSettings(), projects: [project] };
  assert.equal(mayLearn(settings, null), true);
  assert.equal(mayLearn(settings, project.id), true);
  assert.equal(mayLearn(settings, 'missing'), false);
  for (const scope of [{ isolated: true }, { localOnly: true }]) {
    assert.equal(mayLearn({ ...settings, projects: [{ ...project, ...scope }] }, project.id), false);
  }
  for (const url of ['https://example.org', 'invalid', 'file://localhost/']) {
    assert.equal(mayLearn({ ...settings, ollamaUrl: url }, null), false);
    assert.equal(mayLearn({ ...settings, provider: 'local_api', localApiUrl: url }, null), false);
  }
  assert.equal(mayLearn({ ...settings, autoLearnMemory: false }, project.id), false);
});

test('model suggestions cannot overwrite manually curated memories', () => {
  assert.deepEqual(readLearned('CHANGE 1: Prefer Svelte', memories, 'I now prefer Svelte'), []);
});
