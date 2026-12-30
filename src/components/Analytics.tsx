import { bareModel } from '../../shared/models';
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { BarChart3, Binary, CalendarDays, ChartNoAxesColumn, Download, FilePen, Flame, MessageSquareText, Power, SquareTerminal, Table2, Timer, Trash2, TrendingUp, Trophy, Wallet, type LucideIcon } from 'lucide-react';
import type { AnalyticsRange, AnalyticsReport, AnalyticsTotals, InstalledModel } from '../../shared/types';
import { api } from '../lib/api';
import { BrandIcon } from './BrandIcon';
import { sure } from './Sure';

const RANGES: Array<[AnalyticsRange, string]> = [
  ['7', '7 days'],
  ['30', '30 days'],
  ['90', '13 weeks'],
  ['365', '12 months'],
];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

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

/** What the time-series charts can show. Each one has its own scale, so they are never drawn together. */
const MEASURES = {
  answers: { label: 'Answers', of: (part: AnalyticsTotals) => part.answers, show: count, tick: count, unit: 1 },
  tokens: { label: 'Tokens', of: (part: AnalyticsTotals) => part.read + part.written, show: count, tick: count, unit: 1 },
  time: { label: 'Inference time', of: (part: AnalyticsTotals) => part.ms, show: time, tick: time, unit: 60_000 },
  cost: { label: 'Cost', of: (part: AnalyticsTotals) => part.cost, show: money, tick: (value: number) => dollars.format(value), unit: 0.01 },
} as const;
type Measure = keyof typeof MEASURES;
type SeriesView = 'columns' | 'trend' | 'table';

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
  return step === 'week' ? `Week of ${day}` : day;
};

