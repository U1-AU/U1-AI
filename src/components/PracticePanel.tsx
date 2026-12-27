import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { Plus, X } from 'lucide-react';
import type { Backtest, Bar, PracticeState, Rule } from '../../shared/practice';
import { request } from '../lib/local';
import { sure } from './Sure';

const dollars = (value: number) => value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: Math.abs(value) < 10 ? 4 : 2 });
const percent = (value: number) => `${value > 0 ? '+' : ''}${(value * 100).toFixed(1)}%`;
const day = (text: string) => new Date(`${text}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const call = <T,>(path: string, method = 'GET', body?: object) => request<T>(`/api/practice${path}`, method, body);

/** One line of prices. Pointing at it, or the arrow keys, read out a day. */
function Chart({ symbol, bars }: { symbol: string; bars: Bar[] }) {
  const [at, setAt] = useState<number>();
  const box = useRef<SVGSVGElement>(null);
  const [W, H] = [720, 220];
  const closes = bars.map((bar) => bar.close);
  const [low, high] = [Math.min(...closes), Math.max(...closes)];
  const x = (index: number) => (index / Math.max(1, bars.length - 1)) * W;
  const y = (value: number) => 10 + (1 - (value - low) / (high - low || 1)) * (H - 20);
  const move = (event: PointerEvent) => {
    const area = box.current!.getBoundingClientRect();
    setAt(Math.max(0, Math.min(bars.length - 1, Math.round(((event.clientX - area.left) / area.width) * (bars.length - 1)))));
  };
  const bar = bars[at ?? bars.length - 1];
  return (
    <figure className="price-chart">
      <figcaption>
        <b>{dollars(bar.close)}</b> <span>{day(bar.day)}</span>
        {at === undefined && <span>{percent(bar.close / bars[0].close - 1)} since {day(bars[0].day)}</span>}
      </figcaption>
      <svg
        ref={box}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        tabIndex={0}
        aria-label={`${symbol}, from ${dollars(closes[0])} on ${day(bars[0].day)} to ${dollars(closes.at(-1)!)} on ${day(bars.at(-1)!.day)}. Lowest ${dollars(low)}, highest ${dollars(high)}.`}
        onPointerMove={move}
        onPointerLeave={() => setAt(undefined)}
        onBlur={() => setAt(undefined)}
        onKeyDown={(event) => {
          const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
          if (!step) return;
          event.preventDefault();
          setAt(Math.max(0, Math.min(bars.length - 1, (at ?? bars.length - 1) + step)));
        }}
      >
        {[0.25, 0.5, 0.75].map((share) => (
          <line key={share} className="grid" x1={0} x2={W} y1={H * share} y2={H * share} />
        ))}
        <path d={closes.map((close, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(close).toFixed(1)}`).join('')} />
        {at !== undefined && <line className="here" x1={x(at)} x2={x(at)} y1={0} y2={H} />}
      </svg>
    </figure>
  );
}

function Test({ symbol }: { symbol: string }) {
  const [rule, setRule] = useState<Rule>('average');
  const [days, setDays] = useState(50);
  const [result, setResult] = useState<Backtest>();
  const [error, setError] = useState('');
  useEffect(() => setResult(undefined), [symbol, rule, days]);
  const run = (event: FormEvent) => {
    event.preventDefault();
    setError('');
    call<Backtest>('/test', 'POST', { symbol, rule, days }).then(setResult, (failure: Error) => setError(failure.message));
  };
  const row = (name: string, rows: Pick<Backtest, 'rule' | 'hold'>) =>
    (['rule', 'hold'] as const).map((kind) => (
      <tr key={name + kind}>
        <th scope="row">{kind === 'rule' ? `The rule, ${name}` : `Buy and keep, ${name}`}</th>
        <td>{percent(rows[kind].result - 1)}</td>
        <td>{percent(-rows[kind].worstFall)}</td>
        <td>{rows[kind].trades}</td>
      </tr>
    ));
  return (
    <section>
      <h3>Try a rule on past prices</h3>
      <form className="practice-form" onSubmit={run}>
        <label>
          Rule
          <select value={rule} onChange={(event) => setRule(event.target.value as Rule)}>
            <option value="average">Own it while the price is above its average</option>
            <option value="dip">Buy 10% below the average, sell back at it</option>
          </select>
        </label>
        <label>
          Average of
          <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
            {[10, 20, 50, 100, 200].map((count) => (
              <option key={count} value={count}>
                {count} days
              </option>
            ))}
          </select>
        </label>
        <button className="btn">Test it</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">From {day(result.from)}</th>
                  <th scope="col">Result</th>
                  <th scope="col">Deepest fall</th>
                  <th scope="col">Trades</th>
                </tr>
              </thead>
              <tbody>
                {row('whole time', result)}
                {row(`since ${day(result.later.from)}`, result.later)}
              </tbody>
            </table>
          </div>
          <p className="muted">Each trade costs 0.6% and fills at the next day’s opening price. If you change the settings until they look good, the good result is mostly luck. The past does not tell you what comes next.</p>
        </>
      )}
    </section>
  );
}

