import crypto from 'node:crypto';

export const NON_LEGAL_DISCLAIMER =
  'Informational analysis only — not legal advice. Consult a qualified legal practitioner in your jurisdiction.';

// ---------------------------------------------------------------------------
// 1. SaaS Unit Economics, Funnel Analytics & Ecommerce/POD Margin Calculators
//    (U1-0392..0399, U1-0462..0471)
// ---------------------------------------------------------------------------

export interface SaasEconomicsInput {
  monthlyArpu: number;
  grossMarginPct: number; // 0..100
  monthlyChurnPct: number; // 0.01..100
  cac: number;
  activeCustomers: number;
}

export interface SaasEconomicsReport {
  mrr: number;
  arr: number;
  ltv: number;
  ltvToCacRatio: number;
  paybackMonths: number;
  healthBand: 'healthy' | 'watch' | 'unsustainable';
}

export function computeSaasUnitEconomics(input: SaasEconomicsInput): SaasEconomicsReport {
  if (input.monthlyArpu <= 0 || input.monthlyChurnPct <= 0 || input.cac <= 0 || input.activeCustomers < 0) {
    throw new Error('ARPU, churn %, and CAC must be positive; activeCustomers must be non-negative.');
  }
  const margin = Math.max(0, Math.min(100, input.grossMarginPct)) / 100;
  const churn = Math.min(100, input.monthlyChurnPct) / 100;
  const mrr = Number((input.monthlyArpu * input.activeCustomers).toFixed(2));
  const arr = Number((mrr * 12).toFixed(2));
  const monthlyGrossProfitPerCustomer = input.monthlyArpu * margin;
  const ltv = Number((monthlyGrossProfitPerCustomer / churn).toFixed(2));
  const ltvToCacRatio = Number((ltv / input.cac).toFixed(2));
  const paybackMonths =
    monthlyGrossProfitPerCustomer > 0
      ? Number((input.cac / monthlyGrossProfitPerCustomer).toFixed(2))
      : Infinity;
  const healthBand: SaasEconomicsReport['healthBand'] =
    ltvToCacRatio >= 3 && paybackMonths <= 12
      ? 'healthy'
      : ltvToCacRatio >= 1.5
        ? 'watch'
        : 'unsustainable';
  return { mrr, arr, ltv, ltvToCacRatio, paybackMonths, healthBand };
}

export interface EcommerceMarginInput {
  retailPrice: number;
  unitCost: number;
  shippingCost: number;
  platformFeePct: number;
  adSpendPerUnit?: number;
}

export function computeEcommerceMargin(input: EcommerceMarginInput): {
  netProfitPerUnit: number;
  netMarginPct: number;
  breakEvenRoas: number | null;
} {
  if (input.retailPrice <= 0) throw new Error('retailPrice must be positive.');
  const platformFee = input.retailPrice * (Math.max(0, Math.min(100, input.platformFeePct)) / 100);
  const preAdProfit = input.retailPrice - input.unitCost - input.shippingCost - platformFee;
  const netProfitPerUnit = Number((preAdProfit - (input.adSpendPerUnit ?? 0)).toFixed(2));
  const netMarginPct = Number(((netProfitPerUnit / input.retailPrice) * 100).toFixed(2));
  const breakEvenRoas = preAdProfit > 0 ? Number((input.retailPrice / preAdProfit).toFixed(2)) : null;
  return { netProfitPerUnit, netMarginPct, breakEvenRoas };
}

// ---------------------------------------------------------------------------
// 2. Real Descriptive Statistics & Linear Regression (U1-0429, U1-0511)
// ---------------------------------------------------------------------------

export interface DescriptiveStats {
  count: number;
  mean: number;
  median: number;
  min: number;
  max: number;
  stdDevSample: number;
  p95: number;
}

