/** Numbers, words and calendar maths for the Analytics screen. Nothing here draws; the charts import it. */
import type { AnalyticsRange, AnalyticsReport, AnalyticsTotals } from '../../../shared/types';

export const RANGES: Array<[AnalyticsRange, string]> = [
  ['7', '7 days'],
  ['30', '30 days'],
  ['90', '13 weeks'],
  ['365', '12 months'],
];
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const whole = new Intl.NumberFormat();
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
export const count = (value: number) => (value < 10_000 ? whole : compact).format(value);
export const dollars = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' });
export const money = (value: number) => (value > 0 && value < 0.01 ? 'Under $0.01' : dollars.format(value));

export function time(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return `${Math.round(ms / 1000)} s`;
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** What the time-series charts can show. Each one has its own scale, so they are never drawn together. */
export const MEASURES = {
  answers: { label: 'Answers', of: (part: AnalyticsTotals) => part.answers, show: count, tick: count, unit: 1 },
  tokens: { label: 'Tokens', of: (part: AnalyticsTotals) => part.read + part.written, show: count, tick: count, unit: 1 },
  time: { label: 'Time working', of: (part: AnalyticsTotals) => part.ms, show: time, tick: time, unit: 60_000 },
  cost: { label: 'Cost', of: (part: AnalyticsTotals) => part.cost, show: money, tick: (value: number) => dollars.format(value), unit: 0.01 },
} as const;
export type Measure = keyof typeof MEASURES;
export type SeriesView = 'columns' | 'trend' | 'table';

/** A round number at or above the highest column, so that the scale has clean steps. */
export function ceiling(highest: number, unit: number): number {
  const value = Math.max(highest / unit, 2);
  const size = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 4, 6, 10].find((step) => step * size >= value) ?? 10) * size * unit;
}

export const from = (start: number, step: AnalyticsReport['step']) => {
  const date = new Date(start);
  if (step === 'month') return date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const day = date.toLocaleDateString(undefined, { weekday: step === 'day' ? 'short' : undefined, day: 'numeric', month: 'short' });
  return step === 'week' ? `Week of ${day}` : day;
};

const shortPeriod = (start: number, step: AnalyticsReport['step']) => {
  const date = new Date(start);
  if (step === 'month') return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  const day = date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return step === 'week' ? `Week of ${day}` : day;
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

export interface ActivitySummary {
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

export function computeActivitySummary(report: AnalyticsReport): ActivitySummary {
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

  const unitSingular = report.step === 'day' ? 'day' : report.step === 'week' ? 'week' : 'month';
  const unitPlural = report.step === 'day' ? 'days' : report.step === 'week' ? 'weeks' : 'months';
  const activeLabel = report.step === 'day' ? 'Days you used U1' : report.step === 'week' ? 'Weeks you used U1' : 'Months you used U1';
  const peakLabel = report.step === 'day' ? 'Busiest day' : report.step === 'week' ? 'Busiest week' : 'Busiest month';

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

export interface CalendarDay {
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

export function buildCalendar(report: AnalyticsReport): { weeks: CalendarDay[][]; monthLabels: string[] } {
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


export function change(now: number, before: number | undefined): string | undefined {
  if (!before || before === now) return undefined;
  const percent = Math.round((Math.abs(now - before) / before) * 100);
  if (!percent) return undefined;
  return percent > 900 ? 'Over 9 times the period before' : `${percent}% ${now > before ? 'more' : 'less'} than the period before`;
}
