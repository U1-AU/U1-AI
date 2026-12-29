import express, { type Router } from 'express';
import { z } from 'zod';
import {
  calculateCvss31,
  defaultExplicitLiveAuthGate,
  defaultPasskeyAuthManager,
  defaultVulnerabilityDisclosureStore,
  evaluateRegulatoryCompliance,
  type CvssSeverity,
  type DisclosureStatus,
  type ExplicitLiveAuthGate,
  type PasskeyAuthManager,
  type VulnerabilityDisclosureStore,
} from '../securityGovernance.js';

const passkeyChallengeSchema = z.object({
  ceremony: z.enum(['registration', 'authentication']).default('registration'),
  userId: z.string().trim().min(1).max(160),
  rpId: z.string().trim().min(1).max(255),
  origin: z.string().trim().min(1).max(512),
});

const passkeyRegisterSchema = z.object({
  challengeId: z.string().trim().min(1).max(128),
  userId: z.string().trim().min(1).max(160),
  rpId: z.string().trim().min(1).max(255),
  origin: z.string().trim().min(1).max(512),
  credentialId: z.string().trim().min(1).max(256),
  publicKeyPem: z.string().trim().min(1).max(8192),
  signCount: z.number().int().nonnegative().optional(),
});

const passkeyVerifySchema = z.object({
  challengeId: z.string().trim().min(1).max(128),
  credentialId: z.string().trim().min(1).max(256),
  origin: z.string().trim().min(1).max(512),
  rpId: z.string().trim().min(1).max(255),
  signatureBase64: z.string().trim().min(1).max(4096),
  signCount: z.number().int().nonnegative(),
});

const cvss31Schema = z.object({
  av: z.enum(['N', 'A', 'L', 'P']),
  ac: z.enum(['L', 'H']),
  pr: z.enum(['N', 'L', 'H']),
  ui: z.enum(['N', 'R']),
  s: z.enum(['U', 'C']),
  c: z.enum(['N', 'L', 'H']),
  i: z.enum(['N', 'L', 'H']),
  a: z.enum(['N', 'L', 'H']),
});

const disclosureReportSchema = z.object({
  title: z.string().trim().min(3).max(240),
  description: z.string().trim().min(5).max(20_000),
  reporter: z.string().trim().min(1).max(160),
  component: z.string().trim().min(1).max(160).optional(),
  cvss: cvss31Schema.optional(),
  severity: z.enum(['none', 'low', 'medium', 'high', 'critical']).optional(),
});

const liveAuthScopeSchema = z.union([z.string().trim().min(1).max(4096), z.record(z.string(), z.unknown())]);

const liveAuthRequestSchema = z.object({
  action: z.string().trim().min(1).max(160),
  scope: liveAuthScopeSchema,
  requestedBy: z.string().trim().min(1).max(160),
  confirmationPhrase: z.string().max(512),
  ttlSeconds: z.number().int().min(1).max(3600),
  liveModeRequested: z.boolean().optional(),
  requireDualApproval: z.boolean().optional(),
  secondApprover: z.string().trim().min(1).max(160).optional(),
  justification: z.string().trim().max(1000).optional(),
});

const liveAuthVerifySchema = z.object({
  leaseId: z.string().trim().min(1).max(128).optional(),
  action: z.string().trim().min(1).max(160),
  scope: liveAuthScopeSchema,
});

const liveAuthRevokeAllSchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .optional();

const regulationEvaluateSchema = z.object({
  jurisdictions: z.array(z.enum(['AU', 'EU', 'US-CA', 'UK', 'JP'])).min(1).max(10),
  processesPersonalData: z.boolean(),
  crossBorderTransfer: z.boolean(),
  highRiskAiUseCase: z.boolean().optional(),
  collectsChildData: z.boolean().optional(),
});

export interface SecurityGovernanceRouteDeps {
  passkeys?: PasskeyAuthManager;
  disclosure?: VulnerabilityDisclosureStore;
  liveAuth?: ExplicitLiveAuthGate;
}

