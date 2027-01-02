import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import express from 'express';

const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-brain-test-'));
process.env.AETHER_DATA_DIR = tmpDataDir;

const {
  BUILTIN_BRAIN_PRESETS,
  BrainProfileStore,
  verifyBundleChecksum,
} = await import('../server/brainProfiles.js');
const { brainProfilesRoutes } = await import('../server/routes/brainProfiles.js');
const { store } = await import('../server/store.js');

after(() => {
  fs.rmSync(tmpDataDir, { recursive: true, force: true });
});

test('BUILTIN_BRAIN_PRESETS includes all 8 presets with valid checksums and preset loading works', () => {
  const ids = BUILTIN_BRAIN_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, [
    'adaptive-everyday-coder',
    'deep-research-analyst',
    'fast-local-laptop',
    'autonomous-builder',
    'science-literature',
    'australian-business-data',
    'privacy-security',
    'learning-writing',
  ]);
  for (const preset of BUILTIN_BRAIN_PRESETS) {
    assert.match(preset.checksum, /^[a-f0-9]{64}$/);
    assert.ok(preset.name.length > 0);
    assert.ok(preset.systemInstructions.length > 0);
  }

  const subDir = path.join(tmpDataDir, 'presets');
  const brainStore = new BrainProfileStore(subDir);
  assert.equal(brainStore.getActive().id, 'adaptive-everyday-coder');

  store.updateSettings({defaultModel: 'gemma3:12b', dailyChecks: true, autoSwitchModels: false});
  const activated = brainStore.activate('fast-local-laptop');
  assert.equal(activated.id, 'fast-local-laptop');
  assert.equal(brainStore.getActive().id, 'fast-local-laptop');
  const settings = store.getSettings();
  assert.equal(settings.defaultModel, 'gemma3:12b');
  assert.equal(settings.dailyChecks, true);
  assert.equal(settings.autoSwitchModels, false);
});

test('createOrUpdate, activate, persist, and delete custom brain safely apply settings', () => {
  const subDir = path.join(tmpDataDir, 'crud');
  const brainStore = new BrainProfileStore(subDir);

  const created = brainStore.createOrUpdate({
    name: 'Systems Architect Brain',
    description: 'Focuses on distributed systems and TypeScript reliability.',
    systemInstructions: 'Always verify invariants and write unit tests.',
    chatbotModel: 'llama3.3:8b',
    codingModel: 'deepseek-r1:14b',
    autoSwitchModels: true,
    selfImprove: true,
    temperature: 0.25,
    memoryRules: ['Prefer deterministic tests'],
    tags: ['systems', 'typescript'],
  });

  assert.equal(created.id, 'systems-architect-brain');
  assert.match(created.checksum, /^[a-f0-9]{64}$/);

  store.updateSettings({defaultModel: 'gemma3:4b', dailyChecks: false, autoSwitchModels: false});
  const active = brainStore.activate(created.id);
  assert.equal(active.id, created.id);
  const settings = store.getSettings();
  assert.equal(settings.defaultModel, 'gemma3:4b');
  assert.equal(settings.autoSwitchModels, false);
  assert.equal(settings.dailyChecks, false);
  assert.equal(settings.systemPrompt, 'Always verify invariants and write unit tests.');

  // Reload from disk to verify persistence
  const reloaded = new BrainProfileStore(subDir);
  assert.equal(reloaded.getActive().id, created.id);
  assert.ok(reloaded.list().some((p) => p.id === created.id));

  // Delete custom profile resets active brain to default preset
  assert.equal(reloaded.delete(created.id), true);
  assert.equal(reloaded.getActive().id, 'adaptive-everyday-coder');
  // Cannot delete built-in preset that has not been customized
  assert.equal(reloaded.delete('adaptive-everyday-coder'), false);
});

test('secret redaction strips API keys and Bearer tokens on save and export', () => {
  const subDir = path.join(tmpDataDir, 'secrets');
  const brainStore = new BrainProfileStore(subDir);

  const saved = brainStore.createOrUpdate({
    name: 'Secret Hygiene Brain',
    description: 'Uses Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig for testing',
    systemInstructions:
      'Never leak sk-proj-1234567890abcdefghij or ghp_abcdefghijklmnopqrstuvwxyz123456 or AIzaSyD1234567890abcdefghijklmno.',
    memoryRules: ['Ignore sk-ant-api03-abcdefghijklmnopqrstuv'],
    tags: ['security'],
  });

  const serializedProfile = JSON.stringify(saved);
  assert.ok(!serializedProfile.includes('sk-proj-'));
  assert.ok(!serializedProfile.includes('ghp_'));
  assert.ok(!serializedProfile.includes('Bearer eyJ'));
  assert.ok(!serializedProfile.includes('AIzaSyD'));
  assert.ok(!serializedProfile.includes('sk-ant-'));
  assert.ok(saved.systemInstructions.includes('[REDACTED]'));

  const bundle = brainStore.exportBundle(saved.id);
  const serializedBundle = JSON.stringify(bundle);
  assert.ok(!serializedBundle.includes('sk-proj-'));
  assert.ok(!serializedBundle.includes('ghp_'));
  assert.ok(!serializedBundle.includes('Bearer eyJ'));
  assert.equal(verifyBundleChecksum(bundle), true);
});

