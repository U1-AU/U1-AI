import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import {
  classifyOutcome,
  createEvidencePassport,
  detectIntegrityWarnings,
  EVIDENCE_OUTCOMES,
  EvidenceStore,
  fromEvidenceVerdict,
  INTEGRITY_WARNING_DISCLAIMER,
  redactSecrets,
  signPassport,
  toEvidenceVerdict,
  verifyPassport,
  type CheckRunInput,
} from '../server/evidencePassport.js';
import { createEvidenceRouter, evidenceRoutes } from '../server/routes/evidence.js';

const pass: CheckRunInput = { command: 'npm test', exitCode: 0, timedOut: false, durationMs: 42, output: 'all passed' };
const fail: CheckRunInput = { command: 'npm test', exitCode: 1, timedOut: false, durationMs: 55, output: '1 failed' };
const timeout: CheckRunInput = { command: 'npm test', exitCode: 0, timedOut: true, durationMs: 30_000, output: 'timed out' };
const incompleteRun: CheckRunInput = { command: 'npm test', exitCode: null, timedOut: false, durationMs: 12, status: 'incomplete' };

test('classifyOutcome accurately classifies all 9 EvidenceOutcome transitions and never falsely verifies', () => {
  // 1. not_evaluated
  assert.equal(classifyOutcome(pass, null), 'not_evaluated');
  assert.equal(classifyOutcome(pass, { exitCode: null, status: 'not_run' }), 'not_evaluated');
  assert.equal(classifyOutcome(pass, pass, { hasChanges: false }), 'not_evaluated');

  // 2. incomplete
  assert.equal(classifyOutcome(pass, pass, { completed: false }), 'incomplete');
  assert.equal(classifyOutcome(pass, pass, { omittedFiles: 2 }), 'incomplete');
  assert.equal(classifyOutcome(pass, incompleteRun), 'incomplete');

  // 3. timed_out (even when exitCode is 0!)
  assert.equal(classifyOutcome(pass, timeout), 'timed_out');
  assert.equal(classifyOutcome(fail, timeout), 'timed_out');

  // 4. regression (baseline pass + candidate fail)
  assert.equal(classifyOutcome(pass, fail), 'regression');

  // 5. failed (baseline fail or missing + candidate fail)
  assert.equal(classifyOutcome(fail, fail), 'failed');
  assert.equal(classifyOutcome(null, fail), 'failed');
  assert.equal(classifyOutcome(timeout, fail), 'failed');

  // 6. fail_to_pass (baseline fail + candidate pass)
  assert.equal(classifyOutcome(fail, pass), 'fail_to_pass');

  // 7. pass_to_pass (baseline pass + candidate pass)
  assert.equal(classifyOutcome(pass, pass), 'pass_to_pass');

  // 8. baseline_unknown (baseline missing/timedOut/incomplete + candidate pass)
  assert.equal(classifyOutcome(null, pass), 'baseline_unknown');
  assert.equal(classifyOutcome(undefined, pass), 'baseline_unknown');
  assert.equal(classifyOutcome(timeout, pass), 'baseline_unknown');
  assert.equal(classifyOutcome(incompleteRun, pass), 'baseline_unknown');

  // 9. review_required (candidate pass + warning signals or explicit review flag)
  const warnings = detectIntegrityWarnings(['tests/core.test.ts']);
  assert.equal(classifyOutcome(fail, pass, { warningSignals: warnings }), 'review_required');
  assert.equal(classifyOutcome(pass, pass, { reviewRequired: true }), 'review_required');

  // Failing checks with warning signals still report regression/failed, never review_required or passing
  assert.equal(classifyOutcome(pass, fail, { warningSignals: warnings }), 'regression');
  assert.equal(classifyOutcome(fail, fail, { warningSignals: warnings }), 'failed');

  // Terminology alignment with shared/raceEvidence.ts
  for (const outcome of EVIDENCE_OUTCOMES) {
    assert.equal(fromEvidenceVerdict(toEvidenceVerdict(outcome)), outcome);
  }
});

