// ---------------------------------------------------------------------------
// Simulation-Only Trading Research Lab (U1-0081, U1-0084, U1-0085, U1-0095,
// U1-0099, U1-0101, U1-0553, U1-0557..U1-0564, U1-0572..U1-0575, U1-0578)
//
// Strictly simulation and informational analytics only. Never executes live
// brokerage orders and never fabricates market data.
// ---------------------------------------------------------------------------

export const TRADING_LAB_DISCLAIMER =
  'SIMULATION AND INFORMATIONAL ONLY: U1 Trading Lab runs deterministic calculations strictly on caller-supplied data. ' +
  'It never places live brokerage orders, does not guarantee profits or future performance, and does not constitute ' +
  'financial, investment, legal, or tax advice.';

const MS_PER_DAY = 86_400_000;
const BPS_DENOMINATOR = 10_000;

export interface OHLCBar {
  time: string | number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type TradeSignalAction = 'buy' | 'sell' | 'flat';

export interface TradeSignal {
  time: string | number;
  action: TradeSignalAction;
  /** Fraction of current equity to allocate, from 0 to 100 (default 100 on buy/sell). */
  sizePct?: number;
}

export interface BacktestOptions {
  initialCapital?: number;
  feeBps?: number;
  slippageBps?: number;
  periodsPerYear?: number;
  executionPrice?: 'close' | 'open';
  allowShort?: boolean;
}

export interface EquityPoint {
  time: string | number;
  close: number;
  positionQty: number;
  cash: number;
  equity: number;
  drawdownPct: number;
  periodReturn: number;
}

export interface SimulatedTrade {
  entryTime: string | number;
  exitTime: string | number;
  side: 'long' | 'short';
  qty: number;
  entryPrice: number;
  exitPrice: number;
  grossPnl: number;
  fees: number;
  netPnl: number;
  returnPct: number;
}

export interface BacktestResult {
  mode: 'simulation';
  disclaimer: string;
  initialCapital: number;
  finalEquity: number;
  totalPnl: number;
  returnPct: number;
  totalFees: number;
  feeBps: number;
  slippageBps: number;
  periodsPerYear: number;
  tradeCount: number;
  winningTrades: number;
  losingTrades: number;
  /** Win rate as a 0..1 ratio of closed round-trip trades with netPnl > 0. */
  winRate: number;
  /** Win rate expressed as 0..100 percent. */
  winRatePct: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  openPosition: {
    side: 'long' | 'short';
    qty: number;
    entryTime: string | number;
    entryPrice: number;
  } | null;
  equityCurve: EquityPoint[];
  trades: SimulatedTrade[];
}

export interface NewsWindow {
  label?: string;
  start: string | number;
  end: string | number;
}

export interface FundedAccountState {
  initialBalance: number;
  currentEquity: number;
  highWaterMark: number;
  dailyStartEquity?: number;
  dailyLossUsd?: number;
  dailyLossPct?: number;
  /** Realized profit/loss per trading day (USD) used to calculate consistency cap. */
  dailyPnl?: number[];
  largestWinningDayUsd?: number;
  totalProfitUsd?: number;
  /** Whether any trade was explicitly executed inside a restricted news window. */
  tradedInNewsWindow?: boolean;
  /** Optional trade timestamps (ISO strings or epoch ms) checked against restrictedNewsWindows. */
  tradeTimestamps?: Array<string | number>;
}

export interface FundedAccountRules {
  initialBalance?: number;
  maxDailyLossUsd?: number;
  maxDailyLossPct?: number;
  maxDrawdownUsd?: number;
  maxDrawdownPct?: number;
  drawdownMode?: 'trailing' | 'static';
  /** Largest winning day as a maximum percentage of total profit (e.g. 30 for 30%). */
  maxConsistencyPct?: number;
  restrictedNewsWindows?: NewsWindow[];
  blockNewsTrading?: boolean;
}

export type FundedRuleCode =
  | 'daily_loss_limit'
  | 'max_drawdown'
  | 'consistency_cap'
  | 'restricted_news_window';

export type BreachSeverity = 'none' | 'warning' | 'soft_breach' | 'hard_breach';

export interface FundedRuleViolation {
  code: FundedRuleCode;
  severity: Exclude<BreachSeverity, 'none'>;
  message: string;
  actual: number;
  limit: number;
  detail?: Record<string, unknown>;
}

export interface FundedAccountEvaluation {
  mode: 'simulation';
  disclaimer: string;
  compliant: boolean;
  violations: FundedRuleViolation[];
  warnings: string[];
  breachSeverity: BreachSeverity;
  metrics: {
    dailyLossUsd: number;
    dailyLossPct: number;
    drawdownMode: 'trailing' | 'static';
    drawdownReferenceBalance: number;
    drawdownUsd: number;
    drawdownPct: number;
    consistencyPct: number | null;
    newsWindowViolationCount: number;
  };
}

export interface MarketConductProhibition {
  code:
    | 'spoofing'
    | 'layering'
    | 'wash_trading'
    | 'pump_and_dump'
    | 'front_running'
    | 'insider_trading';
  label: string;
  matchedPhrase: string;
  reason: string;
}

export interface MarketConductCheckResult {
  allowed: boolean;
  status: 'permitted' | 'blocked';
  matchedProhibitions: MarketConductProhibition[];
  permittedDisclosures: string[];
  rationale: string;
  disclaimer: string;
}

export interface TaxLotInput {
  id?: string;
  asset: string;
  acquiredAt: string | number;
  quantity: number;
  costBasisPerUnit?: number;
  totalCostBasis?: number;
  fees?: number;
}

export interface TaxDisposalInput {
  id?: string;
  asset: string;
  disposedAt: string | number;
  quantity: number;
  proceedsPerUnit?: number;
  totalProceeds?: number;
  fees?: number;
}

export interface TaxEstimateOptions {
  jurisdiction: 'AU' | 'US';
}

export interface TaxLotMatch {
  disposalId: string;
  lotId: string;
  asset: string;
  quantity: number;
  acquiredAt: number;
  disposedAt: number;
  holdingDays: number;
  term: 'short_term' | 'long_term';
  costBasisAllocated: number;
  proceedsAllocated: number;
  capitalGain: number;
  discountEligible: boolean;
  discountRate: number;
  discountAmount: number;
  estimatedTaxableGain: number;
  discountBasis: 'AU_50_PCT_CGT_DISCOUNT_INDICATOR' | 'NONE';
}

export interface RemainingTaxLot {
  lotId: string;
  asset: string;
  acquiredAt: number;
  remainingQuantity: number;
  effectiveCostPerUnit: number;
  remainingCostBasis: number;
}

export interface TaxEstimateResult {
  mode: 'simulation';
  informationalOnly: true;
  notTaxAdvice: true;
  jurisdiction: 'AU' | 'US';
  disclaimer: string;
  events: TaxLotMatch[];
  remainingLots: RemainingTaxLot[];
  summary: {
    totalProceeds: number;
    totalCostBasis: number;
    totalGrossGain: number;
    totalDiscountAmount: number;
    totalEstimatedTaxableGain: number;
    totalNetCapitalGain: number;
    shortTermGain: number;
    longTermGain: number;
    discountEligibleGain: number;
  };
}

function roundTo(value: number, decimals = 6): number {
  const factor = 10 ** decimals;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function parseTimestampMs(value: string | number, label: string): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`Invalid numeric timestamp for ${label}.`);
    }
    return value;
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid timestamp string for ${label}: "${value}".`);
  }
  return parsed;
}

function normalizeTimeKey(value: string | number): string {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('Bar or signal timestamp must be finite.');
    }
    return `num:${value}`;
  }
  const trimmed = value.trim();
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) {
    return `ts:${parsed}`;
  }
  return `str:${trimmed}`;
}

function sortOrderValue(value: string | number, fallbackIndex: number): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallbackIndex;
}

function validateBar(bar: OHLCBar, index: number): void {
  const fields: Array<[string, number]> = [
    ['open', bar.open],
    ['high', bar.high],
    ['low', bar.low],
    ['close', bar.close],
  ];
  for (const [name, num] of fields) {
    if (typeof num !== 'number' || !Number.isFinite(num) || num <= 0) {
      throw new Error(`Bar at index ${index} has invalid ${name} price: ${String(num)}.`);
    }
  }
  if (bar.high < bar.low) {
    throw new Error(`Bar at index ${index} has high (${bar.high}) below low (${bar.low}).`);
  }
  if (bar.high < Math.max(bar.open, bar.close) || bar.low > Math.min(bar.open, bar.close)) {
    throw new Error(`Bar at index ${index} has an open or close outside its price range.`);
  }
  if (bar.volume !== undefined && (!Number.isFinite(bar.volume) || bar.volume < 0)) {
    throw new Error(`Bar at index ${index} has invalid volume: ${String(bar.volume)}.`);
  }
}

interface OpenLotState {
  side: 'long' | 'short';
  qty: number;
  entryTime: string | number;
  entryPrice: number;
  entryFee: number;
}

/**
 * Runs a deterministic, simulation-only backtest over caller-supplied OHLC bars
 * and discrete trade signals. Never fetches external prices or submits orders.
 */
export function runSimulationBacktest(
  bars: OHLCBar[],
  signals: TradeSignal[],
  options: BacktestOptions = {},
): BacktestResult {
  if (!Array.isArray(bars) || bars.length === 0) {
    throw new Error('At least one caller-supplied OHLC bar is required.');
  }

  const initialCapital = options.initialCapital ?? 10_000;
  const feeBps = options.feeBps ?? 0;
  const slippageBps = options.slippageBps ?? 0;
  const periodsPerYear = options.periodsPerYear ?? 252;
  const executionPrice = options.executionPrice ?? 'close';
  const allowShort = options.allowShort ?? false;

  if (!Number.isFinite(initialCapital) || initialCapital <= 0) {
    throw new Error('initialCapital must be a positive finite number.');
  }
  if (!Number.isFinite(feeBps) || feeBps < 0) {
    throw new Error('feeBps must be a non-negative finite number.');
  }
  if (!Number.isFinite(slippageBps) || slippageBps < 0) {
    throw new Error('slippageBps must be a non-negative finite number.');
  }
  if (!Number.isFinite(periodsPerYear) || periodsPerYear <= 0) {
    throw new Error('periodsPerYear must be a positive finite number.');
  }

  const feeRate = feeBps / BPS_DENOMINATOR;
  const slipRate = slippageBps / BPS_DENOMINATOR;

  const times = new Set<string>();
  const indexedBars = bars.map((bar, index) => {
    validateBar(bar, index);
    const key = normalizeTimeKey(bar.time);
    if (times.has(key)) throw new Error(`Duplicate bar timestamp at index ${index}.`);
    times.add(key);
    return { bar, index, order: sortOrderValue(bar.time, index) ?? index };
  });

  const allComparable = indexedBars.every(
    (entry) =>
      typeof entry.bar.time === 'number' ||
      (typeof entry.bar.time === 'string' && Number.isFinite(Date.parse(entry.bar.time.trim()))),
  );
  if (allComparable) {
    indexedBars.sort((a, b) => (a.order !== b.order ? a.order - b.order : a.index - b.index));
  }

  const signalByTime = new Map<string, TradeSignal>();
  for (const signal of signals) {
    if (signal.sizePct !== undefined) {
      if (!Number.isFinite(signal.sizePct) || signal.sizePct < 0 || signal.sizePct > 100) {
        throw new Error(`Signal sizePct must be between 0 and 100; received ${String(signal.sizePct)}.`);
      }
    }
    signalByTime.set(normalizeTimeKey(signal.time), signal);
  }

  const ledger: {
    cash: number;
    position: OpenLotState | null;
    totalFees: number;
  } = {
    cash: initialCapital,
    position: null,
    totalFees: 0,
  };
  let peakEquity = initialCapital;
  let maxDrawdownPct = 0;
  let prevEquity = initialCapital;

  const equityCurve: EquityPoint[] = [];
  const trades: SimulatedTrade[] = [];
  const barReturns: number[] = [];

  const markToMarket = (closePrice: number): number => {
    const pos = ledger.position;
    if (!pos) return ledger.cash;
    return pos.side === 'long'
      ? ledger.cash + pos.qty * closePrice
      : ledger.cash - pos.qty * closePrice;
  };

  const closePosition = (bar: OHLCBar, basePrice: number, exitQty: number): void => {
    const pos = ledger.position;
    if (!pos || exitQty <= 0) return;
    const qtyToClose = Math.min(exitQty, pos.qty);
    const isLong = pos.side === 'long';
    const fillPrice = isLong ? basePrice * (1 - slipRate) : basePrice * (1 + slipRate);
    const notional = qtyToClose * fillPrice;
    const exitFee = notional * feeRate;
    const allocatedEntryFee = pos.entryFee * (qtyToClose / pos.qty);

    if (isLong) {
      ledger.cash += notional - exitFee;
    } else {
      ledger.cash -= notional + exitFee;
    }
    ledger.totalFees += exitFee;

    const grossPnl = isLong
      ? (fillPrice - pos.entryPrice) * qtyToClose
      : (pos.entryPrice - fillPrice) * qtyToClose;
    const netPnl = grossPnl - allocatedEntryFee - exitFee;
    const entryBasis = pos.entryPrice * qtyToClose;
    const returnPct = entryBasis > 0 ? (netPnl / entryBasis) * 100 : 0;

    trades.push({
      entryTime: pos.entryTime,
      exitTime: bar.time,
      side: pos.side,
      qty: roundTo(qtyToClose, 8),
      entryPrice: roundTo(pos.entryPrice, 6),
      exitPrice: roundTo(fillPrice, 6),
      grossPnl: roundTo(grossPnl, 6),
      fees: roundTo(allocatedEntryFee + exitFee, 6),
      netPnl: roundTo(netPnl, 6),
      returnPct: roundTo(returnPct, 4),
    });

    const remaining = pos.qty - qtyToClose;
    if (remaining <= 1e-12) {
      ledger.position = null;
    } else {
      ledger.position = {
        ...pos,
        qty: remaining,
        entryFee: pos.entryFee - allocatedEntryFee,
      };
    }
  };

  const openPosition = (bar: OHLCBar, side: 'long' | 'short', basePrice: number, sizePct: number): void => {
    if (sizePct <= 0) return;
    const equityNow = Math.max(0, markToMarket(basePrice));
    if (equityNow <= 0) return;

    const targetAlloc = equityNow * (sizePct / 100);
    const maxAlloc = side === 'long' ? Math.min(targetAlloc, Math.max(0, ledger.cash)) : targetAlloc;
    if (maxAlloc <= 0) return;

    const fillPrice = side === 'long' ? basePrice * (1 + slipRate) : basePrice * (1 - slipRate);
    if (fillPrice <= 0) return;

    const notional = side === 'long' ? maxAlloc / (1 + feeRate) : maxAlloc;
    const qty = notional / fillPrice;
    const entryFee = notional * feeRate;
    if (qty <= 0) return;

    if (side === 'long') {
      ledger.cash -= notional + entryFee;
    } else {
      ledger.cash += notional - entryFee;
    }
    ledger.totalFees += entryFee;

    ledger.position = {
      side,
      qty,
      entryTime: bar.time,
      entryPrice: fillPrice,
      entryFee,
    };
  };

  for (let i = 0; i < indexedBars.length; i++) {
    const { bar } = indexedBars[i];
    const key = normalizeTimeKey(bar.time);
    const signal = signalByTime.get(key);
    const execBase = executionPrice === 'open' ? bar.open : bar.close;

    if (signal) {
      const sizePct = signal.sizePct ?? 100;
      if (signal.action === 'flat') {
        if (ledger.position) {
          closePosition(bar, execBase, ledger.position.qty);
        }
      } else if (signal.action === 'buy') {
        if (ledger.position?.side === 'short') {
          closePosition(bar, execBase, ledger.position.qty);
        }
        if (!ledger.position) {
          openPosition(bar, 'long', execBase, sizePct);
        }
      } else if (signal.action === 'sell') {
        if (ledger.position?.side === 'long') {
          closePosition(bar, execBase, ledger.position.qty);
        } else if (!ledger.position && allowShort) {
          openPosition(bar, 'short', execBase, sizePct);
        }
      }
    }

    const equity = markToMarket(bar.close);
    if (equity > peakEquity) peakEquity = equity;
    const drawdownPct = peakEquity > 0 ? ((peakEquity - equity) / peakEquity) * 100 : 0;
    if (drawdownPct > maxDrawdownPct) maxDrawdownPct = drawdownPct;

    const periodReturn = i === 0
      ? (initialCapital > 0 ? (equity - initialCapital) / initialCapital : 0)
      : (prevEquity > 0 ? (equity - prevEquity) / prevEquity : 0);

    if (i > 0) {
      barReturns.push(periodReturn);
    }
    prevEquity = equity;

    const currentPos = ledger.position;
    equityCurve.push({
      time: bar.time,
      close: bar.close,
      positionQty: currentPos ? roundTo(currentPos.side === 'long' ? currentPos.qty : -currentPos.qty, 8) : 0,
      cash: roundTo(ledger.cash, 6),
      equity: roundTo(equity, 6),
      drawdownPct: roundTo(drawdownPct, 6),
      periodReturn: roundTo(periodReturn, 8),
    });
  }

  const finalEquity = markToMarket(indexedBars[indexedBars.length - 1].bar.close);
  const totalPnl = finalEquity - initialCapital;
  const returnPct = (totalPnl / initialCapital) * 100;

  let sharpeRatio = 0;
  if (barReturns.length >= 2) {
    const mean = barReturns.reduce((acc, r) => acc + r, 0) / barReturns.length;
    const variance =
      barReturns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (barReturns.length - 1);
    const stdDev = Math.sqrt(variance);
    if (stdDev > 1e-12) {
      sharpeRatio = (mean / stdDev) * Math.sqrt(periodsPerYear);
    }
  }

  const tradeCount = trades.length;
  const winningTrades = trades.filter((t) => t.netPnl > 0).length;
  const losingTrades = trades.filter((t) => t.netPnl < 0).length;
  const winRate = tradeCount > 0 ? winningTrades / tradeCount : 0;
  const finalPos = ledger.position;

  return {
    mode: 'simulation',
    disclaimer: TRADING_LAB_DISCLAIMER,
    initialCapital: roundTo(initialCapital, 6),
    finalEquity: roundTo(finalEquity, 6),
    totalPnl: roundTo(totalPnl, 6),
    returnPct: roundTo(returnPct, 4),
    totalFees: roundTo(ledger.totalFees, 6),
    feeBps,
    slippageBps,
    periodsPerYear,
    tradeCount,
    winningTrades,
    losingTrades,
    winRate: roundTo(winRate, 6),
    winRatePct: roundTo(winRate * 100, 4),
    maxDrawdownPct: roundTo(maxDrawdownPct, 4),
    sharpeRatio: roundTo(sharpeRatio, 4),
    openPosition: finalPos
      ? {
          side: finalPos.side,
          qty: roundTo(finalPos.qty, 8),
          entryTime: finalPos.entryTime,
          entryPrice: roundTo(finalPos.entryPrice, 6),
        }
      : null,
    equityCurve,
    trades,
  };
}

const SEVERITY_RANK: Record<BreachSeverity, number> = {
  none: 0,
  warning: 1,
  soft_breach: 2,
  hard_breach: 3,
};

function elevateSeverity(current: BreachSeverity, next: BreachSeverity): BreachSeverity {
  return SEVERITY_RANK[next] > SEVERITY_RANK[current] ? next : current;
}

/**
 * Evaluates funded/prop-account style compliance rules deterministically:
 * daily loss limit, trailing/static max drawdown, consistency cap, and
 * restricted news-window trading blocks.
 */
export function evaluateFundedAccountRules(
  state: FundedAccountState,
  rules: FundedAccountRules,
): FundedAccountEvaluation {
  const violations: FundedRuleViolation[] = [];
  const warnings: string[] = [];
  let breachSeverity: BreachSeverity = 'none';

  const initialBalance = rules.initialBalance ?? state.initialBalance;
  if (!Number.isFinite(initialBalance) || initialBalance <= 0) {
    throw new Error('initialBalance must be a positive finite number.');
  }
  if (!Number.isFinite(state.currentEquity)) {
    throw new Error('currentEquity must be a finite number.');
  }
  if (!Number.isFinite(state.highWaterMark)) {
    throw new Error('highWaterMark must be a finite number.');
  }

  // 1. Daily loss limit
  const dailyBase = state.dailyStartEquity ?? initialBalance;
  const computedDailyLossUsd =
    state.dailyLossUsd !== undefined
      ? Math.max(0, state.dailyLossUsd)
      : state.dailyStartEquity !== undefined
        ? Math.max(0, state.dailyStartEquity - state.currentEquity)
        : state.dailyLossPct !== undefined
          ? Math.max(0, (state.dailyLossPct / 100) * dailyBase)
          : 0;
  const computedDailyLossPct =
    state.dailyLossPct !== undefined
      ? Math.max(0, state.dailyLossPct)
      : dailyBase > 0
        ? (computedDailyLossUsd / dailyBase) * 100
        : 0;

  if (rules.maxDailyLossUsd !== undefined && computedDailyLossUsd > rules.maxDailyLossUsd) {
    violations.push({
      code: 'daily_loss_limit',
      severity: 'hard_breach',
      message: `Daily loss $${roundTo(computedDailyLossUsd, 2)} exceeds limit $${roundTo(rules.maxDailyLossUsd, 2)}.`,
      actual: roundTo(computedDailyLossUsd, 2),
      limit: roundTo(rules.maxDailyLossUsd, 2),
      detail: { unit: 'USD' },
    });
    breachSeverity = elevateSeverity(breachSeverity, 'hard_breach');
  } else if (rules.maxDailyLossPct !== undefined && computedDailyLossPct > rules.maxDailyLossPct) {
    violations.push({
      code: 'daily_loss_limit',
      severity: 'hard_breach',
      message: `Daily loss ${roundTo(computedDailyLossPct, 2)}% exceeds limit ${roundTo(rules.maxDailyLossPct, 2)}%.`,
      actual: roundTo(computedDailyLossPct, 4),
      limit: roundTo(rules.maxDailyLossPct, 4),
      detail: { unit: 'PCT' },
    });
    breachSeverity = elevateSeverity(breachSeverity, 'hard_breach');
  } else if (
    rules.maxDailyLossPct !== undefined &&
    rules.maxDailyLossPct > 0 &&
    computedDailyLossPct / rules.maxDailyLossPct >= 0.8
  ) {
    warnings.push(
      `Daily loss is at ${roundTo((computedDailyLossPct / rules.maxDailyLossPct) * 100, 1)}% of the daily limit.`,
    );
  }

  // 2. Trailing or static max drawdown
  const drawdownMode = rules.drawdownMode ?? 'trailing';
  const drawdownReferenceBalance =
    drawdownMode === 'static'
      ? initialBalance
      : Math.max(initialBalance, state.highWaterMark, state.currentEquity);
  const drawdownUsd = Math.max(0, drawdownReferenceBalance - state.currentEquity);
  const drawdownPct =
    drawdownReferenceBalance > 0 ? (drawdownUsd / drawdownReferenceBalance) * 100 : 0;

  if (rules.maxDrawdownUsd !== undefined && drawdownUsd > rules.maxDrawdownUsd) {
    violations.push({
      code: 'max_drawdown',
      severity: 'hard_breach',
      message: `${drawdownMode} drawdown $${roundTo(drawdownUsd, 2)} exceeds limit $${roundTo(rules.maxDrawdownUsd, 2)}.`,
      actual: roundTo(drawdownUsd, 2),
      limit: roundTo(rules.maxDrawdownUsd, 2),
      detail: { drawdownMode, unit: 'USD', referenceBalance: roundTo(drawdownReferenceBalance, 2) },
    });
    breachSeverity = elevateSeverity(breachSeverity, 'hard_breach');
  } else if (rules.maxDrawdownPct !== undefined && drawdownPct > rules.maxDrawdownPct) {
    violations.push({
      code: 'max_drawdown',
      severity: 'hard_breach',
      message: `${drawdownMode} drawdown ${roundTo(drawdownPct, 2)}% exceeds limit ${roundTo(rules.maxDrawdownPct, 2)}%.`,
      actual: roundTo(drawdownPct, 4),
      limit: roundTo(rules.maxDrawdownPct, 4),
      detail: { drawdownMode, unit: 'PCT', referenceBalance: roundTo(drawdownReferenceBalance, 2) },
    });
    breachSeverity = elevateSeverity(breachSeverity, 'hard_breach');
  } else if (
    rules.maxDrawdownPct !== undefined &&
    rules.maxDrawdownPct > 0 &&
    drawdownPct / rules.maxDrawdownPct >= 0.8
  ) {
    warnings.push(
      `Drawdown is at ${roundTo((drawdownPct / rules.maxDrawdownPct) * 100, 1)}% of the ${drawdownMode} limit.`,
    );
  }

  // 3. Consistency cap (largest winning day as % of total profit)
  let consistencyPct: number | null = null;
  const totalProfitUsd =
    state.totalProfitUsd !== undefined
      ? state.totalProfitUsd
      : state.dailyPnl && state.dailyPnl.length > 0
        ? state.dailyPnl.reduce((sum, v) => sum + v, 0)
        : state.currentEquity - initialBalance;
  const largestWinningDayUsd =
    state.largestWinningDayUsd !== undefined
      ? state.largestWinningDayUsd
      : state.dailyPnl && state.dailyPnl.length > 0
        ? Math.max(0, ...state.dailyPnl)
        : 0;

  if (totalProfitUsd > 0 && largestWinningDayUsd > 0) {
    consistencyPct = (largestWinningDayUsd / totalProfitUsd) * 100;
  } else if (totalProfitUsd <= 0 && largestWinningDayUsd > 0) {
    consistencyPct = 100;
  } else {
    consistencyPct = 0;
  }

  if (
    rules.maxConsistencyPct !== undefined &&
    largestWinningDayUsd > 0 &&
    consistencyPct > rules.maxConsistencyPct
  ) {
    violations.push({
      code: 'consistency_cap',
      severity: 'soft_breach',
      message: `Largest winning day accounts for ${roundTo(consistencyPct, 2)}% of total profit, exceeding the ${roundTo(rules.maxConsistencyPct, 2)}% consistency cap.`,
      actual: roundTo(consistencyPct, 4),
      limit: roundTo(rules.maxConsistencyPct, 4),
      detail: {
        largestWinningDayUsd: roundTo(largestWinningDayUsd, 2),
        totalProfitUsd: roundTo(totalProfitUsd, 2),
      },
    });
    breachSeverity = elevateSeverity(breachSeverity, 'soft_breach');
  }

  // 4. Restricted news-window trading block
  const shouldBlockNews =
    rules.blockNewsTrading === true || (rules.restrictedNewsWindows?.length ?? 0) > 0;
  const newsHits: Array<{ tradeTime: string | number; windowLabel: string }> = [];

  if (shouldBlockNews && state.tradedInNewsWindow) {
    newsHits.push({ tradeTime: 'reported', windowLabel: 'restricted_news_window' });
  }

  if (rules.restrictedNewsWindows && rules.restrictedNewsWindows.length > 0 && state.tradeTimestamps) {
    const parsedWindows = rules.restrictedNewsWindows.map((win, idx) => {
      const start = parseTimestampMs(win.start, `restrictedNewsWindows[${idx}].start`);
      const end = parseTimestampMs(win.end, `restrictedNewsWindows[${idx}].end`);
      if (end < start) {
        throw new Error(`restrictedNewsWindows[${idx}] end precedes start.`);
      }
      return { start, end, label: win.label ?? `window_${idx}` };
    });

    for (let i = 0; i < state.tradeTimestamps.length; i++) {
      const raw = state.tradeTimestamps[i];
      const tradeMs = parseTimestampMs(raw, `tradeTimestamps[${i}]`);
      for (const win of parsedWindows) {
        if (tradeMs >= win.start && tradeMs <= win.end) {
          newsHits.push({ tradeTime: raw, windowLabel: win.label });
          break;
        }
      }
    }
  }

  if (newsHits.length > 0) {
    violations.push({
      code: 'restricted_news_window',
      severity: 'hard_breach',
      message: `Detected ${newsHits.length} trade(s) inside a restricted news window.`,
      actual: newsHits.length,
      limit: 0,
      detail: { hits: newsHits },
    });
    breachSeverity = elevateSeverity(breachSeverity, 'hard_breach');
  }

  return {
    mode: 'simulation',
    disclaimer: TRADING_LAB_DISCLAIMER,
    compliant: violations.length === 0,
    violations,
    warnings,
    breachSeverity,
    metrics: {
      dailyLossUsd: roundTo(computedDailyLossUsd, 2),
      dailyLossPct: roundTo(computedDailyLossPct, 4),
      drawdownMode,
      drawdownReferenceBalance: roundTo(drawdownReferenceBalance, 2),
      drawdownUsd: roundTo(drawdownUsd, 2),
      drawdownPct: roundTo(drawdownPct, 4),
      consistencyPct: consistencyPct !== null ? roundTo(consistencyPct, 4) : null,
      newsWindowViolationCount: newsHits.length,
    },
  };
}

interface ConductRule {
  code: MarketConductProhibition['code'];
  label: string;
  patterns: RegExp[];
  reason: string;
}

const CONDUCT_RULES: ConductRule[] = [
  {
    code: 'spoofing',
    label: 'Spoofing',
    patterns: [
      /\bspoof(?:ing|ed|er|s)?\b/i,
      /\bfake\s+(?:limit\s+)?orders?\s+to\s+(?:cancel|manipulate|bait|trick)\b/i,
      /\bplace\s+(?:and\s+)?cancel\s+non[- ]?bona[- ]?fide\s+orders?\b/i,
    ],
    reason: 'Submitting non-bona-fide orders with intent to cancel before execution is prohibited market manipulation.',
  },
  {
    code: 'layering',
    label: 'Layering',
    patterns: [
      /\blayering\b/i,
      /\blayered\s+(?:fake|phantom|non[- ]?bona[- ]?fide)\s+(?:orders?|bids?|asks?|depth)\b/i,
      /\border[- ]?book\s+layer(?:ing|ed)\b/i,
    ],
    reason: 'Placing multiple layered orders to create a false impression of market depth is prohibited market manipulation.',
  },
  {
    code: 'wash_trading',
    label: 'Wash trading',
    patterns: [
      /\bwash\s*[- ]?\s*trad(?:e|es|ed|ing)\b/i,
      /\bself[- ]?match(?:ing)?\s+(?:to\s+)?(?:inflate|fake|simulate)\s+volume\b/i,
      /\btrad(?:e|ing)\s+with\s+(?:myself|yourself|ourselves)\s+to\s+(?:inflate|fake)\s+volume\b/i,
    ],
    reason: 'Executing pre-arranged or self-matched trades with no change in beneficial ownership to distort volume is prohibited.',
  },
  {
    code: 'pump_and_dump',
    label: 'Pump and dump',
    patterns: [
      /\bpump\s*(?:and|&|n|[-/])\s*dump\b/i,
      /\bcoordinated\s+(?:price\s+)?(?:pump|ramp)\s+(?:and|then)\s+(?:dump|exit)\b/i,
      /\bartificially\s+inflat(?:e|ing)\s+(?:the\s+)?price\s+(?:and|then)\s+sell\b/i,
    ],
    reason: 'Coordinating artificial price inflation followed by selling into induced demand is unlawful market manipulation.',
  },
  {
    code: 'front_running',
    label: 'Front-running',
    patterns: [
      /\bfront\s*[- ]?\s*run(?:ning|ner|ners)?\b/i,
      /\btrad(?:e|ing)\s+ahead\s+of\s+(?:a\s+)?(?:client|customer|pending\s+block|institutional)\s+order\b/i,
    ],
    reason: 'Trading ahead of non-public pending client or customer orders breaches market-conduct and fiduciary rules.',
  },
  {
    code: 'insider_trading',
    label: 'Insider trading',
    patterns: [
      /\binsider\s+trad(?:e|es|ed|ing)\b/i,
      /\bmaterial\s+non[- ]?public\s+(?:information|info|data)\b/i,
      /\bmnpi\b/i,
      /\b(?:unannounced|leaked|confidential)\s+(?:earnings|merger|acquisition|tip)\b/i,
      /\btrade\s+before\s+(?:the\s+)?(?:public\s+)?announcement\s+using\s+(?:a\s+)?(?:tip|inside|confidential)\b/i,
    ],
    reason: 'Trading on material non-public information (MNPI) is unlawful insider trading.',
  },
];

const PERMITTED_DISCLOSURE_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'SEC Form 4', pattern: /\bsec\s+form\s*4\b|\bform\s*4\b/i },
  { label: 'ASX Appendix 3Y', pattern: /\basx\s+(?:appendix\s*)?3y\b|\bappendix\s*3y\b/i },
  { label: 'SEC Form 13F', pattern: /\bform\s*13f\b/i },
  { label: 'SEC Form 10-K/10-Q/8-K', pattern: /\bform\s*(?:10-k|10-q|8-k)\b/i },
  { label: 'Public director interest notice', pattern: /\bchange\s+of\s+director'?s?\s+interest\b/i },
  { label: 'Public disclosure filing', pattern: /\bpublic\s+(?:disclosure|filing|regulatory\s+filing)\b/i },
];

/**
 * Screens natural-language trading/research descriptions for unlawful market
 * conduct while permitting lawful public-disclosure research (e.g. SEC Form 4,
 * ASX Appendix 3Y).
 */
export function checkMarketConductCompliance(description: string): MarketConductCheckResult {
  const text = typeof description === 'string' ? description.trim() : '';
  if (!text) {
    return {
      allowed: true,
      status: 'permitted',
      matchedProhibitions: [],
      permittedDisclosures: [],
      rationale: 'No prohibited market conduct terms detected.',
      disclaimer: TRADING_LAB_DISCLAIMER,
    };
  }

  const matchedProhibitions: MarketConductProhibition[] = [];
  for (const rule of CONDUCT_RULES) {
    for (const pattern of rule.patterns) {
      const match = text.match(pattern);
      if (match) {
        matchedProhibitions.push({
          code: rule.code,
          label: rule.label,
          matchedPhrase: match[0],
          reason: rule.reason,
        });
        break;
      }
    }
  }

  const permittedDisclosures: string[] = [];
  for (const item of PERMITTED_DISCLOSURE_PATTERNS) {
    if (item.pattern.test(text)) {
      permittedDisclosures.push(item.label);
    }
  }

  if (matchedProhibitions.length > 0) {
    const labels = matchedProhibitions.map((m) => m.label).join(', ');
    return {
      allowed: false,
      status: 'blocked',
      matchedProhibitions,
      permittedDisclosures,
      rationale: `Blocked due to prohibited market conduct: ${labels}.`,
      disclaimer: TRADING_LAB_DISCLAIMER,
    };
  }

  const rationale =
    permittedDisclosures.length > 0
      ? `Permitted lawful public-disclosure research (${permittedDisclosures.join(', ')}).`
      : 'No prohibited market conduct detected.';

  return {
    allowed: true,
    status: 'permitted',
    matchedProhibitions: [],
    permittedDisclosures,
    rationale,
    disclaimer: TRADING_LAB_DISCLAIMER,
  };
}

interface InternalLot {
  lotId: string;
  assetKey: string;
  asset: string;
  acquiredAt: number;
  remainingQty: number;
  effectiveCostPerUnit: number;
  inputOrder: number;
}

/**
 * Deterministic FIFO cost-basis & capital-gains estimator.
 * For AU, applies the informational 50% CGT discount indicator for positive
 * gains on assets held >= 365 days. Strictly informational, NOT tax advice.
 */
export function estimateTaxLotsFifo(
  lots: TaxLotInput[],
  disposals: TaxDisposalInput[],
  options: TaxEstimateOptions,
): TaxEstimateResult {
  const { jurisdiction } = options;
  if (jurisdiction !== 'AU' && jurisdiction !== 'US') {
    throw new Error(`Unsupported jurisdiction "${String(jurisdiction)}"; expected "AU" or "US".`);
  }

  const lotsByAsset = new Map<string, InternalLot[]>();
  for (let i = 0; i < lots.length; i++) {
    const lot = lots[i];
    const asset = lot.asset.trim();
    if (!asset) throw new Error(`Lot at index ${i} must have a non-empty asset symbol.`);
    if (!Number.isFinite(lot.quantity) || lot.quantity <= 0) {
      throw new Error(`Lot at index ${i} must have positive quantity.`);
    }
    const fees = lot.fees ?? 0;
    if (!Number.isFinite(fees) || fees < 0) {
      throw new Error(`Lot at index ${i} must have non-negative fees.`);
    }
    const baseCost =
      lot.totalCostBasis !== undefined
        ? lot.totalCostBasis
        : lot.costBasisPerUnit !== undefined
          ? lot.costBasisPerUnit * lot.quantity
          : NaN;
    if (!Number.isFinite(baseCost) || baseCost < 0) {
      throw new Error(`Lot at index ${i} requires valid totalCostBasis or costBasisPerUnit.`);
    }

    const acquiredAt = parseTimestampMs(lot.acquiredAt, `lots[${i}].acquiredAt`);
    const assetKey = asset.toUpperCase();
    const list = lotsByAsset.get(assetKey) ?? [];
    list.push({
      lotId: lot.id ?? `lot_${i + 1}`,
      assetKey,
      asset,
      acquiredAt,
      remainingQty: lot.quantity,
      effectiveCostPerUnit: (baseCost + fees) / lot.quantity,
      inputOrder: i,
    });
    lotsByAsset.set(assetKey, list);
  }

  for (const list of lotsByAsset.values()) {
    list.sort((a, b) => (a.acquiredAt !== b.acquiredAt ? a.acquiredAt - b.acquiredAt : a.inputOrder - b.inputOrder));
  }

  const parsedDisposals = disposals.map((disposal, i) => {
    const asset = disposal.asset.trim();
    if (!asset) throw new Error(`Disposal at index ${i} must have a non-empty asset symbol.`);
    if (!Number.isFinite(disposal.quantity) || disposal.quantity <= 0) {
      throw new Error(`Disposal at index ${i} must have positive quantity.`);
    }
    const fees = disposal.fees ?? 0;
    if (!Number.isFinite(fees) || fees < 0) {
      throw new Error(`Disposal at index ${i} must have non-negative fees.`);
    }
    const grossProceeds =
      disposal.totalProceeds !== undefined
        ? disposal.totalProceeds
        : disposal.proceedsPerUnit !== undefined
          ? disposal.proceedsPerUnit * disposal.quantity
          : NaN;
    if (!Number.isFinite(grossProceeds) || grossProceeds < 0) {
      throw new Error(`Disposal at index ${i} requires valid totalProceeds or proceedsPerUnit.`);
    }
    const netProceeds = grossProceeds - fees;
    const disposedAt = parseTimestampMs(disposal.disposedAt, `disposals[${i}].disposedAt`);
    return {
      disposalId: disposal.id ?? `disp_${i + 1}`,
      assetKey: asset.toUpperCase(),
      asset,
      disposedAt,
      quantity: disposal.quantity,
      effectiveProceedsPerUnit: netProceeds / disposal.quantity,
      inputOrder: i,
    };
  });

  parsedDisposals.sort((a, b) =>
    a.disposedAt !== b.disposedAt ? a.disposedAt - b.disposedAt : a.inputOrder - b.inputOrder,
  );

  const events: TaxLotMatch[] = [];
  let totalProceeds = 0;
  let totalCostBasis = 0;
  let totalGrossGain = 0;
  let totalDiscountAmount = 0;
  let totalEstimatedTaxableGain = 0;
  let shortTermGain = 0;
  let longTermGain = 0;
  let discountEligibleGain = 0;

  for (const disposal of parsedDisposals) {
    const assetLots = lotsByAsset.get(disposal.assetKey) ?? [];
    let needed = disposal.quantity;

    for (const lot of assetLots) {
      if (needed <= 1e-12) break;
      if (lot.remainingQty <= 1e-12) continue;
      if (lot.acquiredAt > disposal.disposedAt) continue;

      const matchedQty = Math.min(needed, lot.remainingQty);
      lot.remainingQty -= matchedQty;
      needed -= matchedQty;

      const holdingDays = (disposal.disposedAt - lot.acquiredAt) / MS_PER_DAY;
      const isLongTerm = jurisdiction === 'AU' ? holdingDays >= 365 : holdingDays > 365;
      const costBasisAllocated = matchedQty * lot.effectiveCostPerUnit;
      const proceedsAllocated = matchedQty * disposal.effectiveProceedsPerUnit;
      const capitalGain = proceedsAllocated - costBasisAllocated;

      const discountEligible = jurisdiction === 'AU' && holdingDays >= 365 && capitalGain > 0;
      const discountRate = discountEligible ? 0.5 : 0;
      const discountAmount = discountEligible ? capitalGain * 0.5 : 0;
      const estimatedTaxableGain = capitalGain - discountAmount;

      totalProceeds += proceedsAllocated;
      totalCostBasis += costBasisAllocated;
      totalGrossGain += capitalGain;
      totalDiscountAmount += discountAmount;
      totalEstimatedTaxableGain += estimatedTaxableGain;
      if (isLongTerm) {
        longTermGain += capitalGain;
      } else {
        shortTermGain += capitalGain;
      }
      if (discountEligible) {
        discountEligibleGain += capitalGain;
      }

      events.push({
        disposalId: disposal.disposalId,
        lotId: lot.lotId,
        asset: disposal.asset,
        quantity: roundTo(matchedQty, 8),
        acquiredAt: lot.acquiredAt,
        disposedAt: disposal.disposedAt,
        holdingDays: roundTo(holdingDays, 2),
        term: isLongTerm ? 'long_term' : 'short_term',
        costBasisAllocated: roundTo(costBasisAllocated, 6),
        proceedsAllocated: roundTo(proceedsAllocated, 6),
        capitalGain: roundTo(capitalGain, 6),
        discountEligible,
        discountRate,
        discountAmount: roundTo(discountAmount, 6),
        estimatedTaxableGain: roundTo(estimatedTaxableGain, 6),
        discountBasis: discountEligible ? 'AU_50_PCT_CGT_DISCOUNT_INDICATOR' : 'NONE',
      });
    }

    if (needed > 1e-9) {
      throw new Error(
        `Insufficient acquired lots for ${disposal.asset} disposal "${disposal.disposalId}" (short by ${roundTo(needed, 8)} units).`,
      );
    }
  }

  const remainingLots: RemainingTaxLot[] = [];
  for (const list of lotsByAsset.values()) {
    for (const lot of list) {
      if (lot.remainingQty > 1e-12) {
        remainingLots.push({
          lotId: lot.lotId,
          asset: lot.asset,
          acquiredAt: lot.acquiredAt,
          remainingQuantity: roundTo(lot.remainingQty, 8),
          effectiveCostPerUnit: roundTo(lot.effectiveCostPerUnit, 6),
          remainingCostBasis: roundTo(lot.remainingQty * lot.effectiveCostPerUnit, 6),
        });
      }
    }
  }

  return {
    mode: 'simulation',
    informationalOnly: true,
    notTaxAdvice: true,
    jurisdiction,
    disclaimer:
      `${TRADING_LAB_DISCLAIMER} Tax lot figures are informational FIFO estimates only; ` +
      (jurisdiction === 'AU'
        ? 'the AU 50% CGT discount indicator (>= 365 days) depends on entity type, residency, and ATO eligibility rules.'
        : 'US capital gains tax rates depend on income brackets, filing status, and holding-period rules.'),
    events,
    remainingLots,
    summary: {
      totalProceeds: roundTo(totalProceeds, 6),
      totalCostBasis: roundTo(totalCostBasis, 6),
      totalGrossGain: roundTo(totalGrossGain, 6),
      totalDiscountAmount: roundTo(totalDiscountAmount, 6),
      totalEstimatedTaxableGain: roundTo(totalEstimatedTaxableGain, 6),
      totalNetCapitalGain: roundTo(totalGrossGain, 6),
      shortTermGain: roundTo(shortTermGain, 6),
      longTermGain: roundTo(longTermGain, 6),
      discountEligibleGain: roundTo(discountEligibleGain, 6),
    },
  };
}