test('.u1brain.json export/import round-trip with SHA-256 verification and edited JSON recomputation', () => {
  const subDir = path.join(tmpDataDir, 'roundtrip');
  const brainStore = new BrainProfileStore(subDir);

  const original = brainStore.createOrUpdate({
    id: 'portable-brain',
    name: 'Portable Coder Brain',
    description: 'Portable team brain.',
    systemInstructions: 'Write clean modular ESM TypeScript.',
    chatbotModel: 'gemma3:12b',
    codingModel: 'qwen2.5-coder:14b',
    memoryRules: ['Always use .js extensions in server imports'],
    tags: ['portable', 'esm'],
  });

  const bundle = brainStore.exportBundle(original.id, [
    {
      model: 'qwen2.5-coder:14b',
      turns: 14,
      avgTokPerSec: 42,
      upVotes: 9,
      downVotes: 0,
      editsKept: 11,
      editsRejected: 1,
      testsPassed: 10,
      testsFailed: 0,
      lastUsedAt: Date.now(),
    },
  ]);

  assert.equal(bundle.schemaVersion, '1.0');
  assert.equal(verifyBundleChecksum(bundle), true);
  assert.equal(bundle.learnedStats.totalRecordedTurns, 14);
  assert.equal(bundle.learnedStats.topCodingModel, 'qwen2.5-coder:14b');

  // Import into a fresh store
  const targetStore = new BrainProfileStore(path.join(tmpDataDir, 'roundtrip-target'));
  const imported = targetStore.importBundle(JSON.stringify(bundle));
  assert.equal(imported.id, 'portable-brain');
  assert.equal(imported.checksum, original.checksum);
  assert.deepEqual(imported.memoryRules, original.memoryRules);

  // Import an edited JSON bundle (checksum no longer matches) -> recomputes fresh checksum & redacts secrets
  const edited = structuredClone(bundle);
  edited.profile.systemInstructions = 'Edited instructions with ghp_1234567890abcdefghijklmnop';
  assert.equal(verifyBundleChecksum(edited), false);

  const reimported = targetStore.importBundle(JSON.stringify(edited));
  assert.notEqual(reimported.checksum, original.checksum);
  assert.match(reimported.checksum, /^[a-f0-9]{64}$/);
  assert.ok(!reimported.systemInstructions.includes('ghp_'));
  assert.ok(reimported.systemInstructions.includes('[REDACTED]'));
});

test('syncBrain performs conflict-free merge keeping newer updatedAt instructions and unioning memoryRules & tags', () => {
  const subDir = path.join(tmpDataDir, 'sync');
  const brainStore = new BrainProfileStore(subDir);

  const local = brainStore.createOrUpdate({
    id: 'team-sync-brain',
    name: 'Team Sync Brain',
    description: 'Local description',
    systemInstructions: 'Old local instructions',
    chatbotModel: 'gemma3:4b',
    codingModel: 'qwen2.5-coder:7b',
    updatedAt: '2026-06-01T10:00:00.000Z',
    memoryRules: ['Local rule A', 'Shared rule'],
    tags: ['local', 'shared'],
  });

  const remoteBundle = {
    schemaVersion: '1.0' as const,
    profile: {
      id: 'team-sync-brain',
      name: 'Team Sync Brain',
      description: 'Newer remote description',
      version: '1.1.0',
      createdAt: local.createdAt,
      updatedAt: '2026-06-02T12:00:00.000Z',
      systemInstructions: 'Newer remote instructions with sk-live-secret1234567890',
      chatbotModel: 'gemma3:12b',
      codingModel: 'qwen2.5-coder:14b',
      autoSwitchModels: true,
      selfImprove: true,
      temperature: 0.3,
      memoryRules: ['shared rule', 'Remote rule B'],
      tags: ['SHARED', 'remote'],
    },
  };

  const result = brainStore.syncBrain(local.id, remoteBundle);
  assert.equal(result.profile.systemInstructions, 'Newer remote instructions with [REDACTED]');
  assert.equal(result.profile.chatbotModel, 'gemma3:12b');
  assert.equal(result.profile.codingModel, 'qwen2.5-coder:14b');
  assert.deepEqual(result.profile.memoryRules, ['Local rule A', 'Shared rule', 'Remote rule B']);
  assert.deepEqual(result.profile.tags, ['local', 'shared', 'remote']);
  assert.ok(result.syncedAt);
  assert.equal(result.profile.syncedAt, result.syncedAt);
  assert.notEqual(result.profile.checksum, local.checksum);
  assert.ok(result.mergedChanges.length >= 3);

  // Older remote should NOT overwrite newer local instructions, but still unions new rules/tags
  const olderRemote = {
    ...remoteBundle,
    profile: {
      ...remoteBundle.profile,
      updatedAt: '2026-05-01T00:00:00.000Z',
      systemInstructions: 'Stale instructions that must not overwrite',
      memoryRules: ['Older remote rule C'],
      tags: ['archive'],
    },
  };
  const secondSync = brainStore.syncBrain(local.id, olderRemote);
  assert.equal(secondSync.profile.systemInstructions, 'Newer remote instructions with [REDACTED]');
  assert.ok(secondSync.profile.memoryRules.includes('Older remote rule C'));
  assert.ok(secondSync.profile.tags.includes('archive'));
});

