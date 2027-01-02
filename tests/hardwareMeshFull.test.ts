import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import {
  DEVICE_CATEGORIES,
  DeviceBridgeRegistry,
  collectHostHardwareTelemetry,
  isAllowedLocalOrLanIp,
  normalizeDeviceCategory,
} from '../server/hardwareBridges.js';
import { hardwareBridgesRoutes } from '../server/routes/hardwareBridges.js';

async function withServer(
  registry: DeviceBridgeRegistry,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use(hardwareBridgesRoutes(registry));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

async function withLoopbackTarget(
  run: (targetUrl: string) => Promise<void>,
): Promise<void> {
  const target = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
  const address = target.address();
  assert.ok(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}/health`;

  try {
    await run(url);
  } finally {
    await new Promise<void>((resolve, reject) => target.close((err) => (err ? reject(err) : resolve())));
  }
}

test('collectHostHardwareTelemetry returns real host OS, CPU, memory, disk, LAN, and non-fabricated GPU metrics', async () => {
  const telemetry = await collectHostHardwareTelemetry();

  assert.equal(telemetry.hostname, os.hostname());
  assert.equal(telemetry.platform, os.platform());
  assert.equal(telemetry.arch, os.arch());
  let expected: number | null = null;
  try { expected = os.uptime(); } catch { /* Restricted host */ }
  if (expected === null) assert.equal(telemetry.uptimeSec, null);
  else assert.ok(Number.isInteger(telemetry.uptimeSec) && telemetry.uptimeSec! >= 0 && telemetry.uptimeSec! <= expected);

  assert.equal(telemetry.cpu.cores, os.cpus().length);
  assert.ok(telemetry.cpu.cores > 0);
  assert.ok(telemetry.cpu.model.length > 0);
  assert.equal(telemetry.cpu.loadAvg.length, 3);

  assert.equal(telemetry.memory.totalBytes, os.totalmem());
  assert.ok(telemetry.memory.totalBytes > 0);
  assert.ok(telemetry.memory.freeBytes >= 0 && telemetry.memory.freeBytes <= telemetry.memory.totalBytes);
  assert.ok(telemetry.memory.usedPct >= 0 && telemetry.memory.usedPct <= 100);

  assert.ok(telemetry.disk !== null, 'Expected disk telemetry from fs.statfsSync');
  assert.ok(telemetry.disk.totalBytes > 0);
  assert.ok(telemetry.disk.freeBytes >= 0);
  assert.ok(telemetry.disk.availableBytes >= 0);

  // Ensure only non-internal IPv4 LAN addresses are reported
  assert.ok(Array.isArray(telemetry.lanInterfaces));
  for (const iface of telemetry.lanInterfaces) {
    assert.notEqual(iface.address, '127.0.0.1');
    assert.ok(iface.name.length > 0);
  }

  // GPU telemetry must never fabricate devices when unavailable
  assert.equal(typeof telemetry.gpu.available, 'boolean');
  assert.ok(['nvidia-smi', 'system_profiler', 'none'].includes(telemetry.gpu.source));
  assert.ok(Array.isArray(telemetry.gpu.devices));
  if (!telemetry.gpu.available) {
    assert.equal(telemetry.gpu.devices.length, 0);
  } else {
    assert.ok(telemetry.gpu.devices.length > 0);
    assert.ok(telemetry.gpu.devices[0].name.length > 0);
  }
});

test('collectHostHardwareTelemetry keeps other counters when uptime is denied', async (t) => {
  const probe = t.mock.method(os, 'uptime', () => { throw Object.assign(new Error('Restricted'), { code: 'EPERM' }); });
  const restricted = await collectHostHardwareTelemetry({ skipGpu: true });
  assert.equal(restricted.uptimeSec, null);
  assert.equal(restricted.memory.totalBytes, os.totalmem());
  assert.equal(restricted.cpu.cores, os.cpus().length);
  probe.mock.mockImplementation(() => 3600.75);
  assert.equal((await collectHostHardwareTelemetry({ skipGpu: true })).uptimeSec, 3600);
});

test('a denied LAN interface probe is unknown, without losing CPU, memory or disk readings', async (t) => {
  t.mock.method(os, 'networkInterfaces', () => { throw Object.assign(new Error('Restricted'), { code: 'EPERM' }); });
  const telemetry = await collectHostHardwareTelemetry({ skipGpu: true });
  assert.equal(telemetry.lanAvailable, false);
  assert.deepEqual(telemetry.lanInterfaces, []);
  assert.equal(telemetry.memory.totalBytes, os.totalmem());
  assert.ok(telemetry.cpu.cores > 0);
});

test('DeviceBridgeRegistry supports all 12 categories, JSON persistence, state updates, deletion, and SSRF-safe probing', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-hw-mesh-'));
  const stateFilePath = path.join(tempDir, 'hardware-bridges.json');

  try {
    assert.equal(DEVICE_CATEGORIES.length, 12);
    assert.equal(normalizeDeviceCategory('gpu-node'), 'gpu');
    assert.equal(normalizeDeviceCategory('dedicated-host'), 'dedicated-computer');

    const registry = new DeviceBridgeRegistry({ stateFilePath });

    // Register one device in each of the 12 canonical device classes
    for (const category of DEVICE_CATEGORIES) {
      const created = registry.registerDevice({
        id: `cat-${category}`,
        name: `Unit ${category}`,
        kind: category,
        room: 'lab',
        capabilities: ['power', 'telemetry'],
        state: { power: false, level: 50 },
      });
      assert.equal(created.kind, category);
    }

    assert.equal(registry.queryDevices().length, 12);
    assert.ok(fs.existsSync(stateFilePath), 'Expected JSON state file to be persisted');

    // Update state and verify persistence across reload
    const updated = registry.updateDeviceState('cat-smart-home', { power: true, mode: 'eco' });
    assert.equal(updated.state.power, true);
    assert.equal(updated.state.mode, 'eco');

    // Run a scene and verify persistence
    const sceneAudit = registry.runScene({
      scene: {
        id: 'scene-lab-boot',
        name: 'Lab Boot',
        actions: [
          { deviceId: 'cat-dedicated-computer', patch: { power: true, mode: 'work' } },
          { deviceId: 'cat-gpu', patch: { power: true, mode: 'compute' } },
        ],
      },
      dryRun: false,
    });
    assert.equal(sceneAudit.transitions.filter((t) => t.applied).length, 2);

    // Delete a device
    assert.equal(registry.deleteDevice('cat-future-device'), true);
    assert.equal(registry.deleteDevice('cat-future-device'), false);
    assert.equal(registry.queryDevices().length, 11);

    // Reload from disk into a fresh instance
    const reloaded = new DeviceBridgeRegistry({ stateFilePath });
    assert.equal(reloaded.queryDevices().length, 11);
    assert.equal(reloaded.getDevice('cat-future-device'), undefined);
    assert.equal(reloaded.getDevice('cat-smart-home')?.state.power, true);
    assert.equal(reloaded.getDevice('cat-smart-home')?.state.mode, 'eco');
    assert.equal(reloaded.getDevice('cat-gpu')?.state.mode, 'compute');
    assert.equal(reloaded.getAuditTrail().length, 1);

    // SSRF IP helper checks
    assert.equal(isAllowedLocalOrLanIp('127.0.0.1'), true);
    assert.equal(isAllowedLocalOrLanIp('::1'), true);
    assert.equal(isAllowedLocalOrLanIp('10.0.0.5'), true);
    assert.equal(isAllowedLocalOrLanIp('172.16.4.2'), true);
    assert.equal(isAllowedLocalOrLanIp('192.168.1.25'), true);
    assert.equal(isAllowedLocalOrLanIp('8.8.8.8'), false);
    assert.equal(isAllowedLocalOrLanIp('1.1.1.1'), false);
    assert.equal(isAllowedLocalOrLanIp('169.254.169.254'), false);
    assert.equal(isAllowedLocalOrLanIp('93.184.216.34'), false);

    // SSRF rejection in probeLocalDevice for external IPs, metadata endpoints, external domains, and bad schemes
    reloaded.registerDevice({
      id: 'ext-public-ip',
      name: 'External Public IP',
      kind: 'nas',
      endpoint: 'http://8.8.8.8:80/',
    });
    const publicProbe = await reloaded.probeLocalDevice('ext-public-ip');
    assert.equal(publicProbe.blocked, true);
    assert.equal(publicProbe.reachable, false);
    assert.equal(publicProbe.checked, false);
    assert.match(publicProbe.reason, /SSRF/i);

    const metadataProbe = await reloaded.probeLocalDevice('ext-public-ip', {
      endpoint: 'http://169.254.169.254/latest/meta-data/',
    });
    assert.equal(metadataProbe.blocked, true);
    assert.equal(metadataProbe.reachable, false);

    const domainProbe = await reloaded.probeLocalDevice('ext-public-ip', {
      endpoint: 'https://example.com:443/',
    });
    assert.equal(domainProbe.blocked, true);
    assert.equal(domainProbe.reachable, false);

    const schemeProbe = await reloaded.probeLocalDevice('ext-public-ip', {
      endpoint: 'file:///etc/passwd',
    });
    assert.equal(schemeProbe.blocked, true);
    assert.equal(schemeProbe.reachable, false);

    // Local loopback probe succeeds against a real local HTTP server
    await withLoopbackTarget(async (targetUrl) => {
      reloaded.registerDevice({
        id: 'local-nas',
        name: 'Local Loopback NAS',
        kind: 'nas',
        endpoint: targetUrl,
      });
      const okProbe = await reloaded.probeLocalDevice('local-nas');
      assert.equal(okProbe.blocked, false);
      assert.equal(okProbe.checked, true);
      assert.equal(okProbe.reachable, true);
      assert.equal(okProbe.statusCode, 200);
      assert.ok(typeof okProbe.latencyMs === 'number' && okProbe.latencyMs >= 0);
    });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Express /api/hardware-bridges/* routes serve telemetry, 12-category CRUD, SSRF-safe probes, and scene runs', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-hw-routes-'));
  const registry = new DeviceBridgeRegistry({ dataDir: tempDir });

  try {
    await withServer(registry, async (baseUrl) => {
      // 1. GET /api/hardware-bridges/telemetry
      const telRes = await fetch(`${baseUrl}/api/hardware-bridges/telemetry`);
      assert.equal(telRes.status, 200);
      const tel = (await telRes.json()) as {
        hostname: string;
        cpu: { cores: number };
        memory: { totalBytes: number };
        gpu: { available: boolean };
      };
      assert.equal(tel.hostname, os.hostname());
      assert.ok(tel.cpu.cores > 0);
      assert.ok(tel.memory.totalBytes > 0);
      assert.equal(typeof tel.gpu.available, 'boolean');

      // 2. POST /api/hardware-bridges/devices across new canonical categories
      const createRes = await fetch(`${baseUrl}/api/hardware-bridges/devices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'rig-01',
          name: 'Dedicated AI Workstation',
          kind: 'dedicated-computer',
          room: 'studio',
          endpoint: 'http://8.8.8.8:80/',
          capabilities: ['inference', 'wake-on-lan'],
          state: { power: false },
        }),
      });
      assert.equal(createRes.status, 201);

      const futureRes = await fetch(`${baseUrl}/api/hardware-bridges/devices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'future-01',
          name: 'Experimental BCI Prototype',
          kind: 'future-device',
          room: 'lab',
          state: { power: true },
        }),
      });
      assert.equal(futureRes.status, 201);

      // 3. GET /api/hardware-bridges/devices
      const listRes = await fetch(`${baseUrl}/api/hardware-bridges/devices`);
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as {
        devices: Array<{ id: string }>;
        categories: string[];
      };
      assert.equal(listJson.devices.length, 2);
      assert.equal(listJson.categories.length, 12);

      // 4. PATCH /api/hardware-bridges/devices/:id
      const patchRes = await fetch(`${baseUrl}/api/hardware-bridges/devices/rig-01`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: { power: true, profile: 'quiet' } }),
      });
      assert.equal(patchRes.status, 200);
      const patchJson = (await patchRes.json()) as { device: { state: Record<string, unknown> } };
      assert.equal(patchJson.device.state.power, true);
      assert.equal(patchJson.device.state.profile, 'quiet');

      // 5. POST /api/hardware-bridges/devices/:id/probe blocks public IP with 403
      const ssrfRes = await fetch(`${baseUrl}/api/hardware-bridges/devices/rig-01/probe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(ssrfRes.status, 403);
      const ssrfJson = (await ssrfRes.json()) as { probe: { blocked: boolean; reachable: boolean } };
      assert.equal(ssrfJson.probe.blocked, true);
      assert.equal(ssrfJson.probe.reachable, false);

      // 6. Probe succeeds against real loopback HTTP server
      await withLoopbackTarget(async (targetUrl) => {
        const okProbeRes = await fetch(`${baseUrl}/api/hardware-bridges/devices/rig-01/probe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: targetUrl }),
        });
        assert.equal(okProbeRes.status, 200);
        const okProbeJson = (await okProbeRes.json()) as {
          probe: { reachable: boolean; blocked: boolean; statusCode: number };
        };
        assert.equal(okProbeJson.probe.reachable, true);
        assert.equal(okProbeJson.probe.blocked, false);
        assert.equal(okProbeJson.probe.statusCode, 200);
      });

      // 7. POST /api/hardware-bridges/scenes/run (dry-run then live)
      const drySceneRes = await fetch(`${baseUrl}/api/hardware-bridges/scenes/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scene: {
            name: 'Night Shutdown',
            actions: [{ deviceId: 'rig-01', patch: { power: false, profile: 'sleep' } }],
          },
          save: true,
          dryRun: true,
        }),
      });
      assert.equal(drySceneRes.status, 200);
      const drySceneJson = (await drySceneRes.json()) as {
        audit: { dryRun: boolean; transitions: Array<{ applied: boolean }> };
      };
      assert.equal(drySceneJson.audit.dryRun, true);
      assert.equal(drySceneJson.audit.transitions[0].applied, false);
      assert.equal(registry.getDevice('rig-01')?.state.power, true);

      const liveSceneRes = await fetch(`${baseUrl}/api/hardware-bridges/scenes/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scene: {
            name: 'Night Shutdown Live',
            actions: [{ deviceId: 'rig-01', patch: { power: false, profile: 'sleep' } }],
          },
          dryRun: false,
        }),
      });
      assert.equal(liveSceneRes.status, 200);
      assert.equal(registry.getDevice('rig-01')?.state.power, false);
      assert.equal(registry.getDevice('rig-01')?.state.profile, 'sleep');

      // 8. DELETE /api/hardware-bridges/devices/:id
      const delRes = await fetch(`${baseUrl}/api/hardware-bridges/devices/future-01`, {
        method: 'DELETE',
      });
      assert.equal(delRes.status, 200);
      const delJson = (await delRes.json()) as { deleted: boolean; id: string };
      assert.equal(delJson.deleted, true);
      assert.equal(delJson.id, 'future-01');

      // Deleting again returns 404
      const delAgainRes = await fetch(`${baseUrl}/api/hardware-bridges/devices/future-01`, {
        method: 'DELETE',
      });
      assert.equal(delAgainRes.status, 404);

      // Probing nonexistent device returns 404
      const missingProbeRes = await fetch(`${baseUrl}/api/hardware-bridges/devices/no-such-device/probe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(missingProbeRes.status, 404);
    });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
