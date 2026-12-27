import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { backtest, COST, readPrices, type Bar, type PracticeState } from '../shared/practice.js';
import { writePrivate } from './secrets.js';
import { DATA_DIR } from './store.js';

const FILE = path.join(DATA_DIR, 'practice.json');
interface Saved extends Omit<PracticeState, 'value' | 'positions' | 'dayStart'> {
  positions: Record<string, { units: number; paid: number }>;
  today?: { day: string; value: number };
  /** Prices from the person's own files */
  files: Record<string, Bar[]>;
}
const START = 10_000;
const fresh = (): Saved => ({ cash: START, startedWith: START, positions: {}, orders: [], watch: ['BTC-USD', 'ETH-USD'], limits: { share: 0.25, dayLoss: 0.05 }, files: {} });

let saved: Saved | undefined;
function account(): Saved {
  if (!saved) {
    try {
      saved = { ...fresh(), ...(JSON.parse(fs.readFileSync(FILE, 'utf8')) as Saved) };
    } catch {
      saved = fresh();
    }
  }
  return saved;
}
const save = () => writePrivate(FILE, JSON.stringify(account()));

const known = new Map<string, { at: number; bars: Bar[] }>();
/** Daily prices of a coin, from the public part of the Coinbase exchange. It needs no account. */
async function coin(symbol: string): Promise<Bar[]> {
  const old = known.get(symbol);
  if (old && Date.now() - old.at < 60_000) return old.bars;
  const bars = new Map<string, Bar>();
  // 300 days fit in one answer.
  for (let page = 0; page < 4; page += 1) {
    const end = Date.now() - page * 300 * 86_400_000;
    const query = new URLSearchParams({ granularity: '86400', start: new Date(end - 299 * 86_400_000).toISOString(), end: new Date(end).toISOString() });
    const response = await fetch(`https://api.exchange.coinbase.com/products/${symbol}/candles?${query}`, { headers: { 'User-Agent': 'U1-AI' }, signal: AbortSignal.timeout(10_000) });
    if (response.status === 404) throw new Error(`Coinbase has no prices for ${symbol}. Use a name such as BTC-USD, or add a file with prices.`);
    if (!response.ok) throw new Error(`Coinbase answered with an error (${response.status}). Try again in a minute.`);
    const rows = (await response.json()) as number[][];
    if (!Array.isArray(rows) || !rows.length) break;
    for (const [time, , , open, close] of rows) if (open > 0 && close > 0) bars.set(new Date(time * 1000).toISOString().slice(0, 10), { day: new Date(time * 1000).toISOString().slice(0, 10), open, close });
  }
  const list = [...bars.values()].sort((a, b) => a.day.localeCompare(b.day));
  if (!list.length) throw new Error(`There are no prices for ${symbol}.`);
  known.set(symbol, { at: Date.now(), bars: list });
  return list;
}
export const pricesOf = async (symbol: string): Promise<Bar[]> => account().files[symbol] ?? coin(symbol);

async function state(): Promise<PracticeState> {
  const own = account();
  const positions = await Promise.all(
    Object.entries(own.positions).map(async ([symbol, position]) => {
      const last = (await pricesOf(symbol).catch(() => [])).at(-1);
      return { symbol, ...position, price: last?.close, asOf: last?.day };
    }),
  );
  const value = own.cash + positions.reduce((sum, item) => sum + item.units * (item.price ?? item.paid / item.units), 0);
  const day = new Date().toDateString();
  if (own.today?.day !== day) {
    own.today = { day, value };
    save();
  }
  const { cash, startedWith, orders, watch, limits } = own;
  return { cash, startedWith, orders: orders.slice(0, 50), watch, limits, positions, value, dayStart: own.today.value };
}

