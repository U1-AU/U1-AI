import { useId } from 'react';
import { MARK_LINES, MARK_WIDTH, MARK_SILHOUETTE } from '../lib/logo';

/** A solid ribbon at small sizes; the larger artwork keeps its light-line detail. */
export function U1Logo({ size = 34, ready = true }: { size?: number; ready?: boolean }) {
  const id = useId();
  const compact = size <= 32;
  return (
    <svg className={`u1-logo${ready ? ' is-ready' : ' is-loading'}`} width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="U1 AI">
      <defs>
        <linearGradient id={id} x1="14" y1="6" x2="34" y2="60" gradientUnits="userSpaceOnUse">
          {[0, 1, 2, 3].map((stop) => <stop key={stop} offset={stop / 3} />)}
        </linearGradient>
      </defs>
      {compact ? <path className="compact-mark" fill={`url(#${id})`} d={MARK_SILHOUETTE} /> : (
        <g stroke={`url(#${id})`} strokeWidth={MARK_WIDTH}>
          {MARK_LINES.map((d) => <path key={d} d={d} />)}
        </g>
      )}
    </svg>
  );
}
