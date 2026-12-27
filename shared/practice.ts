/** Practice trading: pretend money, real past prices. Nothing in here can place a real order. */
export interface Bar {
  /** The day, as 2026-12-22 */
  day: string;
  open: number;
  close: number;
}
export type Rule = 'average' | 'dip';
export interface Outcome {
  /** What 1 became */
  result: number;
  /** The deepest fall from a high point, from 0 to 1 */
  worstFall: number;
  trades: number;
}
export interface Backtest {
  from: string;
  to: string;
  rule: Outcome;
  hold: Outcome;
  /** The last third, which the settings should not have been chosen on */
  later: { from: string; rule: Outcome; hold: Outcome };
}
export interface PracticeOrder {
  at: number;
  symbol: string;
  side: 'buy' | 'sell';
  units: number;
  price: number;
  fee: number;
}
export interface PracticeState {
  cash: number;
  startedWith: number;
  value: number;
  /** What the account was worth when today began */
  dayStart: number;
  positions: Array<{ symbol: string; units: number; paid: number; price?: number; asOf?: string }>;
  orders: PracticeOrder[];
  watch: string[];
  limits: { share: number; dayLoss: number };
}

/** Fee and spread together, for each order. Rough, and a little high, so that results don't flatter. */
export const COST = 0.006;

/** Whether to own it on the next day, decided only from the days before. */
function wants(rule: Rule, closes: number[], end: number, owned: boolean, days: number): boolean {
  const past = closes.slice(Math.max(0, end - days + 1), end + 1);
  if (past.length < days) return false;
  const average = past.reduce((sum, close) => sum + close, 0) / past.length;
  if (rule === 'average') return closes[end] > average;
  // Buys after a fall of 10% below the average, and sells when the price is back at it.
  return owned ? closes[end] < average : closes[end] < average * 0.9;
}

function run(bars: Bar[], own: (index: number, owned: boolean) => boolean): Outcome {
  let cash = 1;
  let units = 0;
  let trades = 0;
  let high = 1;
  let worstFall = 0;
  for (let i = 0; i < bars.length; i += 1) {
    const target = own(i, units > 0);
    // Orders fill at the next opening price, never at a price that was already known.
    if (target && !units) {
      units = (cash * (1 - COST)) / bars[i].open;
      cash = 0;
      trades += 1;
    } else if (!target && units) {
      cash = units * bars[i].open * (1 - COST);
      units = 0;
      trades += 1;
    }
    const value = cash + units * bars[i].close;
    high = Math.max(high, value);
    worstFall = Math.max(worstFall, 1 - value / high);
  }
  return { result: cash + units * (bars.at(-1)?.close ?? 0), worstFall, trades };
}

/** Tries a simple rule on past prices, beside buying once and keeping it. */
export function backtest(bars: Bar[], rule: Rule, days: number): Backtest {
  if (bars.length < days + 30) throw new Error(`This needs at least ${days + 30} days of prices, and there are ${bars.length}.`);
  const closes = bars.map((bar) => bar.close);
  const test = (start: number) => {
    const part = bars.slice(start);
    return {
      rule: run(part, (index, owned) => wants(rule, closes, start + index - 1, owned, days)),
      hold: run(part, () => true),
    };
  };
  const later = Math.max(days, Math.floor(bars.length * 0.67));
  return { from: bars[days].day, to: bars.at(-1)!.day, ...test(days), later: { from: bars[later].day, ...test(later) } };
}

/** Reads a file of daily prices, as most brokers and price sites export them. */
export function readPrices(text: string): Bar[] {
  const lines = text.trim().split(/\r?\n/);
  const split = (line: string) => (line.match(/("([^"]*)"|[^,;\t]*)([,;\t]|$)/g) ?? []).map((cell) => cell.replace(/[,;\t]$/, '').replace(/^"|"$/g, '').trim());
  const head = split(lines[0] ?? '').map((cell) => cell.toLowerCase());
  const column = (...names: string[]) => head.findIndex((cell) => names.some((name) => cell === name || cell.startsWith(`${name}/`) || cell.startsWith(`${name} `)));
  const [date, open, close] = [column('date', 'day', 'time'), column('open'), column('close', 'price', 'last')];
  if (date < 0 || close < 0) throw new Error('The first line needs the columns Date and Close.');
  const number = (cell = '') => Number(cell.replace(/[^\d.-]/g, ''));
  const bars = lines.slice(1).flatMap((line): Bar[] => {
    const cells = split(line);
    const value = number(cells[close]);
    // 2026-12-22 is clear. 12/22/2026 and 22/12/2026 can't always be told apart, so only the clear form counts.
    const day = cells[date]?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    return day && value > 0 ? [{ day, open: open >= 0 && number(cells[open]) > 0 ? number(cells[open]) : value, close: value }] : [];
  });
  if (bars.length < 2) throw new Error('No prices were found. Dates must look like 2026-12-22.');
  return [...new Map(bars.map((bar) => [bar.day, bar])).values()].sort((a, b) => a.day.localeCompare(b.day));
}
