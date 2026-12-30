import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import {
  computeAttestationDigest,
  computeRevenueSplitReceipt,
  createAttestationChallenge,
  evaluateDeveloperCertification,
  inspectReleaseSigningReadiness,
  inspectWatchOnlyWallet,
  listAttestationReceipts,
  listBugBountyReports,
  listCertificationRecords,
  listFutureTechExperiments,
  listLicenseGrants,
  recordLicenseGrant,
  registerFutureTechExperiment,
  SafePaperTradingAdapter,
  submitBugBountyReport,
  verifyAttestationResponse,
  WalletSecurityError,
} from '../server/ecosystemAdapters.js';
import { ecosystemAdaptersRoutes } from '../server/routes/ecosystemAdapters.js';

function makeTempLedgerPath(label: string): { dir: string; storagePath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `u1-eco-${label}-`));
  return { dir, storagePath: path.join(dir, 'ecosystem-ledger.json') };
}

async function requestJson(
  baseUrl: string,
  method: 'GET' | 'POST',
  routePath: string,
  body?: unknown,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

test('createAttestationChallenge & verifyAttestationResponse enforce 32-byte nonce, single-use replay rejection, expiry, and audited receipt persistence', () => {
  const { dir, storagePath } = makeTempLedgerPath('attest');
  try {
    const nowMs = 1_770_000_000_000;
    const ch1 = createAttestationChallenge({
      kind: 'sev-snp',
      subject: 'enclave-alpha',
      ttlMs: 60_000,
      nowMs,
      storagePath,
    });
    const ch2 = createAttestationChallenge({
      kind: 'fido2-key',
      subject: 'yubikey-1',
      ttlMs: 60_000,
      nowMs,
      storagePath,
    });

    // Cryptographically random 32-byte (64-hex) unique nonces
    assert.match(ch1.nonce, /^[0-9a-f]{64}$/);
    assert.match(ch2.nonce, /^[0-9a-f]{64}$/);
    assert.notEqual(ch1.nonce, ch2.nonce);
    assert.equal(ch1.consumed, false);

    const measurement = 'aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899';
    const digest = computeAttestationDigest({
      kind: 'sev-snp',
      measurementHex: measurement,
      nonce: ch1.nonce,
      firmwareVersion: '2.5.0',
      secretKey: 'hmac-secret-test',
    });

    // 1. Valid first-use verification succeeds
    const okReceipt = verifyAttestationResponse({
      challengeId: ch1.challengeId,
      kind: 'sev-snp',
      measurementHex: measurement,
      allowedMeasurements: [measurement],
      signedDigestHex: digest,
      secretKey: 'hmac-secret-test',
      firmwareVersion: '2.5.0',
      minFirmwareVersion: '2.4.0',
      nowMs: nowMs + 5_000,
      storagePath,
    });
    assert.equal(okReceipt.verified, true);
    assert.equal(okReceipt.replayRejected, false);
    assert.equal(okReceipt.expired, false);
    assert.equal(okReceipt.hardwareRootVerified, false);
    assert.equal(okReceipt.verificationMode, 'software-policy-only');
    assert.match(okReceipt.receiptSha256, /^[0-9a-f]{64}$/);

    // 2. Replaying the exact same challenge/nonce MUST be rejected
    const replayReceipt = verifyAttestationResponse({
      challengeId: ch1.challengeId,
      kind: 'sev-snp',
      measurementHex: measurement,
      allowedMeasurements: [measurement],
      signedDigestHex: digest,
      secretKey: 'hmac-secret-test',
      firmwareVersion: '2.5.0',
      minFirmwareVersion: '2.4.0',
      nowMs: nowMs + 6_000,
      storagePath,
    });
    assert.equal(replayReceipt.verified, false);
    assert.equal(replayReceipt.replayRejected, true);
    assert.equal(replayReceipt.checks.singleUseFresh, false);

    // 3. Expired challenge MUST be rejected
    const expiredDigest = computeAttestationDigest({
      kind: 'fido2-key',
      measurementHex: measurement,
      nonce: ch2.nonce,
      firmwareVersion: '5.4.3',
    });
    const expiredReceipt = verifyAttestationResponse({
      challengeId: ch2.challengeId,
      kind: 'fido2-key',
      measurementHex: measurement,
      allowedMeasurements: [measurement],
      signedDigestHex: expiredDigest,
      firmwareVersion: '5.4.3',
      minFirmwareVersion: '5.0.0',
      nowMs: nowMs + 120_000,
      storagePath,
    });
    assert.equal(expiredReceipt.verified, false);
    assert.equal(expiredReceipt.expired, true);

    // 4. All three receipts persisted cleanly to JSON ledger
    const persisted = listAttestationReceipts({ storagePath });
    assert.equal(persisted.length, 3);
    assert.equal(persisted[0].verified, true);
    assert.equal(persisted[1].replayRejected, true);
    assert.equal(persisted[2].expired, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('computeRevenueSplitReceipt, recordLicenseGrant & listLicenseGrants persist honest local SHA-256 receipts', () => {
  const { dir, storagePath } = makeTempLedgerPath('licenses');
  try {
    const r1 = computeRevenueSplitReceipt({
      grossAmountUsd: 2500,
      revenueSharePct: 10,
      program: 'education-license',
      payerLabel: 'Coastal University',
      payeeLabel: 'Creator Studio',
      referenceId: 'quote-2026-01',
    });
    const r2 = computeRevenueSplitReceipt({
      grossAmountUsd: 2500,
      revenueSharePct: 10,
      program: 'education-license',
      payerLabel: 'Coastal University',
      payeeLabel: 'Creator Studio',
      referenceId: 'quote-2026-01',
    });

    assert.equal(r1.receiptSha256, r2.receiptSha256);
    assert.equal(r1.receiptId, r2.receiptId);
    assert.equal(r1.gross, 2500);
    assert.equal(r1.platformFee, 250);
    assert.equal(r1.creatorNet, 2250);
    assert.equal(r1.ledgerMode, 'local-accounting-ledger');
    assert.equal(r1.externalPaymentProcessed, false);

    const grant = recordLicenseGrant({
      organization: 'Coastal University',
      tier: 'education',
      seatCount: 120,
      grossAmountUsd: 3600,
      contactDomain: 'coastal.edu',
      notes: 'Annual engineering lab cohort',
      storagePath,
    });

    assert.equal(grant.status, 'recorded-local-ledger');
    assert.equal(grant.receipt.platformFeePct, 10);
    assert.equal(grant.receipt.platformFee, 360);
    assert.equal(grant.receipt.creatorNet, 3240);
    assert.equal(grant.receipt.externalPaymentProcessed, false);
    assert.match(grant.receipt.receiptSha256, /^[0-9a-f]{64}$/);

    const listed = listLicenseGrants({ storagePath });
    assert.equal(listed.length, 1);
    assert.equal(listed[0].grantId, grant.grantId);
    assert.equal(listed[0].receipt.receiptId, grant.receipt.receiptId);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('submitBugBountyReport, listBugBountyReports & evaluateDeveloperCertification persist and score deterministically', () => {
  const { dir, storagePath } = makeTempLedgerPath('bounty-cert');
  try {
    const crit = submitBugBountyReport({
      title: 'Sandbox path traversal bypass on symlinked workspace',
      severity: 'critical',
      component: 'server/workspace.ts',
      reporter: 'sec-auditor-42',
      reproductionSteps: '1. Create symlink outside workspace root. 2. Request read via API.',
      cvssScore: 9.4,
      storagePath,
    });
    const low = submitBugBountyReport({
      title: 'Verbose error message on invalid optional query param',
      severity: 'low',
      component: 'server/routes/ecosystemAdapters.ts',
      reporter: 'researcher-7',
      reproductionSteps: '1. Send malformed optional param.',
      storagePath,
    });

    assert.equal(crit.status, 'triaged');
    assert.equal(crit.slaHours, 4);
    assert.deepEqual(crit.suggestedBountyRangeUsd, [7500, 25000]);
    assert.equal(low.slaHours, 168);

    const reports = listBugBountyReports({ storagePath });
    assert.equal(reports.length, 2);
    assert.equal(reports[0].reportId, crit.reportId);

    // Deterministic certification checks
    const certA = evaluateDeveloperCertification({
      developerName: 'Jordan Lee',
      track: 'security-auditor',
      passedUnitTests: true,
      passedSecurityReview: true,
      signedArtifactVerified: true,
      documentationComplete: true,
      attestationVerified: true,
      storagePath,
    });
    const certB = evaluateDeveloperCertification({
      developerName: 'Jordan Lee',
      track: 'security-auditor',
      passedUnitTests: true,
      passedSecurityReview: true,
      signedArtifactVerified: true,
      documentationComplete: true,
      attestationVerified: true,
      persist: false,
      storagePath,
    });

    assert.equal(certA.certified, true);
    assert.equal(certA.tier, 'principal');
    assert.equal(certA.scorePct, 100);
    assert.equal(certA.credentialSha256, certB.credentialSha256);
    assert.equal(certA.credentialId, certB.credentialId);

    const failedCert = evaluateDeveloperCertification({
      developerName: 'Taylor Kim',
      track: 'local-ai-builder',
      passedUnitTests: true,
      passedSecurityReview: false,
      signedArtifactVerified: true,
      documentationComplete: true,
      attestationVerified: true,
      storagePath,
    });
    assert.equal(failedCert.certified, false);
    assert.equal(failedCert.tier, 'not-certified');
    assert.equal(failedCert.missingRequirements.length, 1);

    const certRecords = listCertificationRecords({ storagePath });
    assert.equal(certRecords.length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('listFutureTechExperiments & registerFutureTechExperiment manage U1-0596 R&D incubator registry', () => {
  const { dir, storagePath } = makeTempLedgerPath('rd');
  try {
    const initial = listFutureTechExperiments({ storagePath });
    assert.ok(initial.length >= 3);
    assert.ok(initial.every((e) => e.programCode === 'U1-0596'));

    const created = registerFutureTechExperiment({
      title: 'Zero-Knowledge Provenance Receipts for Local Model Weights',
      track: 'cryptography',
      stage: 'prototype',
      owner: 'Applied Crypto Team',
      hypothesis: 'Succinct proofs can attest weight provenance without disclosing proprietary adapter parameters.',
      successMetric: 'Verification time < 25ms on consumer laptop CPU.',
      safetyGate: 'Independent cryptographic audit prior to default-on flag.',
      storagePath,
    });

    assert.equal(created.programCode, 'U1-0596');
    assert.equal(created.source, 'registered');
    assert.match(created.fingerprintSha256, /^[0-9a-f]{64}$/);

    const after = listFutureTechExperiments({ storagePath });
    assert.equal(after.length, initial.length + 1);
    assert.ok(after.some((e) => e.experimentId === created.experimentId));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('inspectReleaseSigningReadiness verifies real repo files and checks signing env var presence without ever exposing secret values', () => {
  const secretSentinel = 'SUPER-SECRET-NOTARY-VALUE-DO-NOT-LEAK-998877';

  // 1. Real repository with empty signing env
  const realDefault = inspectReleaseSigningReadiness({ env: {} });
  assert.equal(realDefault.summary.repoFilesReady, true);
  assert.equal(realDefault.summary.repoFilesPresent, 5);
  assert.equal(realDefault.summary.repoFilesTotal, 5);
  assert.equal(realDefault.summary.signingEnvConfigured, 0);
  assert.equal(realDefault.summary.overallStatus, 'repo-ready-signing-env-missing');
  assert.equal(realDefault.summary.workflowUsesAdHocSigning, true);

  // 2. Real repository with synthetic signing env — verify presence=true and zero secret leakage
  const withEnv = inspectReleaseSigningReadiness({
    env: {
      APPLE_DEVELOPER_ID: `Developer ID Application: ${secretSentinel}`,
      APPLE_ID: `release@${secretSentinel}.example`,
      APPLE_TEAM_ID: secretSentinel,
      APPLE_APP_SPECIFIC_PASSWORD: secretSentinel,
      CSC_LINK: secretSentinel,
      CSC_KEY_PASSWORD: secretSentinel,
      GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: secretSentinel,
    },
  });
  assert.equal(withEnv.summary.appleNotarizationEnvReady, true);
  assert.equal(withEnv.summary.codeSigningBundleEnvReady, true);
  assert.equal(withEnv.summary.playStoreEnvReady, true);
  assert.equal(withEnv.summary.overallStatus, 'ready-for-notarized-release');
  assert.equal(withEnv.summary.readinessScorePct, 100);
  assert.equal(JSON.stringify(withEnv).includes(secretSentinel), false);

  // 3. Synthetic empty repo dir detects incomplete repo artifacts
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-empty-repo-'));
  try {
    const missing = inspectReleaseSigningReadiness({ repoRoot: emptyDir, env: {} });
    assert.equal(missing.summary.repoFilesReady, false);
    assert.equal(missing.summary.repoFilesPresent, 0);
    assert.equal(missing.summary.overallStatus, 'incomplete-repo-artifacts');
  } finally {
    fs.rmSync(emptyDir, { recursive: true, force: true });
  }
});

test('inspectWatchOnlyWallet strictly rejects all secret key material formats', () => {
  const secretSamples = [
    {
      chain: 'eth' as const,
      input: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
    },
    {
      chain: 'eth' as const,
      input: '0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318',
    },
    {
      chain: 'btc' as const,
      input: 'xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi',
    },
    {
      chain: 'btc' as const,
      input: '5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ',
    },
    {
      chain: 'sol' as const,
      input: `[${Array.from({ length: 64 }, (_, i) => i + 1).join(',')}]`,
    },
  ];

  for (const sample of secretSamples) {
    assert.throws(
      () => inspectWatchOnlyWallet({ address: sample.input, chain: sample.chain }),
      (err: unknown) => err instanceof WalletSecurityError && err.code === 'SECRET_MATERIAL_REJECTED',
    );
  }
});

test('Express /api/ecosystem/* routes validate payloads with Zod, persist state, and reject replayed nonces & wallet secrets', async () => {
  const { dir, storagePath } = makeTempLedgerPath('http');
  const app = express();
  app.use(express.json());
  app.use(
    ecosystemAdaptersRoutes(new SafePaperTradingAdapter({ initialCashUsd: 25_000, maxDailyLossUsd: 500 }), {
      storagePath,
      env: {},
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. GET /api/ecosystem/overview
    const ov1 = await requestJson(baseUrl, 'GET', '/api/ecosystem/overview');
    assert.equal(ov1.status, 200);
    assert.ok(ov1.data.paperTrading);
    assert.ok(ov1.data.signingReadiness);

    // 2. GET /api/ecosystem/signing-readiness
    const signRes = await requestJson(baseUrl, 'GET', '/api/ecosystem/signing-readiness');
    assert.equal(signRes.status, 200);
    const summary = signRes.data.summary as { repoFilesReady: boolean };
    assert.equal(summary.repoFilesReady, true);

    // 3. POST /api/ecosystem/attestation/challenge + verify + replay rejection
    const chRes = await requestJson(baseUrl, 'POST', '/api/ecosystem/attestation/challenge', {
      kind: 'tdx',
      subject: 'tdx-worker-1',
    });
    assert.equal(chRes.status, 201);
    const challengeId = chRes.data.challengeId as string;
    const nonce = chRes.data.nonce as string;
    assert.match(nonce, /^[0-9a-f]{64}$/);

    const meas = '11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff';
    const digest = computeAttestationDigest({
      kind: 'tdx',
      measurementHex: meas,
      nonce,
      firmwareVersion: '3.1.0',
    });

    const v1 = await requestJson(baseUrl, 'POST', '/api/ecosystem/attestation/verify', {
      challengeId,
      kind: 'tdx',
      measurementHex: meas,
      allowedMeasurements: [meas],
      signedDigestHex: digest,
      firmwareVersion: '3.1.0',
      minFirmwareVersion: '3.0.0',
    });
    assert.equal(v1.status, 200);
    assert.equal(v1.data.verified, true);
    assert.equal(v1.data.replayRejected, false);

    // Replay over HTTP -> rejected!
    const v2 = await requestJson(baseUrl, 'POST', '/api/ecosystem/attestation/verify', {
      challengeId,
      kind: 'tdx',
      measurementHex: meas,
      allowedMeasurements: [meas],
      signedDigestHex: digest,
      firmwareVersion: '3.1.0',
      minFirmwareVersion: '3.0.0',
    });
    assert.equal(v2.status, 200);
    assert.equal(v2.data.verified, false);
    assert.equal(v2.data.replayRejected, true);

    // 4. POST /api/ecosystem/licenses + Zod validation
    const licBad = await requestJson(baseUrl, 'POST', '/api/ecosystem/licenses', {
      organization: '',
      tier: 'education',
      seatCount: 0,
      grossAmountUsd: -50,
    });
    assert.equal(licBad.status, 400);

    const licOk = await requestJson(baseUrl, 'POST', '/api/ecosystem/licenses', {
      organization: 'Northern Institute of Tech',
      tier: 'institutional',
      seatCount: 40,
      grossAmountUsd: 2000,
    });
    assert.equal(licOk.status, 201);
    const licReceipt = licOk.data.receipt as { externalPaymentProcessed: boolean; creatorNet: number };
    assert.equal(licReceipt.externalPaymentProcessed, false);
    assert.equal(licReceipt.creatorNet, 1800);

    // 5. POST /api/ecosystem/bug-bounty + Zod validation
    const bbBad = await requestJson(baseUrl, 'POST', '/api/ecosystem/bug-bounty', {
      title: 'x',
      severity: 'extreme',
    });
    assert.equal(bbBad.status, 400);

    const bbOk = await requestJson(baseUrl, 'POST', '/api/ecosystem/bug-bounty', {
      title: 'Header injection in webhook relay',
      severity: 'high',
      component: 'server/webhook.ts',
      reporter: 'whitehat-1',
      reproductionSteps: 'Send CRLF sequence in custom header field.',
    });
    assert.equal(bbOk.status, 201);
    assert.equal(bbOk.data.slaHours, 24);

    // 6. POST /api/ecosystem/certification/evaluate
    const certRes = await requestJson(baseUrl, 'POST', '/api/ecosystem/certification/evaluate', {
      developerName: 'Morgan Chen',
      track: 'enterprise-integrator',
      passedUnitTests: true,
      passedSecurityReview: true,
      signedArtifactVerified: true,
      documentationComplete: true,
      attestationVerified: false,
    });
    assert.equal(certRes.status, 200);
    assert.equal(certRes.data.certified, true);
    assert.equal(certRes.data.tier, 'professional');

    // 7. POST /api/ecosystem/experiments
    const expOk = await requestJson(baseUrl, 'POST', '/api/ecosystem/experiments', {
      title: 'Local Federated LoRA Aggregation',
      track: 'local-inference',
      stage: 'sandbox',
      owner: 'Federated Systems Lab',
      hypothesis: 'Secure aggregation of LoRA deltas improves coding accuracy without centralizing prompts.',
      successMetric: '+6% HumanEval pass@1 with zero raw prompt egress.',
      safetyGate: 'Differential privacy epsilon <= 1.0 enforced before any delta export.',
    });
    assert.equal(expOk.status, 201);
    assert.equal(expOk.data.programCode, 'U1-0596');

    // 8. POST /api/ecosystem/wallet/watch-inspect secret rejection
    const walletSecret = await requestJson(baseUrl, 'POST', '/api/ecosystem/wallet/watch-inspect', {
      address: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
      chain: 'eth',
    });
    assert.equal(walletSecret.status, 400);
    assert.equal(walletSecret.data.securityRejected, true);
    assert.equal(walletSecret.data.code, 'SECRET_MATERIAL_REJECTED');

    // 9. POST /api/ecosystem/paper-trading/order blocks live mode
    const liveAttempt = await requestJson(baseUrl, 'POST', '/api/ecosystem/paper-trading/order', {
      symbol: 'MSFT',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 2,
      priceUsd: 400,
      mode: 'live',
    });
    assert.equal(liveAttempt.status, 200);
    assert.equal(liveAttempt.data.status, 'REJECTED');
    assert.equal(liveAttempt.data.liveExecutionBlocked, true);
    assert.equal(liveAttempt.data.externalBrokerContacted, false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