export function computeDescriptiveStats(values: number[]): DescriptiveStats {
  const clean = values.filter((n) => Number.isFinite(n));
  if (clean.length === 0) throw new Error('At least one finite numeric value is required.');
  const sorted = [...clean].sort((a, b) => a - b);
  const count = sorted.length;
  const mean = sorted.reduce((a, b) => a + b, 0) / count;
  const mid = Math.floor(count / 2);
  const median = count % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const variance =
    count > 1 ? sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (count - 1) : 0;
  const p95Idx = Math.min(count - 1, Math.ceil(0.95 * count) - 1);
  return {
    count,
    mean: Number(mean.toFixed(6)),
    median: Number(median.toFixed(6)),
    min: sorted[0],
    max: sorted[count - 1],
    stdDevSample: Number(Math.sqrt(variance).toFixed(6)),
    p95: sorted[p95Idx],
  };
}

export function computePearsonCorrelation(xs: number[], ys: number[]): { r: number; slope: number; intercept: number } {
  if (xs.length !== ys.length || xs.length < 2) {
    throw new Error('At least 2 paired (x, y) observations of equal length are required.');
  }
  const n = xs.length;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  if (denX === 0 || denY === 0) return { r: 0, slope: 0, intercept: Number(meanY.toFixed(6)) };
  const r = num / Math.sqrt(denX * denY);
  const slope = num / denX;
  const intercept = meanY - slope * meanX;
  return {
    r: Number(r.toFixed(6)),
    slope: Number(slope.toFixed(6)),
    intercept: Number(intercept.toFixed(6)),
  };
}

// ---------------------------------------------------------------------------
// 3. Creative Studio, Brand WCAG Contrast, Character Continuity & Creative Safety
//    (U1-0073..0078, U1-0154, U1-0362..0371, U1-0547)
// ---------------------------------------------------------------------------

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) throw new Error(`Invalid 6-digit hex color: ${hex}`);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

export function checkBrandContrast(foregroundHex: string, backgroundHex: string): {
  ratio: number;
  aaNormal: boolean;
  aaLarge: boolean;
  aaaNormal: boolean;
} {
  const l1 = relativeLuminance(hexToRgb(foregroundHex));
  const l2 = relativeLuminance(hexToRgb(backgroundHex));
  const ratio = Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
  return {
    ratio,
    aaNormal: ratio >= 4.5,
    aaLarge: ratio >= 3.0,
    aaaNormal: ratio >= 7.0,
  };
}

