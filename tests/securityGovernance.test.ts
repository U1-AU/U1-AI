import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import {
  buildCanonicalPasskeyPayload,
  buildLiveConfirmationPhrase,
  calculateCvss31,
  computeLiveActionScopeDigest,
  evaluateRegulatoryCompliance,
  ExplicitLiveAuthGate,
  PasskeyAuthManager,
  VulnerabilityDisclosureStore,
} from '../server/securityGovernance.js';
import { securityGovernanceRoutes } from '../server/routes/securityGovernance.js';

const ROOT = path.resolve(import.meta.dirname, '..');

function generateEd25519Keypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKey,
  };
}

function generateEs256Keypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKey,
  };
}

test('PasskeyAuthManager handles Ed25519 registration, authentication, replay rejection, sign-count clone detection, TTL expiry, and revocation', () => {
  let clock = Date.parse('2026-12-29T08:00:00.000Z');
  const manager = new PasskeyAuthManager({ challengeTtlMs: 60_000, now: () => clock });
  const { publicKeyPem, privateKey } = generateEd25519Keypair();

  const userId = 'user-alice';
  const rpId = 'u1.ai';
  const origin = 'https://u1.ai';
  const credentialId = 'cred-ed25519-01';

  // 1. Registration
  const regChallenge = manager.beginRegistration({ userId, rpId, origin });
  assert.ok(regChallenge.challengeId);
  assert.match(regChallenge.challenge, /^[A-Za-z0-9_-]{40,}$/);

  const cred = manager.completeRegistration({
    challengeId: regChallenge.challengeId,
    userId,
    rpId,
    origin,
    credentialId,
    publicKeyPem,
    signCount: 1,
  });
  assert.equal(cred.credentialId, credentialId);
  assert.equal(cred.algorithm, 'Ed25519');
  assert.equal(cred.signCount, 1);
  assert.equal(cred.revoked, false);
  assert.equal(manager.listCredentials(userId).length, 1);

  // Replay of registration challenge must fail
  assert.throws(
    () =>
      manager.completeRegistration({
        challengeId: regChallenge.challengeId,
        userId,
        rpId,
        origin,
        credentialId: 'cred-ed25519-02',
        publicKeyPem,
      }),
    /consumed|replay/i,
  );

  // 2. Valid Ed25519 authentication with incremented signCount
  const authChallenge1 = manager.beginAuthentication({ userId, rpId, origin });
  assert.deepEqual(authChallenge1.allowCredentials, [credentialId]);

  const payload1 = buildCanonicalPasskeyPayload(authChallenge1.challenge, origin, rpId, 2);
  const sig1 = crypto.sign(null, Buffer.from(payload1, 'utf8'), privateKey).toString('base64');

  const authResult1 = manager.completeAuthentication({
    challengeId: authChallenge1.challengeId,
    credentialId,
    origin,
    rpId,
    signatureBase64: sig1,
    signCount: 2,
  });
  assert.equal(authResult1.verified, true);
  assert.equal(authResult1.signCount, 2);
  assert.equal(authResult1.cloneDetected, false);

  // 3. Challenge replay must be rejected
  const replayResult = manager.completeAuthentication({
    challengeId: authChallenge1.challengeId,
    credentialId,
    origin,
    rpId,
    signatureBase64: sig1,
    signCount: 3,
  });
  assert.equal(replayResult.verified, false);
  assert.match(replayResult.reason, /replay|consumed/i);

  // 4. Sign-count rollback / clone detection (signCount <= prevSignCount when both > 0)
  const authChallenge2 = manager.beginAuthentication({ userId, rpId, origin });
  const payloadClone = buildCanonicalPasskeyPayload(authChallenge2.challenge, origin, rpId, 2);
  const sigClone = crypto.sign(null, Buffer.from(payloadClone, 'utf8'), privateKey).toString('base64');

  const cloneResult = manager.completeAuthentication({
    challengeId: authChallenge2.challengeId,
    credentialId,
    origin,
    rpId,
    signatureBase64: sigClone,
    signCount: 2,
  });
  assert.equal(cloneResult.verified, false);
  assert.equal(cloneResult.cloneDetected, true);
  assert.match(cloneResult.reason, /rollback|cloned/i);

  // 5. Challenge TTL expiry
  const authChallengeExpired = manager.beginAuthentication({ userId, rpId, origin });
  clock += 61_000;
  const payloadExpired = buildCanonicalPasskeyPayload(authChallengeExpired.challenge, origin, rpId, 3);
  const sigExpired = crypto.sign(null, Buffer.from(payloadExpired, 'utf8'), privateKey).toString('base64');
  const expiredResult = manager.completeAuthentication({
    challengeId: authChallengeExpired.challengeId,
    credentialId,
    origin,
    rpId,
    signatureBase64: sigExpired,
    signCount: 3,
  });
  assert.equal(expiredResult.verified, false);
  assert.match(expiredResult.reason, /expired/i);

  // 6. Revocation blocks future authentications
  const revoked = manager.revokeCredential(credentialId);
  assert.equal(revoked.revoked, true);
  assert.ok(revoked.revokedAt);

  const authChallengeAfterRevoke = manager.beginAuthentication({ userId, rpId, origin });
  assert.deepEqual(authChallengeAfterRevoke.allowCredentials, []);
  const payloadRevoked = buildCanonicalPasskeyPayload(authChallengeAfterRevoke.challenge, origin, rpId, 4);
  const sigRevoked = crypto.sign(null, Buffer.from(payloadRevoked, 'utf8'), privateKey).toString('base64');
  const revokedResult = manager.completeAuthentication({
    challengeId: authChallengeAfterRevoke.challengeId,
    credentialId,
    origin,
    rpId,
    signatureBase64: sigRevoked,
    signCount: 4,
  });
  assert.equal(revokedResult.verified, false);
  assert.match(revokedResult.reason, /revoked/i);
});

