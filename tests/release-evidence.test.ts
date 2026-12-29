import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');

test('AUD-16..18 engineering documentation, verify script, and Codex feature-ledger AUD-01..AUD-18 integrity', () => {
  const requiredDocs = [
    'docs/engineering/baseline.md',
    'docs/engineering/modularisation.md',
    'docs/engineering/cross-platform-verification.md',
    'docs/engineering/release-evidence.md',
    'docs/engineering/feature-ledger.tsv',
  ];
  for (const rel of requiredDocs) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing required engineering doc: ${rel}`);
    assert.ok(fs.readFileSync(abs, 'utf8').trim().length > 100, `Engineering doc too short: ${rel}`);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>;
  };
  assert.ok(pkg.scripts?.verify?.includes('npm run typecheck'), 'package.json verify script must include typecheck');
  assert.ok(pkg.scripts?.verify?.includes('npm run build'), 'package.json verify script must include build');
  assert.ok(pkg.scripts?.verify?.includes('npm test'), 'package.json verify script must include test');
  assert.ok(pkg.scripts?.verify?.includes('npm audit'), 'package.json verify script must include npm audit');

  const lines = fs
    .readFileSync(path.join(ROOT, 'docs', 'engineering', 'feature-ledger.tsv'), 'utf8')
    .trimEnd()
    .split('\n');
  assert.equal(lines.length, 655, 'Codex feature-ledger.tsv must have 1 header + 636 U1 + 18 AUD rows');

  const audRows = lines
    .slice(1)
    .map((line) => line.split('\t'))
    .filter((cols) => cols[0]?.startsWith('AUD-'));
  assert.equal(audRows.length, 18, 'Expected AUD-01 through AUD-18');
  for (let i = 1; i <= 18; i += 1) {
    const expectedId = `AUD-${String(i).padStart(2, '0')}`;
    const row = audRows.find((r) => r[0] === expectedId);
    assert.ok(row, `Missing ${expectedId} in docs/engineering/feature-ledger.tsv`);
    assert.notEqual(row[3], 'unassessed', `${expectedId} must be assessed in feature-ledger.tsv`);
    assert.ok(row[8] && row[8] !== 'None', `${expectedId} must record concrete evidence`);
  }
});