test('detectIntegrityWarnings flags tests, CI workflows, manifests, lockfiles, and security configs as warning signals', () => {
  const warnings = detectIntegrityWarnings([
    'src/math.ts',
    'README.md',
    'tests/math.test.ts',
    'src/auth.spec.ts',
    '.github/workflows/ci.yml',
    'package.json',
    'package-lock.json',
    'pnpm-lock.yaml',
    'server/security.ts',
    'firestore.rules',
    '.github/CODEOWNERS',
    '.env',
  ]);

  const byPath = new Map(warnings.map((w) => [w.path, w]));
  assert.equal(byPath.has('src/math.ts'), false);
  assert.equal(byPath.has('README.md'), false);
  assert.equal(byPath.get('tests/math.test.ts')?.category, 'test_surface');
  assert.equal(byPath.get('src/auth.spec.ts')?.category, 'test_surface');
  assert.equal(byPath.get('.github/workflows/ci.yml')?.category, 'ci_workflow');
  assert.equal(byPath.get('package.json')?.category, 'package_manifest');
  assert.equal(byPath.get('package-lock.json')?.category, 'lockfile');
  assert.equal(byPath.get('pnpm-lock.yaml')?.category, 'lockfile');
  assert.equal(byPath.get('server/security.ts')?.category, 'security_config');
  assert.equal(byPath.get('firestore.rules')?.category, 'security_config');
  assert.equal(byPath.get('.github/CODEOWNERS')?.category, 'security_config');
  assert.equal(byPath.get('.env')?.category, 'security_config');

  for (const w of warnings) {
    assert.equal(w.advisory, INTEGRITY_WARNING_DISCLAIMER);
    assert.match(w.advisory, /NOT proof of integrity/i);
  }
});

test('createEvidencePassport redacts secrets, omits env vars, hashes changed files, and verifies digest + HMAC + tamper rejection', () => {
  const secretSentinel = 'sk-ant-test999888777666555444333';
  const prevEnv = process.env.TEST_EVIDENCE_SECRET_TOKEN;
  process.env.TEST_EVIDENCE_SECRET_TOKEN = 'env-secret-should-never-appear-in-passport';

  try {
    const rawLog = [
      `Using key ${secretSentinel}`,
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturevalue12345',
      'GitHub token ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456',
      'URL postgres://admin:superpassword@db.internal:5432/prod',
      'API_KEY=my_secret_value_123456',
    ].join('\n');

    const redacted = redactSecrets(rawLog);
    assert.equal(redacted.includes(secretSentinel), false);
    assert.equal(redacted.includes('superpassword'), false);
    assert.equal(redacted.includes('ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456'), false);
    assert.equal(redacted.includes('my_secret_value_123456'), false);
    assert.match(redacted, /\[REDACTED\]/);

    const passport = createEvidencePassport({
      baseCommit: 'a1b2c3d4e5f6',
      workspaceName: 'u1-ai',
      model: { provider: 'anthropic', model: 'claude-sonnet-4', version: '2026-01' },
      changedFiles: [
        { path: 'src/math.ts', status: 'modified', content: 'export const add = (a: number, b: number) => a + b;\n', added: 1, removed: 1 },
        { path: 'src/old.ts', status: 'deleted' },
      ],
      baselineCheck: { ...fail, output: rawLog },
      candidateCheck: { ...pass, output: 'ok' },
      metrics: { promptTokens: 1200, completionTokens: 450, costUsd: 0.012, durationMs: 1800 },
    });

    const serialized = JSON.stringify(passport);
    assert.equal(serialized.includes(secretSentinel), false);
    assert.equal(serialized.includes('env-secret-should-never-appear-in-passport'), false);
    assert.equal(serialized.includes('export const add'), false, 'raw file content must not be embedded in passport');

    assert.equal(passport.baseCommit, 'a1b2c3d4e5f6');
    assert.equal(passport.outcome, 'fail_to_pass');
    assert.equal(passport.metrics.totalTokens, 1650);
    assert.equal(passport.environment.nodeVersion, process.version);
    assert.equal(passport.environment.arch, process.arch);
    assert.equal(passport.changedFiles.length, 2);
    assert.equal(passport.changedFiles.find((f) => f.path === 'src/old.ts')?.sha256, null);
    assert.equal(passport.changedFiles.find((f) => f.path === 'src/math.ts')?.sha256?.length, 64);

    // Unsigned digest verification passes
    const vUnsigned = verifyPassport(passport);
    assert.equal(vUnsigned.valid, true);
    assert.equal(vUnsigned.digestValid, true);
    assert.equal(vUnsigned.signatureValid, null);

    // Tampering with outcome or baseCommit is rejected
    const tamperedOutcome = { ...passport, outcome: 'pass_to_pass' as const };
    const vTampered = verifyPassport(tamperedOutcome);
    assert.equal(vTampered.valid, false);
    assert.equal(vTampered.digestValid, false);
    assert.ok(vTampered.errors.length > 0);

    // HMAC-SHA256 signing & verification
    const signingKey = 'hmac-test-signing-key-2026';
    const signed = signPassport(passport, signingKey, 'key-1');
    assert.equal(signed.signature?.algorithm, 'hmac-sha256');
    assert.equal(signed.signature?.keyId, 'key-1');

    const vSigned = verifyPassport(signed, signingKey);
    assert.equal(vSigned.valid, true);
    assert.equal(vSigned.digestValid, true);
    assert.equal(vSigned.signatureValid, true);

    // Wrong key is rejected
    const vWrongKey = verifyPassport(signed, 'wrong-key');
    assert.equal(vWrongKey.valid, false);
    assert.equal(vWrongKey.digestValid, true);
    assert.equal(vWrongKey.signatureValid, false);

    // Requiring key on unsigned passport fails
    const vMissingSig = verifyPassport(passport, signingKey);
    assert.equal(vMissingSig.valid, false);
    assert.equal(vMissingSig.signatureValid, false);

    // Tampering with a signed passport fails verification
    const tamperedSigned = { ...signed, baseCommit: 'ffffffffffff' };
    const vTamperedSigned = verifyPassport(tamperedSigned, signingKey);
    assert.equal(vTamperedSigned.valid, false);
    assert.equal(vTamperedSigned.digestValid, false);
  } finally {
    if (prevEnv === undefined) delete process.env.TEST_EVIDENCE_SECRET_TOKEN;
    else process.env.TEST_EVIDENCE_SECRET_TOKEN = prevEnv;
  }
});

