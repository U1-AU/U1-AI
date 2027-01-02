import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import type { UpkeepReport } from '../shared/types.js';
import { createAutoUpdateRoutes, GithubAutoUpdater } from '../server/githubAutoUpdate.js';
import * as update from '../server/githubAutoUpdate.js';

function emptyReport(overrides: Partial<UpkeepReport> = {}): UpkeepReport {
  return {
    source: { version: '3.0.0', from: 'github.com/U1-AU/U1-AI' },
    news: [],
    packages: [],
    missed: [],
    changes: [],
    ...overrides,
  };
}

test('GithubAutoUpdater respects blockOutside, detects review_required sensitive changes, and defers prepare during active turns', async () => {
  let blockOutside = true;
  let activeTurns = false;
  let prepared = 0;
  let currentReport = emptyReport();

  const updater = new GithubAutoUpdater({
    getSettings: () => ({ blockOutside, autoUpdateFromGithub: true, autoInstallUpdates: false }),
    hasActiveTurns: () => activeTurns,
    runCheck: async () => {},
    getReport: () => currentReport,
    prepareUpdate: () => {
      prepared += 1;
    },
  });

  // Blocked outside -> never runs check
  const blocked = await updater.checkNow('online_reconnect');
  assert.equal(blocked.state, 'blocked');
  assert.equal(blocked.blockedOutside, true);

  // Unblocked + active turns -> detects update_available but does NOT prepare mid-turn
  blockOutside = false;
  activeTurns = true;
  currentReport = emptyReport({ news: ['feat: new capability'] });
  const busyStatus = await updater.checkNow('online_reconnect');
  assert.equal(busyStatus.state, 'update_available');
  assert.equal(busyStatus.busyWithActiveTurns, true);
  assert.equal(prepared, 0);

  // Idle -> prepares safely
  activeTurns = false;
  const idleStatus = await updater.checkNow('manual');
  assert.equal(idleStatus.state, 'update_available');
  assert.equal(prepared, 1);

  // Sensitive changes -> review_required
  currentReport = emptyReport({
    news: ['security: update guard'],
    changes: [
      {
        id: 'c1',
        kind: 'update',
        title: 'Update U1',
        folder: '/tmp/u1-wt',
        branch: 'u1/update',
        base: 'a'.repeat(40),
        commit: 'b'.repeat(40),
        state: 'ready',
        percent: 100,
        sensitive: ['server/security.ts'],
        createdAt: Date.now(),
      },
    ],
  });
  const review = await updater.checkNow('manual');
  assert.equal(review.state, 'review_required');
  assert.equal(review.hasSensitiveChanges, true);
});

test('createAutoUpdateRoutes serves status JSON, check-now trigger, and live SSE status stream', async (t) => {
  let report = emptyReport();
  const updater = new GithubAutoUpdater({
    getSettings: () => ({ blockOutside: false, autoUpdateFromGithub: true, autoInstallUpdates: true }),
    hasActiveTurns: () => false,
    runCheck: async () => {
      report = emptyReport({ news: ['chore: docs polish'] });
    },
    getReport: () => report,
  });

  const app = express();
  app.use(express.json());
  app.use(createAutoUpdateRoutes(updater));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    updater.stop();
    server.close();
  });
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  // Initial status
  const statusRes = await fetch(`${base}/api/upkeep/auto-update`);
  assert.equal(statusRes.status, 200);
  const initial = (await statusRes.json()) as { state: string; enabled: boolean };
  assert.equal(initial.state, 'idle');
  assert.equal(initial.enabled, true);

  // Open SSE stream and confirm initial status event arrives
  const controller = new AbortController();
  const sseRes = await fetch(`${base}/api/upkeep/auto-update/events`, { signal: controller.signal });
  assert.equal(sseRes.status, 200);
  assert.match(sseRes.headers.get('content-type') ?? '', /text\/event-stream/);
  const reader = sseRes.body!.getReader();
  const firstChunk = await reader.read();
  const firstText = new TextDecoder().decode(firstChunk.value);
  assert.match(firstText, /event: status/);

  // Trigger check-now and verify live update status
  const checkRes = await fetch(`${base}/api/upkeep/auto-update/check-now`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trigger: 'online_reconnect' }),
  });
  assert.equal(checkRes.status, 200);
  const updated = (await checkRes.json()) as { state: string; newsCount: number; lastTrigger: string };
  assert.equal(updated.state, 'update_available');
  assert.equal(updated.newsCount, 1);
  assert.equal(updated.lastTrigger, 'online_reconnect');

  controller.abort();
});


test('packaged desktop checks releases only for its installed profile, not a smoke/test profile', () => {
  const gate = (update as typeof update & { shouldStartGithubMonitor?: (env: NodeJS.ProcessEnv) => boolean }).shouldStartGithubMonitor;
  assert.equal(typeof gate, 'function');
  assert.equal(gate!({}), true, 'source/default profile');
  assert.equal(gate!({ AETHER_DATA_DIR: '/fixture' }), false, 'arbitrary override');
  assert.equal(gate!({ AETHER_DATA_DIR: '/fixture', U1_NATIVE_PROFILE: 'isolated' }), false, 'explicit Mac fixture');
  assert.equal(gate!({ AETHER_DATA_DIR: '/installed', U1_NATIVE_PROFILE: 'installed' }), true, 'packaged Mac app');
  assert.equal(gate!({ NODE_ENV: 'test', AETHER_DATA_DIR: '/installed', U1_NATIVE_PROFILE: 'installed' }), false, 'test override');
});
