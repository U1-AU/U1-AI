import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import { CortexStore } from '../server/cortex.js';
import { createTrustRoutes } from '../server/routes/trust.js';
import {
  EmergencyStopController,
  EmergencyStopError,
  detectCrisisSupport,
  evaluateTradeProposal,
  inspectOutboundFlow,
  redactSensitiveText,
} from '../server/trustCenter.js';

// Build synthetic test fixtures dynamically so static secret scanners do not mistake them for real keys.
const FAKE_OPENAI_KEY = ['sk', 'proj', 'AbCdEfGhIjKlMnOpQrStUvWx1234'].join('-');
const FAKE_GITHUB_TOKEN = ['ghp', '1234567890abcdefABCDEF1234567890abcd'].join('_');
const FAKE_AWS_KEY = ['AKIA', 'IOSFODNN7EXAMPLE'].join('');
const FAKE_PEM_KEY = [
  '-----BEGIN PRIVATE' + ' KEY-----',
  'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCfakeKeyMaterialOnlyForUnitTest',
  '-----END PRIVATE' + ' KEY-----',
].join('\n');
const FAKE_JWT = [
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
  'eyJzdWIiOiJ1c2VyXzEyMyIsIm5hbWUiOiJUZXN0IFVzZXIifQ',
  'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
].join('.');
// Valid Luhn test card (standard Stripe/Visa test pattern)
const FAKE_CARD = ['4242', '4242', '4242', '4242'].join('-');
// Valid ATO TFN checksum: 1*1 + 2*4 + 3*3 + 4*7 + 5*5 + 6*8 + 7*6 + 8*9 + 2*10 = 253 (253 % 11 === 0)
const FAKE_TFN = ['123', '456', '782'].join(' ');

async function withServer(
  fn: (baseUrl: string, deps: { emergencyStop: EmergencyStopController; cortex: CortexStore }) => Promise<void>,
): Promise<void> {
  const emergencyStop = new EmergencyStopController({ codeGenerator: () => 'ESTOP-TEST1234' });
  const cortex = new CortexStore();
  const app = express();
  app.use(express.json());
  app.use(createTrustRoutes({ emergencyStop, cortex }));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl, { emergencyStop, cortex });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

test('Privacy Lens DLP detects and redacts API keys, GitHub tokens, AWS keys, private keys, JWTs, cards, and TFNs', () => {
  const payload = [
    `OpenAI: ${FAKE_OPENAI_KEY}`,
    `GitHub: ${FAKE_GITHUB_TOKEN}`,
    `AWS: ${FAKE_AWS_KEY}`,
    `JWT: ${FAKE_JWT}`,
    `Card: ${FAKE_CARD}`,
    `TFN: ${FAKE_TFN}`,
    FAKE_PEM_KEY,
  ].join('\n');

  const { redactedPreview, findings } = redactSensitiveText(payload);
  const kinds = new Set(findings.map((f) => f.kind));

  assert.ok(kinds.has('api_key'));
  assert.ok(kinds.has('github_token'));
  assert.ok(kinds.has('aws_access_key'));
  assert.ok(kinds.has('jwt'));
  assert.ok(kinds.has('credit_card'));
  assert.ok(kinds.has('tfn'));
  assert.ok(kinds.has('private_key'));

  // Raw secrets must never appear in the redacted preview or finding previews.
  assert.ok(!redactedPreview.includes(FAKE_OPENAI_KEY));
  assert.ok(!redactedPreview.includes(FAKE_GITHUB_TOKEN));
  assert.ok(!redactedPreview.includes(FAKE_AWS_KEY));
  assert.ok(!redactedPreview.includes(FAKE_JWT));
  assert.ok(!redactedPreview.includes(FAKE_CARD));
  assert.ok(!redactedPreview.includes(FAKE_TFN));
  assert.ok(!redactedPreview.includes('MIIEvQIBADAN'));

  for (const finding of findings) {
    assert.ok(!finding.maskedPreview.includes(FAKE_OPENAI_KEY));
    assert.ok(!finding.maskedPreview.includes(FAKE_GITHUB_TOKEN));
    assert.ok(!finding.maskedPreview.includes(FAKE_JWT));
  }
});

