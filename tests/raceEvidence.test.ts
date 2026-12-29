import { test } from 'node:test';
import assert from 'node:assert/strict';
import { raceEvidence, verificationPaths } from '../shared/raceEvidence.js';
import type { ChangedFile, RaceEntry, RaceTestResult } from '../shared/types.js';

const changed = (path: string): ChangedFile => ({ path, status: 'modified', added: 1, removed: 1, patch: '' });
const check = (exitCode: number, timedOut = false): RaceTestResult => ({ exitCode, timedOut, durationMs: 10, output: '' });
const entry: RaceEntry = { model: 'local', state: 'done', files: [changed('src/main.ts')], baselineTest: check(1), test: check(0) };
const verdict = (patch: Partial<RaceEntry>, command = 'npm test') => raceEvidence({ ...entry, ...patch }, command).verdict;

test('evidence compares observed original and candidate checks', () => {
  assert.equal(verdict({}), 'improved');
  assert.equal(verdict({ baselineTest: check(0) }), 'passed');
  assert.equal(verdict({ baselineTest: check(0), test: check(1) }), 'regression');
  assert.equal(verdict({ test: check(1) }), 'failed');
  assert.equal(verdict({ test: check(0, true) }), 'timeout');
  assert.equal(verdict({ baselineTest: check(1, true) }), 'baseline-unknown');
  assert.equal(verdict({ baselineTest: undefined }), 'baseline-unknown');
  assert.equal(verdict({ state: 'failed' }), 'incomplete');
  assert.equal(verdict({ omittedFiles: 1 }), 'incomplete');
  assert.equal(verdict({ files: [] }), 'not-run');
  assert.equal(verdict({}, ''), 'not-run');
});

test('passing candidates that changed test surfaces are not called improvements', () => {
  for (const path of ['tests/main.ts', 'src/main.test.ts', 'package.json', '.github/workflows/tests.yml', 'vitest.config.ts', 'test_main.py']) {
    assert.equal(verdict({ files: [changed(path)] }), 'review-verification', path);
  }
  assert.deepEqual(verificationPaths([changed('src/main.ts'), changed('README.md')]), []);
});
