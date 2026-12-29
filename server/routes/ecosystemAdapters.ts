import express, { type Router } from 'express';
import { z } from 'zod';
import {
  buildLoraTrainingSpec,
  estimateQuantizationFit,
  evaluateStoreAndProgramReadiness,
  inspectWatchOnlyWallet,
  SafePaperTradingAdapter,
  verifyAttestationPolicy,
  WalletSecurityError,
} from '../ecosystemAdapters.js';

const quantizationFitSchema = z.object({
  paramsB: z.number().finite().positive().max(2000),
  quantization: z.enum(['Q2_K', 'Q4_K_M', 'Q5_K_M', 'Q8_0', 'FP16']),
  contextTokens: z.number().int().min(128).max(1_048_576).optional(),
  ramGb: z.number().finite().positive().max(4096),
});

const loraExampleSchema = z.object({
  prompt: z.string().trim().min(1).max(32_000),
  completion: z.string().trim().min(1).max(32_000),
});

const loraSpecSchema = z.object({
  baseModel: z.string().trim().min(1).max(200),
  adapterName: z.string().trim().min(1).max(120),
  task: z.enum(['coding', 'conversational', 'multilingual', 'personal']),
  rank: z.number().int().min(2).max(256).optional(),
  alpha: z.number().int().min(1).max(512).optional(),
  epochs: z.number().int().min(1).max(50).optional(),
  examples: z.array(loraExampleSchema).min(1).max(10_000),
});

const attestationVerifySchema = z.object({
  kind: z.enum(['fido2-key', 'sgx', 'sev-snp', 'tdx']),
  measurementHex: z.string().trim().min(1).max(512),
  allowedMeasurements: z.array(z.string().trim().min(1).max(512)).min(1).max(256),
  nonce: z.string().trim().min(1).max(512),
  signedDigestHex: z.string().trim().min(1).max(512),
  secretKey: z.string().max(512).optional(),
  firmwareVersion: z.string().trim().min(1).max(64),
  minFirmwareVersion: z.string().trim().min(1).max(64),
  nonceIssuedAtMs: z.number().finite().optional(),
  maxNonceAgeMs: z.number().finite().positive().max(86_400_000).optional(),
  certificateChainPem: z.array(z.string().max(16_384)).max(10).optional(),
  nowMs: z.number().finite().optional(),
});

const storeReadinessSchema = z.object({
  target: z.enum([
    'app-store',
    'play-store',
    'macos-notarized',
    'bug-bounty',
    'education-license',
    'developer-cert',
  ]),
  hasPrivacyPolicy: z.boolean(),
  hasSignedBuild: z.boolean(),
  hasPciExternalCheckout: z.boolean(),
  revenueSharePct: z.number().finite().min(0).max(100).optional(),
  grossAmountUsd: z.number().finite().min(0).max(1_000_000_000).optional(),
});

const paperTradingOrderSchema = z.object({
  symbol: z.string().trim().min(1).max(24),
  side: z.enum(['BUY', 'SELL']),
  orderType: z.enum(['MARKET', 'LIMIT']),
  quantity: z.number().finite().positive().max(1_000_000),
  priceUsd: z.number().finite().positive().max(10_000_000),
  mode: z.enum(['paper', 'live']).optional(),
  liveLeaseId: z.string().trim().max(128).optional(),
  nowMs: z.number().finite().optional(),
});

const watchInspectSchema = z.object({
  address: z.string().trim().min(1).max(2048),
  chain: z.enum(['eth', 'btc', 'sol']),
});

export function ecosystemAdaptersRoutes(adapter?: SafePaperTradingAdapter): Router {
  const router = express.Router();
  const paperBroker = adapter ?? new SafePaperTradingAdapter();

  router.post('/api/adapters/quantization-fit', (req, res) => {
    const parsed = quantizationFitSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid quantization-fit payload.' });
      return;
    }
    try {
      const result = estimateQuantizationFit(parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/adapters/lora-spec', (req, res) => {
    const parsed = loraSpecSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid lora-spec payload.' });
      return;
    }
    try {
      const result = buildLoraTrainingSpec(parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/adapters/attestation/verify', (req, res) => {
    const parsed = attestationVerifySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid attestation payload.' });
      return;
    }
    try {
      const result = verifyAttestationPolicy(parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/adapters/store-readiness', (req, res) => {
    const parsed = storeReadinessSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid store-readiness payload.' });
      return;
    }
    try {
      const result = evaluateStoreAndProgramReadiness(parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/adapters/paper-trading/order', (req, res) => {
    const parsed = paperTradingOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid paper-trading order payload.' });
      return;
    }
    try {
      const result = paperBroker.submitOrder(parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/adapters/wallet/watch-inspect', (req, res) => {
    const parsed = watchInspectSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid watch-inspect payload.' });
      return;
    }
    try {
      const result = inspectWatchOnlyWallet(parsed.data);
      res.json(result);
    } catch (err) {
      if (err instanceof WalletSecurityError) {
        res.status(400).json({
          error: err.message,
          code: err.code,
          securityRejected: true,
        });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  return router;
}
