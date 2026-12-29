import { bareModel } from '../../shared/models';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Binary, ChartNoAxesColumn, Download, FilePen, MessageSquareText, Power, SquareTerminal, Timer, Trash2, Wallet, type LucideIcon } from 'lucide-react';
import type { AnalyticsRange, AnalyticsReport, AnalyticsTotals, InstalledModel } from '../../shared/types';
import { api } from '../lib/api';
import { sure } from './Sure';

const RANGES: Array<[AnalyticsRange, string]> = [
  ['7', '7 days'],
  ['30', '30 days'],
  ['90', '13 weeks'],
  ['365', '12 months'],
];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const whole = new Intl.NumberFormat();
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const count = (value: number) => (value < 10_000 ? whole : compact).format(value);
const dollars = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' });
const money = (value: number) => (value > 0 && value < 0.01 ? 'Under $0.01' : dollars.format(value));
function time(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return `${Math.round(ms / 1000)} s`;
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** What the columns can show. Each one has its own scale, so they are never drawn together. */
const MEASURES = {
  answers: { label: 'Answers', of: (part: AnalyticsTotals) => part.answers, show: count, tick: count, unit: 1 },
  tokens: { label: 'Tokens', of: (part: AnalyticsTotals) => part.read + part.written, show: count, tick: count, unit: 1 },
  time: { label: 'Working time', of: (part: AnalyticsTotals) => part.ms, show: time, tick: time, unit: 60_000 },
  cost: { label: 'Cost', of: (part: AnalyticsTotals) => part.cost, show: money, tick: (value: number) => dollars.format(value), unit: 0.01 },
} as const;
type Measure = keyof typeof MEASURES;

/** A round number at or above the highest column, so that the scale has clean steps. */
function ceiling(highest: number, unit: number): number {
  const value = Math.max(highest / unit, 2);
  const size = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 4, 6, 10].find((step) => step * size >= value) ?? 10) * size * unit;
}

const from = (start: number, step: AnalyticsReport['step']) => {
  const date = new Date(start);
  if (step === 'month') return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const day = date.toLocaleDateString(undefined, { weekday: step === 'day' ? 'short' : undefined, day: 'numeric', month: 'short' });
  return step === 'week' ? `Week from ${day}` : day;
};

