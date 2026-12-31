/**
 * Analytics: an executive view of how U1 is used, counted on this computer only.
 * The numbers, calendar and charts live in ./insight; this file loads the report and lays the screen out.
 */
import { bareModel } from '../../shared/models';
import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { BarChart3, Binary, ChartNoAxesColumn, Clock3, Download, FilePen, MessageSquareText, Power, SquareTerminal, Table2, Timer, Trash2, TrendingUp, Wallet, type LucideIcon } from 'lucide-react';
import type { AnalyticsRange, AnalyticsReport, AnalyticsTotals, InstalledModel } from '../../shared/types';
import { api } from '../lib/api';
import { Empty, Panel, Sparkline, Tabs, Toggle } from '../ui';
import { sure } from './Sure';
import { ActivityCalendar } from './insight/ActivityCalendar';
import { change, count, from, MEASURES, money, RANGES, time, type Measure, type SeriesView } from './insight/analyticsData';
import { Hours } from './insight/HourPattern';
import { ModelTable } from './insight/ModelTable';
import { Columns, TokenSplit, TrendChart } from './insight/UsageCharts';

type Tone = 'iris' | 'aqua' | 'neutral';
interface Kpi {
  name: string;
  icon: LucideIcon;
  value: string;
  note?: string;
  tone: Tone;
  series: number[];
}

const VIEWS: Array<{ id: SeriesView; label: string; icon: LucideIcon }> = [
  { id: 'columns', label: 'Bars', icon: BarChart3 },
  { id: 'trend', label: 'Line', icon: TrendingUp },
  { id: 'table', label: 'Table', icon: Table2 },
];

const stagger = { hidden: {}, shown: { transition: { staggerChildren: 0.045, delayChildren: 0.03 } } };
const rise = { hidden: { opacity: 0, y: 12 }, shown: { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 420, damping: 34 } } };

