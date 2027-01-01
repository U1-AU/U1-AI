/** The activity calendar: four streak numbers and a heatmap of every day in the period, readable by keyboard. */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { CalendarDays } from 'lucide-react';
import type { AnalyticsReport } from '../../../shared/types';
import { Panel, Stat } from '../../ui';
import { buildCalendar, computeActivitySummary, count, money, SHORT_DAYS, time, type CalendarDay } from './analyticsData';

const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export function ActivityCalendar({ report, rangeLabel }: { report: AnalyticsReport; rangeLabel: string }) {
  const { weeks, monthLabels } = useMemo(() => buildCalendar(report), [report]);
  const summary = useMemo(() => computeActivitySummary(report), [report]);
  const [active, setActive] = useState<{ col: number; row: number; cell: CalendarDay }>();
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    setActive(undefined);
  }, [report.range, report.step]);

  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, col: number, row: number) => {
    const move = ARROWS[event.key];
    if (!move) return;
    event.preventDefault();
    let nextCol = col + move[0];
    let nextRow = row + move[1];
    while (nextCol >= 0 && nextCol < weeks.length && nextRow >= 0 && nextRow < 7) {
      const candidate = weeks[nextCol]?.[nextRow];
      if (candidate?.inRange) {
        cellRefs.current.get(`${nextCol}-${nextRow}`)?.focus();
        setActive({ col: nextCol, row: nextRow, cell: candidate });
        return;
      }
      nextCol += move[0];
      nextRow += move[1];
    }
  };

  const activePct = summary.totalCount > 0 ? Math.round((summary.activeCount / summary.totalCount) * 100) : 0;
  const unit = (n: number) => `${count(n)} ${n === 1 ? summary.unitSingular : summary.unitPlural}`;
  // The grid's column count and the tip's place come from the data, so they travel as CSS variables.
  const grid = { '--weeks': weeks.length } as CSSProperties;
  const cell = active?.cell;

  return (
    <Panel
      icon={CalendarDays}
      title="Activity"
      className="an-calendar"
      action={<span className="an-panel-note">{report.step === 'day' ? 'Each square is a day' : report.step === 'week' ? 'Each square shows its week' : 'Each square shows its month'}</span>}
    >
      <div className="an-streaks" aria-label="Activity summary">
        <Stat label={summary.activeLabel} value={<>{count(summary.activeCount)}<span className="an-denom"> of {count(summary.totalCount)}</span></>} note={`${activePct}% of the period`} />
        <Stat label="Streak now" value={unit(summary.currentStreak)} note={summary.streakNote ?? 'No streak right now'} tone={summary.currentStreak > 0 ? 'aqua' : undefined} />
        <Stat label="Longest streak" value={unit(summary.longestStreak)} note={`Best in ${rangeLabel}`} />
        <Stat
          label={summary.peakLabel}
          value={summary.peak ? summary.peak.label : '–'}
          note={summary.peak ? `${count(summary.peak.answers)} ${summary.peak.answers === 1 ? 'answer' : 'answers'}, ${count(summary.peak.tokens)} tokens` : 'Nothing yet'}
        />
      </div>

      <div className="cal-heatmap" data-range={report.range} onPointerLeave={() => setActive(undefined)}>
        <div className="cal-scroll custom-scroll">
          <div className="cal-inner">
            <div className="cal-months" aria-hidden="true">
              <span className="cal-axis-spacer" />
              <div className="cal-month-track" style={grid}>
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
              <div className="cal-grid" role="grid" aria-label={`Activity for each day of the last ${rangeLabel}. Use the arrow keys to read each day.`} style={grid}>
                {weeks.map((week, colIdx) => (
                  <div key={colIdx} className="cal-col" role="rowgroup">
                    {week.map((day, rowIdx) => {
                      const posKey = `${colIdx}-${rowIdx}`;
                      if (!day.inRange) return <span key={day.key} className="cal-cell cal-cell-pad" data-level="0" aria-hidden="true" />;
                      const isSelected = cell?.key === day.key;
                      const isSameBucket = Boolean(cell?.isBucketed) && cell?.bucketStart === day.bucketStart && !isSelected;
                      const scope = day.isBucketed && day.periodLabel ? `${day.dateLabel} (${day.periodLabel})` : day.dateLabel;
                      const words = `${scope}: ${count(day.answers)} ${day.answers === 1 ? 'answer' : 'answers'}, ${count(day.tokens)} tokens, ${count(day.localAnswers)} on this computer, ${count(day.cloudAnswers)} online, cost ${money(day.cost)}`;
                      return (
                        <button
                          key={day.key}
                          ref={(node) => {
                            if (node) cellRefs.current.set(posKey, node);
                            else cellRefs.current.delete(posKey);
                          }}
                          type="button"
                          className="cal-cell"
                          data-level={day.level}
                          data-active={isSelected ? 'true' : undefined}
                          data-bucket-active={isSameBucket ? 'true' : undefined}
                          aria-label={words}
                          onPointerEnter={() => setActive({ col: colIdx, row: rowIdx, cell: day })}
                          onFocus={() => setActive({ col: colIdx, row: rowIdx, cell: day })}
                          onBlur={(event) => {
                            if (!event.currentTarget.closest('.cal-grid')?.contains(event.relatedTarget as Node | null)) setActive(undefined);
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

        {active && cell && (
          <div className="chart-tip cal-tip" role="status" style={{ '--at': (active.col + 0.5) / Math.max(1, weeks.length) } as CSSProperties}>
            <small className="cal-tip-date">
              {cell.dateLabel}
              {cell.isBucketed && cell.periodLabel ? `, ${cell.periodLabel}` : ''}
            </small>
            {cell.isBucketed && <span className="cal-tip-scope">{cell.bucketKind === 'week' ? 'Totals for the whole week' : 'Totals for the whole month'}</span>}
            <div className="cal-tip-row">
              <span>
                <b>{count(cell.answers)}</b> {cell.answers === 1 ? 'answer' : 'answers'}
              </span>
              <span>
                <b>{count(cell.tokens)}</b> tokens
              </span>
            </div>
            <div className="cal-tip-row">
              <span>
                <i data-where="local" />
                <b>{count(cell.localAnswers)}</b> on this computer
              </span>
              <span>
                <i data-where="cloud" />
                <b>{count(cell.cloudAnswers)}</b> online
              </span>
            </div>
            <div className="cal-tip-row cal-tip-cost">
              <span>
                Cost <b>{money(cell.cost)}</b>
              </span>
              {cell.ms > 0 && (
                <span>
                  Time <b>{time(cell.ms)}</b>
                </span>
              )}
            </div>
          </div>
        )}

        <div className="cal-footer">
          <span className="cal-footer-note">Darker squares mean more answers</span>
          <span className="cal-legend" aria-hidden="true">
            Less
            {([0, 1, 2, 3, 4] as const).map((level) => (
              <i key={level} className="cal-cell cal-legend-cell" data-level={level} />
            ))}
            More
          </span>
        </div>
      </div>
    </Panel>
  );
}
