import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalJson, passport, verifyPassport } from '../server/passport.js';
import type { Race } from '../shared/types.js';

function sampleRace(): Race {
  return {
    id: 'race-123',
    root: '/tmp/sample-repo',
    task: 'SECRET_PROMPT_DO_NOT_EXPORT',
    testCommand: 'npm test -- --secret-flag',
    base: 'abc123def456',
    createdAt: 1700000000000,
    environment: {
      platform: 'darwin',
      arch: 'x64',
      node: 'v22.15.0',
      provider: 'ollama',
      isolation: 'macos-seatbelt',
    },
    entries: [
      {
        model: 'qwen3-coder:30b',
        state: 'done',
        durationMs: 1200,
        files: [{ path: 'src/math.ts', status: 'modified', added: 2, removed: 1 }],
        baselineTest: { command: 'npm test', exitCode: 1, output: 'FAIL SECRET_LOG_BASELINE', durationMs: 500 },
        test: { command: 'npm test', exitCode: 0, output: 'PASS SECRET_LOG_CANDIDATE', durationMs: 520 },
      },
      {
        model: 'qwen3.5:9b',
        state: 'done',
        durationMs: 900,
        files: [{ path: 'tests/math.test.ts', status: 'modified', added: 1, removed: 5 }],
        baselineTest: { command: 'npm test', exitCode: 0, output: 'PASS', durationMs: 400 },
        test: { command: 'npm test', exitCode: 0, output: 'PASS', durationMs: 390 },
      },
    ],
  };
}

test('canonicalJson sorts object keys deterministically', () => {
  assert.equal(canonicalJson({ b: 2, a: { d: 4, c: 3 } }), canonicalJson({ a: { c: 3, d: 4 }, b: 2 }));
});

test('passport omits free text, prompts, commands, logs and source content and verifies sha256', () => {
  const doc = passport(sampleRace(), [
    { 'src/math.ts': 'export const SECRET_SOURCE = 42;' },
    { 'tests/math.test.ts': 'test("weakened", () => {});' },
  ]);
  assert.equal(doc.manifestFormat, 'u1-evidence-passport');
  assert.equal(doc.schemaVersion, 1);
  assert.equal(doc.evidence.isolation, 'macos-seatbelt');
  assert.equal(verifyPassport(doc), true);

  const json = JSON.stringify(doc);
  assert.ok(!json.includes('SECRET_PROMPT_DO_NOT_EXPORT'));
  assert.ok(!json.includes('--secret-flag'));
  assert.ok(!json.includes('SECRET_LOG_BASELINE'));
  assert.ok(!json.includes('SECRET_LOG_CANDIDATE'));
  assert.ok(!json.includes('SECRET_SOURCE'));

  // Distinct verdicts preserved
  assert.equal(doc.evidence.candidates[0].verdict, 'improved');
  assert.equal(doc.evidence.candidates[1].verdict, 'review-verification');
  assert.deepEqual(doc.evidence.candidates[1].verificationFiles, ['tests/math.test.ts']);

  // Tampering fails integrity verification
  const tampered = structuredClone(doc);
  tampered.evidence.candidates[0].verdict = 'passed';
  assert.equal(verifyPassport(tampered), false);
});
