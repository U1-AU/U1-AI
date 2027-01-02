import assert from 'node:assert/strict';
import { OWN_PACKS } from '../src/lib/packs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readCards, review, type Card } from '../shared/cards.js';
import { backtest, readPrices, type Bar } from '../shared/practice.js';

process.env.AETHER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-packs-'));

const bars = (prices: number[]): Bar[] => prices.map((price, index) => ({ day: new Date(Date.UTC(2025, 0, 1 + index)).toISOString().slice(0, 10), open: price, close: price }));

test('a rule never sees the price it trades at', () => {
  // One jump that nobody could have known: a rule that looks ahead would catch all of it.
  const jump = bars([...Array(60).fill(100), ...Array(60).fill(200)]);
  const { rule, hold } = backtest(jump, 'average', 10);
  assert.ok(rule.result < 1.01, `made ${rule.result}`);
  assert.ok(hold.result > 1.9);
  // Going nowhere costs fees, so trading back and forth loses.
  const flat = backtest(bars(Array.from({ length: 200 }, (_, i) => 100 + (i % 4 < 2 ? 1 : -1))), 'average', 5);
  assert.ok(flat.rule.trades > 20 && flat.rule.result < 0.95);
  assert.throws(() => backtest(jump.slice(0, 20), 'average', 10), /at least 40 days/);
});

test('price files from different places are read, and unclear dates are refused', () => {
  assert.deepEqual(readPrices('Date,Open,High,Low,Close\n2026-01-02,10,12,9,11\n2026-01-01,9,10,8,10\n'), [{ day: '2026-01-01', open: 9, close: 10 }, { day: '2026-01-02', open: 10, close: 11 }]);
  assert.equal(readPrices('"Date","Close/Last"\n"2026-01-01","$1,234.50"\n"2026-01-02","$1,240.00"')[0].close, 1234.5);
  assert.throws(() => readPrices('Date,Close\n01/02/2026,5\n02/02/2026,6'), /2026-12-22/);
});

test('practice money keeps to its limits', async (t) => {
  // Hold the fixture within one local trading day, independent of CI wall clock.
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2027,0,2,12).getTime() });
  const { practiceOrder, pricesOf } = await import('../server/practice.js');
  const real = globalThis.fetch;
  let price = 100;
  t.after(() => (globalThis.fetch = real));
  globalThis.fetch = (async (url: string) => {
    assert.match(url, /^https:\/\/api\.exchange\.coinbase\.com\/products\/BTC-USD\/candles/);
    return Response.json([[Math.floor(Date.now() / 1000), 1, 1, price, price]]);
  }) as typeof fetch;
  await assert.rejects(practiceOrder('BTC-USD', 'buy', 5000), /more than 25%/);
  await assert.rejects(practiceOrder('BTC-USD', 'buy', 50_000), /practice money left/);
  await practiceOrder('BTC-USD', 'buy', 2000);
  await assert.rejects(practiceOrder('ETH', 'sell', 10));
  // The price falls so far that buying closes for the day. Selling stays open.
  t.mock.timers.setTime(Date.now() + 61_000);
  price = 50;
  assert.equal((await pricesOf('BTC-USD')).at(-1)!.close, 50);
  await assert.rejects(practiceOrder('BTC-USD', 'buy', 10), /closed until tomorrow/);
  await practiceOrder('BTC-USD', 'sell', 1e6);
  const file = JSON.parse(fs.readFileSync(path.join(process.env.AETHER_DATA_DIR!, 'practice.json'), 'utf8'));
  assert.deepEqual(file.positions, {});
  assert.ok(Math.abs(file.cash - (10_000 - 2012 + 1000 * 0.994)) < 0.01);
});

test('cards come back later when they are known, and soon when they are not', () => {
  const card: Card = { id: 'a', deck: 'd', front: 'q', back: 'a', due: 0, days: 0, ease: 2.5, seen: 0 };
  const days: number[] = [];
  let now = card;
  for (let i = 0; i < 5; i += 1) days.push((now = review(now, 'good', 0)).days);
  assert.deepEqual(days, [1, 3, 8, 20, 50]);
  const forgot = review(now, 'again', 0);
  assert.equal(forgot.due, 600_000);
  assert.equal(review(forgot, 'good', 0).days, 1);
  assert.deepEqual(readCards('Here you go\n\n**Q:** What is 2+2?\n**A:** 4\n\nQ: Capital of France?\nA: Paris\nthe city'), [{ front: 'What is 2+2?', back: '4' }, { front: 'Capital of France?', back: 'Paris\nthe city' }]);
});

test('every built-in pack has all its parts, and they are short enough to save', () => {
  for (const pack of OWN_PACKS) {
    const parts = [...pack.bots, ...pack.skills];
    assert.ok(pack.bots.length && pack.skills.length, pack.name);
    assert.equal(new Set(parts.map((part) => part.name)).size, parts.length);
    for (const part of parts) assert.ok(part.name.length <= 60 && part.description.length <= 200 && part.instructions.length <= 12_000, part.name);
  }
  // A starter bot that was renamed would drop out of its pack without a sound.
  assert.deepEqual(OWN_PACKS.map((pack) => pack.bots.length), [3, 3, 3, 1]);
});
