import { useEffect, useId, useRef, useState } from 'react';
import { drawLogo, logoPixels, MARK_LINES, MARK_WIDTH } from '../lib/logo';

/** The small logo. Light runs through it, and runs faster while U1 works. */
export function U1Logo({ size = 34 }: { size?: number }) {
  const id = useId();
  return (
    <svg className="u1-logo" width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="U1 AI">
      <defs>
        <linearGradient id={id} x1="14" y1="6" x2="34" y2="60" gradientUnits="userSpaceOnUse">
          {[0, 1, 2, 3].map((stop) => (
            <stop key={stop} offset={stop / 3} />
          ))}
        </linearGradient>
      </defs>
      <g stroke={`url(#${id})`} strokeWidth={MARK_WIDTH}>
        {MARK_LINES.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <g className="spark" strokeWidth={MARK_WIDTH}>
        {MARK_LINES.map((d) => (
          <path key={d} d={d} pathLength={100} />
        ))}
      </g>
    </svg>
  );
}

const DRAW_MS = 1300;
const STAY_MS = 2100;
const SEEN = 'u1-opened';

/** The logo draws itself once when U1 opens. It never blocks what is under it. */
export function OpeningLogo() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [shown, setShown] = useState(() => {
    try {
      return !sessionStorage.getItem(SEEN) && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!shown || !canvas || !ctx) return;
    canvas.width = canvas.height = logoPixels(canvas.clientWidth);
    const light = document.documentElement.dataset.theme === 'light';
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const past = Math.max(0, now - start);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawLogo(ctx, canvas.width, 1 + past / 700, { drawn: past / DRAW_MS, energy: Math.max(0, 1 - past / DRAW_MS), light });
      if (past < STAY_MS) frame = requestAnimationFrame(tick);
      else setShown(false);
    };
    frame = requestAnimationFrame(tick);
    // Saved after it began, because React runs this twice while developing.
    const saved = setTimeout(() => sessionStorage.setItem(SEEN, '1'), 200);
    // A window that opens in the background draws no frames.
    const late = setTimeout(() => setShown(false), STAY_MS + 900);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(saved);
      clearTimeout(late);
    };
  }, [shown]);
  if (!shown) return null;
  return (
    <div className="opening" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