/** Practice trading. The money is pretend, and U1 has no way to place a real order. */
export function PracticePanel({ blocked, onAsk }: { blocked: boolean; onAsk: (text: string) => void }) {
  const [state, setState] = useState<PracticeState>();
  const [symbol, setSymbol] = useState('BTC-USD');
  const [bars, setBars] = useState<Bar[]>();
  const [error, setError] = useState('');
  const [amount, setAmount] = useState('');
  const [adding, setAdding] = useState('');
  const run = async (work: Promise<PracticeState>) => {
    setError('');
    try {
      setState(await work);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return false;
    }
  };
  useEffect(() => void run(call<PracticeState>('/')), []);
  useEffect(() => {
    let alive = true;
    setBars(undefined);
    call<{ bars: Bar[] }>(`/prices?symbol=${encodeURIComponent(symbol)}`).then(
      (data) => alive && setBars(data.bars),
      (failure: Error) => alive && setError(failure.message),
    );
    return () => {
      alive = false;
    };
  }, [symbol]);
  if (!state) return error ? <p role="alert">{error}</p> : <div className="skeleton practice-wait" />;
  const position = state.positions.find((item) => item.symbol === symbol);
  const last = bars?.at(-1);
  const order = (side: 'buy' | 'sell') => void run(call<PracticeState>('/order', 'POST', { symbol, side, dollars: Number(amount) })).then((ok) => ok && setAmount(''));
  const addFile = (file?: File) => {
    if (!file) return;
    const name = file.name.replace(/\.[^.]+$/, '').toUpperCase().replace(/[^A-Z0-9.-]+/g, '-').slice(0, 20);
    void file.text().then((text) => run(call<PracticeState>('/file', 'POST', { symbol: name, text }))).then((ok) => ok && setSymbol(name));
  };
  return (
    <div className="practice">
      <p className="note">This is pretend money at real past prices, for learning. U1 can’t place real orders, and nothing here is advice.</p>
      <dl>
        <div>
          <dt>Practice account</dt>
          <dd>{dollars(state.value)}</dd>
          <dd>{percent(state.value / state.startedWith - 1)} since the start</dd>
        </div>
        <div>
          <dt>Not invested</dt>
          <dd>{dollars(state.cash)}</dd>
        </div>
        <div>
          <dt>Today</dt>
          <dd>{percent(state.value / state.dayStart - 1)}</dd>
        </div>
      </dl>
      <div className="chips" role="group" aria-label="Watch list">
        {state.watch.map((item) => (
          <button key={item} type="button" aria-pressed={item === symbol} onClick={() => setSymbol(item)}>
            {item}
          </button>
        ))}
      </div>
      {blocked && <p className="muted">Outside connections are blocked, so only prices from your own files work.</p>}
      {error && <p role="alert">{error}</p>}
      {bars && last && <Chart symbol={symbol} bars={bars.slice(-365)} />}
      {position && (
        <p>
          You hold {dollars(position.units * (position.price ?? 0))} of {symbol}, bought for {dollars(position.paid)}. That is {percent((position.units * (position.price ?? 0)) / position.paid - 1)}.
        </p>
      )}
      <form className="practice-form" onSubmit={(event) => { event.preventDefault(); order('buy'); }}>
        <label>
          Amount in US dollars
          <input type="number" min="1" step="any" required value={amount} onChange={(event) => setAmount(event.target.value)} />
        </label>
        <button className="btn primary" disabled={!last || !Number(amount)}>
          Practice buy
        </button>
        <button type="button" className="btn" disabled={!position || !Number(amount)} onClick={() => order('sell')}>
          Practice sell
        </button>
        <button type="button" className="btn quiet" disabled={!bars} onClick={() => onAsk(`Here are the last closing prices of ${symbol}: ${bars!.slice(-30).map((bar) => `${bar.day} ${bar.close}`).join(', ')}. My practice account holds ${position ? dollars(position.units * last!.close) : 'none'} of it and is worth ${dollars(state.value)}. Lay out the case for and against holding it, and what could go wrong. This is practice with pretend money. `)}>
          Ask U1 about it
        </button>
      </form>
      <Test symbol={symbol} />
      <section>
        <h3>Your rules</h3>
        <form
          className="practice-form"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void run(call<PracticeState>('/limits', 'POST', { share: Number(data.get('share')) / 100, dayLoss: Number(data.get('dayLoss')) / 100 }));
          }}
        >
          <label>
            Most in one thing, %
            <input name="share" type="number" min="1" max="100" defaultValue={state.limits.share * 100} />
          </label>
          <label>
            Stop buying after a loss today of, %
            <input name="dayLoss" type="number" min="1" max="100" defaultValue={state.limits.dayLoss * 100} />
          </label>
          <button className="btn">Save rules</button>
        </form>
        <p className="muted">U1 refuses a practice order that breaks them.</p>
      </section>
      <section>
        <h3>Watch something else</h3>
        <form
          className="practice-form"
          onSubmit={(event) => {
            event.preventDefault();
            const wanted = adding.trim().toUpperCase();
            void run(call<PracticeState>('/watch', 'POST', { symbol: wanted })).then((ok) => {
              if (!ok) return;
              setSymbol(wanted);
              setAdding('');
            });
          }}
        >
          <label>
            Coin
            <input placeholder="SOL-USD" value={adding} onChange={(event) => setAdding(event.target.value)} />
          </label>
          <button className="btn" disabled={!adding.trim()}>
            <Plus /> Watch
          </button>
          <label className="btn file">
            Add a price file
            <input type="file" accept=".csv,text/csv" onChange={(event) => addFile(event.target.files?.[0])} />
          </label>
          <button type="button" className="btn quiet" onClick={() => void run(call<PracticeState>('/watch', 'POST', { symbol, on: false })).then(() => setSymbol(state.watch.find((item) => item !== symbol) ?? 'BTC-USD'))}>
            <X /> Stop watching {symbol}
          </button>
        </form>
        <p className="muted">Coin prices come from the public Coinbase exchange. For shares and funds, add a file of daily prices from your broker with the columns Date and Close.</p>
      </section>
      {state.orders.length > 0 && (
        <details>
          <summary>Practice trades ({state.orders.length})</summary>
          <div className="table-scroll">
            <table>
              <tbody>
                {state.orders.map((item) => (
                  <tr key={item.at + item.symbol}>
                    <th scope="row">{new Date(item.at).toLocaleDateString()}</th>
                    <td>{item.side === 'buy' ? 'Bought' : 'Sold'}</td>
                    <td>{item.symbol}</td>
                    <td>{dollars(item.units * item.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      <button type="button" className="link" onClick={() => void sure('Start again with $10,000 of practice money?', 'Start again', 'Your practice trades are removed.').then((yes) => yes && run(call<PracticeState>('/restart', 'POST', { cash: 10_000 })))}>
        Start the account again
      </button>
    </div>
  );
}
