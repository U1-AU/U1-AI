import { useEffect, useState } from 'react';

/** A bar with a known percentage, or one that only shows that work goes on. */
export function ProgressBar({ percent, label }: { percent?: number; label: string }) {
  return (
    <span className="bar" role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} data-unknown={percent === undefined}>
      <i style={percent === undefined ? undefined : { transform: `scaleX(${percent / 100})` }} />
    </span>
  );
}

export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  return <time>{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</time>;
}
