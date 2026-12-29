import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import {
  analyzeContractClauses,
  ChainOfCustodyLedger,
  checkBrandContrast,
  checkCreativeSafety,
  checkTranslationGlossary,
  computeDescriptiveStats,
  computeEcommerceMargin,
  computePearsonCorrelation,
  computeSaasUnitEconomics,
  NON_LEGAL_DISCLAIMER,
} from '../server/businessCreative.js';
import { createBusinessCreativeRoutes } from '../server/routes/businessCreative.js';

test('SaaS unit economics and ecommerce margin calculators compute exact financial ratios', () => {
  const saas = computeSaasUnitEconomics({
    monthlyArpu: 100,
    grossMarginPct: 80,
    monthlyChurnPct: 2,
    cac: 600,
    activeCustomers: 50,
  });
  assert.equal(saas.mrr, 5000);
  assert.equal(saas.arr, 60000);
  assert.equal(saas.ltv, 4000);
  assert.equal(saas.ltvToCacRatio, 6.67);
  assert.equal(saas.paybackMonths, 7.5);
  assert.equal(saas.healthBand, 'healthy');

  const ecom = computeEcommerceMargin({
    retailPrice: 100,
    unitCost: 30,
    shippingCost: 10,
    platformFeePct: 10,
    adSpendPerUnit: 15,
  });
  assert.equal(ecom.netProfitPerUnit, 35);
  assert.equal(ecom.netMarginPct, 35);
  assert.equal(ecom.breakEvenRoas, 2);
});

test('Descriptive statistics and Pearson linear regression compute mathematically verified results', () => {
  const stats = computeDescriptiveStats([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(stats.count, 8);
  assert.equal(stats.mean, 5);
  assert.equal(stats.median, 4.5);
  assert.equal(stats.min, 2);
  assert.equal(stats.max, 9);
  assert.ok(Math.abs(stats.stdDevSample - 2.13809) < 0.001);

  const corr = computePearsonCorrelation([1, 2, 3, 4], [3, 5, 7, 9]);
  assert.equal(corr.r, 1);
  assert.equal(corr.slope, 2);
  assert.equal(corr.intercept, 1);
});

test('Brand WCAG contrast, creative safety, glossary compliance, chain-of-custody, and legal clause analyzer', () => {
  const highContrast = checkBrandContrast('#FFFFFF', '#181818');
  assert.equal(highContrast.aaNormal, true);
  assert.equal(highContrast.aaaNormal, true);
  const lowContrast = checkBrandContrast('#777777', '#888888');
  assert.equal(lowContrast.aaNormal, false);

  assert.equal(checkCreativeSafety('Minimalist geometric ribbon icon in dark mode').allowed, true);
  assert.equal(checkCreativeSafety('Forge passport and remove watermark from stock photo').allowed, false);

  const gloss = checkTranslationGlossary('Bienvenido a U1 AI en modo local.', { local: 'modo local', safety: 'seguridad' });
  assert.equal(gloss.compliant, false);
  assert.equal(gloss.missingTerms.length, 1);

  const ledger = new ChainOfCustodyLedger();
  const sha = 'a'.repeat(64);
  ledger.record({ evidenceId: 'ev-1', actor: 'investigator', action: 'collected', artifactSha256: sha });
  ledger.record({ evidenceId: 'ev-1', actor: 'reviewer', action: 'inspected', artifactSha256: sha });
  assert.deepEqual(ledger.verify(), { valid: true, count: 2 });

  const legal = analyzeContractClauses('Vendor accepts unlimited liability and automatic renewal with all IP vests.', 'AU');
  assert.equal(legal.disclaimer, NON_LEGAL_DISCLAIMER);
  assert.ok(legal.flags.some((f) => f.clause === 'unlimited_liability'));
  assert.ok(legal.flags.some((f) => f.clause === 'auto_renewal'));
  assert.ok(legal.flags.some((f) => f.clause === 'broad_ip_assignment'));
});

test('businessCreativeRoutes HTTP endpoints serve analytics, stats, creative, and legal checks', async (t) => {
  const app = express();
  app.use(express.json());
  app.use(createBusinessCreativeRoutes({ custody: new ChainOfCustodyLedger() }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const statsRes = await fetch(`${base}/api/stats/describe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ values: [10, 20, 30] }),
  });
  assert.equal(statsRes.status, 200);
  assert.equal(((await statsRes.json()) as { mean: number }).mean, 20);

  const contrastRes = await fetch(`${base}/api/creative/contrast`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ foregroundHex: '#000000', backgroundHex: '#ffffff' }),
  });
  assert.equal(contrastRes.status, 200);
  assert.equal(((await contrastRes.json()) as { ratio: number }).ratio, 21);
});
