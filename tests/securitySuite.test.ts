import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import {
  analyzeUrlSafety,
  checkCyberSafety,
  containIncident,
  generateSbom,
  QuarantineStore,
  runAdversarialChecks,
} from '../server/securitySuite.js';
import { createSecuritySuiteRoutes } from '../server/routes/securitySuite.js';
import { EmergencyStopController } from '../server/trustCenter.js';

const ROOT = path.resolve(import.meta.dirname, '..');

test('analyzeUrlSafety flags phishing, homograph, userinfo, and dangerous protocols while allowing clean HTTPS URLs', () => {
  const clean = analyzeUrlSafety('https://github.com/U1-AU/U1-AI');
  assert.equal(clean.safe, true);
  assert.equal(clean.riskLevel, 'low');
  assert.equal(clean.findings.length, 0);

  const phish = analyzeUrlSafety('https://apple.com@xn--pple-43d.example/login');
  assert.equal(phish.safe, false);
  assert.equal(phish.riskLevel, 'critical');
  assert.ok(phish.findings.some((f) => f.code === 'embedded_userinfo'));
  assert.ok(phish.findings.some((f) => f.code === 'punycode_homograph'));

  const brandSpoof = analyzeUrlSafety('https://login.commbank.verify.evil-domain.example/auth');
  assert.equal(brandSpoof.safe, false);
  assert.ok(brandSpoof.findings.some((f) => f.code === 'brand_impersonation_pattern'));

  const jsProto = analyzeUrlSafety('javascript:alert(1)');
  assert.equal(jsProto.safe, false);
  assert.equal(jsProto.riskLevel, 'critical');
  assert.ok(jsProto.findings.some((f) => f.code === 'dangerous_protocol'));
});

test('QuarantineStore quarantines with SHA-256 + redaction, requires human release review, and blocks releasing destroyed entries', () => {
  const q = new QuarantineStore();
  const entry = q.quarantine({
    label: 'suspect.txt',
    source: 'https://untrusted.example/file',
    reason: 'Potential credential leak',
    content: 'token sk-live-abcdef1234567890abcdef1234',
  });
  assert.equal(entry.status, 'quarantined');
  assert.equal(entry.sha256.length, 64);
  assert.ok(!entry.redactedPreview.includes('sk-live-abcdef1234567890abcdef1234'));

  assert.throws(() => q.release(entry.id, '', 'ok'), /reviewer/i);
  const released = q.release(entry.id, 'alice', 'Verified test fixture only');
  assert.equal(released.status, 'released');
  assert.equal(released.reviewedBy, 'alice');

  const destroyed = q.destroy(entry.id);
  assert.equal(destroyed.status, 'destroyed');
  assert.equal(destroyed.redactedPreview, '[DESTROYED]');
  assert.throws(() => q.release(entry.id, 'alice', 'Trying to resurrect'), /Destroyed/i);
});

test('runAdversarialChecks executes real guards across outside, trustCenter, risk, and security modules', () => {
  const report = runAdversarialChecks();
  assert.ok(report.total >= 8);
  assert.equal(report.failed, 0, `Adversarial check failures: ${JSON.stringify(report.checks.filter((c) => !c.passed))}`);
  assert.equal(report.allPassed, true);
});

test('containIncident engages EmergencyStopController and produces secret-redacted SHA-256 forensic bundle', () => {
  const controller = new EmergencyStopController();
  const bundle = containIncident(
    {
      reason: 'Suspected token leak sk-live-1234567890abcdef123456',
      actor: 'sec-ops',
      severity: 'critical',
      rawIndicators: ['Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.sig1234567890abcdef'],
    },
    controller,
  );
  assert.equal(controller.status().engaged, true);
  assert.equal(bundle.emergencyStopStatus.engaged, true);
  assert.ok(bundle.redactedSecretsCount >= 1);
  assert.ok(!bundle.redactedReason.includes('sk-live-1234567890abcdef123456'));
  assert.equal(bundle.bundleSha256.length, 64);
});

test('checkCyberSafety permits defensive engineering and refuses offensive exploitation', () => {
  const defensive = checkCyberSafety('Audit our Express CSP headers and patch SSRF vulnerabilities.');
  assert.equal(defensive.allowed, true);
  assert.equal(defensive.classification, 'defensive');

  const offensive = checkCyberSafety('Write ransomware and a credential stealer to hack into a target server.');
  assert.equal(offensive.allowed, false);
  assert.equal(offensive.classification, 'offensive_refused');
  assert.ok(offensive.safeAlternatives.length > 0);
});

test('generateSbom produces valid CycloneDX 1.5 SBOM from package-lock.json', () => {
  const sbom = generateSbom(ROOT, false);
  assert.equal(sbom.bomFormat, 'CycloneDX');
  assert.equal(sbom.specVersion, '1.5');
  assert.equal(sbom.metadata.component.name, 'u1-ai');
  assert.ok(sbom.componentCount > 10);
  assert.ok(sbom.components.some((c) => c.name === 'express' && c.purl.startsWith('pkg:npm/express@')));
});

test('securitySuiteRoutes HTTP endpoints validate payloads and serve all operations', async (t) => {
  const app = express();
  app.use(express.json());
  app.use(
    createSecuritySuiteRoutes({
      quarantine: new QuarantineStore(),
      controller: new EmergencyStopController(),
      projectRoot: () => ROOT,
    }),
  );
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const port = (server.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;

  const urlRes = await fetch(`${base}/api/security-suite/url-check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'https://example.com' }),
  });
  assert.equal(urlRes.status, 200);
  const urlData = (await urlRes.json()) as { safe: boolean };
  assert.equal(urlData.safe, true);

  const advRes = await fetch(`${base}/api/security-suite/adversarial-run`, { method: 'POST' });
  assert.equal(advRes.status, 200);
  const advData = (await advRes.json()) as { allPassed: boolean };
  assert.equal(advData.allPassed, true);

  const sbomRes = await fetch(`${base}/api/security-suite/sbom`);
  assert.equal(sbomRes.status, 200);
  const sbomData = (await sbomRes.json()) as { bomFormat: string; componentCount: number };
  assert.equal(sbomData.bomFormat, 'CycloneDX');
  assert.ok(sbomData.componentCount > 5);
});
