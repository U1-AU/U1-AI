import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-analytics-migration-'));
process.env.AETHER_DATA_DIR = dir;
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const db = new DatabaseSync(path.join(dir, 'analytics.sqlite'));
db.exec(`CREATE TABLE events (
  at INTEGER NOT NULL, kind TEXT NOT NULL, model TEXT NOT NULL DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0, written INTEGER NOT NULL DEFAULT 0,
  ms INTEGER NOT NULL DEFAULT 0, writing_ms INTEGER NOT NULL DEFAULT 0,
  cost REAL, ok INTEGER NOT NULL DEFAULT 1) STRICT;`);
db.prepare("INSERT INTO events (at,kind,model,written,writing_ms) VALUES (?, 'request','legacy',100,100)").run(Date.now());
db.close();
const analytics = await import('../server/analytics.js');

test('existing sqlite database migrates in place without losing or overstating previous samples', () => {
  const legacy = analytics.analyticsReport('7').models.find(item => item.model === 'legacy')!;
  assert.equal(legacy.tokens, 100);
  assert.equal(legacy.unverifiedSamples, 1);
  assert.equal(legacy.speed, undefined);
  analytics.recordRequest('legacy', {read:0, written:10, writingMs:1000, speedBasis:'engine', firstOutputMs:0});
  const next = analytics.analyticsReport('7').models.find(item => item.model === 'legacy')!;
  assert.equal(next.speed, 10);
  assert.equal(next.firstOutputMs, 0);
  assert.equal(next.unverifiedSamples, 1);
  assert.match(analytics.analyticsCsv(), /speed evidence,first output milliseconds/);
});
