/**
 * U1 Prism: the small set of parts every screen is built from.
 * Each one is plain markup with a class from src/styles/prism/primitives.css, so screens stay consistent
 * and a change to the look happens in one place.
 */
import { motion } from 'framer-motion';
import { useId, type CSSProperties, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

type Tone = 'iris' | 'aqua' | 'ember' | 'good' | 'bad' | 'neutral';

/** A glass surface with an optional header: the card every page and widget uses. */
export function Panel({
  title,
  icon: Icon,
  tone,
  action,
  children,
  className,
  as: Tag = 'section',
  style,
  live,
}: {
  title?: ReactNode;
  icon?: LucideIcon;
  tone?: Tone;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article' | 'aside';
  style?: CSSProperties;
  /** Something in it is happening now: the prism edge turns. */
  live?: boolean;
}) {
  const id = useId();
  return (
    <Tag className={['ui-panel', live && 'prism-edge', className].filter(Boolean).join(' ')} data-tone={tone} data-live={live || undefined} aria-labelledby={title ? id : undefined} style={style}>
      {(title || action) && (
        <header className="ui-panel-head">
          {Icon && (
            <span className="ui-panel-icon" aria-hidden="true">
              <Icon />
            </span>
          )}
          {title && <h2 id={id}>{title}</h2>}
          {action && <div className="ui-panel-action">{action}</div>}
        </header>
      )}
      {children}
    </Tag>
  );
}

/** A short coloured label: a state, a count or a kind. */
export function Badge({ tone = 'neutral', children, dot }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className="ui-badge" data-tone={tone}>
      {dot && <i aria-hidden="true" />}
      {children}
    </span>
  );
}

/** One number with what it counts. */
export function Stat({ label, value, note, tone }: { label: ReactNode; value: ReactNode; note?: ReactNode; tone?: Tone }) {
  return (
    <div className="ui-stat" data-tone={tone}>
      <span className="ui-stat-label">{label}</span>
      <b className="ui-stat-value num">{value}</b>
      {note && <small>{note}</small>}
    </div>
  );
}

/** A ring that fills: memory, storage, a download. Share is 0 to 1. */
export function Ring({ share, size = 44, label, children, tone }: { share: number; size?: number; label: string; children?: ReactNode; tone?: Tone }) {
  const r = 15.5;
  const length = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, share));
  const autoTone: Tone = tone ?? (clamped > 0.93 ? 'bad' : clamped > 0.82 ? 'ember' : 'aqua');
  return (
    <span className="ui-ring" data-tone={autoTone} style={{ width: size, height: size }} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamped * 100)}>
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r={r} className="ui-ring-track" />
        <circle cx="18" cy="18" r={r} className="ui-ring-fill" strokeDasharray={length} strokeDashoffset={length * (1 - clamped)} />
      </svg>
      {children && <span className="ui-ring-inner">{children}</span>}
    </span>
  );
}

/** A small line chart of recent values, with a soft fill under it. */
export function Sparkline({ values, max, label, height = 36 }: { values: number[]; max?: number; label: string; height?: number }) {
  const id = useId().replace(/:/g, '');
  if (values.length < 2) return <span className="ui-spark ui-spark-empty" style={{ height }} aria-label={label} role="img" />;
  const top = max ?? Math.max(1, ...values);
  const points = values.map((value, index) => `${(index / (values.length - 1)) * 100},${31 - Math.min(1, value / top) * 29}`);
  return (
    <svg className="ui-spark" viewBox="0 0 100 32" preserveAspectRatio="none" style={{ height }} role="img" aria-label={label}>
      <defs>
        <linearGradient id={`spark-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.32" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,32 ${points.join(' ')} 100,32`} fill={`url(#spark-${id})`} />
      <polyline points={points.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Tabs with a highlight that slides to the chosen one. */
export function Tabs<T extends string>({
  value,
  onChange,
  items,
  label,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  items: Array<{ id: T; label: ReactNode; icon?: LucideIcon; count?: number }>;
  label: string;
  className?: string;
}) {
  const group = useId();
  return (
    <div className={['ui-tabs', className].filter(Boolean).join(' ')} role="tablist" aria-label={label}>
      {items.map(({ id, label: text, icon: Icon, count }) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onChange(id)}>
          {value === id && <motion.span layoutId={`tab-${group}`} className="ui-tabs-glow" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
          {Icon && <Icon aria-hidden="true" />}
          <span>{text}</span>
          {count !== undefined && count > 0 && <span className="ui-tabs-count num">{count}</span>}
        </button>
      ))}
    </div>
  );
}

/** An on and off switch with its words beside it. */
export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (on: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return (
    <label className="ui-toggle" data-disabled={disabled || undefined}>
      <span className="ui-toggle-text">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

/** What an empty place says, and the one thing to do next. */
export function Empty({ icon: Icon, title, children, action }: { icon?: LucideIcon; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="ui-empty">
      {Icon && (
        <span className="ui-empty-icon" aria-hidden="true">
          <Icon />
        </span>
      )}
      <b>{title}</b>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/** The title of a page or a big section, with a line under it and room for actions. */
export function PageHead({ title, children, actions }: { title: ReactNode; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="ui-page-head">
      <div>
        <h1 className="display">{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {actions && <div className="ui-page-actions">{actions}</div>}
    </header>
  );
}
