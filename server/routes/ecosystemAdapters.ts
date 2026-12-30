import express, { type Router } from 'express';
import { z } from 'zod';
import {
  buildLoraTrainingSpec,
  computeRevenueSplitReceipt,
  createAttestationChallenge,
  estimateQuantizationFit,
  evaluateDeveloperCertification,
  evaluateStoreAndProgramReadiness,
  inspectReleaseSigningReadiness,
  inspectWatchOnlyWallet,
  listAttestationChallenges,
  listAttestationReceipts,
  listBugBountyReports,
  listCertificationRecords,
  listFutureTechExperiments,
  listLicenseGrants,
  recordLicenseGrant,
  registerFutureTechExperiment,
  SafePaperTradingAdapter,
  submitBugBountyReport,
  verifyAttestationPolicy,
  verifyAttestationResponse,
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

const attestationChallengeSchema = z.object({
  kind: z.enum(['fido2-key', 'sgx', 'sev-snp', 'tdx']).optional(),
  subject: z.string().trim().min(1).max(160).optional(),
  ttlMs: z.number().int().min(1_000).max(86_400_000).optional(),
  nowMs: z.number().finite().optional(),
});

const attestationChallengeVerifySchema = z.object({
  challengeId: z.string().trim().min(1).max(128),
  kind: z.enum(['fido2-key', 'sgx', 'sev-snp', 'tdx']).optional(),
  measurementHex: z.string().trim().min(1).max(512),
  allowedMeasurements: z.array(z.string().trim().min(1).max(512)).min(1).max(256),
  signedDigestHex: z.string().trim().min(1).max(512),
  secretKey: z.string().max(512).optional(),
  firmwareVersion: z.string().trim().min(1).max(64),
  minFirmwareVersion: z.string().trim().min(1).max(64),
  certificateChainPem: z.array(z.string().max(16_384)).max(10).optional(),
  nowMs: z.number().finite().optional(),
});

const revenueSplitReceiptSchema = z.object({
  grossAmountUsd: z.number().finite().min(0).max(1_000_000_000),
  revenueSharePct: z.number().finite().min(0).max(100),
  program: z
    .enum([
      'education-license',
      'creator-marketplace',
      'institutional-seat',
      'app-store',
      'play-store',
    ])
    .optional(),
  payerLabel: z.string().trim().min(1).max(160).optional(),
  payeeLabel: z.string().trim().min(1).max(160).optional(),
  referenceId: z.string().trim().min(1).max(128).optional(),
});

const licenseGrantSchema = z.object({
  organization: z.string().trim().min(1).max(200),
  tier: z.enum(['education', 'institutional', 'creator', 'enterprise']),
  seatCount: z.number().int().min(1).max(1_000_000),
  grossAmountUsd: z.number().finite().min(0).max(1_000_000_000),
  revenueSharePct: z.number().finite().min(0).max(100).optional(),
  contactDomain: z.string().trim().max(160).optional(),
  notes: z.string().trim().max(1000).optional(),
});

const bugBountySchema = z.object({
  title: z.string().trim().min(3).max(200),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  component: z.string().trim().min(1).max(120),
  reporter: z.string().trim().min(1).max(120),
  reproductionSteps: z.string().trim().min(5).max(8_000),
  cvssScore: z.number().finite().min(0).max(10).optional(),
});

const developerCertificationSchema = z.object({
  developerName: z.string().trim().min(1).max(160),
  track: z.enum(['local-ai-builder', 'security-auditor', 'enterprise-integrator']),
  passedUnitTests: z.boolean(),
  passedSecurityReview: z.boolean(),
  signedArtifactVerified: z.boolean(),
  documentationComplete: z.boolean(),
  attestationVerified: z.boolean().optional(),
  persist: z.boolean().optional(),
});

const futureTechExperimentSchema = z.object({
  title: z.string().trim().min(3).max(200),
  track: z.enum([
    'cryptography',
    'local-inference',
    'confidential-compute',
    'robotics',
    'biocompute',
    'interfaces',
  ]),
  stage: z.enum(['proposal', 'sandbox', 'prototype', 'evaluation', 'graduated']),
  owner: z.string().trim().min(1).max(120),
  hypothesis: z.string().trim().min(5).max(2_000),
  successMetric: z.string().trim().min(3).max(1_000),
  safetyGate: z.string().trim().min(3).max(1_000),
});

export interface EcosystemRoutesOptions {
  storagePath?: string;
  repoRoot?: string;
  env?: Record<string, string | undefined>;
}

export function ecosystemAdaptersRoutes(
  adapter?: SafePaperTradingAdapter,
  options: EcosystemRoutesOptions = {},
): Router {
  const router = express.Router();
  const paperBroker = adapter ?? new SafePaperTradingAdapter();
  const storagePath = options.storagePath;

  const handlePaperOrder: express.RequestHandler = (req, res) => {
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
  };

  const handleWatchInspect: express.RequestHandler = (req, res) => {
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
  };

  // -------------------------------------------------------------------------
  // Existing /api/adapters/* endpoints (100% preserved)
  // -------------------------------------------------------------------------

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

  router.post('/api/adapters/paper-trading/order', handlePaperOrder);
  router.post('/api/adapters/wallet/watch-inspect', handleWatchInspect);

  // -------------------------------------------------------------------------
  // Wave 12 /api/ecosystem/* endpoints
  // -------------------------------------------------------------------------

  router.get('/api/ecosystem/overview', (_req, res) => {
    const account = paperBroker.getAccountSnapshot();
    const overnightRisk = paperBroker.evaluateOvernightRisk();
    const challenges = listAttestationChallenges({ storagePath });
    const attestationReceipts = listAttestationReceipts({ storagePath });
    const licenses = listLicenseGrants({ storagePath });
    const bugBountyReports = listBugBountyReports({ storagePath });
    const certifications = listCertificationRecords({ storagePath });
    const experiments = listFutureTechExperiments({ storagePath });
    const signingReadiness = inspectReleaseSigningReadiness({
      repoRoot: options.repoRoot,
      env: options.env,
    });

    res.json({
      generatedAt: new Date().toISOString(),
      paperTrading: {
        account,
        overnightRisk,
        liveExecutionBlocked: true,
        externalBrokerContacted: false,
      },
      attestation: {
        activeChallenges: challenges.filter((c) => !c.consumed && c.expiresAtMs > Date.now()).length,
        totalChallenges: challenges.length,
        receipts: attestationReceipts,
      },
      licensing: {
        ledgerMode: 'local-accounting-ledger',
        externalPaymentProcessed: false,
        grants: licenses,
      },
      bugBounty: {
        reports: bugBountyReports,
      },
      certifications: {
        records: certifications,
      },
      experiments: {
        programCode: 'U1-0596',
        items: experiments,
      },
      signingReadiness,
    });
  });

  router.get('/api/ecosystem/paper-trading/account', (_req, res) => {
    res.json({
      account: paperBroker.getAccountSnapshot(),
      overnightRisk: paperBroker.evaluateOvernightRisk(),
      liveExecutionBlocked: true,
      externalBrokerContacted: false,
    });
  });

  router.post('/api/ecosystem/paper-trading/order', handlePaperOrder);
  router.post('/api/ecosystem/wallet/watch-inspect', handleWatchInspect);

  router.post('/api/ecosystem/attestation/challenge', (req, res) => {
    const parsed = attestationChallengeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid attestation challenge payload.' });
      return;
    }
    try {
      const challenge = createAttestationChallenge({
        ...parsed.data,
        storagePath,
      });
      res.status(201).json(challenge);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/ecosystem/attestation/verify', (req, res) => {
    const parsed = attestationChallengeVerifySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid attestation verification payload.' });
      return;
    }
    try {
      const receipt = verifyAttestationResponse({
        ...parsed.data,
        storagePath,
      });
      res.json(receipt);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/ecosystem/attestation/receipts', (_req, res) => {
    res.json({
      receipts: listAttestationReceipts({ storagePath }),
    });
  });

  router.post('/api/ecosystem/revenue-split', (req, res) => {
    const parsed = revenueSplitReceiptSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid revenue-split payload.' });
      return;
    }
    try {
      const receipt = computeRevenueSplitReceipt(parsed.data);
      res.json(receipt);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/ecosystem/licenses', (_req, res) => {
    res.json({
      ledgerMode: 'local-accounting-ledger',
      externalPaymentProcessed: false,
      grants: listLicenseGrants({ storagePath }),
    });
  });

  router.post('/api/ecosystem/licenses', (req, res) => {
    const parsed = licenseGrantSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid license grant payload.' });
      return;
    }
    try {
      const grant = recordLicenseGrant({
        ...parsed.data,
        storagePath,
      });
      res.status(201).json(grant);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/ecosystem/bug-bounty', (_req, res) => {
    res.json({
      reports: listBugBountyReports({ storagePath }),
    });
  });

  router.post('/api/ecosystem/bug-bounty', (req, res) => {
    const parsed = bugBountySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid bug-bounty payload.' });
      return;
    }
    try {
      const report = submitBugBountyReport({
        ...parsed.data,
        storagePath,
      });
      res.status(201).json(report);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/ecosystem/certification/evaluate', (req, res) => {
    const parsed = developerCertificationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid developer certification payload.' });
      return;
    }
    try {
      const result = evaluateDeveloperCertification({
        ...parsed.data,
        storagePath,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/ecosystem/experiments', (_req, res) => {
    res.json({
      programCode: 'U1-0596',
      experiments: listFutureTechExperiments({ storagePath }),
    });
  });

  router.post('/api/ecosystem/experiments', (req, res) => {
    const parsed = futureTechExperimentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid experiment payload.' });
      return;
    }
    try {
      const experiment = registerFutureTechExperiment({
        ...parsed.data,
        storagePath,
      });
      res.status(201).json(experiment);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/ecosystem/signing-readiness', (_req, res) => {
    const readiness = inspectReleaseSigningReadiness({
      repoRoot: options.repoRoot,
      env: options.env,
    });
    res.json(readiness);
  });

  return router;
}