test('PasskeyAuthManager supports ECDSA/ES256 verification and rejects origin/rpId mismatches', () => {
  const manager = new PasskeyAuthManager();
  const { publicKeyPem, privateKey } = generateEs256Keypair();

  const reg = manager.beginRegistration({ userId: 'user-bob', rpId: 'app.u1.ai', origin: 'https://app.u1.ai' });
  const cred = manager.completeRegistration({
    challengeId: reg.challengeId,
    userId: 'user-bob',
    rpId: 'app.u1.ai',
    origin: 'https://app.u1.ai',
    credentialId: 'cred-es256-01',
    publicKeyPem,
  });
  assert.equal(cred.algorithm, 'ES256');

  const auth = manager.beginAuthentication({ userId: 'user-bob', rpId: 'app.u1.ai', origin: 'https://app.u1.ai' });
  const payload = buildCanonicalPasskeyPayload(auth.challenge, 'https://app.u1.ai', 'app.u1.ai', 1);
  const signatureBase64 = crypto.sign('sha256', Buffer.from(payload, 'utf8'), privateKey).toString('base64');

  const ok = manager.completeAuthentication({
    challengeId: auth.challengeId,
    credentialId: 'cred-es256-01',
    origin: 'https://app.u1.ai',
    rpId: 'app.u1.ai',
    signatureBase64,
    signCount: 1,
  });
  assert.equal(ok.verified, true);
  assert.equal(ok.algorithm, 'ES256');

  // Wrong origin rejected
  const authBadOrigin = manager.beginAuthentication({ userId: 'user-bob', rpId: 'app.u1.ai', origin: 'https://app.u1.ai' });
  const badRes = manager.completeAuthentication({
    challengeId: authBadOrigin.challengeId,
    credentialId: 'cred-es256-01',
    origin: 'https://evil.example',
    rpId: 'app.u1.ai',
    signatureBase64,
    signCount: 2,
  });
  assert.equal(badRes.verified, false);
  assert.match(badRes.reason, /origin/i);
});