function Columns({ report, measure }: { report: AnalyticsReport; measure: Measure }) {
  const [active, setActive] = useState<number>();
  const { of, show, tick, unit, label } = MEASURES[measure];
  const { steps, step } = report;
  const top = ceiling(Math.max(...steps.map((item) => of(item.local) + of(item.cloud))), unit);
  const shown = active === undefined ? undefined : steps[active];
  const every = Math.ceil(steps.length / 5);

  const move = (event: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    setActive(Math.min(steps.length - 1, Math.max(0, (active ?? steps.length - (by > 0 ? 1 : 0)) + by)));
  };
  return (
    <div
      className="columns"
      role="group"
      tabIndex={0}
      aria-label={`${label} over time. Use the left and right arrows to read each one.`}
      onKeyDown={move}
      onFocus={() => setActive((at) => at ?? steps.length - 1)}
      onBlur={() => setActive(undefined)}
      onPointerLeave={() => setActive(undefined)}
    >
      {[1, 0.5, 0].map((share) => (
        <span key={share} className="columns-line" style={{ bottom: `${share * 100}%` }}>
          {tick(top * share)}
        </span>
      ))}
      <div className="columns-bars">
        {steps.map((item, index) => (
          <div
            key={item.start}
            data-active={index === active}
            style={{ '--i': index, '--n': steps.length } as CSSProperties}
            onPointerEnter={() => setActive(index)}
          >
            {(['cloud', 'local'] as const).map(
              (where) => of(item[where]) > 0 && <i key={where} data-where={where} style={{ height: `${(of(item[where]) / top) * 100}%` }} />,
            )}
          </div>
        ))}
      </div>
      <div className="columns-dates" aria-hidden>
        {steps.map((item, index) => (
          <span key={item.start}>
            {index % every === 0 && (
              <b>{new Date(item.start).toLocaleDateString(undefined, step === 'month' ? { month: 'short' } : { day: 'numeric', month: 'short' })}</b>
            )}
          </span>
        ))}
      </div>
      {shown && active !== undefined && (
        <div className="chart-tip" role="status" style={{ '--at': (active + 0.5) / steps.length } as CSSProperties}>
          <small>{from(shown.start, step)}</small>
          {(['local', 'cloud'] as const).map((where) => (
            <span key={where}>
              <i data-where={where} />
              <b>{show(of(shown[where]))}</b> {where === 'local' ? 'on this computer' : 'online'}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Hours({ hours }: { hours: number[][] }) {
  const [active, setActive] = useState<[number, number]>();
  const most = Math.max(...hours.flat());
  const day = hours.findIndex((row) => row.includes(most));
  const hour = hours[day]?.indexOf(most) ?? 0;
  const clock = (value: number) => new Date(2026, 0, 1, value).toLocaleTimeString(undefined, { hour: 'numeric' });
  const words = ([row, column]: [number, number]) => {
    const answers = hours[row][column];
    return `${DAYS[row]}, ${clock(column)} to ${clock((column + 1) % 24)}: ${count(answers)} ${answers === 1 ? 'answer' : 'answers'}`;
  };
  return (
    <>
      <div className="hours" role="img" aria-label={`Answers by weekday and hour. The busiest is ${words([day, hour])}.`} onPointerLeave={() => setActive(undefined)}>
        {hours.map((row, index) => (
          <div key={DAYS[index]}>
            <span>{DAYS[index].slice(0, 3)}</span>
            {row.map((answers, column) => (
              // Four steps are enough to see a pattern, and few enough to tell apart.
              <i
                key={column}
                data-level={answers && Math.ceil((answers / most) * 4)}
                style={{ '--c': column + index } as CSSProperties}
                onPointerEnter={() => setActive([index, column])}
              />
            ))}
          </div>
        ))}
        <div className="hours-scale">
          <span />
          {[0, 6, 12, 18].map((value) => (
            <span key={value}>{clock(value)}</span>
          ))}
        </div>
      </div>
      <p className="chart-note">
        <span>{active ? words(active) : `Busiest: ${words([day, hour])}`}</span>
        <span className="hours-key" aria-hidden>
          Fewer
          {[1, 2, 3, 4].map((level) => (
            <i key={level} data-level={level} />
          ))}
          More
        </span>
      </p>
    </>
  );
}

function change(now: number, before: number | undefined): string | undefined {
  if (!before || before === now) return undefined;
  const percent = Math.round((Math.abs(now - before) / before) * 100);
  if (!percent) return undefined;
  return percent > 900 ? 'Much more than before' : `${percent}% ${now > before ? 'more' : 'less'} than before`;
}

/** How much U1 is used, what for, and what it costs. Everything here was counted on this computer. */
export function Analytics({
  on,
  onSwitch,
  models,
  onToast,
}: {
  on: boolean;
  onSwitch: (on: boolean) => void;
  models: InstalledModel[];
  onToast: (message: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [range, setRange] = useState<AnalyticsRange>('30');
  const [measure, setMeasure] = useState<Measure>('answers');
  const [table, setTable] = useState(false);
  const [report, setReport] = useState<AnalyticsReport>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    const request = ++latest.current;
    const load = () =>
      api
        .getAnalytics(range)
        .then(
          (next) => {
            // A slow answer for an earlier choice must not replace this one.
            if (request !== latest.current) return;
            setReport(next);
            setError('');
          },
          (failure: Error) => request === latest.current && setError(failure.message),
        )
        .finally(() => request === latest.current && setLoading(false));
    setLoading(true);
    void load();
    const timer = window.setInterval(() => void load(), 15_000);
    return () => {
      latest.current += 1;
      window.clearInterval(timer);
    };
  }, [range, round]);

  const nameOf = (id: string) => models.find((model) => model.name === id)?.label ?? bareModel(id);
  const { total, before } = report ?? {};
  const tokens = (part?: AnalyticsTotals) => part && part.read + part.written;
  const { of, show, label } = MEASURES[measure];
  const online = report?.models.some((model) => model.cloud);

  return (
    <div className="analytics custom-scroll" aria-busy={loading}>
      <div className="chips" role="group" aria-label="Period">
        {RANGES.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={range === id} onClick={() => setRange(id)}>
            {name}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="analytics-error">
          {error}
        </p>
      )}
      {!report && loading && !error && (
        <div className="tiles analytics-skeleton" aria-hidden>
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <div key={index} />
          ))}
        </div>
      )}
      {report && total && total.answers + total.read === 0 ? (
        <div className="analytics-empty">
          <span className="settings-part-icon" aria-hidden>
            {on ? <ChartNoAxesColumn /> : <Power />}
          </span>
          <h3>{on ? 'Nothing counted in this period' : 'Counting is off'}</h3>
          <p>{on ? 'Every answer from now on is counted here, so come back after a few chats.' : 'Turn it on to see how you use U1, with numbers that never leave this computer.'}</p>
          {on
            ? range !== '365' && (
                <button type="button" className="btn" onClick={() => setRange('365')}>
                  Look at the last 12 months
                </button>
              )
            : (
                <button type="button" className="btn primary" onClick={() => onSwitch(true)}>
                  <Power /> Turn on counting
                </button>
              )}
        </div>
      ) : (
        report &&
        total && (
          <>
            <dl className="tiles">
              {(
                [
                  ['Answers', MessageSquareText, count(total.answers), change(total.answers, before?.answers) ?? (total.failed ? `${count(total.failed)} failed` : undefined)],
                  ['Tokens', Binary, count(tokens(total)!), change(tokens(total)!, tokens(before))],
                  ['Models worked for', Timer, time(total.ms), change(total.ms, before?.ms)],
                  ['Spent online', Wallet, money(total.cost), report.unpriced.length ? `Without ${report.unpriced.map(nameOf).join(', ')}` : online ? 'Estimate from public prices' : 'Only local models used'],
                  ['File edits', FilePen, count(total.edits), change(total.edits, before?.edits)],
                  ['Commands run', SquareTerminal, count(total.commands), change(total.commands, before?.commands)],
                ] as Array<[string, LucideIcon, string, string | undefined]>
              ).map(([name, Icon, value, note], index) => (
                <div key={name} style={{ '--i': index } as CSSProperties}>
                  <dt>
                    <span className="tile-icon" aria-hidden>
                      <Icon />
                    </span>
                    {name}
                  </dt>
                  <dd>
                    <span className="tile-value">{value}</span>
                    {note && <small>{note}</small>}
                  </dd>
                </div>
              ))}
            </dl>

            <section>
              <header>
                <div role="tablist" className="panel-tabs" aria-label="Show">
                  {(Object.keys(MEASURES) as Measure[]).map((id) => (
                    <button key={id} type="button" role="tab" aria-selected={measure === id} onClick={() => setMeasure(id)}>
                      {MEASURES[id].label}
                    </button>
                  ))}
                </div>
                <button type="button" className="link" aria-pressed={table} onClick={() => setTable(!table)}>
                  {table ? 'Chart' : 'Table'}
                </button>
              </header>
              {table ? (
                <div className="table-wrap custom-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">When</th>
                        <th scope="col">On this computer</th>
                        <th scope="col">Online</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.steps.toReversed().map((item) => (
                        <tr key={item.start}>
                          <th scope="row">{from(item.start, report.step)}</th>
                          <td>{show(of(item.local))}</td>
                          <td>{show(of(item.cloud))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <>
                  {/* A new measure or period draws the columns again; the regular refresh does not. */}
                  <Columns key={`${measure}:${report.step}:${report.steps[0]?.start}`} report={report} measure={measure} />
                  <p className="chart-key">
                    <span>
                      <i data-where="local" /> On this computer
                    </span>
                    <span>
                      <i data-where="cloud" /> Online
                    </span>
                    <span className="sr-only">{label}</span>
                  </p>
                </>
              )}
            </section>

            <section>
              <h3>Models</h3>
              <p>Engine rate uses reported generation time. Stream rate is client-observed and includes network delay. Unverified and legacy samples are not ranked as measured.</p>
              <div className="table-wrap custom-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Model</th>
                      <th scope="col">Answers</th>
                      <th scope="col">Tokens</th>
                      <th scope="col">Engine tok/s</th>
                      <th scope="col">Stream tok/s</th>
                      <th scope="col">First output</th>
                      <th scope="col">Unverified requests</th>
                      {online && <th scope="col">Cost</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {report.models.map((model) => (
                      <tr key={model.model}>
                        <th scope="row">
                          {nameOf(model.model)}
                          <span className="share" aria-hidden>
                            <i data-where={model.cloud ? 'cloud' : 'local'} style={{ width: `${(model.tokens / Math.max(1, report.models[0].tokens)) * 100}%` }} />
                          </span>
                        </th>
                        <td>{count(model.answers)}</td>
                        <td>{count(model.tokens)}</td>
                        <td>{model.speed === undefined ? 'Not measured' : `${model.speed} (${model.engineSamples ?? 0})`}</td>
                        <td>{model.observedSpeed === undefined ? 'Not measured' : `${model.observedSpeed} (${model.observedSamples ?? 0})`}</td>
                        <td>{model.firstOutputMs === undefined ? 'Not measured' : `${(model.firstOutputMs / 1000).toFixed(2)} s (${model.firstOutputSamples ?? 0})`}</td>
                        <td>{model.unverifiedSamples ?? '–'}</td>
                        {online && <td>{!model.cloud ? 'Free' : report.unpriced.includes(model.model) ? 'Not known' : money(model.cost)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {total.answers > 0 && (
              <section>
                <h3>When you use U1</h3>
                <Hours hours={report.hours} />
              </section>
            )}
          </>
        )
      )}

      <label className="setting">
        <span>
          Count what U1 does
          <small>Numbers only, never your text. They stay on this computer, and temporary chats are not counted.</small>
        </span>
        <input type="checkbox" role="switch" checked={on} onChange={(event) => onSwitch(event.target.checked)} />
      </label>
      {report?.since && (
        <div className="form-actions">
          <a className="btn" href="/api/analytics.csv" download="u1-analytics.csv">
            <Download /> Save as a spreadsheet
          </a>
          <button
            type="button"
            className="btn quiet"
            onClick={async () => {
              if (!(await sure('Delete everything that was counted?', 'Delete', 'Your chats stay.'))) return;
              void api.clearAnalytics().then(
                () => {
                  setRound(round + 1);
                  onToast('Analytics deleted', 'success');
                },
                (failure: Error) => onToast(failure.message, 'error'),
              );
            }}
          >
            <Trash2 /> Delete
          </button>
        </div>
      )}
    </div>
  );
}