const shortPeriod = (start: number, step: AnalyticsReport['step']) => {
  const date = new Date(start);
  if (step === 'month') return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  const day = date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return step === 'week' ? `Wk of ${day}` : day;
};

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date: Date, delta: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta);
const weekdayMon = (date: Date) => (date.getDay() + 6) % 7;
const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const monthKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}`;

interface StepStats {
  start: number;
  answers: number;
  read: number;
  written: number;
  tokens: number;
  localAnswers: number;
  cloudAnswers: number;
  localTokens: number;
  cloudTokens: number;
  cost: number;
  ms: number;
  active: boolean;
}

function summarizeStep(item: AnalyticsReport['steps'][number]): StepStats {
  const localAnswers = item.local.answers;
  const cloudAnswers = item.cloud.answers;
  const localTokens = item.local.read + item.local.written;
  const cloudTokens = item.cloud.read + item.cloud.written;
  const answers = localAnswers + cloudAnswers;
  const read = item.local.read + item.cloud.read;
  const written = item.local.written + item.cloud.written;
  const tokens = read + written;
  return {
    start: item.start,
    answers,
    read,
    written,
    tokens,
    localAnswers,
    cloudAnswers,
    localTokens,
    cloudTokens,
    cost: item.local.cost + item.cloud.cost,
    ms: item.local.ms + item.cloud.ms,
    active: answers > 0 || tokens > 0,
  };
}

interface ActivitySummary {
  activeCount: number;
  totalCount: number;
  currentStreak: number;
  longestStreak: number;
  streakNote?: string;
  unitSingular: string;
  unitPlural: string;
  activeLabel: string;
  peakLabel: string;
  peak?: {
    start: number;
    label: string;
    answers: number;
    tokens: number;
  };
}

function computeActivitySummary(report: AnalyticsReport): ActivitySummary {
  const stats = report.steps.map(summarizeStep);
  const totalCount = stats.length;
  const activeCount = stats.filter((s) => s.active).length;

  let longestStreak = 0;
  let running = 0;
  for (const s of stats) {
    if (s.active) {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 0;
    }
  }

  let currentStreak = 0;
  let streakNote: string | undefined;
  if (stats.length > 0) {
    const lastIdx = stats.length - 1;
    let cursor = -1;
    if (stats[lastIdx].active) {
      cursor = lastIdx;
      streakNote = 'Active now';
    } else if (lastIdx > 0 && stats[lastIdx - 1].active) {
      cursor = lastIdx - 1;
      streakNote = report.step === 'day' ? 'Through yesterday' : report.step === 'week' ? 'Through last week' : 'Through last month';
    }
    while (cursor >= 0 && stats[cursor].active) {
      currentStreak += 1;
      cursor -= 1;
    }
  }

  let best: StepStats | undefined;
  for (const s of stats) {
    if (!s.active) continue;
    if (!best || s.answers > best.answers || (s.answers === best.answers && s.tokens >= best.tokens)) {
      best = s;
    }
  }

  const unitSingular = report.step === 'day' ? 'day' : report.step === 'week' ? 'wk' : 'mo';
  const unitPlural = report.step === 'day' ? 'days' : report.step === 'week' ? 'wks' : 'mos';
  const activeLabel = report.step === 'day' ? 'Active Days' : report.step === 'week' ? 'Active Weeks' : 'Active Months';
  const peakLabel = report.step === 'day' ? 'Peak Day' : report.step === 'week' ? 'Peak Week' : 'Peak Month';

  return {
    activeCount,
    totalCount,
    currentStreak,
    longestStreak,
    streakNote,
    unitSingular,
    unitPlural,
    activeLabel,
    peakLabel,
    peak: best
      ? {
          start: best.start,
          label: shortPeriod(best.start, report.step),
          answers: best.answers,
          tokens: best.tokens,
        }
      : undefined,
  };
}

interface CalendarDay {
  key: string;
  date: Date;
  inRange: boolean;
  dateLabel: string;
  periodLabel?: string;
  bucketStart: number;
  isBucketed: boolean;
  bucketKind: AnalyticsReport['step'];
  answers: number;
  tokens: number;
  read: number;
  written: number;
  localAnswers: number;
  cloudAnswers: number;
  localTokens: number;
  cloudTokens: number;
  cost: number;
  ms: number;
  level: 0 | 1 | 2 | 3 | 4;
}

function emptyDay(date: Date, inRange: boolean, bucketKind: AnalyticsReport['step'], bucketStart: number, periodLabel?: string): CalendarDay {
  return {
    key: dayKey(date),
    date,
    inRange,
    dateLabel: date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
    periodLabel,
    bucketStart,
    isBucketed: bucketKind !== 'day',
    bucketKind,
    answers: 0,
    tokens: 0,
    read: 0,
    written: 0,
    localAnswers: 0,
    cloudAnswers: 0,
    localTokens: 0,
    cloudTokens: 0,
    cost: 0,
    ms: 0,
    level: 0,
  };
}

function buildCalendar(report: AnalyticsReport): { weeks: CalendarDay[][]; monthLabels: string[] } {
  const stats = report.steps.map(summarizeStep);
  const maxAnswers = Math.max(0, ...stats.map((s) => s.answers));
  const maxTokens = Math.max(0, ...stats.map((s) => s.tokens));

  const levelFor = (answers: number, tokens: number): 0 | 1 | 2 | 3 | 4 => {
    if (answers === 0 && tokens === 0) return 0;
    if (maxAnswers > 0 && answers > 0) return Math.min(4, Math.max(1, Math.ceil((answers / maxAnswers) * 4))) as 1 | 2 | 3 | 4;
    if (maxTokens > 0 && tokens > 0) return Math.min(4, Math.max(1, Math.ceil((tokens / maxTokens) * 4))) as 1 | 2 | 3 | 4;
    return 1;
  };

  const days: CalendarDay[] = [];

  if (stats.length === 0) {
    const today = startOfDay(new Date());
    const countDays = report.range === '7' ? 7 : 30;
    for (let i = countDays - 1; i >= 0; i -= 1) {
      const date = addDays(today, -i);
      days.push(emptyDay(date, true, 'day', date.getTime()));
    }
  } else if (report.step === 'day') {
    for (const s of stats) {
      const date = startOfDay(new Date(s.start));
      days.push({
        ...emptyDay(date, true, 'day', s.start),
        answers: s.answers,
        tokens: s.tokens,
        read: s.read,
        written: s.written,
        localAnswers: s.localAnswers,
        cloudAnswers: s.cloudAnswers,
        localTokens: s.localTokens,
        cloudTokens: s.cloudTokens,
        cost: s.cost,
        ms: s.ms,
        level: levelFor(s.answers, s.tokens),
      });
    }
  } else if (report.step === 'week') {
    for (const s of stats) {
      const weekStart = startOfDay(new Date(s.start));
      const weekEnd = addDays(weekStart, 6);
      const startText = weekStart.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
      const endText = weekEnd.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
      const periodLabel = `Week ${startText} – ${endText}`;
      const level = levelFor(s.answers, s.tokens);
      for (let offset = 0; offset < 7; offset += 1) {
        const date = addDays(weekStart, offset);
        days.push({
          ...emptyDay(date, true, 'week', s.start, periodLabel),
          answers: s.answers,
          tokens: s.tokens,
          read: s.read,
          written: s.written,
          localAnswers: s.localAnswers,
          cloudAnswers: s.cloudAnswers,
          localTokens: s.localTokens,
          cloudTokens: s.cloudTokens,
          cost: s.cost,
          ms: s.ms,
          level,
        });
      }
    }
  } else {
    const byMonth = new Map<string, StepStats>();
    for (const s of stats) {
      byMonth.set(monthKey(new Date(s.start)), s);
    }
    const firstDate = startOfDay(new Date(stats[0].start));
    const lastBucket = new Date(stats[stats.length - 1].start);
    const endOfLastBucket = new Date(lastBucket.getFullYear(), lastBucket.getMonth() + 1, 0);
    const today = startOfDay(new Date());
    const lastDate = today >= lastBucket && today <= endOfLastBucket ? today : endOfLastBucket;

    for (let cursor = firstDate; cursor <= lastDate; cursor = addDays(cursor, 1)) {
      const bucket = byMonth.get(monthKey(cursor));
      const periodLabel = cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      if (!bucket) {
        days.push(emptyDay(cursor, true, 'month', cursor.getTime(), periodLabel));
      } else {
        days.push({
          ...emptyDay(cursor, true, 'month', bucket.start, periodLabel),
          answers: bucket.answers,
          tokens: bucket.tokens,
          read: bucket.read,
          written: bucket.written,
          localAnswers: bucket.localAnswers,
          cloudAnswers: bucket.cloudAnswers,
          localTokens: bucket.localTokens,
          cloudTokens: bucket.cloudTokens,
          cost: bucket.cost,
          ms: bucket.ms,
          level: levelFor(bucket.answers, bucket.tokens),
        });
      }
    }
  }

  const padded: CalendarDay[] = [];
  if (days.length > 0) {
    const lead = weekdayMon(days[0].date);
    for (let i = lead; i > 0; i -= 1) {
      const date = addDays(days[0].date, -i);
      padded.push(emptyDay(date, false, report.step, date.getTime()));
    }
    padded.push(...days);
    const trail = 6 - weekdayMon(days[days.length - 1].date);
    for (let i = 1; i <= trail; i += 1) {
      const date = addDays(days[days.length - 1].date, i);
      padded.push(emptyDay(date, false, report.step, date.getTime()));
    }
  }

  const weeks: CalendarDay[][] = [];
  for (let i = 0; i < padded.length; i += 7) {
    weeks.push(padded.slice(i, i + 7));
  }

  const monthLabels: string[] = Array<string>(weeks.length).fill('');
  let prevMonth = -1;
  let lastLabeledCol = -10;
  const minGap = weeks.length > 10 ? 2 : 1;

  for (let col = 0; col < weeks.length; col += 1) {
    const inRange = weeks[col].filter((cell) => cell.inRange);
    if (inRange.length === 0) continue;
    const firstOfMonth = inRange.find((cell) => cell.date.getDate() === 1);
    const anchor = firstOfMonth ?? inRange[0];
    const m = anchor.date.getMonth();
    const shouldLabel = col === 0 || (firstOfMonth !== undefined && m !== prevMonth) || (prevMonth !== -1 && m !== prevMonth);
    if (shouldLabel && col - lastLabeledCol >= minGap) {
      monthLabels[col] = anchor.date.toLocaleDateString(undefined, { month: 'short' });
      lastLabeledCol = col;
      prevMonth = m;
    } else if (prevMonth === -1) {
      prevMonth = m;
    }
  }

  return { weeks, monthLabels };
}

function ActivityCalendar({ report, rangeLabel }: { report: AnalyticsReport; rangeLabel: string }) {
  const { weeks, monthLabels } = useMemo(() => buildCalendar(report), [report]);
  const summary = useMemo(() => computeActivitySummary(report), [report]);
  const [active, setActive] = useState<{ col: number; row: number; cell: CalendarDay }>();
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    setActive(undefined);
  }, [report.range, report.step]);

  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, col: number, row: number) => {
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const move = delta[event.key];
    if (!move) return;
    event.preventDefault();
    let nextCol = col + move[0];
    let nextRow = row + move[1];
    while (nextCol >= 0 && nextCol < weeks.length && nextRow >= 0 && nextRow < 7) {
      const candidate = weeks[nextCol]?.[nextRow];
      if (candidate?.inRange) {
        const node = cellRefs.current.get(`${nextCol}-${nextRow}`);
        node?.focus();
        setActive({ col: nextCol, row: nextRow, cell: candidate });
        return;
      }
      nextCol += move[0];
      nextRow += move[1];
    }
  };

  const activePct = summary.totalCount > 0 ? Math.round((summary.activeCount / summary.totalCount) * 100) : 0;
  const formatUnit = (n: number) => `${count(n)} ${n === 1 ? summary.unitSingular : summary.unitPlural}`;

  return (
    <section className="cal-section">
      <div className="activity-summary" aria-label="Activity summary">
        <div className="activity-stat">
          <span className="activity-stat-label">
            <CalendarDays size={13} aria-hidden /> {summary.activeLabel}
          </span>
          <strong>
            {count(summary.activeCount)}
            <span className="activity-stat-denom"> / {count(summary.totalCount)}</span>
          </strong>
          <small>{activePct}% of period</small>
        </div>
        <div className="activity-stat">
          <span className="activity-stat-label">
            <Flame size={13} aria-hidden /> Current Streak
          </span>
          <strong>{formatUnit(summary.currentStreak)}</strong>
          <small>{summary.streakNote ?? 'No active streak'}</small>
        </div>
        <div className="activity-stat">
          <span className="activity-stat-label">
            <Trophy size={13} aria-hidden /> Longest Streak
          </span>
          <strong>{formatUnit(summary.longestStreak)}</strong>
          <small>Best in {rangeLabel}</small>
        </div>
        <div className="activity-stat">
          <span className="activity-stat-label">
            <TrendingUp size={13} aria-hidden /> {summary.peakLabel}
          </span>
          <strong>{summary.peak ? summary.peak.label : '—'}</strong>
          <small>
            {summary.peak
              ? `${count(summary.peak.answers)} ${summary.peak.answers === 1 ? 'answer' : 'answers'} · ${count(summary.peak.tokens)} tok`
              : 'No activity yet'}
          </small>
        </div>
      </div>

      <div
        className="cal-heatmap"
        data-range={report.range}
        onPointerLeave={() => setActive(undefined)}
      >
        <div className="cal-scroll custom-scroll">
          <div className="cal-inner">
            <div className="cal-months" aria-hidden="true">
              <span className="cal-axis-spacer" />
              <div
                className="cal-month-track"
                style={{ gridTemplateColumns: `repeat(${weeks.length}, var(--cal-size))` }}
              >
                {monthLabels.map((month, index) => (
                  <span key={index}>{month}</span>
                ))}
              </div>
            </div>

            <div className="cal-body">
              <div className="cal-weekdays" aria-hidden="true">
                {SHORT_DAYS.map((day, index) => (
                  <span key={day}>{index % 2 === 0 ? day : ''}</span>
                ))}
              </div>
              <div
                className="cal-grid"
                role="grid"
                aria-label={`Daily activity heatmap for ${rangeLabel}. Use arrow keys to inspect individual days.`}
                style={{ gridTemplateColumns: `repeat(${weeks.length}, var(--cal-size))` }}
              >
                {weeks.map((week, colIdx) => (
                  <div key={colIdx} className="cal-col" role="rowgroup">
                    {week.map((cell, rowIdx) => {
                      const posKey = `${colIdx}-${rowIdx}`;
                      if (!cell.inRange) {
                        return <span key={cell.key} className="cal-cell cal-cell-pad" data-level="0" aria-hidden="true" />;
                      }
                      const isSelected = active?.cell.key === cell.key;
                      const isSameBucket =
                        Boolean(active?.cell.isBucketed) &&
                        active?.cell.bucketStart === cell.bucketStart &&
                        !isSelected;
                      const scopePrefix = cell.isBucketed && cell.periodLabel ? `${cell.dateLabel} (${cell.periodLabel})` : cell.dateLabel;
                      const ariaText = `${scopePrefix}: ${count(cell.answers)} ${cell.answers === 1 ? 'answer' : 'answers'}, ${count(cell.tokens)} tokens, Local ${count(cell.localAnswers)}, Cloud ${count(cell.cloudAnswers)}, cost ${money(cell.cost)}`;
                      return (
                        <button
                          key={cell.key}
                          ref={(node) => {
                            if (node) cellRefs.current.set(posKey, node);
                            else cellRefs.current.delete(posKey);
                          }}
                          type="button"
                          className="cal-cell"
                          data-level={cell.level}
                          data-active={isSelected ? 'true' : undefined}
                          data-bucket-active={isSameBucket ? 'true' : undefined}
                          aria-label={ariaText}
                          onPointerEnter={() => setActive({ col: colIdx, row: rowIdx, cell })}
                          onFocus={() => setActive({ col: colIdx, row: rowIdx, cell })}
                          onBlur={(event) => {
                            const nextTarget = event.relatedTarget as Node | null;
                            if (!event.currentTarget.closest('.cal-grid')?.contains(nextTarget)) {
                              setActive(undefined);
                            }
                          }}
                          onKeyDown={(event) => moveFocus(event, colIdx, rowIdx)}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {active && (
          <div
            className="chart-tip cal-tip"
            role="status"
            style={{ '--at': (active.col + 0.5) / Math.max(1, weeks.length) } as CSSProperties}
          >
            <small className="cal-tip-date">
              {active.cell.dateLabel}
              {active.cell.isBucketed && active.cell.periodLabel ? ` · ${active.cell.periodLabel}` : ''}
            </small>
            {active.cell.isBucketed && (
              <span className="cal-tip-scope">
                {active.cell.bucketKind === 'week' ? 'Weekly bucket totals (7-day aggregate)' : 'Monthly bucket totals'}
              </span>
            )}
            <div className="cal-tip-row">
              <span>
                <b>{count(active.cell.answers)}</b> {active.cell.answers === 1 ? 'answer' : 'answers'}
              </span>
              <span>
                <b>{count(active.cell.tokens)}</b> tokens
              </span>
            </div>
            <div className="cal-tip-row">
              <span>
                <i data-where="local" />
                <b>{count(active.cell.localAnswers)}</b> Local
                {active.cell.localTokens > 0 ? ` (${count(active.cell.localTokens)})` : ''}
              </span>
              <span>
                <i data-where="cloud" />
                <b>{count(active.cell.cloudAnswers)}</b> Cloud
                {active.cell.cloudTokens > 0 ? ` (${count(active.cell.cloudTokens)})` : ''}
              </span>
            </div>
            <div className="cal-tip-row cal-tip-cost">
              <span>
                Cost: <b>{money(active.cell.cost)}</b>
              </span>
              {active.cell.ms > 0 && (
                <span>
                  Time: <b>{time(active.cell.ms)}</b>
                </span>
              )}
            </div>
          </div>
        )}

        <div className="cal-footer">
          <span className="cal-footer-note">
            {report.step === 'day'
              ? 'Daily activity intensity by completed answers'
              : report.step === 'week'
                ? 'Weekly activity buckets projected onto calendar days'
                : 'Monthly activity buckets projected onto calendar days'}
          </span>
          <span className="cal-legend" aria-hidden="true">
            Less
            {([0, 1, 2, 3, 4] as const).map((level) => (
              <i key={level} className="cal-cell cal-legend-cell" data-level={level} />
            ))}
            More
          </span>
        </div>
      </div>
    </section>
  );
}

function TokenSplit({ read, written }: { read: number; written: number }) {
  const total = read + written;
  const readPct = total > 0 ? Math.round((read / total) * 1000) / 10 : 0;
  const writtenPct = total > 0 ? Math.max(0, Math.round((100 - readPct) * 10) / 10) : 0;
  const ratio = read > 0 && written > 0 ? `${(read / written).toFixed(1)}:1 I/O` : undefined;

  return (
    <section className="token-split">
      <header className="token-split-head">
        <div>
          <h3>Token Distribution</h3>
          <small>Prompt input compared with generated output tokens across this period</small>
        </div>
        <span className="token-split-badge">{ratio ?? `${count(total)} total`}</span>
      </header>
      <div
        className="token-split-track"
        role="img"
        aria-label={`Token split: ${count(read)} input tokens (${readPct}%) and ${count(written)} output tokens (${writtenPct}%).`}
      >
        {total > 0 ? (
          <>
            {read > 0 && <span className="token-split-seg" data-kind="input" style={{ width: `${readPct}%` }} />}
            {written > 0 && <span className="token-split-seg" data-kind="output" style={{ width: `${writtenPct}%` }} />}
          </>
        ) : (
          <span className="token-split-empty" />
        )}
      </div>
      <div className="token-split-legend">
        <span>
          <i data-kind="input" />
          Input (Prompt) <b>{count(read)}</b> <small>{readPct.toFixed(1)}%</small>
        </span>
        <span>
          <i data-kind="output" />
          Output (Generated) <b>{count(written)}</b> <small>{writtenPct.toFixed(1)}%</small>
        </span>
      </div>
    </section>
  );
}

function Columns({ report, measure }: { report: AnalyticsReport; measure: Measure }) {
  const [active, setActive] = useState<number>();
  const { of, show, tick, unit, label } = MEASURES[measure];
  const { steps, step } = report;
  const top = ceiling(Math.max(0, ...steps.map((item) => of(item.local) + of(item.cloud))), unit);
  const shown = active === undefined ? undefined : steps[active];
  const every = Math.max(1, Math.ceil(steps.length / 5));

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
              <b>{show(of(shown[where]))}</b> {where === 'local' ? 'Local' : 'Cloud'}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Monotone cubic Hermite SVG path that stays strictly clamped within [minY, maxY] with zero overshoot. */
function monotonePath(points: Array<{ x: number; y: number }>, minY: number, maxY: number): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;

  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const dx = points[i + 1].x - points[i].x;
    slopes.push(dx === 0 ? 0 : (points[i + 1].y - points[i].y) / dx);
  }

  const tangents = new Array<number>(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i += 1) {
    if (slopes[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const scale = 3 / h;
        tangents[i] = scale * a * slopes[i];
        tangents[i + 1] = scale * b * slopes[i];
      }
    }
  }

  const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const dx = (points[i + 1].x - points[i].x) / 3;
    const cp1x = points[i].x + dx;
    const cp1y = clampY(points[i].y + tangents[i] * dx);
    const cp2x = points[i + 1].x - dx;
    const cp2y = clampY(points[i + 1].y - tangents[i + 1] * dx);
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${points[i + 1].x.toFixed(2)} ${points[i + 1].y.toFixed(2)}`;
  }
  return d;
}