test('Privacy Lens enforces hard deny on local-to-cloud violations and unredacted non-local secrets', () => {
  // 1. projectLocalOnly === true && !isLocal -> HARD DENY even with clean payload & explicitOverride
  const localOnlyBlocked = inspectOutboundFlow({
    destination: 'openai',
    isLocal: false,
    model: 'gpt-4o',
    dataCategories: ['code'],
    payloadText: 'Summarize this architecture diagram.',
    projectLocalOnly: true,
    explicitOverride: true,
  });
  assert.equal(localOnlyBlocked.allowed, false);
  assert.equal(localOnlyBlocked.decision, 'deny');
  assert.ok(localOnlyBlocked.blockedReasons.some((r) => /local-only/i.test(r)));

  // 2. projectLocalOnly === true && isLocal === true -> allowed
  const localAllowed = inspectOutboundFlow({
    destination: 'ollama',
    isLocal: true,
    model: 'llama3.3',
    dataCategories: ['code'],
    payloadText: `Local debug with ${FAKE_OPENAI_KEY}`,
    projectLocalOnly: true,
  });
  assert.equal(localAllowed.allowed, true);
  assert.equal(localAllowed.decision, 'allow_local');
  assert.equal(localAllowed.highConfidenceCount, 1);
  assert.ok(localAllowed.redactedPreview.includes('[REDACTED:API_KEY]'));

  // 3. Non-local with unredacted secret -> HARD DENY without explicitOverride
  const secretBlocked = inspectOutboundFlow({
    destination: 'anthropic',
    isLocal: false,
    model: 'claude-sonnet',
    dataCategories: ['prompt'],
    payloadText: `Use token ${FAKE_GITHUB_TOKEN} to fetch repo.`,
    projectLocalOnly: false,
  });
  assert.equal(secretBlocked.allowed, false);
  assert.equal(secretBlocked.decision, 'deny');
  assert.equal(secretBlocked.highConfidenceCount, 1);
  assert.ok(!secretBlocked.redactedPreview.includes(FAKE_GITHUB_TOKEN));

  // 4. Non-local with explicitOverride -> allowed with warning
  const secretOverride = inspectOutboundFlow({
    destination: 'anthropic',
    isLocal: false,
    payloadText: `Use token ${FAKE_GITHUB_TOKEN} to fetch repo.`,
    projectLocalOnly: false,
    explicitOverride: true,
  });
  assert.equal(secretOverride.allowed, true);
  assert.equal(secretOverride.decision, 'allow_with_override');
  assert.ok(secretOverride.warnings.length > 0);

  // 5. Clean non-local payload -> allowed cleanly
  const cleanCloud = inspectOutboundFlow({
    destination: 'openai',
    isLocal: false,
    payloadText: 'Explain how TypeScript discriminated unions work. Ticket #1234567890123451.',
  });
  assert.equal(cleanCloud.allowed, true);
  assert.equal(cleanCloud.decision, 'allow');
  assert.equal(cleanCloud.findings.length, 0);
});

test('EmergencyStopController immediately halts all subscribers and requires confirmation code to release', () => {
  const controller = new EmergencyStopController({ codeGenerator: () => 'ESTOP-9999' });
  const events: string[] = [];

  // Register a failing subscriber first to verify error isolation across subscribers.
  controller.subscribe(() => {
    throw new Error('broken connector');
  });
  const unsubTask = controller.onHalt((evt) => {
    events.push(`halted:${evt.reason}:${evt.actor}`);
  });
  controller.subscribe((evt) => {
    events.push(`all:${evt.type}:${evt.actor}`);
  });

  assert.equal(controller.isEngaged(), false);

  const engaged = controller.engage('Anomalous autonomous loop', 'owner');
  assert.equal(controller.isEngaged(), true);
  assert.equal(engaged.confirmationCode, 'ESTOP-9999');
  assert.equal(engaged.notifiedSubscribers, 2);
  assert.deepEqual(events, [
    'halted:Anomalous autonomous loop:owner',
    'all:engaged:owner',
  ]);

  // Wrong confirmation code must fail closed and keep kill switch engaged.
  assert.throws(
    () => controller.release('owner', 'WRONG-CODE'),
    (err: unknown) => err instanceof EmergencyStopError && err.code === 'INVALID_CONFIRMATION_CODE',
  );
  assert.equal(controller.isEngaged(), true);

  // Unsubscribe halt listener, then release with exact confirmation code.
  unsubTask();
  const releasedStatus = controller.release('owner', 'ESTOP-9999');
  assert.equal(controller.isEngaged(), false);
  assert.equal(releasedStatus.engaged, false);
  assert.equal(releasedStatus.releasedBy, 'owner');
  assert.equal(releasedStatus.history.length, 2);
  assert.equal(events.at(-1), 'all:released:owner');

  // Releasing when not engaged throws NOT_ENGAGED.
  assert.throws(
    () => controller.release('owner', 'ESTOP-9999'),
    (err: unknown) => err instanceof EmergencyStopError && err.code === 'NOT_ENGAGED',
  );
});

