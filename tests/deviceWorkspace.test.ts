import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import express from 'express';
import {
  BrowserWorkspaceStore,
  estimateComputeEnergy,
  inspectSqliteSchema,
  parseCrashDiagnostics,
  planFileOrganization,
  scanWorkspaceStorage,
} from '../server/deviceWorkspace.js';
import { createDeviceWorkspaceRoutes } from '../server/routes/deviceWorkspace.js';

test('scanWorkspaceStorage detects exact SHA-256 duplicates, skips secret files, and stays strictly read-only', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-storage-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'a.txt'), 'identical content payload');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'identical content payload');
  fs.writeFileSync(path.join(dir, 'unique.md'), '# hello');
  fs.writeFileSync(path.join(dir, '.env'), 'SECRET=should_be_skipped');

  const report = scanWorkspaceStorage(dir);
  assert.equal(report.readOnly, true);
  assert.equal(report.totalFiles, 3);
  assert.equal(report.duplicateGroups.length, 1);
  assert.deepEqual(report.duplicateGroups[0].files, ['a.txt', 'b.txt']);
  assert.ok(report.reclaimableBytes > 0);
});

test('planFileOrganization, parseCrashDiagnostics, and inspectSqliteSchema operate safely and accurately', (t) => {
  const plan = planFileOrganization(['notes.md', 'logo.png', 'index.ts', 'app.sqlite', 'release.dmg']);
  assert.equal(plan.dryRun, true);
  assert.deepEqual(plan.buckets.documents, ['notes.md']);
  assert.deepEqual(plan.buckets.images, ['logo.png']);
  assert.deepEqual(plan.buckets.code, ['index.ts']);
  assert.deepEqual(plan.buckets.data, ['app.sqlite']);
  assert.deepEqual(plan.buckets.archives, ['release.dmg']);

  const oom = parseCrashDiagnostics('FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory');
  assert.equal(oom.category, 'out_of_memory');
  const portBusy = parseCrashDiagnostics('Error: listen EADDRINUSE: address already in use 127.0.0.1:4321');
  assert.equal(portBusy.category, 'port_in_use');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-sqlite-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'sample.db');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL); INSERT INTO items (name) VALUES (\'alpha\'), (\'beta\');');
  db.close();

  const schema = inspectSqliteSchema(dbPath);
  assert.equal(schema.readOnly, true);
  assert.equal(schema.tables.length, 1);
  assert.equal(schema.tables[0].name, 'items');
  assert.equal(schema.tables[0].rowCount, 2);
});

test('BrowserWorkspaceStore isolates profiles and estimateComputeEnergy computes exact physics kWh/CO2', () => {
  const b = new BrowserWorkspaceStore();
  b.saveBookmark({ profile: 'work', group: 'docs', title: 'U1 Repo', url: 'https://github.com/U1-AU/U1-AI' });
  b.saveBookmark({ profile: 'personal', group: 'home', title: 'Example', url: 'https://example.com' });
  assert.equal(b.listByProfile('work').length, 1);
  assert.throws(() => b.saveBookmark({ profile: 'work', group: 'x', title: 'bad', url: 'javascript:alert(1)' }));

  const cmp = b.buildComparisonTable([
    { name: 'Option A', attributes: { cost: 10, local: 'yes' } },
    { name: 'Option B', attributes: { cost: 25 } },
  ]);
  assert.deepEqual(cmp.columns, ['name', 'cost', 'local']);
  assert.equal(cmp.rows[1].local, '—');

  const energy = estimateComputeEnergy({ averageWatts: 100, durationSeconds: 3600, region: 'AU' });
  assert.equal(energy.energyKwh, 0.1);
  assert.equal(energy.estimatedCo2Grams, 53);
});

test('deviceWorkspaceRoutes HTTP endpoints serve storage scan, crash parser, and energy estimator', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-dev-route-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'hello.txt'), 'hello');

  const app = express();
  app.use(express.json());
  app.use(createDeviceWorkspaceRoutes({ browser: new BrowserWorkspaceStore(), defaultRoot: () => dir }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const scanRes = await fetch(`${base}/api/device/storage/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rootDir: dir }),
  });
  assert.equal(scanRes.status, 200);
  assert.equal(((await scanRes.json()) as { totalFiles: number }).totalFiles, 1);

  const energyRes = await fetch(`${base}/api/device/sustainability/estimate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ averageWatts: 50, durationSeconds: 3600, region: 'NZ' }),
  });
  assert.equal(energyRes.status, 200);
  assert.equal(((await energyRes.json()) as { energyKwh: number }).energyKwh, 0.05);
});
