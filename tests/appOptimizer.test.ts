import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import {
  analyzeAppOptimization,
  analyzeBuildBundle,
  applySafeOptimization,
  FORBIDDEN_SAFE_KEYS,
  type AppOptimizationReport,
} from '../server/appOptimizer.js';
import { appOptimizerRoutes } from '../server/routes/appOptimizer.js';
import { DEFAULT_SETTINGS } from '../server/store.js';
import type { AppSettings, ModelPerformanceStat } from '../shared/types.js';

const GB = 1024 ** 3;

function makeTempDir(t: { after: (fn: () => void) => void }, prefix = 'u1-opt-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...overrides,
  };
}

test('analyzeBuildBundle handles missing and empty dist directories gracefully', (t) => {
  const missing = analyzeBuildBundle(path.join(os.tmpdir(), `non-existent-dist-${Date.now()}`));
  assert.equal(missing.built, false);
  assert.equal(missing.totalFiles, 0);
  assert.equal(missing.totalBytes, 0);
  assert.equal(missing.oversizedChunks.length, 0);
  assert.ok(missing.recommendations.length > 0);

  const emptyDir = makeTempDir(t, 'u1-opt-empty-');
  const empty = analyzeBuildBundle(emptyDir);
  assert.equal(empty.built, false);
  assert.equal(empty.totalFiles, 0);
  assert.equal(empty.totalBytes, 0);
});

test('analyzeBuildBundle measures real JS/CSS/font breakdown, top 5 chunks, and >500 KB oversized chunks', (t) => {
  const distDir = makeTempDir(t, 'u1-opt-dist-');
  const assetsDir = path.join(distDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });

  fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><html></html>');
  fs.writeFileSync(path.join(assetsDir, 'vendor-heavy.js'), Buffer.alloc(620 * 1024, 65)); // 620 KB (> 500 KB)
  fs.writeFileSync(path.join(assetsDir, 'app.js'), Buffer.alloc(180 * 1024, 66)); // 180 KB
  fs.writeFileSync(path.join(assetsDir, 'main.css'), Buffer.alloc(48 * 1024, 67)); // 48 KB
  fs.writeFileSync(path.join(assetsDir, 'inter.woff2'), Buffer.alloc(32 * 1024, 68)); // 32 KB
  fs.writeFileSync(path.join(assetsDir, 'extra-1.js'), Buffer.alloc(20 * 1024, 69));
  fs.writeFileSync(path.join(assetsDir, 'extra-2.js'), Buffer.alloc(10 * 1024, 70));

  const analysis = analyzeBuildBundle(distDir);
  assert.equal(analysis.built, true);
  assert.equal(analysis.totalFiles, 7);
  assert.equal(analysis.breakdown.jsBytes, (620 + 180 + 20 + 10) * 1024);
  assert.equal(analysis.breakdown.cssBytes, 48 * 1024);
  assert.equal(analysis.breakdown.fontBytes, 32 * 1024);
  assert.equal(analysis.topChunks.length, 5);
  assert.equal(analysis.topChunks[0]?.file, 'assets/vendor-heavy.js');
  assert.equal(analysis.oversizedChunks.length, 1);
  assert.equal(analysis.oversizedChunks[0]?.file, 'assets/vendor-heavy.js');
  assert.ok(analysis.recommendations.some((r) => r.includes('500 KB')));
});