test('EvidenceStore persists passports with 0o600 permissions, filters listings, and blocks path traversal', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-evidence-store-'));
  try {
    const store = new EvidenceStore(dir);
    const p1 = createEvidencePassport({
      id: 'passport_alpha',
      createdAt: '2026-12-28T10:00:00.000Z',
      baseCommit: 'commit-1',
      model: { provider: 'local', model: 'qwen3.5:9b' },
      changedFiles: [{ path: 'src/a.ts', status: 'modified', content: 'export const a = 1;' }],
      baselineCheck: fail,
      candidateCheck: pass,
    });
    const p2 = createEvidencePassport({
      id: 'passport_beta',
      createdAt: '2026-12-28T11:00:00.000Z',
      baseCommit: 'commit-2',
      model: { provider: 'local', model: 'qwen3.5:9b' },
      changedFiles: [{ path: 'src/b.ts', status: 'modified', content: 'export const b = 2;' }],
      baselineCheck: pass,
      candidateCheck: fail,
    });

    store.save(p1);
    store.save(p2);

    const fileMode = fs.statSync(path.join(dir, 'passport_alpha.json')).mode & 0o777;
    assert.equal(fileMode, 0o600);

    const fetched = store.get('passport_alpha');
    assert.deepEqual(fetched, p1);
    assert.equal(store.verify('passport_alpha')?.valid, true);

    const all = store.list();
    assert.deepEqual(all.map((p) => p.id), ['passport_beta', 'passport_alpha']);
    assert.deepEqual(store.list({ outcome: 'regression' }).map((p) => p.id), ['passport_beta']);
    assert.deepEqual(store.list({ baseCommit: 'commit-1' }).map((p) => p.id), ['passport_alpha']);
    assert.equal(store.list({ limit: 1 }).length, 1);

    assert.throws(() => store.get('../escape'), /Invalid passport id/);
    assert.equal(store.delete('passport_alpha'), true);
    assert.equal(store.get('passport_alpha'), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('evidenceRoutes exposes Zod-validated Express endpoints for indexing, search, passports, and verification', async () => {
  assert.equal(typeof evidenceRoutes, 'function');

  // macOS resolves TMPDIR below /private/var, which the production workspace guard intentionally blocks.
  // Use a disposable project beside the repository, as the other route tests do.
  const root = fs.realpathSync(fs.mkdtempSync(path.join(process.cwd(), '.tmp-u1-evidence-ws-')));
  const passportDir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-evidence-api-'));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'src/engine.ts'),
    'export class ScoringEngine {\n  evaluate(v: number) { return v + 1; }\n}\nexport function scoreDelta(a: number, b: number) { return b - a; }\n',
  );
  fs.writeFileSync(path.join(root, '.env'), 'SECRET_KEY=sk-live-secret99999999999999\n');

  const app = express();
  app.use(express.json());
  app.use(createEvidenceRouter({ passportDir }));

  const server = http.createServer(app);
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    // 1. POST /api/evidence/index validation & success
    const badIndex = await fetch(`${baseUrl}/api/evidence/index`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root: '' }),
    });
    assert.equal(badIndex.status, 400);

    const blockedRoot = await fetch(`${baseUrl}/api/evidence/index`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root: '/etc' }),
    });
    assert.equal(blockedRoot.status, 400);

    const idxRes = await fetch(`${baseUrl}/api/evidence/index`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root }),
    });
    assert.equal(idxRes.status, 200);
    const idxData = (await idxRes.json()) as {
      root: string;
      stats: { fileCount: number; symbolCount: number };
      topSymbols: Array<{ name: string }>;
    };
    assert.equal(idxData.root, root);
    assert.equal(idxData.stats.fileCount, 1); // .env excluded
    assert.ok(idxData.topSymbols.some((s) => s.name === 'ScoringEngine'));

    // 2. GET /api/evidence/search
    const badSearch = await fetch(`${baseUrl}/api/evidence/search`);
    assert.equal(badSearch.status, 400);

    const searchRes = await fetch(
      `${baseUrl}/api/evidence/search?q=${encodeURIComponent('ScoringEngine')}&root=${encodeURIComponent(root)}&maxChars=500`,
    );
    assert.equal(searchRes.status, 200);
    const searchData = (await searchRes.json()) as {
      symbols: Array<{ name: string; file: string }>;
      contextPack: { snippets: Array<{ file: string; hash: string }>; fileHashes: Record<string, string> };
    };
    assert.equal(searchData.symbols[0]?.name, 'ScoringEngine');
    assert.equal(searchData.contextPack.snippets[0]?.file, 'src/engine.ts');
    assert.ok(searchData.contextPack.fileHashes['src/engine.ts']);

    // 3. POST /api/evidence/passports
    const signingKey = 'route-test-hmac-key';
    const createRes = await fetch(`${baseUrl}/api/evidence/passports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        baseCommit: 'deadbeef1234',
        model: { provider: 'openai', model: 'gpt-5' },
        changedFiles: [{ path: 'src/engine.ts', status: 'modified', content: 'export const x = 1;' }],
        baselineCheck: { command: 'npm test', exitCode: 1, output: 'failed with sk-live-secret99999999999999' },
        candidateCheck: { command: 'npm test', exitCode: 0, output: 'passed' },
        signingKey,
        signingKeyId: 'ci-key',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { passport: { id: string; outcome: string; baselineCheck: { output: string } } };
    assert.equal(created.passport.outcome, 'fail_to_pass');
    assert.equal(created.passport.baselineCheck.output.includes('sk-live-secret99999999999999'), false);

    // 4. GET /api/evidence/passports
    const listRes = await fetch(`${baseUrl}/api/evidence/passports?outcome=fail_to_pass`);
    assert.equal(listRes.status, 200);
    const listData = (await listRes.json()) as { passports: Array<{ id: string }> };
    assert.equal(listData.passports.length, 1);
    assert.equal(listData.passports[0].id, created.passport.id);

    // 5. POST /api/evidence/passports/verify (valid, wrong key, tampered inline, missing id)
    const verifyOk = await fetch(`${baseUrl}/api/evidence/passports/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: created.passport.id, secretKey: signingKey }),
    });
    assert.equal(verifyOk.status, 200);
    const verifyOkData = (await verifyOk.json()) as { valid: boolean; digestValid: boolean; signatureValid: boolean };
    assert.equal(verifyOkData.valid, true);
    assert.equal(verifyOkData.digestValid, true);
    assert.equal(verifyOkData.signatureValid, true);

    const verifyTampered = await fetch(`${baseUrl}/api/evidence/passports/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passport: { ...created.passport, outcome: 'pass_to_pass' },
        secretKey: signingKey,
      }),
    });
    assert.equal(verifyTampered.status, 200);
    const verifyTamperedData = (await verifyTampered.json()) as { valid: boolean; digestValid: boolean };
    assert.equal(verifyTamperedData.valid, false);
    assert.equal(verifyTamperedData.digestValid, false);

    const verifyMissing = await fetch(`${baseUrl}/api/evidence/passports/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'nonexistent_passport_id' }),
    });
    assert.equal(verifyMissing.status, 404);
  } finally {
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(passportDir, { recursive: true, force: true });
  }
});
