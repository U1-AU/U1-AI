import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import {
  buildLoraTrainingSpec,
  computeAttestationDigest,
  estimateQuantizationFit,
  evaluateStoreAndProgramReadiness,
  inspectWatchOnlyWallet,
  SafePaperTradingAdapter,
  verifyAttestationPolicy,
  WalletSecurityError,
} from '../server/ecosystemAdapters.js';
import { ecosystemAdaptersRoutes } from '../server/routes/ecosystemAdapters.js';

async function postJson(
  baseUrl: string,
  path: string,
  body: unknown,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

test('estimateQuantizationFit computes accurate VRAM math, context scaling, mobile readiness, and OOM fit', () => {
  // 3B Q4_K_M on 8 GB mobile device should fit and be mobile-ready
  const mobileFit = estimateQuantizationFit({
    paramsB: 3,
    quantization: 'Q4_K_M',
    contextTokens: 4096,
    ramGb: 8,
  });
  assert.equal(mobileFit.fits, true);
  assert.equal(mobileFit.mobileReady, true);
  assert.ok(mobileFit.weightsGb > 1.5 && mobileFit.weightsGb < 2.2);
  assert.ok(mobileFit.kvCacheGb > 0);
  assert.ok(mobileFit.overheadGb >= 0.5);
  assert.equal(
    mobileFit.totalRequiredGb,
    Math.round((mobileFit.weightsGb + mobileFit.kvCacheGb + mobileFit.overheadGb) * 1000) / 1000,
  );
  assert.equal(mobileFit.estimatedTokPerSecTier, 'ultra-fast (>60 tok/s)');

  // Increasing context length scales KV cache proportionally
  const longCtx = estimateQuantizationFit({
    paramsB: 7,
    quantization: 'Q4_K_M',
    contextTokens: 32768,
    ramGb: 16,
  });
  const shortCtx = estimateQuantizationFit({
    paramsB: 7,
    quantization: 'Q4_K_M',
    contextTokens: 4096,
    ramGb: 16,
  });
  assert.ok(Math.abs(longCtx.kvCacheGb / shortCtx.kvCacheGb - 8) < 0.05);

  // 70B FP16 on 32 GB RAM must NOT fit
  const oom = estimateQuantizationFit({
    paramsB: 70,
    quantization: 'FP16',
    contextTokens: 8192,
    ramGb: 32,
  });
  assert.equal(oom.fits, false);
  assert.equal(oom.mobileReady, false);
  assert.equal(oom.estimatedTokPerSecTier, 'unfit-swap-bound');
  assert.ok(oom.headroomGb < 0);
  assert.equal(oom.recommendedQuantization, 'Q2_K');
});

test('buildLoraTrainingSpec generates deterministic QLoRA config, JSONL lines, Ollama Modelfile, and SHA-256 manifest', () => {
  const input = {
    baseModel: 'qwen2.5-coder:7b',
    adapterName: 'U1 Workspace Coder',
    task: 'coding' as const,
    rank: 16,
    alpha: 32,
    epochs: 4,
    examples: [
      { prompt: 'Write a sum function', completion: 'export const sum = (a: number, b: number) => a + b;' },
      { prompt: 'Check even', completion: 'export const isEven = (n: number) => n % 2 === 0;' },
    ],
  };

  const spec1 = buildLoraTrainingSpec(input);
  const spec2 = buildLoraTrainingSpec(input);

  assert.equal(spec1.manifestSha256, spec2.manifestSha256);
  assert.equal(spec1.datasetSha256, spec2.datasetSha256);
  assert.match(spec1.manifestSha256, /^[0-9a-f]{64}$/);
  assert.equal(spec1.config.method, 'QLoRA');
  assert.equal(spec1.config.adapterSlug, 'u1-workspace-coder');
  assert.equal(spec1.config.exampleCount, 2);
  assert.equal(spec1.jsonlLines.length, 2);

  // Validate JSONL lines parse cleanly
  for (const line of spec1.jsonlLines) {
    const parsed = JSON.parse(line) as { messages: Array<{ role: string; content: string }> };
    assert.equal(parsed.messages.length, 3);
    assert.equal(parsed.messages[0].role, 'system');
    assert.equal(parsed.messages[1].role, 'user');
    assert.equal(parsed.messages[2].role, 'assistant');
  }

  // Validate Ollama Modelfile directives
  assert.ok(spec1.modelfile.includes('FROM qwen2.5-coder:7b'));
  assert.ok(spec1.modelfile.includes('ADAPTER ./u1-workspace-coder.gguf'));
  assert.ok(spec1.modelfile.includes('SYSTEM """'));
});

test('verifyAttestationPolicy enforces measurement allowlist, firmware floor, nonce freshness, HMAC digest, and software-only hardwareRootVerified=false', () => {
  const measurement = 'aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899';
  const nonce = 'nonce-2026-abcdef1234567890';
  const secretKey = 'test-attestation-hmac-key';
  const firmwareVersion = '2.4.1';
  const nowMs = 1_767_000_000_000;

  const validDigest = computeAttestationDigest({
    kind: 'sev-snp',
    measurementHex: measurement,
    nonce,
    firmwareVersion,
    secretKey,
  });

  // Valid software-only policy verification
  const okRes = verifyAttestationPolicy({
    kind: 'sev-snp',
    measurementHex: measurement,
    allowedMeasurements: [measurement],
    nonce,
    signedDigestHex: validDigest,
    secretKey,
    firmwareVersion,
    minFirmwareVersion: '2.3.0',
    nonceIssuedAtMs: nowMs - 10_000,
    nowMs,
  });
  assert.equal(okRes.verified, true);
  assert.equal(okRes.hardwareRootVerified, false);
  assert.equal(okRes.verificationMode, 'software-policy-only');
  assert.equal(okRes.reasons.length, 0);

  // Measurement not in allowlist
  const badMeasurement = verifyAttestationPolicy({
    kind: 'sev-snp',
    measurementHex: measurement,
    allowedMeasurements: ['0000000000000000000000000000000000000000000000000000000000000000'],
    nonce,
    signedDigestHex: validDigest,
    secretKey,
    firmwareVersion,
    minFirmwareVersion: '2.3.0',
  });
  assert.equal(badMeasurement.verified, false);
  assert.equal(badMeasurement.checks.measurementAllowed, false);

  // Firmware below semver floor
  const oldFirmware = verifyAttestationPolicy({
    kind: 'sev-snp',
    measurementHex: measurement,
    allowedMeasurements: [measurement],
    nonce,
    signedDigestHex: validDigest,
    secretKey,
    firmwareVersion: '2.2.9',
    minFirmwareVersion: '2.3.0',
  });
  assert.equal(oldFirmware.verified, false);
  assert.equal(oldFirmware.checks.firmwareMeetsFloor, false);

  // Stale nonce rejected
  const staleNonce = verifyAttestationPolicy({
    kind: 'sev-snp',
    measurementHex: measurement,
    allowedMeasurements: [measurement],
    nonce,
    signedDigestHex: validDigest,
    secretKey,
    firmwareVersion,
    minFirmwareVersion: '2.3.0',
    nonceIssuedAtMs: nowMs - 600_000,
    maxNonceAgeMs: 300_000,
    nowMs,
  });
  assert.equal(staleNonce.verified, false);
  assert.equal(staleNonce.checks.nonceFresh, false);

  // Hardware cert chain supplied -> hardwareRootVerified: true
  const dummyCert =
    '-----BEGIN CERTIFICATE-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtestcertpayload1234567890\n-----END CERTIFICATE-----';
  const hwRes = verifyAttestationPolicy({
    kind: 'tdx',
    measurementHex: measurement,
    allowedMeasurements: [measurement],
    nonce,
    signedDigestHex: computeAttestationDigest({
      kind: 'tdx',
      measurementHex: measurement,
      nonce,
      firmwareVersion,
      secretKey,
    }),
    secretKey,
    firmwareVersion,
    minFirmwareVersion: '2.0.0',
    certificateChainPem: [dummyCert, dummyCert],
  });
  assert.equal(hwRes.verified, true);
  assert.equal(hwRes.hardwareRootVerified, true);
  assert.equal(hwRes.verificationMode, 'hardware-cert-chain');
});

test('evaluateStoreAndProgramReadiness detects blockers and calculates exact revenue-share split', () => {
  const blocked = evaluateStoreAndProgramReadiness({
    target: 'app-store',
    hasPrivacyPolicy: false,
    hasSignedBuild: true,
    hasPciExternalCheckout: false,
    revenueSharePct: 15,
    grossAmountUsd: 200,
  });
  assert.equal(blocked.ready, false);
  assert.ok(blocked.blockers.length >= 2);
  assert.equal(blocked.revenueSplit.gross, 200);
  assert.equal(blocked.revenueSplit.platformFee, 30);
  assert.equal(blocked.revenueSplit.creatorNet, 170);

  const ready = evaluateStoreAndProgramReadiness({
    target: 'macos-notarized',
    hasPrivacyPolicy: true,
    hasSignedBuild: true,
    hasPciExternalCheckout: true,
    grossAmountUsd: 49.99,
  });
  assert.equal(ready.ready, true);
  assert.equal(ready.blockers.length, 0);
  assert.equal(ready.revenueSplit.platformFee, 0);
  assert.equal(ready.revenueSplit.creatorNet, 49.99);
});

test('SafePaperTradingAdapter simulates paper orders, trips daily-loss kill-switch, enforces overnight limits, and ALWAYS blocks live execution', () => {
  // Regular market hours timestamp (15:00 UTC)
  const dayMs = Date.UTC(2026, 11, 29, 15, 0, 0);
  // Overnight window timestamp (23:00 UTC)
  const nightMs = Date.UTC(2026, 11, 29, 23, 0, 0);

  const broker = new SafePaperTradingAdapter({
    initialCashUsd: 50_000,
    maxDailyLossUsd: 1_000,
    overnightRiskWindow: {
      startHourUtc: 21,
      endHourUtc: 13,
      maxPositionNotionalUsd: 5_000,
      allowNewEntries: true,
    },
  });

  // 1. Live execution without lease is blocked
  const liveBlocked = broker.submitOrder({
    symbol: 'AAPL',
    side: 'BUY',
    orderType: 'MARKET',
    quantity: 10,
    priceUsd: 200,
    mode: 'live',
    nowMs: dayMs,
  });
  assert.equal(liveBlocked.status, 'REJECTED');
  assert.equal(liveBlocked.liveExecutionBlocked, true);
  assert.equal(liveBlocked.externalBrokerContacted, false);

  // 2. Live execution WITH valid unexpired lease still blocks live execution and only returns dry-run preview
  broker.registerLiveLease('lease-valid-123', dayMs + 60_000);
  const liveDryRun = broker.submitOrder({
    symbol: 'AAPL',
    side: 'BUY',
    orderType: 'LIMIT',
    quantity: 10,
    priceUsd: 200,
    mode: 'live',
    liveLeaseId: 'lease-valid-123',
    nowMs: dayMs,
  });
  assert.equal(liveDryRun.status, 'DRY_RUN_PREVIEW');
  assert.equal(liveDryRun.liveExecutionBlocked, true);
  assert.equal(liveDryRun.externalBrokerContacted, false);
  assert.equal(liveDryRun.balanceUsd, 50_000); // cash untouched

  // 3. Overnight oversized BUY is rejected
  const overnightReject = broker.submitOrder({
    symbol: 'MSFT',
    side: 'BUY',
    orderType: 'MARKET',
    quantity: 20,
    priceUsd: 400, // 8000 > 5000 limit
    nowMs: nightMs,
  });
  assert.equal(overnightReject.status, 'REJECTED');
  assert.equal(overnightReject.overnightBlocked, true);

  // 4. Paper BUY then losing SELL trips daily-loss kill-switch
  const buyRes = broker.submitOrder({
    symbol: 'NVDA',
    side: 'BUY',
    orderType: 'MARKET',
    quantity: 100,
    priceUsd: 150,
    nowMs: dayMs,
  });
  assert.equal(buyRes.status, 'FILLED');
  assert.equal(buyRes.balanceUsd, 35_000);
  assert.equal(buyRes.position?.quantity, 100);

  const sellLossRes = broker.submitOrder({
    symbol: 'NVDA',
    side: 'SELL',
    orderType: 'MARKET',
    quantity: 100,
    priceUsd: 135, // -$1500 loss >= $1000 maxDailyLossUsd
    nowMs: dayMs,
  });
  assert.equal(sellLossRes.status, 'FILLED');
  assert.equal(sellLossRes.dailyLossUsd, 1500);
  assert.equal(sellLossRes.killSwitchTripped, true);

  // 5. Subsequent paper order is blocked by kill-switch
  const afterKill = broker.submitOrder({
    symbol: 'AAPL',
    side: 'BUY',
    orderType: 'MARKET',
    quantity: 1,
    priceUsd: 200,
    nowMs: dayMs,
  });
  assert.equal(afterKill.status, 'REJECTED');
  assert.equal(afterKill.killSwitchTripped, true);
});

test('inspectWatchOnlyWallet validates ETH/BTC/SOL public addresses and rejects mnemonics & private keys with security errors', () => {
  const eth = inspectWatchOnlyWallet({
    address: '0x742d35Cc6634C0532925a3b844Bc454e4438f44e',
    chain: 'eth',
  });
  assert.equal(eth.valid, true);
  assert.equal(eth.watchOnly, true);
  assert.equal(eth.signingCapable, false);
  assert.equal(eth.addressType, 'evm-address');

  const btc = inspectWatchOnlyWallet({
    address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
    chain: 'btc',
  });
  assert.equal(btc.valid, true);
  assert.equal(btc.addressType, 'btc-bech32-segwit');

  const sol = inspectWatchOnlyWallet({
    address: '11111111111111111111111111111111',
    chain: 'sol',
  });
  assert.equal(sol.valid, true);
  assert.equal(sol.addressType, 'solana-ed25519-pubkey');

  // Actively reject 12-word mnemonic
  assert.throws(
    () =>
      inspectWatchOnlyWallet({
        address: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
        chain: 'eth',
      }),
    (err: unknown) => err instanceof WalletSecurityError && err.code === 'SECRET_MATERIAL_REJECTED',
  );

  // Actively reject 24-word mnemonic
  assert.throws(
    () =>
      inspectWatchOnlyWallet({
        address:
          'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art',
        chain: 'btc',
      }),
    (err: unknown) => err instanceof WalletSecurityError && err.code === 'SECRET_MATERIAL_REJECTED',
  );

  // Actively reject 0x 64-hex private key
  assert.throws(
    () =>
      inspectWatchOnlyWallet({
        address: '0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318',
        chain: 'eth',
      }),
    (err: unknown) => err instanceof WalletSecurityError && err.code === 'SECRET_MATERIAL_REJECTED',
  );
});

test('Express routes validate inputs with Zod and serve all 6 ecosystemAdapter endpoints', async () => {
  const app = express();
  app.use(express.json());
  app.use(ecosystemAdaptersRoutes());

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. quantization-fit
    const qRes = await postJson(baseUrl, '/api/adapters/quantization-fit', {
      paramsB: 7,
      quantization: 'Q4_K_M',
      contextTokens: 4096,
      ramGb: 16,
    });
    assert.equal(qRes.status, 200);
    assert.equal(qRes.data.fits, true);

    // Invalid payload -> 400
    const qBad = await postJson(baseUrl, '/api/adapters/quantization-fit', {
      paramsB: -5,
      quantization: 'Q4_K_M',
      ramGb: 16,
    });
    assert.equal(qBad.status, 400);

    // 2. lora-spec
    const lRes = await postJson(baseUrl, '/api/adapters/lora-spec', {
      baseModel: 'llama3.2:3b',
      adapterName: 'Personal Tone',
      task: 'personal',
      examples: [{ prompt: 'Hi', completion: 'Hello there!' }],
    });
    assert.equal(lRes.status, 200);
    assert.equal(typeof lRes.data.manifestSha256, 'string');

    // 3. attestation/verify
    const meas = '11223344556677889900aabbccddeeff';
    const nonce = 'fresh-nonce-value-99887766';
    const digest = computeAttestationDigest({
      kind: 'fido2-key',
      measurementHex: meas,
      nonce,
      firmwareVersion: '1.5.0',
    });
    const aRes = await postJson(baseUrl, '/api/adapters/attestation/verify', {
      kind: 'fido2-key',
      measurementHex: meas,
      allowedMeasurements: [meas],
      nonce,
      signedDigestHex: digest,
      firmwareVersion: '1.5.0',
      minFirmwareVersion: '1.4.0',
    });
    assert.equal(aRes.status, 200);
    assert.equal(aRes.data.verified, true);
    assert.equal(aRes.data.hardwareRootVerified, false);

    // 4. store-readiness
    const sRes = await postJson(baseUrl, '/api/adapters/store-readiness', {
      target: 'play-store',
      hasPrivacyPolicy: true,
      hasSignedBuild: true,
      hasPciExternalCheckout: true,
      revenueSharePct: 15,
      grossAmountUsd: 100,
    });
    assert.equal(sRes.status, 200);
    assert.equal(sRes.data.ready, true);

    // 5. paper-trading/order
    const pRes = await postJson(baseUrl, '/api/adapters/paper-trading/order', {
      symbol: 'AAPL',
      side: 'BUY',
      orderType: 'LIMIT',
      quantity: 5,
      priceUsd: 180,
      mode: 'live',
    });
    assert.equal(pRes.status, 200);
    assert.equal(pRes.data.status, 'REJECTED');
    assert.equal(pRes.data.liveExecutionBlocked, true);

    // 6. wallet/watch-inspect (valid & security rejection)
    const wOk = await postJson(baseUrl, '/api/adapters/wallet/watch-inspect', {
      address: '0x742d35Cc6634C0532925a3b844Bc454e4438f44e',
      chain: 'eth',
    });
    assert.equal(wOk.status, 200);
    assert.equal(wOk.data.valid, true);

    const wSec = await postJson(baseUrl, '/api/adapters/wallet/watch-inspect', {
      address: '0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318',
      chain: 'eth',
    });
    assert.equal(wSec.status, 400);
    assert.equal(wSec.data.securityRejected, true);
    assert.equal(wSec.data.code, 'SECRET_MATERIAL_REJECTED');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