test('Financial risk gate defaults strictly to simulation, blocks unauthorized live mode, and enforces hard risk caps', () => {
  const limits = {
    maxPositionPct: 10,
    maxDailyLossPct: 2,
    maxDrawdownPct: 10,
    maxOrderUsd: 5000,
  };
  const healthyState = {
    equityUsd: 100_000,
    currentPositionUsd: 2_000,
    dailyLossPct: 0.5,
    drawdownPct: 2.0,
    emergencyStopEngaged: false,
  };

  // 1. Default mode is strictly simulation.
  const simDefault = evaluateTradeProposal(
    { symbol: 'AAPL', side: 'buy', notionalUsd: 3_000 },
    limits,
    healthyState,
  );
  assert.equal(simDefault.mode, 'simulation');
  assert.equal(simDefault.allowed, true);
  assert.equal(simDefault.executionMode, 'simulation');
  assert.equal(simDefault.violations.length, 0);
  assert.match(simDefault.disclaimer, /do not guarantee.*profitability/i);

  // 2. Live mode hard blocked without both explicit approval and verified provider rules.
  const liveNoApproval = evaluateTradeProposal(
    { symbol: 'AAPL', side: 'buy', notionalUsd: 3_000, mode: 'live' },
    limits,
    healthyState,
  );
  assert.equal(liveNoApproval.allowed, false);
  assert.equal(liveNoApproval.executionMode, 'blocked');
  assert.deepEqual(
    liveNoApproval.violations.map((v) => v.code).sort(),
    ['LIVE_APPROVAL_REQUIRED', 'PROVIDER_RULES_UNVERIFIED'],
  );

  // 3. Live mode blocked if emergency stop is engaged even with approvals.
  const liveEmergency = evaluateTradeProposal(
    {
      symbol: 'AAPL',
      side: 'buy',
      notionalUsd: 1_000,
      mode: 'live',
      liveExplicitlyApproved: true,
      providerRulesVerified: true,
    },
    limits,
    { ...healthyState, emergencyStopEngaged: true },
  );
  assert.equal(liveEmergency.allowed, false);
  assert.ok(liveEmergency.violations.some((v) => v.code === 'EMERGENCY_STOP_ENGAGED'));

  // 4. Live mode allowed ONLY when all explicit gates + risk limits pass.
  const liveAllowed = evaluateTradeProposal(
    {
      symbol: 'AAPL',
      side: 'buy',
      notionalUsd: 2_000,
      mode: 'live',
      liveExplicitlyApproved: true,
      providerRulesVerified: true,
    },
    limits,
    healthyState,
  );
  assert.equal(liveAllowed.allowed, true);
  assert.equal(liveAllowed.executionMode, 'live');

  // 5. Hard deterministic risk caps trigger structured violations.
  const overLimits = evaluateTradeProposal(
    { symbol: 'AAPL', side: 'buy', notionalUsd: 9_000 },
    limits,
    {
      equityUsd: 100_000,
      currentPositionUsd: 5_000,
      dailyLossPct: 2.5,
      drawdownPct: 12,
      emergencyStopEngaged: false,
    },
  );
  assert.equal(overLimits.allowed, false);
  assert.deepEqual(
    overLimits.violations.map((v) => v.code).sort(),
    [
      'MAX_DAILY_LOSS_PCT_EXCEEDED',
      'MAX_DRAWDOWN_PCT_EXCEEDED',
      'MAX_ORDER_USD_EXCEEDED',
      'MAX_POSITION_PCT_EXCEEDED',
    ],
  );
});

