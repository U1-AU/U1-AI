import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  auditLedger,
  classifyRequirement,
  readLedgerAudit,
  renderLedgerAuditMarkdown,
  type TraceabilityRow,
} from '../server/ledgerAudit.ts';

// U1-0646 U1-0193: the ledger audit measures the evidence behind each status, from the repository itself.

const ROOT = path.resolve(import.meta.dirname, '..');

const row = (overrides: Partial<TraceabilityRow>): TraceabilityRow => ({
  id: 'U1-9001',
  title: 'Example',
  phase: 'phase-1',
  priority: 'P0',
  status: 'implemented',
  implementationFiles: ['server/example.ts'],
  testFiles: ['tests/example.test.ts'],
  blockers: [],
  ...overrides,
});

test('U1-0646 classifies requirements by the evidence behind them', () => {
  const cited = new Map([['tests/example.test.ts', new Set(['U1-9001'])]]);
  assert.equal(classifyRequirement(row({}), cited), 'id-tested');
  assert.equal(classifyRequirement(row({ id: 'U1-9002' }), cited), 'shared-test');
  assert.equal(classifyRequirement(row({ id: 'U1-9003', implementationFiles: ['README.md', 'docs/x.json'] }), cited), 'docs-only');
  assert.equal(
    classifyRequirement(row({ id: 'U1-9004', implementationFiles: ['server/hardwareBridges.ts', 'src/x.tsx'] }), cited),
    'needs-device',
  );
  assert.equal(
    classifyRequirement(row({ id: 'U1-9005', implementationFiles: ['server/ecosystemAdapters.ts'] }), cited),
    'needs-outside-approval',
  );
});

test('U1-0646 reports missing files, stale blockers and tests that never run', () => {
  const report = auditLedger({
    rows: [
      row({ blockers: ['still waiting on a vendor'] }),
      row({ id: 'U1-9002', implementationFiles: ['server/gone.ts'], testFiles: ['tests/helper.ts'] }),
    ],
    codexStatuses: new Map([['U1-9001', 'unassessed']]),
    testSources: new Map([['tests/example.test.ts', "test('U1-9001 works', () => {})"]]),
    fileExists: (rel) => rel !== 'server/gone.ts',
  });
  const problems = report.integrity.map((f) => `${f.id} ${f.problem}`);
  assert.ok(problems.some((p) => p.startsWith('U1-9001 is implemented but still records a blocker')));
  assert.ok(problems.includes('U1-9002 lists a file that does not exist: server/gone.ts'));
  assert.ok(problems.includes('U1-9002 lists a test file that npm test never runs: tests/helper.ts'));
  assert.deepEqual(report.codexStatusOfImplemented, { unassessed: 1, 'not in Codex ledger': 1 });
  assert.equal(report.p0ByEvidenceClass['id-tested'], 1);
});

test('U1-0646 reports a listed module that the app never loads', () => {
  const report = auditLedger({
    rows: [row({ implementationFiles: ['server/unused.ts', 'server/used.ts', 'server/index.ts'] })],
    codexStatuses: new Map(),
    testSources: new Map(),
    fileExists: () => true,
    appSources: new Map([['server/index.ts', "import { x } from './used.js';"]]),
  });
  assert.deepEqual(report.integrity.map((f) => f.problem), ['lists a module that the app never loads: server/unused.ts']);
});

test('U1-0193 the real ledger has no integrity problems and its audit files are up to date', () => {
  const report = readLedgerAudit(ROOT);
  assert.equal(report.total, 646);
  assert.deepEqual(report.integrity, [], 'fix the ledger or the files it lists');
  const json = fs.readFileSync(path.join(ROOT, 'docs/phase0/ledger-audit.json'), 'utf8');
  const md = fs.readFileSync(path.join(ROOT, 'docs/phase0/ledger-audit.md'), 'utf8');
  const hint = 'run: node --import tsx scripts/ledger-audit.ts';
  assert.equal(json, `${JSON.stringify(report, null, 2)}\n`, `docs/phase0/ledger-audit.json is stale; ${hint}`);
  assert.equal(md, renderLedgerAuditMarkdown(report), `docs/phase0/ledger-audit.md is stale; ${hint}`);
});