test('analyzeAppOptimization differentiates low-RAM (8 GB) vs high-RAM (64 GB) profiles accurately', (t) => {
  const distDir = makeTempDir(t, 'u1-opt-profile-');
  fs.writeFileSync(path.join(distDir, 'app.js'), Buffer.alloc(120 * 1024, 65));

  const lowRamSettings = makeSettings({
    maxParallelTurns: 4,
    contextLimit: 32768,
    workloadProfile: 'focused',
    effort: 'high',
    autoSwitchModels: false,
    dailyChecks: false,
    autoUpdateFromGithub: false,
  });

  const lowRamStats: ModelPerformanceStat[] = [
    {
      model: 'qwen3.5:14b',
      turns: 10,
      avgTokPerSec: 8.5,
      upVotes: 2,
      downVotes: 4,
      lastUsedAt: Date.now(),
    },
  ];

  const lowReport = analyzeAppOptimization({
    settings: lowRamSettings,
    modelStats: lowRamStats,
    totalRamBytes: 8 * GB,
    cpuCores: 4,
    distDir,
    installedModels: [{ name: 'qwen3.5:14b', sizeBytes: 9 * GB }],
  });

  assert.equal(lowReport.hardware.recommendedQuantization, 'Q4_K_M');
  assert.equal(lowReport.hardware.recommendedMaxParallelTurns, 1);
  assert.equal(lowReport.hardware.recommendedContextLimit, 8192);
  assert.equal(lowReport.safePatch.maxParallelTurns, 1);
  assert.equal(lowReport.safePatch.contextLimit, 8192);
  assert.equal(lowReport.safePatch.workloadProfile, 'quiet');
  assert.equal(lowReport.safePatch.effort, 'low');
  assert.equal(lowReport.safePatch.autoSwitchModels, true);
  assert.equal(lowReport.safePatch.dailyChecks, true);
  assert.equal(lowReport.pillars.models.metrics.oversizedLocalModels, 1);
  assert.equal(lowReport.pillars.responses.metrics.measuredAvgTokPerSec, 8.5);
  assert.ok(lowReport.overallScore < 75);

  const highRamSettings = makeSettings({
    maxParallelTurns: 4,
    contextLimit: 65536,
    workloadProfile: 'focused',
    effort: 'high',
    autoSwitchModels: true,
    dailyChecks: true,
    autoUpdateFromGithub: true,
  });

  const highRamStats: ModelPerformanceStat[] = [
    {
      model: 'qwen3.5:32b',
      turns: 20,
      avgTokPerSec: 42.5,
      upVotes: 9,
      downVotes: 1,
      lastUsedAt: Date.now(),
    },
  ];

  const highReport = analyzeAppOptimization({
    settings: highRamSettings,
    modelStats: highRamStats,
    totalRamBytes: 64 * GB,
    cpuCores: 16,
    distDir,
    installedModels: [{ name: 'qwen3.5:32b', sizeBytes: 20 * GB }],
  });

  assert.equal(highReport.hardware.recommendedQuantization, 'Q8_0');
  assert.equal(highReport.hardware.recommendedMaxParallelTurns, 4);
  assert.equal(highReport.hardware.recommendedContextLimit, 65536);
  assert.equal(highReport.safePatchKeys.length, 0);
  assert.equal(highReport.pillars.responses.metrics.measuredAvgTokPerSec, 42.5);
  assert.equal(highReport.pillars.responses.metrics.learnedWinRatePct, 90);
  assert.equal(highReport.overallScore, 100);
});

test('safety guarantee: safePatch and applySafeOptimization NEVER modify forbidden safety/spend keys', (t) => {
  const distDir = makeTempDir(t, 'u1-opt-safety-');
  const settings = makeSettings({
    blockOutside: true,
    dailyLimit: 5,
    monthlyLimit: 50,
    askBeforeRead: true,
    commandSandbox: true,
    maxParallelTurns: 4,
    contextLimit: 65536,
    fastMode: true,
  });

  const report = analyzeAppOptimization({
    settings,
    modelStats: [],
    totalRamBytes: 8 * GB,
    cpuCores: 4,
    distDir,
  });

  for (const forbidden of FORBIDDEN_SAFE_KEYS) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(report.safePatch, forbidden),
      false,
      `safePatch must never include ${forbidden}`,
    );
  }

  // Even if someone passes forbidden keys directly to applySafeOptimization, they must be stripped.
  const attempted = applySafeOptimization(settings, {
    ...report.safePatch,
    blockOutside: false,
    dailyLimit: 9999,
    monthlyLimit: 9999,
    askBeforeRead: false,
    commandSandbox: false,
  });

  for (const forbidden of FORBIDDEN_SAFE_KEYS) {
    assert.equal(Object.prototype.hasOwnProperty.call(attempted.nextPatch, forbidden), false);
    assert.equal(Object.prototype.hasOwnProperty.call(attempted.previousSnapshot, forbidden), false);
    assert.equal(attempted.appliedKeys.includes(forbidden), false);
  }
});