function TrendChart({ report, measure }: { report: AnalyticsReport; measure: Measure }) {
  const [active, setActive] = useState<number>();
  const gradId = useId();
  const { of, show, tick, unit, label } = MEASURES[measure];
  const { steps, step } = report;
  const W = 600;
  const H = 170;

  const localVals = steps.map((item) => of(item.local));
  const cloudVals = steps.map((item) => of(item.cloud));
  const totalVals = steps.map((_, idx) => localVals[idx] + cloudVals[idx]);
  const hasCloud = cloudVals.some((value) => value > 0);
  const top = ceiling(Math.max(0, ...totalVals), unit);

  const xAt = (index: number) => (steps.length <= 1 ? W / 2 : (index / (steps.length - 1)) * W);
  const yAt = (value: number) => H - (value / top) * H;

  const localPoints = localVals.map((v, i) => ({ x: xAt(i), y: yAt(v) }));
  const totalPoints = totalVals.map((v, i) => ({ x: xAt(i), y: yAt(v) }));

  const localLine = monotonePath(localPoints, 0, H);
  const totalLine = monotonePath(totalPoints, 0, H);
  const lastX = steps.length > 0 ? xAt(steps.length - 1) : W;
  const firstX = steps.length > 0 ? xAt(0) : 0;
  const localArea = localLine ? `${localLine} L ${lastX.toFixed(2)} ${H} L ${firstX.toFixed(2)} ${H} Z` : '';
  const totalArea = totalLine ? `${totalLine} L ${lastX.toFixed(2)} ${H} L ${firstX.toFixed(2)} ${H} Z` : '';

  const shown = active === undefined ? undefined : steps[active];
  const every = Math.max(1, Math.ceil(steps.length / 5));

  const move = (event: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    setActive(Math.min(steps.length - 1, Math.max(0, (active ?? steps.length - (by > 0 ? 1 : 0)) + by)));
  };

  const activePctX = active !== undefined && steps.length > 1 ? (active / (steps.length - 1)) * 100 : 50;
  const activeTotalPctY = active !== undefined ? (yAt(totalVals[active]) / H) * 100 : 100;
  const activeLocalPctY = active !== undefined ? (yAt(localVals[active]) / H) * 100 : 100;

  return (
    <div
      className="columns trend-chart"
      role="group"
      tabIndex={0}
      aria-label={`${label} trend over time. Use the left and right arrows to inspect points.`}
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

      <svg
        className="trend-svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`${gradId}-local`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--local)" stopOpacity="0.34" />
            <stop offset="100%" stopColor="var(--local)" stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id={`${gradId}-cloud`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--online)" stopOpacity="0.3" />
            <stop offset="100%" stopColor="var(--online)" stopOpacity="0.03" />
          </linearGradient>
        </defs>

        {hasCloud && totalArea && (
          <path className="trend-area" d={totalArea} fill={`url(#${gradId}-cloud)`} />
        )}
        {localArea && (
          <path className="trend-area" d={localArea} fill={`url(#${gradId}-local)`} />
        )}
        {hasCloud && totalLine && (
          <path
            className="trend-line"
            d={totalLine}
            fill="none"
            stroke="var(--online)"
            strokeWidth="2.2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {localLine && (
          <path
            className="trend-line"
            d={localLine}
            fill="none"
            stroke="var(--local)"
            strokeWidth="2.2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      {active !== undefined && (
        <div className="trend-cursor" style={{ left: `${activePctX}%` }} aria-hidden="true">
          {hasCloud && cloudVals[active] > 0 && (
            <span className="trend-dot" data-where="cloud" style={{ top: `${activeTotalPctY}%` }} />
          )}
          <span className="trend-dot" data-where="local" style={{ top: `${activeLocalPctY}%` }} />
        </div>
      )}

      <div className="trend-hitboxes">
        {steps.map((item, index) => (
          <div key={item.start} onPointerEnter={() => setActive(index)} />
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
        <div className="chart-tip" role="status" style={{ '--at': activePctX / 100 } as CSSProperties}>
          <small>{from(shown.start, step)}</small>
          <span>
            <b>{show(totalVals[active])}</b> Total
          </span>
          {(['local', 'cloud'] as const).map((where) => (
            <span key={where}>
              <i data-where={where} />
              <b>{show(of(shown[where]))}</b> {where === 'local' ? 'Local' : 'Cloud'}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Hours({ hours }: { hours: number[][] }) {
  const [active, setActive] = useState<[number, number]>();
  const most = Math.max(0, ...hours.flat());
  const day = Math.max(0, hours.findIndex((row) => row.includes(most)));
  const hour = Math.max(0, hours[day]?.indexOf(most) ?? 0);
  const clock = (value: number) => new Date(2026, 0, 1, value).toLocaleTimeString(undefined, { hour: 'numeric' });
  const words = ([row, column]: [number, number]) => {
    const answers = hours[row][column];
    return `${DAYS[row]}, ${clock(column)} – ${clock((column + 1) % 24)}: ${count(answers)} ${answers === 1 ? 'answer' : 'answers'}`;
  };
  return (
    <>
      <div className="hours" role="img" aria-label={`Answers by weekday and hour. Peak hour is ${words([day, hour])}.`} onPointerLeave={() => setActive(undefined)}>
        {hours.map((row, index) => (
          <div key={DAYS[index]}>
            <span>{DAYS[index].slice(0, 3)}</span>
            {row.map((answers, column) => (
              // Four steps are enough to see a pattern, and few enough to tell apart.
              <i
                key={column}
                data-level={most > 0 && answers ? Math.ceil((answers / most) * 4) : 0}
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
        <span>{active ? words(active) : `Peak hour: ${words([day, hour])}`}</span>
        <span className="hours-key" aria-hidden>
          Less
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
  return percent > 900 ? '900%+ vs prior period' : `${percent}% ${now > before ? 'up' : 'down'} vs prior period`;
}

const ANALYTICS_STYLES = `
@layer components {
  .analytics .cal-section {
    display: grid;
    gap: 14px;
  }
  .analytics .activity-summary {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  @container (min-width: 560px) {
    .analytics .activity-summary {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  .analytics .activity-stat {
    display: grid;
    gap: 2px;
    padding: 10px 11px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: color-mix(in oklab, var(--panel) 55%, var(--panel-raised));
  }
  .analytics .activity-stat-label {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--text-3);
  }
  .analytics .activity-stat strong {
    font-size: 17px;
    font-weight: 620;
    letter-spacing: -0.02em;
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
  .analytics .activity-stat-denom {
    font-size: 12.5px;
    font-weight: 450;
    color: var(--text-3);
  }
  .analytics .cal-heatmap {
    --cal-size: 14px;
    --cal-gap: 4px;
    position: relative;
    display: grid;
    gap: 10px;
  }
  .analytics .cal-heatmap[data-range='7'] {
    --cal-size: 18px;
    --cal-gap: 5px;
  }
  .analytics .cal-heatmap[data-range='30'] {
    --cal-size: 17px;
    --cal-gap: 4px;
  }
  .analytics .cal-heatmap[data-range='90'] {
    --cal-size: 14px;
    --cal-gap: 4px;
  }
  .analytics .cal-heatmap[data-range='365'] {
    --cal-size: 11px;
    --cal-gap: 3px;
  }
  .analytics .cal-scroll {
    overflow-x: auto;
    padding: 2px 2px 4px;
  }
  .analytics .cal-inner {
    display: inline-grid;
    gap: 5px;
    min-width: max-content;
  }
  .analytics .cal-months {
    display: grid;
    grid-template-columns: 28px auto;
    gap: 6px;
    align-items: end;
    height: 15px;
  }
  .analytics .cal-month-track {
    display: grid;
    gap: var(--cal-gap);
  }
  .analytics .cal-month-track span {
    font-size: 11px;
    line-height: 1;
    color: var(--text-3);
    white-space: nowrap;
    overflow: visible;
  }
  .analytics .cal-body {
    display: grid;
    grid-template-columns: 28px auto;
    gap: 6px;
    align-items: start;
  }
  .analytics .cal-weekdays {
    display: grid;
    grid-template-rows: repeat(7, var(--cal-size));
    gap: var(--cal-gap);
  }
  .analytics .cal-weekdays span {
    font-size: 10.5px;
    line-height: var(--cal-size);
    color: var(--text-3);
    user-select: none;
  }
  .analytics .cal-grid {
    display: grid;
    gap: var(--cal-gap);
  }
  .analytics .cal-col {
    display: grid;
    grid-template-rows: repeat(7, var(--cal-size));
    gap: var(--cal-gap);
  }
  .analytics .cal-cell {
    display: block;
    width: var(--cal-size);
    height: var(--cal-size);
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: color-mix(in oklab, var(--text) 6%, var(--panel-raised));
    box-shadow: inset 0 0 0 1px var(--line);
    cursor: pointer;
    transition: transform 0.14s var(--ease), box-shadow 0.14s var(--ease), background-color 0.2s var(--ease);
  }
  .analytics .cal-cell-pad {
    opacity: 0;
    pointer-events: none;
    box-shadow: none;
  }
  .analytics .cal-cell[data-level='0'] {
    background: color-mix(in oklab, var(--text) 6%, var(--panel-raised));
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .analytics .cal-cell[data-level='1'] {
    background: color-mix(in oklab, var(--local) 30%, var(--panel-raised));
    box-shadow: none;
  }
  .analytics .cal-cell[data-level='2'] {
    background: color-mix(in oklab, var(--local) 54%, var(--panel-raised));
    box-shadow: none;
  }
  .analytics .cal-cell[data-level='3'] {
    background: color-mix(in oklab, var(--local) 78%, var(--panel-raised));
    box-shadow: none;
  }
  .analytics .cal-cell[data-level='4'] {
    background: var(--local);
    box-shadow: none;
  }
  .analytics .cal-cell:not(.cal-cell-pad):not(.cal-legend-cell):hover,
  .analytics .cal-cell[data-active='true'] {
    position: relative;
    z-index: 2;
    transform: scale(1.18);
    box-shadow: 0 0 0 1.5px var(--text);
  }
  .analytics .cal-cell[data-bucket-active='true'] {
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--text) 45%, transparent);
  }
  .analytics .cal-cell:focus-visible {
    outline: 2px solid var(--accent-a);
    outline-offset: 2px;
  }
  .analytics .cal-tip {
    bottom: calc(100% + 8px);
    min-width: 196px;
    gap: 4px;
  }
  .analytics .cal-tip-date {
    color: var(--text);
    font-weight: 560;
  }
  .analytics .cal-tip-scope {
    font-size: 11px;
    color: var(--text-3);
  }
  .analytics .cal-tip-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    font-variant-numeric: tabular-nums;
  }
  .analytics .cal-tip-cost {
    padding-top: 4px;
    margin-top: 2px;
    border-top: 1px solid var(--line);
    font-size: 11.5px;
  }
  .analytics .cal-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 14px;
    font-size: 12px;
    color: var(--text-3);
  }
  .analytics .cal-legend {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .analytics .cal-legend-cell {
    width: 11px;
    height: 11px;
    cursor: default;
  }
  .analytics .token-split {
    display: grid;
    gap: 10px;
  }
  .analytics .token-split-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 0;
  }
  .analytics .token-split-head h3 {
    margin-bottom: 2px;
  }
  .analytics .token-split-badge {
    flex: none;
    padding: 3px 8px;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--hover);
    font-size: 11.5px;
    font-weight: 550;
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }
  .analytics .token-split-track {
    display: flex;
    gap: 2px;
    height: 10px;
    border-radius: 999px;
    overflow: hidden;
    background: var(--hover);
  }
  .analytics .token-split-seg {
    height: 100%;
    min-width: 4px;
    transition: width 0.45s var(--ease);
  }
  .analytics .token-split-seg[data-kind='input'],
  .analytics .token-split-legend i[data-kind='input'] {
    background: var(--local);
  }
  .analytics .token-split-seg[data-kind='output'],
  .analytics .token-split-legend i[data-kind='output'] {
    background: var(--online);
  }
  .analytics .token-split-empty {
    width: 100%;
    height: 100%;
    background: var(--hover);
  }
  .analytics .token-split-legend {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px 16px;
    font-size: 12.5px;
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }
  .analytics .token-split-legend > span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .analytics .token-split-legend b {
    color: var(--text);
  }
  .analytics .token-split-legend small {
    display: inline;
  }
  .analytics .token-split-legend i {
    display: inline-block;
    width: 9px;
    height: 9px;
    border-radius: 3px;
  }
  .analytics .view-switch {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: color-mix(in oklab, var(--panel) 60%, var(--panel-raised));
  }
  .analytics .view-switch button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding: 0 8px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 500;
    color: var(--text-3);
    transition: background 0.15s, color 0.15s;
  }
  .analytics .view-switch button:hover {
    color: var(--text);
  }
  .analytics .view-switch button[aria-pressed='true'] {
    background: var(--raised);
    color: var(--text);
    box-shadow: 0 1px 2px var(--shadow);
  }
  .analytics .trend-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  .analytics .trend-area {
    animation: trend-fade 0.45s var(--ease) backwards;
  }
  .analytics .trend-line {
    animation: trend-fade 0.55s var(--ease) backwards;
  }
  @keyframes trend-fade {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }
  .analytics .trend-cursor {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--line-strong);
    pointer-events: none;
  }
  .analytics .trend-dot {
    position: absolute;
    left: 50%;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    border: 2px solid var(--panel-raised);
    transform: translate(-50%, -50%);
    box-shadow: 0 0 0 1px var(--line-strong);
  }
  .analytics .trend-hitboxes {
    position: absolute;
    inset: 0;
    display: flex;
  }
  .analytics .trend-hitboxes > div {
    flex: 1;
    height: 100%;
  }
  .analytics .empty-banner {
    margin: 0;
    padding: 12px 14px;
    border: 1px dashed var(--line-strong);
    border-radius: 12px;
    font-size: 13px;
    color: var(--text-2);
    background: color-mix(in oklab, var(--panel) 50%, transparent);
  }
  @media (prefers-reduced-motion: reduce) {
    .analytics .cal-cell,
    .analytics .token-split-seg,
    .analytics .trend-area,
    .analytics .trend-line {
      animation: none;
      transition: none;
    }
  }
}
`;

/** Usage analytics dashboard: activity heatmap, streaks, token distribution, time-series trends, model throughput, and hourly patterns. */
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
  const online = report?.models.some((model) => model.cloud);
  const rangeLabel = RANGES.find(([id]) => id === range)?.[1] ?? '30 days';
  const hasActivity = Boolean(total && total.answers + total.read + total.written > 0);

  return (
    <div className="analytics custom-scroll" aria-busy={loading}>
      <style>{ANALYTICS_STYLES}</style>

      <div className="chips" role="group" aria-label="Time period">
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

      {report && total && (
        <>
          <dl className="tiles">
            {(
              [
                ['Answers', MessageSquareText, count(total.answers), change(total.answers, before?.answers) ?? (total.failed ? `${count(total.failed)} failed` : undefined)],
                ['Tokens', Binary, count(tokens(total) ?? 0), change(tokens(total) ?? 0, tokens(before))],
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

          <ActivityCalendar report={report} rangeLabel={rangeLabel} />

          {!hasActivity ? (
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
            <>
              <TokenSplit read={total.read} written={total.written} />

              <section>
                <header>
                  <div role="tablist" className="panel-tabs" aria-label="Metric">
                    {(Object.keys(MEASURES) as Measure[]).map((id) => (
                      <button key={id} type="button" role="tab" aria-selected={measure === id} onClick={() => setMeasure(id)}>
                        {MEASURES[id].label}
                      </button>
                    ))}
                  </div>
                  <div className="view-switch" role="group" aria-label="Visualization mode">
                    <button type="button" aria-pressed={view === 'columns'} onClick={() => setView('columns')} title="Stacked columns">
                      <BarChart3 size={13} aria-hidden />
                      <span>Bars</span>
                    </button>
                    <button type="button" aria-pressed={view === 'trend'} onClick={() => setView('trend')} title="Area trend">
                      <TrendingUp size={13} aria-hidden />
                      <span>Trend</span>
                    </button>
                    <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')} title="Data table">
                      <Table2 size={13} aria-hidden />
                      <span>Table</span>
                    </button>
                  </div>
                </header>

                {view === 'table' ? (
                  <div className="table-wrap custom-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Period</th>
                          <th scope="col">Local</th>
                          <th scope="col">Cloud</th>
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
                    {view === 'columns' ? (
                      <Columns report={report} measure={measure} />
                    ) : (
                      <TrendChart report={report} measure={measure} />
                    )}
                    <p className="chart-key">
                      <span>
                        <i data-where="local" /> Local
                      </span>
                      <span>
                        <i data-where="cloud" /> Cloud
                      </span>
                      <span className="sr-only">{label}</span>
                    </p>
                  </>
                )}
              </section>

              {report.models.length > 0 && (
                <section>
                  <h3>Models</h3>
                  <p>
                    Engine throughput uses reported generation duration. Stream throughput is client-observed and includes network latency. Unverified and legacy samples are excluded from speed rankings.
                  </p>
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
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                <BrandIcon of={model.model} size={18} />
                                <span>{nameOf(model.model)}</span>
                              </span>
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
                            {online && <td>{!model.cloud ? 'Free' : report.unpriced.includes(model.model) ? 'Unpriced' : money(model.cost)}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {total.answers > 0 && (
                <section>
                  <h3>Hourly Activity Pattern</h3>
                  <Hours hours={report.hours} />
                </section>
              )}
            </>
          )}
        </>
      )}

      <label className="setting">
        <span>
          Track local usage analytics
          <small>Counts and timing metrics only—never your prompts or responses. Stored locally on this device; temporary chats are excluded.</small>
        </span>
        <input type="checkbox" role="switch" checked={on} onChange={(event) => onSwitch(event.target.checked)} />
      </label>

      {report?.since && (
        <div className="form-actions">
          <a className="btn" href="/api/analytics.csv" download="u1-analytics.csv">
            <Download /> Export CSV
          </a>
          <button
            type="button"
            className="btn quiet"
            onClick={async () => {
              if (!(await sure('Clear all usage analytics?', 'Clear data', 'Your conversations will not be affected.'))) return;
              void api.clearAnalytics().then(
                () => {
                  setRound((prev) => prev + 1);
                  onToast('Analytics cleared', 'success');
                },
                (failure: Error) => onToast(failure.message, 'error'),
              );
            }}
          >
            <Trash2 /> Clear data
          </button>
        </div>
      )}
    </div>
  );
}
