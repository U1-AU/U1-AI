import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import {
  DEVICE_KINDS,
  DeviceBridgeRegistry,
  analyzeMocapKeyframes,
  estimateBimBom,
  generateParametricStl,
  haversineKm,
  optimizeFleetRoute,
  validateGcode,
} from '../server/hardwareBridges.js';
import { hardwareBridgesRoutes } from '../server/routes/hardwareBridges.js';

async function withServer(
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use(hardwareBridgesRoutes(new DeviceBridgeRegistry()));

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

test('DeviceBridgeRegistry manages devices across kinds, enforces software-simulator transport, and runs dry-run/live scenes with audit trail', () => {
  const registry = new DeviceBridgeRegistry();

  // Register representative devices across supported kinds
  for (const kind of DEVICE_KINDS) {
    const dev = registry.registerDevice({
      id: `dev-${kind}`,
      name: `Test ${kind}`,
      kind,
      room: kind === 'smart-home' || kind === 'tv' ? 'living-room' : 'lab',
      capabilities: ['telemetry', 'power'],
      state: { power: false, level: 10 },
    });
    assert.equal(dev.transport, 'software-simulator');
    assert.equal(dev.online, true);
  }

  assert.equal(registry.queryDevices().length, DEVICE_KINDS.length);
  assert.equal(registry.queryDevices({ kind: 'gpu-node' }).length, 1);
  assert.equal(registry.queryDevices({ room: 'living-room' }).length, 2);
  assert.equal(registry.queryDevices({ capability: 'telemetry' }).length, DEVICE_KINDS.length);

  // Mark one device offline
  registry.updateDevice('dev-tv', { online: false });
  assert.equal(registry.queryDevices({ online: false }).length, 1);

  // Define a scene with condition
  const scene = registry.defineScene({
    id: 'movie-night',
    name: 'Movie Night',
    conditions: [{ deviceId: 'dev-smart-home', key: 'power', equals: false }],
    actions: [
      { deviceId: 'dev-smart-home', patch: { power: true, level: 25 } },
      { deviceId: 'dev-tv', patch: { power: true } },
    ],
  });

  // Dry-run does not mutate state
  const dryAudit = registry.runScene({ sceneId: scene.id, dryRun: true });
  assert.equal(dryAudit.dryRun, true);
  assert.equal(dryAudit.transport, 'software-simulator');
  assert.equal(dryAudit.conditionsMatched, true);
  assert.equal(dryAudit.transitions[0].applied, false);
  assert.equal(dryAudit.transitions[0].after.power, true);
  assert.equal(dryAudit.transitions[1].applied, false);
  assert.match(dryAudit.transitions[1].reason ?? '', /offline/i);
  assert.equal(registry.getDevice('dev-smart-home')?.state.power, false);

  // Live simulated run mutates online device and records audit
  const liveAudit = registry.runScene({ sceneId: scene.id, dryRun: false });
  assert.equal(liveAudit.dryRun, false);
  assert.equal(liveAudit.conditionsMatched, true);
  assert.equal(liveAudit.transitions[0].applied, true);
  assert.equal(registry.getDevice('dev-smart-home')?.state.power, true);
  assert.equal(registry.getDevice('dev-smart-home')?.state.level, 25);

  // Running again fails condition because power is now true
  const skippedAudit = registry.runScene({ sceneId: scene.id, dryRun: false });
  assert.equal(skippedAudit.conditionsMatched, false);
  assert.equal(skippedAudit.transitions[0].applied, false);

  assert.equal(registry.getAuditTrail().length, 3);
});

test('generateParametricStl produces valid ASCII STL, exact volume, triangle counts, filament weights, and print time', () => {
  // 20x30x40 mm box => 24,000 mm³ = 24 cm³
  const box = generateParametricStl({ shape: 'box', widthMm: 20, depthMm: 30, heightMm: 40 });
  assert.ok(box.stlText.startsWith('solid u1_box\n'));
  assert.ok(box.stlText.endsWith('\nendsolid u1_box'));
  assert.equal(box.triangleCount, 12);
  assert.equal(box.volumeCm3, 24);
  assert.deepEqual(box.boundingBoxMm.size, [20, 30, 40]);
  assert.equal(box.filamentWeightG.pla, Number((24 * 1.24).toFixed(2)));
  assert.equal(box.filamentWeightG.petg, Number((24 * 1.27).toFixed(2)));
  assert.equal(box.filamentWeightG.abs, Number((24 * 1.04).toFixed(2)));
  assert.ok(box.estimatedPrintTimeMin > 4);

  // Cylinder with 32 segments => 4 * 32 = 128 triangles
  const cyl = generateParametricStl({
    shape: 'cylinder',
    widthMm: 40,
    depthMm: 40,
    heightMm: 50,
    segments: 32,
  });
  assert.equal(cyl.triangleCount, 128);
  const expectedCylVolCm3 =
    (0.5 * 32 * Math.sin((2 * Math.PI) / 32) * 20 * 20 * 50) / 1000;
  assert.ok(Math.abs(cyl.volumeCm3 - expectedCylVolCm3) < 0.01);

  // Bracket: 20 triangles, L-profile volume = w * (d*t + (h-t)*t) / 1000 where t = 0.25 * min(d, h)
  const bracket = generateParametricStl({
    shape: 'bracket',
    widthMm: 40,
    depthMm: 40,
    heightMm: 40,
  });
  assert.equal(bracket.triangleCount, 20);
  // t = 10; cross-section area = 40*10 + 30*10 = 700 mm²; volume = 40 * 700 / 1000 = 28 cm³
  assert.equal(bracket.volumeCm3, 28);
  assert.ok(bracket.stlText.includes('facet normal'));
  assert.ok(bracket.stlText.includes('vertex'));
});

test('validateGcode approves safe G-code and rejects thermal limits, bed bounds, and unsafe commands', () => {
  const safeGcode = [
    '; Safe PLA print',
    'G90',
    'M140 S60',
    'M104 S210',
    'G28',
    'G1 X10 Y10 Z0.2 F1200',
    'G1 X120 Y85 Z15.5 F1800',
    'M104 S0',
    'M140 S0',
  ].join('\n');

  const okReport = validateGcode(safeGcode);
  assert.equal(okReport.safe, true);
  assert.equal(okReport.errors.length, 0);
  assert.equal(okReport.maxNozzleTempC, 210);
  assert.equal(okReport.maxBedTempC, 60);
  assert.equal(okReport.boundsMm.maxX, 120);
  assert.equal(okReport.boundsMm.maxZ, 15.5);

  const unsafeGcode = [
    'G90',
    'M109 S325 ; exceeds 300C nozzle limit',
    'M190 S135 ; exceeds 120C bed limit',
    'G1 X280 Y-5 Z10',
    'M302 P1 ; cold extrusion override',
  ].join('\n');

  const badReport = validateGcode(unsafeGcode);
  assert.equal(badReport.safe, false);
  const codes = badReport.errors.map((e) => e.code);
  assert.ok(codes.includes('NOZZLE_TEMP_LIMIT'));
  assert.ok(codes.includes('BED_TEMP_LIMIT'));
  assert.ok(codes.includes('BED_BOUNDS_X'));
  assert.ok(codes.includes('BED_BOUNDS_Y'));
  assert.ok(codes.includes('UNSAFE_M302'));
});

test('estimateBimBom computes subtotal, waste allowance, contingency, grand total, and category breakdown', () => {
  const estimate = estimateBimBom(
    [
      { name: 'Concrete C30', category: 'Structural', quantity: 100, unit: 'm3', unitCost: 150, wastePct: 5 },
      { name: 'Rebar 16mm', category: 'Structural', quantity: 20, unit: 't', unitCost: 1000, wastePct: 10 },
      { name: 'Copper Cable', category: 'MEP', quantity: 500, unit: 'm', unitCost: 4, wastePct: 0 },
    ],
    { contingencyPct: 10 },
  );

  // Base: 15000 + 20000 + 2000 = 37000
  // Waste: 750 + 2000 + 0 = 2750
  // Subtotal with waste: 39750
  // Contingency (10%): 3975
  // Grand total: 43725
  assert.equal(estimate.subtotal, 37000);
  assert.equal(estimate.wasteAllowance, 2750);
  assert.equal(estimate.subtotalWithWaste, 39750);
  assert.equal(estimate.contingency, 3975);
  assert.equal(estimate.grandTotal, 43725);
  assert.equal(estimate.categoryBreakdown.Structural.itemCount, 2);
  assert.equal(estimate.categoryBreakdown.Structural.totalCost, 37750);
  assert.equal(estimate.categoryBreakdown.MEP.totalCost, 2000);
});

test('optimizeFleetRoute computes Haversine distances, nearest-neighbor route order, and ETA', () => {
  // Sydney CBD depot -> nearby North Sydney -> farther Parramatta -> farthest Penrith
  const depot = { lat: -33.8688, lon: 151.2093 };
  const farStop = { id: 'penrith', lat: -33.7511, lon: 150.6942, demand: 12 };
  const midStop = { id: 'parramatta', lat: -33.815, lon: 151.0011, demand: 8 };
  const nearStop = { id: 'north-sydney', lat: -33.839, lon: 151.207, demand: 5 };

  // Known Haversine sanity check: Sydney to North Sydney ~3.3 km
  const dNear = haversineKm(depot, nearStop);
  assert.ok(dNear > 2.5 && dNear < 4.5, `Expected ~3.3km, got ${dNear}`);

  const route = optimizeFleetRoute({
    depot,
    stops: [farStop, midStop, nearStop],
    averageSpeedKmh: 50,
    serviceTimeMinPerStop: 10,
    returnToDepot: true,
  });

  assert.deepEqual(
    route.orderedStops.map((s) => s.id),
    ['north-sydney', 'parramatta', 'penrith'],
  );
  assert.equal(route.legs.length, 4);
  assert.equal(route.legs[3].toId, 'depot');
  assert.equal(route.distanceMatrixKm.length, 4);
  assert.equal(route.totalDemand, 25);
  assert.ok(route.totalDistanceKm > 80);
  assert.equal(route.estimatedServiceTimeMin, 30);
  assert.ok(route.estimatedTotalEtaMin > route.estimatedDriveTimeMin);
});

test('analyzeMocapKeyframes computes joint displacement, peak velocity, and range of motion', () => {
  const report = analyzeMocapKeyframes([
    { tMs: 0, joints: { wrist: [0, 0, 0], hip: [0, 1, 0] } },
    { tMs: 500, joints: { wrist: [1, 0, 0], hip: [0, 1, 0] } },
    { tMs: 1000, joints: { wrist: [1, 2, 0], hip: [0, 1.1, 0] } },
  ]);

  assert.equal(report.frameCount, 3);
  assert.equal(report.durationMs, 1000);
  assert.equal(report.mostActiveJoint, 'wrist');

  const wrist = report.joints.wrist;
  assert.equal(wrist.totalDisplacement, 3);
  assert.ok(Math.abs(wrist.netDisplacement - Math.sqrt(5)) < 1e-3);
  // Step 1: 1 unit / 0.5s = 2 u/s; Step 2: 2 units / 0.5s = 4 u/s
  assert.equal(wrist.peakVelocityUnitsPerSec, 4);
  assert.equal(wrist.meanVelocityUnitsPerSec, 3);
  assert.deepEqual(wrist.rangeOfMotion.span, [1, 2, 0]);
});

test('hardwareBridgesRoutes exposes all REST endpoints with Zod validation', async () => {
  await withServer(async (baseUrl) => {
    // 1. POST /api/bridges/devices
    const regRes = await fetch(`${baseUrl}/api/bridges/devices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'lamp-1',
        name: 'Desk Lamp',
        kind: 'smart-home',
        room: 'office',
        capabilities: ['dimmer'],
        state: { power: false, brightness: 0 },
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = (await regRes.json()) as { device: { id: string; transport: string } };
    assert.equal(regJson.device.id, 'lamp-1');
    assert.equal(regJson.device.transport, 'software-simulator');

    // 2. GET /api/bridges/devices
    const listRes = await fetch(`${baseUrl}/api/bridges/devices?kind=smart-home`);
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as { devices: Array<{ id: string }> };
    assert.equal(listJson.devices.length, 1);

    // 3. POST /api/bridges/scenes/run
    const sceneRes = await fetch(`${baseUrl}/api/bridges/scenes/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scene: {
          name: 'Focus Mode',
          actions: [{ deviceId: 'lamp-1', patch: { power: true, brightness: 80 } }],
        },
        save: true,
        dryRun: false,
      }),
    });
    assert.equal(sceneRes.status, 200);
    const sceneJson = (await sceneRes.json()) as { audit: { transitions: Array<{ applied: boolean }> } };
    assert.equal(sceneJson.audit.transitions[0].applied, true);

    // 4. POST /api/bridges/cad/stl
    const stlRes = await fetch(`${baseUrl}/api/bridges/cad/stl`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shape: 'box', widthMm: 10, depthMm: 10, heightMm: 10 }),
    });
    assert.equal(stlRes.status, 200);
    const stlJson = (await stlRes.json()) as { volumeCm3: number; triangleCount: number };
    assert.equal(stlJson.volumeCm3, 1);
    assert.equal(stlJson.triangleCount, 12);

    // 5. POST /api/bridges/cad/gcode-validate
    const gcodeRes = await fetch(`${baseUrl}/api/bridges/cad/gcode-validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gcode: 'M104 S350\nG1 X10 Y10' }),
    });
    assert.equal(gcodeRes.status, 200);
    const gcodeJson = (await gcodeRes.json()) as { safe: boolean };
    assert.equal(gcodeJson.safe, false);

    // 6. POST /api/bridges/industrial/bim-bom
    const bimRes = await fetch(`${baseUrl}/api/bridges/industrial/bim-bom`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ name: 'Steel Beam', category: 'Structure', quantity: 10, unit: 'ea', unitCost: 200, wastePct: 5 }],
      }),
    });
    assert.equal(bimRes.status, 200);
    const bimJson = (await bimRes.json()) as { subtotal: number; grandTotal: number };
    assert.equal(bimJson.subtotal, 2000);
    assert.equal(bimJson.grandTotal, 2310);

    // 7. POST /api/bridges/industrial/fleet-route
    const fleetRes = await fetch(`${baseUrl}/api/bridges/industrial/fleet-route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        depot: { lat: -33.8688, lon: 151.2093 },
        stops: [{ id: 's1', lat: -33.839, lon: 151.207, demand: 3 }],
      }),
    });
    assert.equal(fleetRes.status, 200);
    const fleetJson = (await fleetRes.json()) as { orderedStops: Array<{ id: string }> };
    assert.equal(fleetJson.orderedStops[0].id, 's1');

    // 8. POST /api/bridges/industrial/mocap
    const mocapRes = await fetch(`${baseUrl}/api/bridges/industrial/mocap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        frames: [
          { tMs: 0, joints: { head: [0, 0, 0] } },
          { tMs: 1000, joints: { head: [0, 1, 0] } },
        ],
      }),
    });
    assert.equal(mocapRes.status, 200);
    const mocapJson = (await mocapRes.json()) as { joints: { head: { peakVelocityUnitsPerSec: number } } };
    assert.equal(mocapJson.joints.head.peakVelocityUnitsPerSec, 1);

    // Validation rejection returns 400
    const badRes = await fetch(`${baseUrl}/api/bridges/cad/stl`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shape: 'sphere', widthMm: -5, depthMm: 10, heightMm: 10 }),
    });
    assert.equal(badRes.status, 400);
  });
});