/** Buys or sells with pretend money. The limits are kept here, so no model and no prompt can talk U1 out of them. */
export async function practiceOrder(symbol: string, side: 'buy' | 'sell', dollars: number): Promise<void> {
  const price = (await pricesOf(symbol)).at(-1)!.close;
  const now = await state();
  const own = account();
  const position = own.positions[symbol];
  if (side === 'buy') {
    if (dollars * (1 + COST) > own.cash) throw new Error(`There is only $${own.cash.toFixed(2)} of practice money left.`);
    if (now.value < now.dayStart * (1 - own.limits.dayLoss)) throw new Error(`The account is down more than ${own.limits.dayLoss * 100}% today, so buying is closed until tomorrow.`);
    const after = (position?.units ?? 0) * price + dollars;
    if (after > now.value * own.limits.share) throw new Error(`That would put more than ${own.limits.share * 100}% of the account in ${symbol}. The most you can hold now is $${(now.value * own.limits.share).toFixed(2)}.`);
    const units = dollars / price;
    own.cash -= dollars * (1 + COST);
    own.positions[symbol] = { units: (position?.units ?? 0) + units, paid: (position?.paid ?? 0) + dollars };
    own.orders.unshift({ at: Date.now(), symbol, side, units, price, fee: dollars * COST });
  } else {
    const units = Math.min(position?.units ?? 0, dollars / price);
    if (!position || units <= 0) throw new Error(`There is no ${symbol} to sell.`);
    // What is left over from rounding goes too.
    const all = position.units - units < 1e-9 || (position.units - units) * price < 0.01;
    const sold = all ? position.units : units;
    own.cash += sold * price * (1 - COST);
    if (all) delete own.positions[symbol];
    else own.positions[symbol] = { units: position.units - sold, paid: position.paid * (1 - sold / position.units) };
    own.orders.unshift({ at: Date.now(), symbol, side, units: sold, price, fee: sold * price * COST });
  }
  own.orders = own.orders.slice(0, 1000);
  save();
}

const SYMBOL = z.string().trim().toUpperCase().regex(/^[A-Z0-9.-]{1,20}$/, 'Use letters, numbers, dots and dashes, such as BTC-USD.');

export function practiceRoutes(): Router {
  const router = Router();
  const answer = (work: (body: Record<string, unknown>) => Promise<unknown>) => (req: import('express').Request, res: import('express').Response) =>
    void work({ ...(req.query as Record<string, unknown>), ...((req.body as Record<string, unknown>) ?? {}) }).then(
      (value) => res.json(value),
      (error: unknown) => res.status(400).json({ error: error instanceof z.ZodError ? error.issues[0].message : error instanceof Error ? error.message : String(error) }),
    );
  router.get('/', answer(state));
  router.get('/prices', answer(async (body) => ({ bars: await pricesOf(SYMBOL.parse(body.symbol)) })));
  router.post('/order', answer(async (body) => {
    const { symbol, side, dollars } = z.object({ symbol: SYMBOL, side: z.enum(['buy', 'sell']), dollars: z.number().positive('Enter an amount above 0.').max(1e9) }).parse(body);
    await practiceOrder(symbol, side, dollars);
    return state();
  }));
  router.post('/test', answer(async (body) => {
    const { symbol, rule, days } = z.object({ symbol: SYMBOL, rule: z.enum(['average', 'dip']), days: z.number().int().min(5).max(200) }).parse(body);
    return backtest(await pricesOf(symbol), rule, days);
  }));
  router.post('/watch', answer(async (body) => {
    const symbol = SYMBOL.parse(body.symbol);
    const own = account();
    if (body.on === false) own.watch = own.watch.filter((item) => item !== symbol);
    else {
      await pricesOf(symbol);
      own.watch = [...new Set([...own.watch, symbol])].slice(0, 40);
    }
    save();
    return state();
  }));
  router.post('/file', answer(async (body) => {
    const { symbol, text } = z.object({ symbol: SYMBOL, text: z.string().max(8_000_000) }).parse(body);
    const own = account();
    own.files[symbol] = readPrices(text);
    own.watch = [...new Set([...own.watch, symbol])];
    save();
    return state();
  }));
  router.post('/limits', answer(async (body) => {
    account().limits = z.object({ share: z.number().min(0.01).max(1), dayLoss: z.number().min(0.01).max(1) }).parse(body);
    save();
    return state();
  }));
  router.post('/restart', answer(async (body) => {
    const cash = z.number().min(100).max(10_000_000).parse(body.cash);
    const { watch, limits, files } = account();
    saved = { ...fresh(), watch, limits, files, cash, startedWith: cash };
    save();
    return state();
  }));
  return router;
}