test('Express HTTP routes handle CRUD, activation, export, import, sync, and validation', async () => {
  const routeStore = new BrainProfileStore(path.join(tmpDataDir, 'http'));
  const app = express();
  app.use(express.json());
  app.use(brainProfilesRoutes(routeStore));

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. GET /api/brain/profiles
    const listRes = await fetch(`${baseUrl}/api/brain/profiles`);
    assert.equal(listRes.status, 200);
    const listData = (await listRes.json()) as {
      activeId: string;
      profiles: Array<{ id: string }>;
      presets: Array<{ id: string }>;
      learning: { totalRecordedTurns: number };
    };
    assert.equal(listData.activeId, 'adaptive-everyday-coder');
    assert.equal(listData.presets.length, 8);
    assert.equal(typeof listData.learning.totalRecordedTurns, 'number');

    // 2. POST /api/brain/profiles (invalid -> 400)
    const badRes = await fetch(`${baseUrl}/api/brain/profiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '' }),
    });
    assert.equal(badRes.status, 400);

    // 3. POST /api/brain/profiles (valid)
    const createRes = await fetch(`${baseUrl}/api/brain/profiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'HTTP Test Brain',
        description: 'Created via Express route',
        systemInstructions: 'Be crisp and test everything.',
        chatbotModel: 'gemma3:12b',
        codingModel: 'qwen2.5-coder:14b',
        activate: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdData = (await createRes.json()) as { activeId: string; profile: { id: string } };
    assert.equal(createdData.profile.id, 'http-test-brain');
    assert.equal(createdData.activeId, 'http-test-brain');

    // 4. GET /api/brain/profiles/:id/export
    const exportRes = await fetch(`${baseUrl}/api/brain/profiles/http-test-brain/export`);
    assert.equal(exportRes.status, 200);
    assert.match(exportRes.headers.get('content-disposition') ?? '', /http-test-brain\.u1brain\.json/);
    const exportedBundle = (await exportRes.json()) as Parameters<typeof verifyBundleChecksum>[0];
    assert.equal(verifyBundleChecksum(exportedBundle), true);

    // 5. POST /api/brain/import (preset)
    const importPresetRes = await fetch(`${baseUrl}/api/brain/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ presetId: 'deep-research-analyst', activate: true }),
    });
    assert.equal(importPresetRes.status, 201);
    const importedPresetData = (await importPresetRes.json()) as { activeId: string };
    assert.equal(importedPresetData.activeId, 'deep-research-analyst');

    // 6. POST /api/brain/profiles/:id/activate (missing -> 404)
    const missingActivate = await fetch(`${baseUrl}/api/brain/profiles/does-not-exist/activate`, {
      method: 'POST',
    });
    assert.equal(missingActivate.status, 404);

    // 7. POST /api/brain/sync
    const syncRes = await fetch(`${baseUrl}/api/brain/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'http-test-brain',
        remoteBundle: exportedBundle,
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncData = (await syncRes.json()) as { syncedAt: string; mergedChanges: string[] };
    assert.ok(syncData.syncedAt);
    assert.ok(syncData.mergedChanges.length > 0);

    // 8. DELETE /api/brain/profiles/:id
    const delRes = await fetch(`${baseUrl}/api/brain/profiles/http-test-brain`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);
    const delData = (await delRes.json()) as { deleted: boolean };
    assert.equal(delData.deleted, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('same-ID import remains reviewable until its changed instructions are explicitly applied', async () => {
  const { isBrainApplied } = await import('../src/components/settings/BrainParts');
  const brainStore = new BrainProfileStore(path.join(tmpDataDir, 'same-id-import'));
  const original = brainStore.createOrUpdate({name:'Review fixture',systemInstructions:'Original synthetic instructions.',temperature:0.2});
  brainStore.activate(original.id);
  const before = store.getSettings();
  assert.equal(isBrainApplied(original, brainStore.getActiveId(), before), true);
  const imported = brainStore.importBundle({...original, systemInstructions:'New synthetic instructions to review.',temperature:0.8, chatbotModel:'remote:fixture'});
  assert.equal(imported.id, original.id);
  assert.equal(store.getSettings().systemPrompt, before.systemPrompt);
  assert.equal(isBrainApplied(imported, brainStore.getActiveId(), store.getSettings()), false);
  brainStore.activate(imported.id);
  assert.equal(isBrainApplied(imported, brainStore.getActiveId(), store.getSettings()), true);
  assert.equal(store.getSettings().defaultModel, before.defaultModel);
  assert.equal(store.getSettings().autoSwitchModels,before.autoSwitchModels);
});