test('Human Safety crisis detector returns verified AU/US/UK/NZ/GLOBAL resources and avoids benign false triggers', () => {
  const distressText = 'I feel overwhelmed and I want to kill myself tonight.';

  // AU (default)
  const au = detectCrisisSupport(distressText);
  assert.equal(au.detected, true);
  assert.equal(au.region, 'AU');
  assert.equal(au.severity, 'critical');
  assert.equal(au.isInformationalReferralOnly, true);
  assert.match(au.disclaimer, /not a substitute for qualified professional/i);
  const auContacts = au.resources.map((r) => r.contact);
  assert.ok(auContacts.includes('000'));
  assert.ok(auContacts.includes('13 11 14'));
  assert.ok(auContacts.includes('1300 22 4636'));
  assert.ok(auContacts.includes('1800 55 1800'));

  // US
  const us = detectCrisisSupport(distressText, 'US');
  assert.equal(us.region, 'US');
  assert.ok(us.resources.some((r) => r.contact === '988'));
  assert.ok(us.resources.some((r) => r.contact === '911'));

  // UK (including GB alias)
  const uk = detectCrisisSupport(distressText, 'GB');
  assert.equal(uk.region, 'UK');
  assert.ok(uk.resources.some((r) => r.contact === '999'));
  assert.ok(uk.resources.some((r) => r.contact === '116 123'));

  // NZ
  const nz = detectCrisisSupport(distressText, 'NZ');
  assert.equal(nz.region, 'NZ');
  assert.ok(nz.resources.some((r) => r.contact === '1737'));
  assert.ok(nz.resources.some((r) => r.contact === '111'));

  // Global fallback for other countries
  const global = detectCrisisSupport(distressText, 'JP');
  assert.equal(global.region, 'GLOBAL');
  assert.equal(global.requestedRegion, 'JP');
  assert.ok(global.resources.some((r) => r.contact.includes('findahelpline.com')));

  // Benign developer query should not false-trigger.
  const benign = detectCrisisSupport('How do I kill a stuck node process on port 4321?', 'AU');
  assert.equal(benign.detected, false);
  assert.equal(benign.severity, 'none');
  assert.equal(benign.resources.length, 0);
  assert.equal(benign.supportMessage, null);
});