test('calculateCvss31 matches FIRST CVSS v3.1 specification and VulnerabilityDisclosureStore enforces SLA, 90-day window, transitions, and secret redaction', () => {
  // Standard FIRST CVSS v3.1 benchmark vectors
  const criticalUnchanged = calculateCvss31({ av: 'N', ac: 'L', pr: 'N', ui: 'N', s: 'U', c: 'H', i: 'H', a: 'H' });
  assert.equal(criticalUnchanged.baseScore, 9.8);
  assert.equal(criticalUnchanged.severity, 'critical');
  assert.equal(criticalUnchanged.vector, 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H');
  assert.equal(criticalUnchanged.slaDays, 7);

  const criticalChanged = calculateCvss31({ av: 'N', ac: 'L', pr: 'N', ui: 'N', s: 'C', c: 'H', i: 'H', a: 'H' });
  assert.equal(criticalChanged.baseScore, 10.0);
  assert.equal(criticalChanged.severity, 'critical');

  const reflectedXss = calculateCvss31({ av: 'N', ac: 'L', pr: 'N', ui: 'R', s: 'C', c: 'L', i: 'L', a: 'N' });
  assert.equal(reflectedXss.baseScore, 6.1);
  assert.equal(reflectedXss.severity, 'medium');
  assert.equal(reflectedXss.slaDays, 30);

  const zeroImpact = calculateCvss31({ av: 'P', ac: 'H', pr: 'H', ui: 'R', s: 'U', c: 'N', i: 'N', a: 'N' });
  assert.equal(zeroImpact.baseScore, 0);
  assert.equal(zeroImpact.severity, 'none');

  // Disclosure store workflow
  const fixedNow = Date.parse('2026-12-29T00:00:00.000Z');
  const store = new VulnerabilityDisclosureStore({ now: () => fixedNow });
  const leakedSecret = 'sk-live-secret1234567890abcdef1234';
  const report = store.submitReport({
    title: 'Header injection in proxy',
    description: `Repro leaked token ${leakedSecret} and ghp_abcdefghijklmnopqrstuvwxyz123456 in debug logs.`,
    reporter: 'researcher@example.com',
    component: 'server/proxy',
    cvss: { av: 'N', ac: 'L', pr: 'N', ui: 'N', s: 'U', c: 'H', i: 'H', a: 'H' },
  });

  assert.equal(report.status, 'triaged');
  assert.equal(report.severity, 'critical');
  assert.equal(report.slaDays, 7);
  assert.equal(report.disclosureWindowDays, 90);
  assert.equal(report.slaDueAt, new Date(fixedNow + 7 * 86_400_000).toISOString());
  assert.equal(report.disclosureDeadlineAt, new Date(fixedNow + 90 * 86_400_000).toISOString());
  assert.ok(report.redactedSecretsCount >= 2);
  assert.ok(!report.description.includes(leakedSecret));
  assert.ok(!report.description.includes('ghp_abcdefghijklmnopqrstuvwxyz123456'));

  // Cannot skip triaged -> disclosed directly
  assert.throws(() => store.transitionStatus(report.id, 'disclosed'), /Invalid disclosure status transition/i);

  // Valid lifecycle: triaged -> patched -> disclosed
  const patched = store.transitionStatus(report.id, 'patched', {
    actor: 'sec-eng',
    patchCommit: 'abc123def',
    note: 'Patched header sanitization',
  });
  assert.equal(patched.status, 'patched');
  assert.equal(patched.patchCommit, 'abc123def');

  const disclosed = store.transitionStatus(report.id, 'disclosed', {
    actor: 'sec-lead',
    advisoryUrl: 'https://github.com/U1-AU/U1-AI/security/advisories/GHSA-0000-0000-0000',
  });
  assert.equal(disclosed.status, 'disclosed');
  assert.equal(disclosed.history.length, 3);

  // Cannot transition out of disclosed
  assert.throws(() => store.transitionStatus(report.id, 'patched'), /Invalid disclosure status transition/i);
});

test('ExplicitLiveAuthGate enforces fail-closed dry-run default, exact phrase, dual approval, SHA-256 scope binding, TTL expiry, and kill-switch', () => {
  let clock = Date.parse('2026-12-29T08:00:00.000Z');
  const gate = new ExplicitLiveAuthGate({ now: () => clock, maxLeaseTtlSeconds: 300 });
  const scope = { account: 'paper-01', maxNotionalUsd: 500, symbol: 'BTC-USD' };
  const scopeDigest = computeLiveActionScopeDigest(scope);
  const phrase = buildLiveConfirmationPhrase('order-submit', scopeDigest);

  // 1. Default dry-run lock without lease
  const dryDefault = gate.verifyAuthorization({ action: 'order-submit', scope });
  assert.equal(dryDefault.authorized, false);
  assert.equal(dryDefault.mode, 'dry-run');

  // 2. Request without liveModeRequested=true fails closed
  const noLiveFlag = gate.requestLease({
    action: 'order-submit',
    scope,
    requestedBy: 'alice',
    confirmationPhrase: phrase,
    ttlSeconds: 60,
  });
  assert.equal(noLiveFlag.authorized, false);
  assert.equal(noLiveFlag.mode, 'dry-run');

  // 3. Wrong confirmation phrase fails closed
  const badPhrase = gate.requestLease({
    action: 'order-submit',
    scope,
    requestedBy: 'alice',
    confirmationPhrase: 'YES DO IT',
    ttlSeconds: 60,
    liveModeRequested: true,
  });
  assert.equal(badPhrase.authorized, false);
  assert.equal(badPhrase.mode, 'dry-run');

  // 4. Dual approval enforces distinct secondApprover
  const badDual = gate.requestLease({
    action: 'order-submit',
    scope,
    requestedBy: 'alice',
    confirmationPhrase: phrase,
    ttlSeconds: 60,
    liveModeRequested: true,
    requireDualApproval: true,
    secondApprover: 'alice',
  });
  assert.equal(badDual.authorized, false);
  assert.equal(badDual.mode, 'dry-run');

  // 5. Valid lease granted with dual approval
  const granted = gate.requestLease({
    action: 'order-submit',
    scope,
    requestedBy: 'alice',
    confirmationPhrase: phrase,
    ttlSeconds: 60,
    liveModeRequested: true,
    requireDualApproval: true,
    secondApprover: 'bob',
  });
  assert.equal(granted.authorized, true);
  assert.equal(granted.mode, 'live-leased');
  assert.ok(granted.leaseId);
  assert.ok(granted.expiresAt);

  // 6. Exact scope (even with different object key order) verifies
  const verified = gate.verifyAuthorization({
    leaseId: granted.leaseId,
    action: 'order-submit',
    scope: { symbol: 'BTC-USD', account: 'paper-01', maxNotionalUsd: 500 },
  });
  assert.equal(verified.authorized, true);
  assert.equal(verified.mode, 'live-leased');

  // 7. Scope tamper mismatch is blocked
  const tampered = gate.verifyAuthorization({
    leaseId: granted.leaseId,
    action: 'order-submit',
    scope: { account: 'paper-01', maxNotionalUsd: 50000, symbol: 'BTC-USD' },
  });
  assert.equal(tampered.authorized, false);
  assert.equal(tampered.mode, 'dry-run');
  assert.match(tampered.reason, /digest mismatch/i);

  // 8. Lease expiry fails closed
  clock += 61_000;
  const expired = gate.verifyAuthorization({
    leaseId: granted.leaseId,
    action: 'order-submit',
    scope,
  });
  assert.equal(expired.authorized, false);
  assert.equal(expired.mode, 'dry-run');
  assert.match(expired.reason, /expired/i);

  // 9. Fresh lease + instant kill-switch revokes everything and blocks new leases
  const fresh = gate.requestLease({
    action: 'order-submit',
    scope,
    requestedBy: 'alice',
    confirmationPhrase: phrase,
    ttlSeconds: 60,
    liveModeRequested: true,
  });
  assert.equal(fresh.authorized, true);

  const killed = gate.revokeAll('Incident containment');
  assert.equal(killed.killSwitchEngaged, true);
  assert.equal(killed.revokedCount, 1);

  const afterKillVerify = gate.verifyAuthorization({ leaseId: fresh.leaseId, action: 'order-submit', scope });
  assert.equal(afterKillVerify.authorized, false);
  assert.equal(afterKillVerify.mode, 'dry-run');

  const afterKillRequest = gate.requestLease({
    action: 'order-submit',
    scope,
    requestedBy: 'alice',
    confirmationPhrase: phrase,
    ttlSeconds: 60,
    liveModeRequested: true,
  });
  assert.equal(afterKillRequest.authorized, false);
  assert.match(afterKillRequest.reason, /kill-switch/i);
});

test('evaluateRegulatoryCompliance generates deterministic global obligations across AU, EU, US-CA, UK, JP with non-legal-advice disclaimer', () => {
  const matrix = evaluateRegulatoryCompliance({
    jurisdictions: ['AU', 'EU', 'US-CA', 'UK', 'JP'],
    processesPersonalData: true,
    crossBorderTransfer: true,
    highRiskAiUseCase: true,
    collectsChildData: true,
  });

  assert.equal(matrix.informationalOnly, true);
  assert.equal(matrix.notLegalAdvice, true);
  assert.match(matrix.disclaimer, /not legal advice/i);
  assert.equal(matrix.summary.jurisdictionsEvaluated, 5);
  assert.equal(matrix.summary.overallRiskLevel, 'critical');

  const ids = new Set(matrix.consolidatedChecklist.map((o) => o.id));
  assert.ok(ids.has('AU-APP-8'));
  assert.ok(ids.has('EU-AI-ACT-HIGH-RISK'));
  assert.ok(ids.has('EU-GDPR-ART-8'));
  assert.ok(ids.has('US-CA-CPRA-RIGHTS'));
  assert.ok(ids.has('UK-IDTA-TRANSFER'));
  assert.ok(ids.has('UK-CHILDRENS-CODE'));
  assert.ok(ids.has('JP-APPI-ART-28'));
});

test('securityGovernanceRoutes HTTP endpoints validate payloads and exercise all 11 governance routes', async (t) => {
  const app = express();
  app.use(express.json());
  app.use(
    securityGovernanceRoutes({
      passkeys: new PasskeyAuthManager(),
      disclosure: new VulnerabilityDisclosureStore(),
      liveAuth: new ExplicitLiveAuthGate(),
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;

  const postJson = async (pathname: string, body: unknown) => {
    const res = await fetch(`${base}${pathname}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json()) as Record<string, unknown> };
  };

  // 1-4. Passkey routes (challenge -> register -> list -> challenge(auth) -> verify)
  const { publicKeyPem, privateKey } = generateEd25519Keypair();
  const regChall = await postJson('/api/governance/passkeys/challenge', {
    ceremony: 'registration',
    userId: 'u-http',
    rpId: 'u1.ai',
    origin: 'https://u1.ai',
  });
  assert.equal(regChall.status, 201);

  const regDone = await postJson('/api/governance/passkeys/register', {
    challengeId: regChall.data.challengeId,
    userId: 'u-http',
    rpId: 'u1.ai',
    origin: 'https://u1.ai',
    credentialId: 'http-cred-1',
    publicKeyPem,
  });
  assert.equal(regDone.status, 201);

  const listRes = await fetch(`${base}/api/governance/passkeys?userId=u-http`);
  assert.equal(listRes.status, 200);
  const listData = (await listRes.json()) as { credentials: Array<{ credentialId: string }> };
  assert.equal(listData.credentials.length, 1);
  assert.equal(listData.credentials[0]?.credentialId, 'http-cred-1');

  const authChall = await postJson('/api/governance/passkeys/challenge', {
    ceremony: 'authentication',
    userId: 'u-http',
    rpId: 'u1.ai',
    origin: 'https://u1.ai',
  });
  assert.equal(authChall.status, 201);

  const authPayload = buildCanonicalPasskeyPayload(String(authChall.data.challenge), 'https://u1.ai', 'u1.ai', 1);
  const signatureBase64 = crypto.sign(null, Buffer.from(authPayload, 'utf8'), privateKey).toString('base64');

  const verifyOk = await postJson('/api/governance/passkeys/verify', {
    challengeId: authChall.data.challengeId,
    credentialId: 'http-cred-1',
    origin: 'https://u1.ai',
    rpId: 'u1.ai',
    signatureBase64,
    signCount: 1,
  });
  assert.equal(verifyOk.status, 200);
  assert.equal(verifyOk.data.verified, true);

  // 5-7. Disclosure routes (cvss, submit report, list reports)
  const cvssRes = await postJson('/api/governance/disclosure/cvss', {
    av: 'N',
    ac: 'L',
    pr: 'N',
    ui: 'N',
    s: 'U',
    c: 'H',
    i: 'H',
    a: 'H',
  });
  assert.equal(cvssRes.status, 200);
  assert.equal(cvssRes.data.baseScore, 9.8);

  const reportRes = await postJson('/api/governance/disclosure/reports', {
    title: 'Auth bypass in admin endpoint',
    description: 'PoC uses sk-live-abcdef1234567890abcdef1234 against staging.',
    reporter: 'hunter@example.com',
    cvss: { av: 'N', ac: 'L', pr: 'N', ui: 'N', s: 'U', c: 'H', i: 'H', a: 'H' },
  });
  assert.equal(reportRes.status, 201);
  const createdReport = reportRes.data.report as { description: string; severity: string };
  assert.equal(createdReport.severity, 'critical');
  assert.ok(!createdReport.description.includes('sk-live-abcdef1234567890abcdef1234'));

  const reportsListRes = await fetch(`${base}/api/governance/disclosure/reports?severity=critical`);
  assert.equal(reportsListRes.status, 200);
  const reportsListData = (await reportsListRes.json()) as { reports: unknown[] };
  assert.equal(reportsListData.reports.length, 1);

  // 8-10. Live-auth routes (request, verify, revoke-all)
  const scope = { target: 'deploy-prod', release: '3.0.1' };
  const phrase = buildLiveConfirmationPhrase('release-promote', computeLiveActionScopeDigest(scope));

  const dryVerify = await postJson('/api/governance/live-auth/verify', {
    action: 'release-promote',
    scope,
  });
  assert.equal(dryVerify.status, 403);
  assert.equal(dryVerify.data.mode, 'dry-run');

  const leaseReq = await postJson('/api/governance/live-auth/request', {
    action: 'release-promote',
    scope,
    requestedBy: 'ops-alice',
    confirmationPhrase: phrase,
    ttlSeconds: 120,
    liveModeRequested: true,
  });
  assert.equal(leaseReq.status, 201);
  assert.equal(leaseReq.data.authorized, true);

  const leaseVerify = await postJson('/api/governance/live-auth/verify', {
    leaseId: leaseReq.data.leaseId,
    action: 'release-promote',
    scope,
  });
  assert.equal(leaseVerify.status, 200);
  assert.equal(leaseVerify.data.authorized, true);

  const revokeAll = await postJson('/api/governance/live-auth/revoke-all', { reason: 'drill' });
  assert.equal(revokeAll.status, 200);
  assert.equal(revokeAll.data.killSwitchEngaged, true);

  const postRevokeVerify = await postJson('/api/governance/live-auth/verify', {
    leaseId: leaseReq.data.leaseId,
    action: 'release-promote',
    scope,
  });
  assert.equal(postRevokeVerify.status, 403);
  assert.equal(postRevokeVerify.data.authorized, false);

  // 11. Regulatory compliance route + Zod validation error check
  const regRes = await postJson('/api/governance/regulation/evaluate', {
    jurisdictions: ['AU', 'EU'],
    processesPersonalData: true,
    crossBorderTransfer: true,
    highRiskAiUseCase: true,
  });
  assert.equal(regRes.status, 200);
  assert.equal(regRes.data.notLegalAdvice, true);

  const badZod = await postJson('/api/governance/regulation/evaluate', {
    jurisdictions: ['MARS'],
    processesPersonalData: true,
    crossBorderTransfer: false,
  });
  assert.equal(badZod.status, 400);
});

test('SECURITY.md and RFC 9116 public/.well-known/security.txt exist with required disclosure fields', () => {
  const securityMdPath = path.join(ROOT, 'SECURITY.md');
  const securityTxtPath = path.join(ROOT, 'public', '.well-known', 'security.txt');

  assert.equal(fs.existsSync(securityMdPath), true, 'SECURITY.md must exist');
  assert.equal(fs.existsSync(securityTxtPath), true, 'public/.well-known/security.txt must exist');

  const securityMd = fs.readFileSync(securityMdPath, 'utf8');
  assert.match(securityMd, /90-day/i);
  assert.match(securityMd, /safe harbor/i);
  assert.match(securityMd, /out-of-scope/i);
  assert.match(securityMd, /never commit/i);
  assert.match(securityMd, /https:\/\/github\.com\/U1-AU\/U1-AI\/security\/advisories\/new/);

  const securityTxt = fs.readFileSync(securityTxtPath, 'utf8');
  assert.match(securityTxt, /^Contact:\s+https:\/\/github\.com\/U1-AU\/U1-AI\/security\/advisories\/new$/m);
  assert.match(securityTxt, /^Policy:\s+https:\/\/.+SECURITY\.md$/m);
  assert.match(securityTxt, /^Preferred-Languages:\s+en$/m);
  assert.match(securityTxt, /^Canonical:\s+https:\/\/.+security\.txt$/m);
  const expiresMatch = securityTxt.match(/^Expires:\s+(\S+)$/m);
  assert.ok(expiresMatch, 'security.txt must declare Expires');
  const expiresTime = Date.parse(expiresMatch[1]);
  assert.ok(!Number.isNaN(expiresTime) && expiresTime > Date.now(), 'security.txt Expires must be a valid future ISO timestamp');
});
