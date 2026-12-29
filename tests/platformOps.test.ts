import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import express from 'express';
import {
  ChaosFaultError,
  ChaosHarness,
  ChaosProductionGuardError,
  FeatureFlagRegistry,
  SafeModeController,
  ShadowRunner,
  checkSkillCompatibility,
  compareSemver,
  computeRolloutBucket,
  forecastCapacity,
  parseSemver,
  runHealthDiagnostics,
  satisfiesSemver,
} from '../server/platformOps.js';
import { createOpsRoutes } from '../server/routes/ops.js';

function withTempDir(fn: (dir: string) => void | Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-platform-ops-'));
  return Promise.resolve(fn(dir)).finally(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

async function withServer(
  dataDir: string,
  fn: (
    baseUrl: string,
    deps: { safeMode: SafeModeController; flags: FeatureFlagRegistry },
  ) => Promise<void>,
): Promise<void> {
  const safeMode = new SafeModeController();
  const flags = new FeatureFlagRegistry();
  const app = express();
  app.use(express.json());
  app.use(createOpsRoutes({ dataDir, safeMode, flags }));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl, { safeMode, flags });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

test('parseSemver and compareSemver handle release and prerelease ordering', () => {
  assert.deepEqual(parseSemver('v1.2.3-alpha.1+build.45'), {
    major: 1,
    minor: 2,
    patch: 3,
    prerelease: ['alpha', '1'],
    raw: 'v1.2.3-alpha.1+build.45',
  });
  assert.throws(() => parseSemver('1.2'));
  assert.throws(() => parseSemver('01.2.3'));
  assert.throws(() => parseSemver('1.2.3-01'));
  assert.throws(() => parseSemver('not-a-version'));

  assert.equal(compareSemver('1.2.3', '1.2.3'), 0);
  assert.equal(compareSemver('1.2.3+a', '1.2.3+b'), 0);
  assert.equal(compareSemver('1.2.3', '1.2.4'), -1);
  assert.equal(compareSemver('2.0.0', '1.9.9'), 1);
  assert.equal(compareSemver('1.0.0-alpha', '1.0.0-alpha.1'), -1);
  assert.equal(compareSemver('1.0.0-alpha.1', '1.0.0-alpha.beta'), -1);
  assert.equal(compareSemver('1.0.0-alpha.2', '1.0.0-alpha.10'), -1);
  assert.equal(compareSemver('1.0.0-beta.11', '1.0.0-rc.1'), -1);
  assert.equal(compareSemver('1.0.0-rc.1', '1.0.0'), -1);
});

test('satisfiesSemver supports exact, ^, ~, comparators, *, and compound AND ranges', () => {
  assert.equal(satisfiesSemver('1.2.3', '1.2.3'), true);
  assert.equal(satisfiesSemver('1.2.4', '1.2.3'), false);
  assert.equal(satisfiesSemver('1.2.3', '*'), true);
  assert.equal(satisfiesSemver('0.0.1-alpha.1', '*'), true);

  // Caret ranges
  assert.equal(satisfiesSemver('1.2.3', '^1.2.3'), true);
  assert.equal(satisfiesSemver('1.9.9', '^1.2.3'), true);
  assert.equal(satisfiesSemver('2.0.0', '^1.2.3'), false);
  assert.equal(satisfiesSemver('2.0.0-alpha.1', '^1.2.3'), false);
  assert.equal(satisfiesSemver('1.3.0-alpha.1', '^1.2.3'), false);
  assert.equal(satisfiesSemver('0.2.9', '^0.2.3'), true);
  assert.equal(satisfiesSemver('0.3.0', '^0.2.3'), false);
  assert.equal(satisfiesSemver('0.0.3', '^0.0.3'), true);
  assert.equal(satisfiesSemver('0.0.4', '^0.0.3'), false);

  // Tilde ranges
  assert.equal(satisfiesSemver('1.2.3', '~1.2.3'), true);
  assert.equal(satisfiesSemver('1.2.9', '~1.2.3'), true);
  assert.equal(satisfiesSemver('1.3.0', '~1.2.3'), false);
  assert.equal(satisfiesSemver('0.2.5', '~0.2.3'), true);
  assert.equal(satisfiesSemver('0.3.0', '~0.2.3'), false);

  // Comparison and compound ranges
  assert.equal(satisfiesSemver('2.1.0', '>=2.0.0 <3.0.0'), true);
  assert.equal(satisfiesSemver('3.0.0', '>=2.0.0 <3.0.0'), false);
  assert.equal(satisfiesSemver('2.0.0', '>2.0.0 <=3.0.0'), false);
  assert.equal(satisfiesSemver('3.0.0', '>2.0.0 <=3.0.0'), true);
  assert.equal(satisfiesSemver('2.0.0-beta.2', '>=2.0.0-beta.1 <2.0.0'), true);
  assert.equal(satisfiesSemver('bad', '^1.0.0'), false);
  assert.equal(satisfiesSemver('1.0.0', ''), false);
});

test('checkSkillCompatibility checks runtime range and required capabilities', () => {
  const ok = checkSkillCompatibility(
    { requiresRuntime: '^3.0.0', requiredCapabilities: ['fs.read', 'net.http'] },
    '3.2.1',
    ['fs.read', 'net.http', 'gpu.metal'],
  );
  assert.equal(ok.compatible, true);
  assert.equal(ok.versionError, undefined);
  assert.deepEqual(ok.missingCapabilities, []);
  assert.deepEqual(ok.reasons, []);

  const mismatch = checkSkillCompatibility(
    { requiresRuntime: '>=3.5.0 <4.0.0', requiredCapabilities: ['fs.read', 'sandbox.exec', 'sandbox.exec'] },
    '3.2.1',
    ['fs.read'],
  );
  assert.equal(mismatch.compatible, false);
  assert.ok(mismatch.versionError?.includes('3.2.1'));
  assert.deepEqual(mismatch.missingCapabilities, ['sandbox.exec']);
  assert.equal(mismatch.reasons.length, 2);

  const badRuntime = checkSkillCompatibility({ requiresRuntime: '^3.0.0' }, 'invalid', []);
  assert.equal(badRuntime.compatible, false);
  assert.ok(badRuntime.versionError);
});

test('FeatureFlagRegistry supports deterministic SHA-256 bucketing, kill switch, promotion, and bounded audit', () => {
  const registry = new FeatureFlagRegistry({ maxAuditEntries: 3 });

  registry.defineFlag(
    {
      key: 'mission.control.v2',
      enabled: true,
      rolloutPct: 25,
      stage: 'canary',
    },
    'ops-bot',
  );

  // Deterministic bucket across calls
  const bucketA = computeRolloutBucket('mission.control.v2', 'user-42');
  assert.ok(Number.isInteger(bucketA) && bucketA >= 0 && bucketA < 100);
  assert.equal(computeRolloutBucket('mission.control.v2', 'user-42'), bucketA);

  // Verify distribution matches bucket threshold accurately
  let enabledCount = 0;
  for (let i = 0; i < 200; i++) {
    const subject = `subject-${i}`;
    const expected = computeRolloutBucket('mission.control.v2', subject) < 25;
    assert.equal(registry.isEnabled('mission.control.v2', subject), expected);
    if (expected) enabledCount++;
  }
  assert.ok(enabledCount > 0 && enabledCount < 200);

  // Kill switch overrides even at GA 100%
  registry.promoteStage('mission.control.v2', 'ga', 100, 'alice');
  assert.equal(registry.isEnabled('mission.control.v2', 'user-42'), true);

  registry.setKillSwitch('mission.control.v2', true, 'bob');
  const killedEval = registry.evaluate('mission.control.v2', 'user-42');
  assert.equal(killedEval.enabled, false);
  assert.equal(killedEval.reason, 'kill_switch');

  registry.setKillSwitch('mission.control.v2', false, 'alice');
  assert.equal(registry.isEnabled('mission.control.v2', 'user-42'), true);

  // Audit log is bounded to maxAuditEntries=3 (define + promote + kill on + kill off = 4 -> keeps last 3)
  const audit = registry.auditLog();
  assert.equal(audit.length, 3);
  assert.equal(audit[0].action, 'promote');
  assert.equal(audit[1].action, 'kill_switch');
  assert.equal(audit[1].actor, 'bob');
  assert.equal(audit[2].action, 'kill_switch');
  assert.equal(audit[2].next.killSwitch, false);

  // Unknown flag returns false cleanly
  assert.equal(registry.isEnabled('does.not.exist', 'user-42'), false);
  assert.equal(registry.evaluate('does.not.exist', 'user-42').reason, 'not_found');

  // Promoting to off disables flag
  registry.promoteStage('mission.control.v2', 'off', 0, 'carol');
  assert.equal(registry.isEnabled('mission.control.v2', 'user-42'), false);
  assert.equal(registry.auditLog().length, 3);
});

test('SafeModeController enforces disabled policy when active and restores when exited', () => {
  const controller = new SafeModeController();
  assert.equal(controller.isActive(), false);
  assert.deepEqual(controller.effectivePolicy(), {
    hooksEnabled: true,
    thirdPartyPluginsEnabled: true,
    externalConnectorsEnabled: true,
  });

  const entered = controller.enter('Plugin crash loop detected', 'admin');
  assert.equal(entered.active, true);
  assert.equal(entered.reason, 'Plugin crash loop detected');
  assert.equal(entered.actor, 'admin');
  assert.deepEqual(controller.effectivePolicy(), {
    hooksEnabled: false,
    thirdPartyPluginsEnabled: false,
    externalConnectorsEnabled: false,
  });

  const exited = controller.exit('admin');
  assert.equal(exited.active, false);
  assert.equal(exited.reason, null);
  assert.deepEqual(controller.effectivePolicy(), {
    hooksEnabled: true,
    thirdPartyPluginsEnabled: true,
    externalConnectorsEnabled: true,
  });
  assert.equal(exited.history.length, 2);
});

test('runHealthDiagnostics measures real runtime stats, cleans disk probe, and probes SQLite DB', async () => {
  await withTempDir((dir) => {
    // 1. Without chats.sqlite
    const noDb = runHealthDiagnostics(dir);
    assert.equal(noDb.ok, true);
    assert.equal(noDb.status, 'ok');
    assert.equal(noDb.nodeVersion, process.version);
    assert.equal(noDb.platform, process.platform);
    assert.equal(noDb.arch, process.arch);
    assert.ok(noDb.uptimeSec >= 0);
    assert.ok(noDb.memory.rss > 0);
    assert.ok(noDb.memory.heapUsed > 0);
    assert.equal(noDb.diskProbe.ok, true);
    assert.ok((noDb.diskProbe.bytesWritten ?? 0) > 0);
    assert.equal(noDb.sqliteProbe.present, false);
    assert.equal(noDb.sqliteProbe.ok, true);
    // Probe temp file must be cleaned up immediately
    assert.deepEqual(fs.readdirSync(dir), []);

    // 2. With valid chats.sqlite
    const dbPath = path.join(dir, 'chats.sqlite');
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE conversations (id TEXT PRIMARY KEY, title TEXT);');
    db.close();

    const validDb = runHealthDiagnostics(dir);
    assert.equal(validDb.ok, true);
    assert.equal(validDb.sqliteProbe.present, true);
    assert.equal(validDb.sqliteProbe.ok, true);
    assert.equal(validDb.sqliteProbe.tableCount, 1);
    assert.equal(validDb.sqliteProbe.integrityCheck, 'ok');

    // 3. With corrupt chats.sqlite
    fs.writeFileSync(dbPath, Buffer.from('not a valid sqlite database file at all!!!'));
    const corruptDb = runHealthDiagnostics(dir);
    assert.equal(corruptDb.ok, false);
    assert.equal(corruptDb.status, 'degraded');
    assert.equal(corruptDb.sqliteProbe.present, true);
    assert.equal(corruptDb.sqliteProbe.ok, false);
    assert.ok(corruptDb.sqliteProbe.error);
  });

  // 4. Non-existent directory fails disk probe honestly
  const missingDir = path.join(os.tmpdir(), `u1-nonexistent-${Date.now()}-${Math.random()}`);
  const missing = runHealthDiagnostics(missingDir);
  assert.equal(missing.ok, false);
  assert.equal(missing.diskProbe.ok, false);
  assert.ok(missing.diskProbe.error);
});

test('ShadowRunner isolates shadow errors, timeouts, and mismatches while keeping primary authoritative', async () => {
  const runner = new ShadowRunner();

  // Matching result
  const matched = await runner.run(
    () => ({ score: 10, items: ['a', 'b'] }),
    async () => ({ score: 10, items: ['a', 'b'] }),
  );
  assert.deepEqual(matched.primary, { score: 10, items: ['a', 'b'] });
  assert.equal(matched.shadowOk, true);
  assert.equal(matched.matched, true);
  assert.ok(matched.shadowDurationMs >= 0);

  // Mismatching result
  const mismatched = await runner.run(
    () => 'primary-answer',
    () => 'shadow-answer',
  );
  assert.equal(mismatched.primary, 'primary-answer');
  assert.equal(mismatched.shadowOk, true);
  assert.equal(mismatched.matched, false);

  // Shadow failure never affects primary
  const failedShadow = await runner.run(
    () => ({ ok: true }),
    async () => {
      throw new Error('shadow boom');
    },
  );
  assert.deepEqual(failedShadow.primary, { ok: true });
  assert.equal(failedShadow.shadowOk, false);
  assert.equal(failedShadow.shadowError, 'shadow boom');
  assert.equal(failedShadow.matched, undefined);

  // Shadow timeout never blocks or fails primary
  const timedOutShadow = await runner.run(
    () => 'fast-primary',
    () => new Promise<string>((resolve) => {
      const t = setTimeout(() => resolve('slow-shadow'), 250);
      t.unref?.();
    }),
    { timeoutMs: 20 },
  );
  assert.equal(timedOutShadow.primary, 'fast-primary');
  assert.equal(timedOutShadow.shadowOk, false);
  assert.match(timedOutShadow.shadowError ?? '', /timed out/i);

  // Primary error is always rethrown verbatim even if shadow also throws
  const primaryErr = new Error('primary authoritative failure');
  await assert.rejects(
    () =>
      runner.run(
        () => {
          throw primaryErr;
        },
        () => {
          throw new Error('shadow secondary failure');
        },
      ),
    (err) => err === primaryErr,
  );
});

test('ChaosHarness injects deterministic faults and refuses production without explicit opt-in', async () => {
  const originalEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'test';

    // Deterministic decision sequence for same seed
    const h1 = new ChaosHarness({ seed: 'alpha-seed', mode: 'error', probability: 0.5 });
    const h2 = new ChaosHarness({ seed: 'alpha-seed', mode: 'error', probability: 0.5 });
    const decisions1 = Array.from({ length: 10 }, (_, step) => h1.decide(step));
    const decisions2 = Array.from({ length: 10 }, (_, step) => h2.decide(step));
    assert.deepEqual(decisions1, decisions2);

    // Error mode
    const errHarness = new ChaosHarness({ seed: 1, mode: 'error', probability: 1 });
    await assert.rejects(
      () => errHarness.run(0, () => 'never'),
      (err: unknown) => err instanceof ChaosFaultError && err.mode === 'error' && err.code === 'CHAOS_ERROR',
    );

    // Timeout mode
    const timeoutHarness = new ChaosHarness({ seed: 1, mode: 'timeout', probability: 1, timeoutMs: 50 });
    await assert.rejects(
      () => timeoutHarness.run(0, () => 'never'),
      (err: unknown) => err instanceof ChaosFaultError && err.mode === 'timeout' && err.code === 'ETIMEDOUT',
    );

    // Truncate mode
    const truncateHarness = new ChaosHarness({ seed: 1, mode: 'truncate', probability: 1, truncateRatio: 0.5 });
    assert.equal(await truncateHarness.run(0, () => 'abcdefgh'), 'abcd');
    assert.deepEqual(await truncateHarness.run(0, () => [1, 2, 3, 4]), [1, 2]);
    assert.equal((await truncateHarness.run(0, () => Buffer.from('123456'))).toString(), '123');

    // Latency mode
    const latencyHarness = new ChaosHarness({ seed: 1, mode: 'latency', probability: 1, latencyMs: 15 });
    const start = Date.now();
    const out = await latencyHarness.run(0, () => 'delayed');
    assert.equal(out, 'delayed');
    assert.ok(Date.now() - start >= 10);

    // Production guard blocks without opt-in
    process.env.NODE_ENV = 'production';
    const prodBlocked = new ChaosHarness({ seed: 1, mode: 'error', probability: 1 });
    let executed = false;
    await assert.rejects(
      () =>
        prodBlocked.run(0, () => {
          executed = true;
          return 'should-not-run';
        }),
      ChaosProductionGuardError,
    );
    assert.equal(executed, false);

    // Explicit opt-in allowed
    const prodOptIn = new ChaosHarness({
      seed: 1,
      mode: 'truncate',
      probability: 1,
      truncateRatio: 0.5,
      allowInProduction: true,
    });
    assert.equal(await prodOptIn.run(0, () => 'hello!'), 'hel');
  } finally {
    if (originalEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalEnv;
    }
  }
});

test('forecastCapacity computes accurate OLS linear projection and reports insufficientData honestly', () => {
  const empty = forecastCapacity([], 6);
  assert.equal(empty.sufficientData, false);
  assert.equal(empty.sampleCount, 0);
  assert.equal(empty.currentValue, null);
  assert.equal(empty.projectedValue, null);
  assert.equal(empty.rSquared, null);

  const single = forecastCapacity([{ timestampMs: 1_700_000_000_000, value: 42 }], 6);
  assert.equal(single.sufficientData, false);
  assert.equal(single.sampleCount, 1);
  assert.equal(single.currentValue, 42);
  assert.equal(single.projectedValue, null);
  assert.equal(single.rSquared, null);

  // Same timestamp cannot define a slope
  const sameTime = forecastCapacity(
    [
      { timestampMs: 1_700_000_000_000, value: 10 },
      { timestampMs: 1_700_000_000_000, value: 20 },
    ],
    6,
  );
  assert.equal(sameTime.sufficientData, false);
  assert.equal(sameTime.projectedValue, null);

  // Exact linear series: y = 100 + 25 * hours
  const t0 = Date.UTC(2026, 0, 1, 0, 0, 0);
  const hour = 3_600_000;
  const linear = forecastCapacity(
    [
      { timestampMs: t0 + 2 * hour, value: 150 },
      { timestampMs: t0, value: 100 },
      { timestampMs: t0 + 4 * hour, value: 200 },
      { timestampMs: t0 + 1 * hour, value: 125 },
    ],
    6,
  );
  assert.equal(linear.sufficientData, true);
  assert.equal(linear.sampleCount, 4);
  assert.ok(Math.abs(linear.slopePerHour - 25) < 1e-9);
  assert.ok(Math.abs(linear.intercept - 100) < 1e-9);
  assert.equal(linear.currentValue, 200);
  assert.ok(Math.abs((linear.projectedValue ?? 0) - 350) < 1e-9);
  assert.ok(Math.abs((linear.rSquared ?? 0) - 1) < 1e-9);

  // Constant series has slope 0 and rSquared 1
  const flat = forecastCapacity(
    [
      { timestampMs: t0, value: 50 },
      { timestampMs: t0 + hour, value: 50 },
    ],
    3,
  );
  assert.equal(flat.sufficientData, true);
  assert.equal(flat.slopePerHour, 0);
  assert.equal(flat.projectedValue, 50);
  assert.equal(flat.rSquared, 1);
});

test('opsRoutes HTTP endpoints validate payloads and serve platform ops state', async () => {
  await withTempDir(async (dir) => {
    await withServer(dir, async (baseUrl) => {
      // 1. GET /api/ops/health
      const healthRes = await fetch(`${baseUrl}/api/ops/health`);
      assert.equal(healthRes.status, 200);
      const health = (await healthRes.json()) as {
        ok: boolean;
        status: string;
        nodeVersion: string;
        diskProbe: { ok: boolean };
        sqliteProbe: { present: boolean; ok: boolean };
      };
      assert.equal(health.ok, true);
      assert.equal(health.status, 'ok');
      assert.equal(health.nodeVersion, process.version);
      assert.equal(health.diskProbe.ok, true);
      assert.equal(health.sqliteProbe.present, false);

      // 2. GET / POST /api/ops/safe-mode
      const smGet = await fetch(`${baseUrl}/api/ops/safe-mode`);
      assert.equal(smGet.status, 200);
      assert.equal(((await smGet.json()) as { active: boolean }).active, false);

      const smBad = await fetch(`${baseUrl}/api/ops/safe-mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: true, actor: 'alice' }),
      });
      assert.equal(smBad.status, 400);

      const smEnter = await fetch(`${baseUrl}/api/ops/safe-mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: true, reason: 'Incident drill', actor: 'alice' }),
      });
      assert.equal(smEnter.status, 200);
      const smEntered = (await smEnter.json()) as {
        active: boolean;
        policy: { hooksEnabled: boolean; thirdPartyPluginsEnabled: boolean; externalConnectorsEnabled: boolean };
      };
      assert.equal(smEntered.active, true);
      assert.deepEqual(smEntered.policy, {
        hooksEnabled: false,
        thirdPartyPluginsEnabled: false,
        externalConnectorsEnabled: false,
      });

      const smExit = await fetch(`${baseUrl}/api/ops/safe-mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: false, actor: 'alice' }),
      });
      assert.equal(smExit.status, 200);
      assert.equal(((await smExit.json()) as { active: boolean }).active, false);

      // 3. GET / POST /api/ops/flags and POST /api/ops/flags/:key/evaluate
      const flagDef = await fetch(`${baseUrl}/api/ops/flags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: 'ui.mission.control',
          enabled: true,
          rolloutPct: 50,
          stage: 'canary',
          actor: 'release-bot',
        }),
      });
      assert.equal(flagDef.status, 201);

      const flagsList = await fetch(`${baseUrl}/api/ops/flags`);
      assert.equal(flagsList.status, 200);
      const listBody = (await flagsList.json()) as { flags: Array<{ key: string }>; auditLog: unknown[] };
      assert.equal(listBody.flags.length, 1);
      assert.equal(listBody.flags[0].key, 'ui.mission.control');
      assert.equal(listBody.auditLog.length, 1);

      const flagEval = await fetch(`${baseUrl}/api/ops/flags/ui.mission.control/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subjectId: 'workspace-9' }),
      });
      assert.equal(flagEval.status, 200);
      const evalBody = (await flagEval.json()) as { bucket: number; enabled: boolean };
      assert.equal(evalBody.bucket, computeRolloutBucket('ui.mission.control', 'workspace-9'));
      assert.equal(evalBody.enabled, evalBody.bucket < 50);

      const flagInvalid = await fetch(`${baseUrl}/api/ops/flags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: 'bad',
          enabled: true,
          rolloutPct: 150,
          stage: 'canary',
        }),
      });
      assert.equal(flagInvalid.status, 400);

      // 4. POST /api/ops/compatibility
      const compatRes = await fetch(`${baseUrl}/api/ops/compatibility`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          manifest: { requiresRuntime: '^3.0.0', requiredCapabilities: ['fs.read', 'audio.tts'] },
          runtimeVersion: '3.1.0',
          availableCapabilities: ['fs.read'],
        }),
      });
      assert.equal(compatRes.status, 200);
      const compat = (await compatRes.json()) as { compatible: boolean; missingCapabilities: string[] };
      assert.equal(compat.compatible, false);
      assert.deepEqual(compat.missingCapabilities, ['audio.tts']);

      // 5. POST /api/ops/capacity-forecast
      const t0 = Date.UTC(2026, 5, 1);
      const forecastRes = await fetch(`${baseUrl}/api/ops/capacity-forecast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          samples: [
            { timestampMs: t0, value: 10 },
            { timestampMs: t0 + 3_600_000, value: 20 },
            { timestampMs: t0 + 7_200_000, value: 30 },
          ],
          windowHours: 2,
        }),
      });
      assert.equal(forecastRes.status, 200);
      const forecast = (await forecastRes.json()) as {
        sufficientData: boolean;
        slopePerHour: number;
        projectedValue: number;
      };
      assert.equal(forecast.sufficientData, true);
      assert.ok(Math.abs(forecast.slopePerHour - 10) < 1e-9);
      assert.ok(Math.abs(forecast.projectedValue - 50) < 1e-9);

      // Degraded health check returns 503 when chats.sqlite is corrupt
      fs.writeFileSync(path.join(dir, 'chats.sqlite'), 'corrupted-bytes');
      const degradedRes = await fetch(`${baseUrl}/api/ops/health`);
      assert.equal(degradedRes.status, 503);
      const degraded = (await degradedRes.json()) as { ok: boolean; status: string };
      assert.equal(degraded.ok, false);
      assert.equal(degraded.status, 'degraded');
    });
  });
});