test('applySafeOptimization and revert round-trip restores original settings cleanly', () => {
  const original = makeSettings({
    maxParallelTurns: 4,
    contextLimit: 32768,
    workloadProfile: 'focused',
    effort: 'high',
    autoSwitchModels: false,
  });

  const { previousSnapshot, nextPatch, appliedKeys } = applySafeOptimization(original, {
    maxParallelTurns: 1,
    contextLimit: 8192,
    workloadProfile: 'quiet',
    effort: 'low',
    autoSwitchModels: true,
  });

  assert.equal(appliedKeys.length, 5);
  const tuned: AppSettings = { ...original, ...nextPatch };
  assert.equal(tuned.maxParallelTurns, 1);
  assert.equal(tuned.contextLimit, 8192);
  assert.equal(tuned.workloadProfile, 'quiet');
  assert.equal(tuned.effort, 'low');
  assert.equal(tuned.autoSwitchModels, true);

  const reverted: AppSettings = { ...tuned, ...previousSnapshot };
  assert.deepEqual(reverted, original);
});

test('appOptimizerRoutes serves /api/optimizer/report, /apply, and /revert end-to-end', async (t) => {
  const distDir = makeTempDir(t, 'u1-opt-routes-');
  fs.writeFileSync(path.join(distDir, 'bundle.js'), Buffer.alloc(600 * 1024, 71));

  let currentSettings = makeSettings({
    maxParallelTurns: 4,
    contextLimit: 32768,
    workloadProfile: 'focused',
    effort: 'high',
    autoSwitchModels: false,
    dailyChecks: false,
    blockOutside: false,
    dailyLimit: 10,
    monthlyLimit: 100,
    commandSandbox: true,
  });

  const app = express();
  app.use(express.json());
  app.use(
    appOptimizerRoutes({
      getSettings: () => ({ ...currentSettings }),
      updateSettings: (patch) => {
        currentSettings = { ...currentSettings, ...patch };
        return { ...currentSettings };
      },
      getModelStats: () => [
        {
          model: 'qwen3.5:4b',
          turns: 6,
          avgTokPerSec: 28.4,
          upVotes: 4,
          downVotes: 1,
          lastUsedAt: Date.now(),
        },
      ],
      totalRamBytes: () => 8 * GB,
      cpuCores: () => 4,
      distDir: () => distDir,
      listInstalledModels: async () => [{ name: 'qwen3.5:4b', sizeBytes: 3 * GB }],
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;

  // 1) GET /api/optimizer/report
  const reportRes = await fetch(`${base}/api/optimizer/report`);
  assert.equal(reportRes.status, 200);
  const reportData = (await reportRes.json()) as AppOptimizationReport & { canRevert: boolean };
  assert.equal(reportData.canRevert, false);
  assert.equal(reportData.bundle.built, true);
  assert.equal(reportData.bundle.oversizedChunks.length, 1);
  assert.ok(reportData.safePatchKeys.includes('maxParallelTurns'));

  // 2) POST /api/optimizer/apply
  const applyRes = await fetch(`${base}/api/optimizer/apply`, { method: 'POST' });
  assert.equal(applyRes.status, 200);
  const applyData = (await applyRes.json()) as {
    applied: string[];
    report: AppOptimizationReport;
    canRevert: boolean;
  };
  assert.equal(applyData.canRevert, true);
  assert.ok(applyData.applied.includes('maxParallelTurns'));
  assert.equal(currentSettings.maxParallelTurns, 1);
  assert.equal(currentSettings.contextLimit, 8192);
  // Safety keys untouched
  assert.equal(currentSettings.dailyLimit, 10);
  assert.equal(currentSettings.monthlyLimit, 100);
  assert.equal(currentSettings.commandSandbox, true);

  // A later manual change must survive undo.
  currentSettings = { ...currentSettings, contextLimit: 16384 };
  // 3) POST /api/optimizer/revert
  const revertRes = await fetch(`${base}/api/optimizer/revert`, { method: 'POST' });
  assert.equal(revertRes.status, 200);
  const revertData = (await revertRes.json()) as {
    reverted: boolean;
    skipped: string[];
    report: AppOptimizationReport;
    canRevert: boolean;
  };
  assert.equal(revertData.reverted, true);
  assert.equal(revertData.canRevert, false);
  assert.equal(currentSettings.maxParallelTurns, 4);
  assert.equal(currentSettings.contextLimit, 16384);
  assert.ok(revertData.skipped.includes('contextLimit'));
  assert.equal(currentSettings.autoSwitchModels, false);

  // 4) Second revert returns reverted: false
  const revertAgainRes = await fetch(`${base}/api/optimizer/revert`, { method: 'POST' });
  assert.equal(revertAgainRes.status, 200);
  const revertAgainData = (await revertAgainRes.json()) as { reverted: boolean };
  assert.equal(revertAgainData.reverted, false);
});