export function securityGovernanceRoutes(deps: SecurityGovernanceRouteDeps = {}): Router {
  const router = express.Router();
  const passkeys = deps.passkeys ?? defaultPasskeyAuthManager;
  const disclosure = deps.disclosure ?? defaultVulnerabilityDisclosureStore;
  const liveAuth = deps.liveAuth ?? defaultExplicitLiveAuthGate;

  // --- Passkey / WebAuthn Core ---

  router.post('/api/governance/passkeys/challenge', (req, res) => {
    const parsed = passkeyChallengeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid passkey challenge request.' });
      return;
    }
    try {
      const challenge =
        parsed.data.ceremony === 'authentication'
          ? passkeys.beginAuthentication(parsed.data)
          : passkeys.beginRegistration(parsed.data);
      res.status(201).json(challenge);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/governance/passkeys/register', (req, res) => {
    const parsed = passkeyRegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid passkey registration payload.' });
      return;
    }
    try {
      const credential = passkeys.completeRegistration(parsed.data);
      res.status(201).json({ credential });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const status = msg.includes('already registered') || msg.includes('replay') ? 409 : 400;
      res.status(status).json({ error: msg });
    }
  });

  router.post('/api/governance/passkeys/verify', (req, res) => {
    const parsed = passkeyVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid passkey verification payload.' });
      return;
    }
    const result = passkeys.completeAuthentication(parsed.data);
    const status = result.verified ? 200 : result.cloneDetected ? 403 : 401;
    res.status(status).json(result);
  });

  router.get('/api/governance/passkeys', (req, res) => {
    const userId = typeof req.query.userId === 'string' && req.query.userId.trim() ? req.query.userId.trim() : undefined;
    res.json({ credentials: passkeys.listCredentials(userId) });
  });

  // --- Coordinated Vulnerability Disclosure & CVSS v3.1 ---

  router.post('/api/governance/disclosure/cvss', (req, res) => {
    const parsed = cvss31Schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid CVSS v3.1 metrics.' });
      return;
    }
    res.json(calculateCvss31(parsed.data));
  });

  router.post('/api/governance/disclosure/reports', (req, res) => {
    const parsed = disclosureReportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid disclosure report payload.' });
      return;
    }
    try {
      const report = disclosure.submitReport(parsed.data);
      res.status(201).json({ report });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.get('/api/governance/disclosure/reports', (req, res) => {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
    const rawSeverity = typeof req.query.severity === 'string' ? req.query.severity : undefined;

    if (rawStatus && !['triaged', 'patched', 'disclosed'].includes(rawStatus)) {
      res.status(400).json({ error: 'Invalid status filter. Use triaged, patched, or disclosed.' });
      return;
    }
    if (rawSeverity && !['none', 'low', 'medium', 'high', 'critical'].includes(rawSeverity)) {
      res.status(400).json({ error: 'Invalid severity filter. Use none, low, medium, high, or critical.' });
      return;
    }

    res.json({
      reports: disclosure.listReports({
        status: rawStatus as DisclosureStatus | undefined,
        severity: rawSeverity as CvssSeverity | undefined,
      }),
    });
  });

  // --- Explicit Live-Action Authorisation Gate (Policy Only) ---

  router.post('/api/governance/live-auth/request', (req, res) => {
    const parsed = liveAuthRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid live-auth request payload.' });
      return;
    }
    const decision = liveAuth.requestLease(parsed.data);
    res.status(decision.authorized ? 201 : 403).json(decision);
  });

  router.post('/api/governance/live-auth/verify', (req, res) => {
    const parsed = liveAuthVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid live-auth verify payload.' });
      return;
    }
    const decision = liveAuth.verifyAuthorization(parsed.data);
    res.status(decision.authorized ? 200 : 403).json(decision);
  });

  router.post('/api/governance/live-auth/revoke-all', (req, res) => {
    const parsed = liveAuthRevokeAllSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid revoke-all payload.' });
      return;
    }
    res.json(liveAuth.revokeAll(parsed.data?.reason));
  });

  // --- Global Regulatory Compliance Matrix ---

  router.post('/api/governance/regulation/evaluate', (req, res) => {
    const parsed = regulationEvaluateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid regulatory compliance payload.' });
      return;
    }
    res.json(evaluateRegulatoryCompliance(parsed.data));
  });

  return router;
}