const both = (step: AnalyticsReport['steps'][number], of: (part: AnalyticsTotals) => number) => of(step.local) + of(step.cloud);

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
  const [view, setView] = useState<SeriesView>('columns');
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
  const tokens = (part?: AnalyticsTotals) => (part ? part.read + part.written : undefined);
  const { of, show, label } = MEASURES[measure];
  const online = Boolean(report?.models.some((model) => model.cloud));
  const rangeLabel = RANGES.find(([id]) => id === range)?.[1] ?? '30 days';
  const hasActivity = Boolean(total && total.answers + total.read + total.written > 0);

  const clear = async () => {
    if (!(await sure('Clear all usage analytics?', 'Clear data', 'Your conversations will not be affected.'))) return;
    void api.clearAnalytics().then(
      () => {
        setRound((prev) => prev + 1);
        onToast('Analytics cleared', 'success');
      },
      (failure: Error) => onToast(failure.message, 'error'),
    );
  };

  const kpis: Kpi[] =
    report && total
      ? [
          { name: 'Answers', icon: MessageSquareText, value: count(total.answers), note: change(total.answers, before?.answers) ?? (total.failed ? `${count(total.failed)} did not finish` : undefined), tone: 'iris', series: report.steps.map((s) => both(s, (p) => p.answers)) },
          { name: 'Tokens', icon: Binary, value: count(tokens(total) ?? 0), note: change(tokens(total) ?? 0, tokens(before)), tone: 'iris', series: report.steps.map((s) => both(s, (p) => p.read + p.written)) },
          { name: 'Models worked for', icon: Timer, value: time(total.ms), note: change(total.ms, before?.ms), tone: 'aqua', series: report.steps.map((s) => both(s, (p) => p.ms)) },
          {
            name: 'Spent online',
            icon: Wallet,
            value: money(total.cost),
            note: report.unpriced.length ? `Not counting ${report.unpriced.map(nameOf).join(', ')}` : online ? 'Estimated from public prices' : 'Only models on this computer, so free',
            tone: 'neutral',
            series: report.steps.map((s) => both(s, (p) => p.cost)),
          },
          { name: 'File edits', icon: FilePen, value: count(total.edits), note: change(total.edits, before?.edits), tone: 'aqua', series: report.steps.map((s) => both(s, (p) => p.edits)) },
          { name: 'Commands run', icon: SquareTerminal, value: count(total.commands), note: change(total.commands, before?.commands), tone: 'aqua', series: report.steps.map((s) => both(s, (p) => p.commands)) },
        ]
      : [];

  return (
    <div className="analytics an-dash custom-scroll" aria-busy={loading}>
      <div className="an-bar">
        <Tabs value={range} onChange={setRange} label="Time period" className="an-range" items={RANGES.map(([id, name]) => ({ id, label: name }))} />
        {on && report && (
          <span className="an-live" title="The numbers refresh every 15 seconds">
            <i aria-hidden="true" /> Live
          </span>
        )}
      </div>

      {error && (
        <p role="alert" className="analytics-error">
          {error}
        </p>
      )}
      {!report && loading && !error && (
        <div className="an-kpis an-skeleton" aria-hidden>
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <div key={index} />
          ))}
        </div>
      )}

      {report && total && (
        <>
          <motion.dl className="an-kpis" variants={stagger} initial="hidden" animate="shown" key={range}>
            {kpis.map(({ name, icon: Icon, value, note, tone, series }) => (
              <motion.div key={name} className="an-kpi" data-tone={tone} variants={rise}>
                <dt>
                  <span className="an-kpi-icon" aria-hidden>
                    <Icon />
                  </span>
                  {name}
                </dt>
                <dd>
                  <span className="an-kpi-value num">{value}</span>
                  {note && <small>{note}</small>}
                </dd>
                <span className="an-kpi-spark" aria-hidden>
                  <Sparkline values={series} label={`${name} over the last ${rangeLabel}`} height={34} />
                </span>
              </motion.div>
            ))}
          </motion.dl>

          <ActivityCalendar report={report} rangeLabel={rangeLabel} />

          {!hasActivity ? (
            <Panel className="an-empty">
              <Empty
                icon={on ? ChartNoAxesColumn : Power}
                title={on ? 'Nothing counted in this period' : 'Counting is off'}
                action={
                  on ? (
                    range !== '365' && (
                      <button type="button" className="btn" onClick={() => setRange('365')}>
                        Look at the last 12 months
                      </button>
                    )
                  ) : (
                    <button type="button" className="btn primary" onClick={() => onSwitch(true)}>
                      <Power /> Turn on counting
                    </button>
                  )
                }
              >
                {on ? 'Every answer from now on is counted here, so come back after a few chats.' : 'Turn it on to see how you use U1, with numbers that never leave this computer.'}
              </Empty>
            </Panel>
          ) : (
            <>
              <div className="an-grid">
                <Panel
                  icon={TrendingUp}
                  title="Over time"
                  className="an-series"
                  action={
                    <div className="an-views" role="group" aria-label="How to show it">
                      {VIEWS.map(({ id, label: name, icon: Icon }) => (
                        <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} title={name}>
                          <Icon aria-hidden />
                          <span>{name}</span>
                        </button>
                      ))}
                    </div>
                  }
                >
                  <Tabs value={measure} onChange={setMeasure} label="What to show" className="an-measures" items={(Object.keys(MEASURES) as Measure[]).map((id) => ({ id, label: MEASURES[id].label }))} />
                  {view === 'table' ? (
                    <div className="an-table-wrap custom-scroll">
                      <table className="an-table">
                        <thead>
                          <tr>
                            <th scope="col">Period</th>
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
                      {view === 'columns' ? <Columns report={report} measure={measure} /> : <TrendChart report={report} measure={measure} />}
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
                </Panel>

                <div className="an-side">
                  <TokenSplit read={total.read} written={total.written} />
                  {total.answers > 0 && (
                    <Panel icon={Clock3} title="When you use U1" className="an-hours">
                      <Hours hours={report.hours} />
                    </Panel>
                  )}
                </div>
              </div>

              {report.models.length > 0 && <ModelTable report={report} nameOf={nameOf} online={online} />}
            </>
          )}
        </>
      )}

      <Panel
        icon={Power}
        title="Counting"
        className="an-counting"
        action={
          report?.since ? (
            <>
              <a className="btn quiet" href="/api/analytics.csv" download="u1-analytics.csv">
                <Download /> Export CSV
              </a>
              <button type="button" className="btn quiet danger" onClick={() => void clear()}>
                <Trash2 /> Clear data
              </button>
            </>
          ) : undefined
        }
      >
        <Toggle
          checked={on}
          onChange={onSwitch}
          label="Count how you use U1"
          hint="Counts and times only, never what you write or what U1 answers. Kept on this computer, and temporary chats are left out."
        />
      </Panel>
    </div>
  );
}
