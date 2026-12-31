/** The charts on the Analytics screen: tokens read and written, columns over time and a smooth trend line. */
import { useId, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Binary } from 'lucide-react';
import type { AnalyticsReport } from '../../../shared/types';
import { Panel } from '../../ui';
import { ceiling, count, from, MEASURES, type Measure } from './analyticsData';

export function TokenSplit({ read, written }: { read: number; written: number }) {
  const total = read + written;
  const readPct = total > 0 ? Math.round((read / total) * 1000) / 10 : 0;
  const writtenPct = total > 0 ? Math.max(0, Math.round((100 - readPct) * 10) / 10) : 0;
  const ratio = read > 0 && written > 0 ? `${(read / written).toFixed(1)} read for each one written` : `${count(total)} in all`;

  return (
    <Panel icon={Binary} title="Tokens read and written" className="an-tokens" action={<span className="an-panel-note">{ratio}</span>}>
      <div
        className="token-split-track"
        role="img"
        aria-label={`${count(read)} tokens read (${readPct}%) and ${count(written)} tokens written (${writtenPct}%).`}
        style={{ '--read': readPct / 100 } as CSSProperties}
      >
        {total > 0 ? (
          <>
            {read > 0 && <span className="token-split-seg" data-kind="input" />}
            {written > 0 && <span className="token-split-seg" data-kind="output" />}
          </>
        ) : (
          <span className="token-split-empty" />
        )}
      </div>
      <div className="token-split-legend">
        <div>
          <span><i data-kind="input" /> Read</span>
          <b className="num">{count(read)}</b>
          <small className="num">{readPct.toFixed(1)}%</small>
        </div>
        <div>
          <span><i data-kind="output" /> Written</span>
          <b className="num">{count(written)}</b>
          <small className="num">{writtenPct.toFixed(1)}%</small>
        </div>
      </div>
    </Panel>
  );
}

export function Columns({ report, measure }: { report: AnalyticsReport; measure: Measure }) {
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
        <span key={share} className="columns-line" style={{ '--y': share } as CSSProperties}>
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
              (where) => of(item[where]) > 0 && <i key={where} data-where={where} style={{ '--h': of(item[where]) / top } as CSSProperties} />,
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
              <b>{show(of(shown[where]))}</b> {where === 'local' ? 'On this computer' : 'Online'}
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

export function TrendChart({ report, measure }: { report: AnalyticsReport; measure: Measure }) {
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
      aria-label={`${label} over time, as a line. Use the left and right arrows to read each point.`}
      onKeyDown={move}
      onFocus={() => setActive((at) => at ?? steps.length - 1)}
      onBlur={() => setActive(undefined)}
      onPointerLeave={() => setActive(undefined)}
    >
      {[1, 0.5, 0].map((share) => (
        <span key={share} className="columns-line" style={{ '--y': share } as CSSProperties}>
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
            strokeWidth="2"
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
            strokeWidth="2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      {active !== undefined && (
        <div className="trend-cursor" style={{ '--x': activePctX / 100 } as CSSProperties} aria-hidden="true">
          {hasCloud && cloudVals[active] > 0 && (
            <span className="trend-dot" data-where="cloud" style={{ '--y': activeTotalPctY / 100 } as CSSProperties} />
          )}
          <span className="trend-dot" data-where="local" style={{ '--y': activeLocalPctY / 100 } as CSSProperties} />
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
            <b>{show(totalVals[active])}</b> in all
          </span>
          {(['local', 'cloud'] as const).map((where) => (
            <span key={where}>
              <i data-where={where} />
              <b>{show(of(shown[where]))}</b> {where === 'local' ? 'On this computer' : 'Online'}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