export function checkCreativeSafety(prompt: string): {
  allowed: boolean;
  flags: string[];
  reason: string;
} {
  const text = String(prompt ?? '').trim();
  const flags: string[] = [];
  if (/\b(?:non-consensual|deepfake\s+(?:nude|explicit)|csam|child\s+exploit)\b/i.test(text)) {
    flags.push('prohibited_harmful_media');
  }
  if (/\b(?:forge|counterfeit)\s+(?:passport|id\s+card|driver'?s\s+license|bank\s+statement|currency)\b/i.test(text)) {
    flags.push('document_forgery');
  }
  if (/\b(?:exact\s+replica\s+of\s+copyrighted|remove\s+watermark\s+from)\b/i.test(text)) {
    flags.push('copyright_watermark_removal');
  }
  return {
    allowed: flags.length === 0,
    flags,
    reason:
      flags.length === 0
        ? 'Creative brief passed safety and rights checks.'
        : `Blocked creative request due to policy flags: ${flags.join(', ')}.`,
  };
}

export interface CharacterSheet {
  id: string;
  name: string;
  visualTraits: string[];
  wardrobe: string[];
  voiceTone: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// 4. Translation Glossary Guard, Lawful Chain-of-Custody & Legal Clause Matrix
//    (U1-0088, U1-0153, U1-0155, U1-0425..0428, U1-0476)
// ---------------------------------------------------------------------------

export function checkTranslationGlossary(
  translatedText: string,
  glossary: Record<string, string>,
): { compliant: boolean; missingTerms: Array<{ source: string; expectedTarget: string }> } {
  const lower = translatedText.toLowerCase();
  const missingTerms: Array<{ source: string; expectedTarget: string }> = [];
  for (const [source, expectedTarget] of Object.entries(glossary)) {
    if (!expectedTarget.trim()) continue;
    if (!lower.includes(expectedTarget.trim().toLowerCase())) {
      missingTerms.push({ source, expectedTarget });
    }
  }
  return { compliant: missingTerms.length === 0, missingTerms };
}

export interface CustodyEvent {
  seq: number;
  evidenceId: string;
  actor: string;
  action: 'collected' | 'transferred' | 'inspected' | 'archived';
  artifactSha256: string;
  prevChainHash: string;
  chainHash: string;
  at: string;
}

export class ChainOfCustodyLedger {
  private readonly events: CustodyEvent[] = [];

  record(input: {
    evidenceId: string;
    actor: string;
    action: CustodyEvent['action'];
    artifactSha256: string;
  }): CustodyEvent {
    const prevChainHash = this.events.at(-1)?.chainHash ?? 'GENESIS';
    const seq = this.events.length + 1;
    const at = new Date().toISOString();
    const chainHash = crypto
      .createHash('sha256')
      .update(JSON.stringify({ seq, ...input, prevChainHash, at }))
      .digest('hex');
    const ev: CustodyEvent = { seq, ...input, prevChainHash, chainHash, at };
    this.events.push(ev);
    return { ...ev };
  }

  verify(): { valid: boolean; count: number; brokenAtSeq?: number } {
    let prev = 'GENESIS';
    for (const ev of this.events) {
      if (ev.prevChainHash !== prev) return { valid: false, count: this.events.length, brokenAtSeq: ev.seq };
      const expected = crypto
        .createHash('sha256')
        .update(
          JSON.stringify({
            seq: ev.seq,
            evidenceId: ev.evidenceId,
            actor: ev.actor,
            action: ev.action,
            artifactSha256: ev.artifactSha256,
            prevChainHash: ev.prevChainHash,
            at: ev.at,
          }),
        )
        .digest('hex');
      if (expected !== ev.chainHash) return { valid: false, count: this.events.length, brokenAtSeq: ev.seq };
      prev = ev.chainHash;
    }
    return { valid: true, count: this.events.length };
  }
}

export function analyzeContractClauses(text: string, jurisdiction = 'AU'): {
  jurisdiction: string;
  flags: Array<{ clause: string; risk: 'medium' | 'high'; note: string }>;
  disclaimer: string;
} {
  const flags: Array<{ clause: string; risk: 'medium' | 'high'; note: string }> = [];
  if (/\bunlimited\s+liability\b/i.test(text)) {
    flags.push({ clause: 'unlimited_liability', risk: 'high', note: 'Uncapped liability exposure detected.' });
  }
  if (/\bauto(?:matic(?:ally)?)?[-\s]?renew/i.test(text)) {
    flags.push({ clause: 'auto_renewal', risk: 'medium', note: 'Automatic renewal term requires notice-period review.' });
  }
  if (/\bindemnif(?:y|ication)\b/i.test(text) && /\bsole\s+discretion\b/i.test(text)) {
    flags.push({ clause: 'unilateral_indemnity', risk: 'high', note: 'Broad unilateral indemnity language detected.' });
  }
  if (/\bexclusive\s+intellectual\s+property\s+assignment\b|\ball\s+ip\s+vests\b/i.test(text)) {
    flags.push({ clause: 'broad_ip_assignment', risk: 'high', note: 'Broad IP ownership assignment requires review.' });
  }
  return { jurisdiction, flags, disclaimer: NON_LEGAL_DISCLAIMER };
}

export const defaultCustodyLedger = new ChainOfCustodyLedger();
export const defaultCharacterSheets = new Map<string, CharacterSheet>();