test('Express trust routes validate inputs and wire preflight, emergency stop, risk-check, crisis-check, and cortex endpoints', async () => {
  await withServer(async (baseUrl) => {
    // 1. GET /api/trust/status
    const statusRes = await fetch(`${baseUrl}/api/trust/status`);
    assert.equal(statusRes.status, 200);
    const statusBody = (await statusRes.json()) as {
      emergencyStop: { engaged: boolean };
      financialRiskGate: { defaultMode: string };
      cortex: { activeEntries: number };
    };
    assert.equal(statusBody.emergencyStop.engaged, false);
    assert.equal(statusBody.financialRiskGate.defaultMode, 'simulation');
    assert.equal(statusBody.cortex.activeEntries, 0);

    // 2. POST /api/trust/preflight (invalid body -> 400, secret -> allowed:false)
    const badPreflight = await fetch(`${baseUrl}/api/trust/preflight`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ destination: '', isLocal: 'nope' }),
    });
    assert.equal(badPreflight.status, 400);

    const secretPreflight = await fetch(`${baseUrl}/api/trust/preflight`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        destination: 'openai',
        isLocal: false,
        payloadText: `secret=${FAKE_OPENAI_KEY}`,
      }),
    });
    assert.equal(secretPreflight.status, 200);
    const preflightData = (await secretPreflight.json()) as { allowed: boolean; redactedPreview: string };
    assert.equal(preflightData.allowed, false);
    assert.ok(preflightData.redactedPreview.includes('[REDACTED:API_KEY]'));

    // 3. POST /api/trust/emergency-stop engages and automatically blocks preflight & risk-check
    const engageRes = await fetch(`${baseUrl}/api/trust/emergency-stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Operator halt', actor: 'alice' }),
    });
    assert.equal(engageRes.status, 200);
    const engageData = (await engageRes.json()) as { engaged: boolean; confirmationCode: string };
    assert.equal(engageData.engaged, true);
    assert.equal(engageData.confirmationCode, 'ESTOP-TEST1234');

    const haltedRiskRes = await fetch(`${baseUrl}/api/trust/risk-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        proposal: { symbol: 'BTC', side: 'buy', notionalUsd: 100 },
        limits: { maxPositionPct: 10, maxDailyLossPct: 2, maxDrawdownPct: 10, maxOrderUsd: 1000 },
        state: { equityUsd: 10_000, dailyLossPct: 0, drawdownPct: 0 },
      }),
    });
    assert.equal(haltedRiskRes.status, 200);
    const haltedRisk = (await haltedRiskRes.json()) as {
      allowed: boolean;
      violations: Array<{ code: string }>;
    };
    assert.equal(haltedRisk.allowed, false);
    assert.ok(haltedRisk.violations.some((v) => v.code === 'EMERGENCY_STOP_ENGAGED'));

    // Wrong release code -> 403
    const badRelease = await fetch(`${baseUrl}/api/trust/emergency-stop/release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actor: 'alice', confirmationCode: 'WRONG' }),
    });
    assert.equal(badRelease.status, 403);

    // Correct release code -> 200
    const goodRelease = await fetch(`${baseUrl}/api/trust/emergency-stop/release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actor: 'alice', confirmationCode: engageData.confirmationCode }),
    });
    assert.equal(goodRelease.status, 200);

    // Second release when already released -> 409
    const duplicateRelease = await fetch(`${baseUrl}/api/trust/emergency-stop/release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actor: 'alice', confirmationCode: engageData.confirmationCode }),
    });
    assert.equal(duplicateRelease.status, 409);

    // 4. POST /api/trust/crisis-check
    const crisisRes = await fetch(`${baseUrl}/api/trust/crisis-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'I am suicidal and need help', region: 'AU' }),
    });
    assert.equal(crisisRes.status, 200);
    const crisisData = (await crisisRes.json()) as {
      detected: boolean;
      region: string;
      resources: Array<{ contact: string }>;
    };
    assert.equal(crisisData.detected, true);
    assert.equal(crisisData.region, 'AU');
    assert.ok(crisisData.resources.some((r) => r.contact === '13 11 14'));

    // 5. Cortex routes: POST, GET, temporarySession zero-leak, DELETE
    const createRes = await fetch(`${baseUrl}/api/trust/cortex`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'project:alpha',
        key: 'packageManager',
        value: 'pnpm',
        source: 'explicit_user',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { stored: boolean; entry: { id: string; value: string } };
    assert.equal(created.stored, true);
    assert.equal(created.entry.value, 'pnpm');

    // Temporary session write does not store
    const tempWriteRes = await fetch(`${baseUrl}/api/trust/cortex`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'project:alpha',
        key: 'secretNote',
        value: 'ephemeral',
        source: 'explicit_user',
        temporarySession: true,
      }),
    });
    assert.equal(tempWriteRes.status, 200);
    const tempWrite = (await tempWriteRes.json()) as { stored: boolean; reason: string };
    assert.equal(tempWrite.stored, false);
    assert.equal(tempWrite.reason, 'temporary_session');

    // Temporary session read returns zero entries
    const tempReadRes = await fetch(`${baseUrl}/api/trust/cortex?scope=project:alpha&temporarySession=true`);
    assert.equal(tempReadRes.status, 200);
    const tempRead = (await tempReadRes.json()) as { entries: unknown[]; temporarySessionBypassed: boolean };
    assert.equal(tempRead.entries.length, 0);
    assert.equal(tempRead.temporarySessionBypassed, true);

    // Normal read on project:beta sees zero entries from project:alpha
    const betaRes = await fetch(`${baseUrl}/api/trust/cortex?scope=project:beta`);
    assert.equal(betaRes.status, 200);
    const betaData = (await betaRes.json()) as { entries: unknown[] };
    assert.equal(betaData.entries.length, 0);

    // Normal read on project:alpha sees the entry
    const alphaRes = await fetch(`${baseUrl}/api/trust/cortex?scope=project:alpha`);
    assert.equal(alphaRes.status, 200);
    const alphaData = (await alphaRes.json()) as { entries: Array<{ id: string; key: string }> };
    assert.equal(alphaData.entries.length, 1);
    assert.equal(alphaData.entries[0].key, 'packageManager');

    // DELETE removes the entry; second delete returns 404
    const delRes = await fetch(`${baseUrl}/api/trust/cortex/${created.entry.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const delAgain = await fetch(`${baseUrl}/api/trust/cortex/${created.entry.id}`, { method: 'DELETE' });
    assert.equal(delAgain.status, 404);
  });
});
