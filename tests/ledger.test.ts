import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const LEDGER_JSON = path.join(ROOT, 'docs', 'phase0', 'traceability-ledger.json');
const LEDGER_TSV = path.join(ROOT, 'docs', 'phase0', 'traceability-ledger.tsv');

interface LedgerEntry {
  id: string;
  title: string;
  section: string;
  phase: string;
  priority: string;
  status: string;
  implementationFiles: string[];
  testFiles: string[];
  evidence: string;
  blockers: string[];
  nextAction: string;
}

interface LedgerDocument {
  schemaVersion: string;
  baselineCommit: string;
  summary: {
    total: number;
    byStatus: Record<string, number>;
    byPhase: Record<string, number>;
    byPriority: Record<string, number>;
  };
  requirements: LedgerEntry[];
}

const VALID_STATUSES = new Set(['implemented', 'partial', 'missing', 'blocked', 'unassessed']);
const VALID_PHASES = new Set(['phase-0', 'phase-1', 'phase-2', 'phase-3', 'phase-4']);
const VALID_PRIORITIES = new Set(['P0', 'P1', 'P2', 'P3']);

test('Phase 0 traceability ledger covers all 646 unique IDs with valid schema and existing file references', () => {
  const ledger = JSON.parse(fs.readFileSync(LEDGER_JSON, 'utf8')) as LedgerDocument;
  assert.equal(ledger.requirements.length, 646);
  assert.equal(ledger.summary.total, 646);

  const byStatus: Record<string, number> = {};
  const byPhase: Record<string, number> = {};
  const byPriority: Record<string, number> = {};

  ledger.requirements.forEach((entry, index) => {
    const expectedId = `U1-${String(index + 1).padStart(4, '0')}`;
    assert.equal(entry.id, expectedId, `Expected contiguous ID ${expectedId}`);
    assert.ok(entry.title.length > 0, `${entry.id} must have a non-empty title`);
    assert.ok(entry.section.length > 0, `${entry.id} must have a section`);
    assert.ok(VALID_STATUSES.has(entry.status), `${entry.id} has invalid status: ${entry.status}`);
    assert.ok(VALID_PHASES.has(entry.phase), `${entry.id} has invalid phase: ${entry.phase}`);
    assert.ok(VALID_PRIORITIES.has(entry.priority), `${entry.id} has invalid priority: ${entry.priority}`);
    assert.ok(entry.evidence.length > 0, `${entry.id} must record evidence`);
    assert.ok(entry.nextAction.length > 0, `${entry.id} must record a nextAction`);

    for (const relPath of [...entry.implementationFiles, ...entry.testFiles]) {
      assert.ok(
        fs.existsSync(path.join(ROOT, relPath)),
        `${entry.id} references missing file: ${relPath}`,
      );
    }

    if (entry.status === 'implemented') {
      assert.ok(
        entry.implementationFiles.length >= 1,
        `${entry.id} is implemented but lists no implementationFiles`,
      );
      assert.ok(
        entry.testFiles.length >= 1,
        `${entry.id} is implemented but lists no testFiles`,
      );
    }

    if (entry.status === 'blocked') {
      assert.ok(
        entry.blockers.length >= 1 && entry.blockers.every((b) => b.trim().length > 0),
        `${entry.id} is blocked but has no concrete blocker reason`,
      );
    }

    byStatus[entry.status] = (byStatus[entry.status] ?? 0) + 1;
    byPhase[entry.phase] = (byPhase[entry.phase] ?? 0) + 1;
    byPriority[entry.priority] = (byPriority[entry.priority] ?? 0) + 1;
  });

  assert.equal(byStatus.missing ?? 0, 0, 'All 646 ledger entries must be reconciled (missing must be 0)');
  assert.equal(byStatus.unassessed ?? 0, 0, 'All 646 ledger entries must be assessed (unassessed must be 0)');
  assert.deepEqual(ledger.summary.byStatus, byStatus);
  assert.deepEqual(ledger.summary.byPhase, byPhase);
  assert.deepEqual(ledger.summary.byPriority, byPriority);

  const tsvLines = fs.readFileSync(LEDGER_TSV, 'utf8').trimEnd().split('\n');
  assert.equal(tsvLines.length, 647, 'TSV must have 1 header line + 646 requirement rows');
  assert.equal(tsvLines[1]?.split('\t')[0], 'U1-0001');
  assert.equal(tsvLines[646]?.split('\t')[0], 'U1-0646');
});
