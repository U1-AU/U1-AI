import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFusionPlan, recommendModels } from '../server/fusion.js';
import type { AppSettings, HardwareProfile, InstalledModel, ModelPerformanceStat } from '../shared/types.js';

const hardware: HardwareProfile = {
  hostname: 'test-mac',
  modelIdentifier: 'MacBookPro16,1',
  modelName: 'MacBook Pro',
  arch: 'x64',
  platform: 'darwin',
  osVersion: '15.0',
  cpuModel: 'Intel Core i9',
  cpuCores: 8,
  totalRamBytes: 32 * 1024 ** 3,
  gpuSummary: [],
  diskTotalBytes: 1000 * 1024 ** 3,
  diskFreeBytes: 500 * 1024 ** 3,
  computer: { kind: 'mac', ramGB: 32, appleSilicon: false },
} as HardwareProfile;

const baseSettings: AppSettings = {
  provider: 'ollama',
  ollamaUrl: 'http://127.0.0.1:11434',
  localApiUrl: 'http://127.0.0.1:1234/v1',
  defaultModel: 'qwen3.5:9b',
  temperature: 0.4,
  contextLimit: 0,
  enableThinking: true,
  commandSandbox: true,
  blockOutside: false,
  autoLearnMemory: false,
  webResearchEnabled: false,
  selfCritiqueEnabled: false,
  autoDiscoveryEnabled: false,
  autoUpdateModels: false,
  workspacePath: null,
  recentWorkspaces: [],
  projects: [],
} as AppSettings;

const models: InstalledModel[] = [
  { name: 'qwen3.5:9b', sizeBytes: 6 * 1024 ** 3, modifiedAt: '', capabilities: ['tools', 'vision'] },
  { name: 'qwen3-coder:30b', sizeBytes: 18 * 1024 ** 3, modifiedAt: '', capabilities: ['tools'] },
  { name: 'nomic-embed-text:latest', sizeBytes: 300 * 1024 ** 2, modifiedAt: '', capabilities: ['embedding'] },
  { name: 'anthropic:claude-sonnet-4-5', sizeBytes: 0, modifiedAt: '', cloud: true, capabilities: ['tools', 'vision'] },
  { name: 'huge-model:120b', sizeBytes: 70 * 1024 ** 3, modifiedAt: '', capabilities: ['tools'] },
];

const stats: ModelPerformanceStat[] = [
  { model: 'qwen3-coder:30b', turns: 10, avgTokPerSec: 12, upVotes: 5, downVotes: 0, lastUsedAt: 1, testsPassed: 4, testsFailed: 1 },
];

test('recommendModels enforces local-only privacy and RAM fit and excludes embedding models', () => {
  const rec = recommendModels('local-only', { installed: models, stats, hardware, settings: baseSettings });
  assert.equal(rec.cloudAllowed, false);
  assert.ok(rec.candidates.every((c) => c.local));
  assert.ok(!rec.candidates.some((c) => c.model.includes('embed')));
  assert.ok(!rec.candidates.some((c) => c.model.includes('huge-model')));
  assert.ok(rec.excludedCount >= 3);
});

test('recommendModels ranks coding specialist first for coding mode', () => {
  const rec = recommendModels('coding', {
    installed: models,
    stats,
    hardware,
    settings: { ...baseSettings, blockOutside: true },
  });
  assert.equal(rec.selected?.model, 'qwen3-coder:30b');
  assert.equal(rec.cloudAllowed, false);
});

test('buildFusionPlan blocks explicit cloud model when project is localOnly', () => {
  const plan = buildFusionPlan({
    goal: 'Audit authentication middleware',
    stages: [
      { role: 'plan', model: 'qwen3.5:9b' },
      { role: 'security-review', model: 'anthropic:claude-sonnet-4-5' },
    ],
    settings: baseSettings,
    project: { id: 'p1', name: 'Private', instructions: '', localOnly: true, isolated: true },
    installed: models,
    stats,
    hardware,
    includeFiles: true,
    includeMemory: true,
  });
  assert.equal(plan.privacyBoundary, 'local-only');
  assert.equal(plan.hasBlockedStage, true);
  assert.equal(plan.stages[0].destination, 'local');
  assert.equal(plan.stages[0].blockedReason, null);
  assert.equal(plan.stages[1].destination, 'cloud');
  assert.match(plan.stages[1].blockedReason ?? '', /privacy policy/i);
  assert.ok(!plan.stages[0].sharedCategories.some((c) => /memories/i.test(c)));
});
