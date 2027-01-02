/**
 * The parts the Models and Plugins pages are built from, so that a model, a plugin, a skill and a connector
 * all read the same way: a logo tile, a name, one line about it, a state and one thing to do.
 * The look lives in src/styles/prism/catalog.css.
 */
import { motion } from 'framer-motion';
import { useId, type ReactNode } from 'react';
import { LoaderCircle, Search as SearchIcon, X, type LucideIcon } from 'lucide-react';
import { Badge, Tabs } from '../../ui';
import { BrandIcon } from '../BrandIcon';
import { useReducedMotionPreference } from '../../lib/theme';
import { catalogPublisher } from '../../../shared/catalogPublisher';
import type { FitKind } from './discover';

type Tone = 'iris' | 'aqua' | 'ember' | 'good' | 'bad' | 'neutral';

const SPRING = { type: 'spring', stiffness: 460, damping: 36 } as const;

/** A whole catalogue page: tabs on a glass bar that stays, and the chosen tab below it. */
export function CatalogFrame<T extends string>({
  className,
  tabs,
  tab,
  onTab,
  label,
  children,
}: {
  className?: string;
  tabs: Array<{ id: T; label: string; icon?: LucideIcon; count?: number }>;
  tab: T;
  onTab: (tab: T) => void;
  label: string;
  children: ReactNode;
}) {
  const reduce=useReducedMotionPreference();
  return (
    <div className={['cat', className].filter(Boolean).join(' ')}>
      <div className="cat-bar">
        <Tabs value={tab} onChange={onTab} items={tabs} label={label} />
      </div>
      <motion.div key={tab} className="cat-scroll custom-scroll" role="tabpanel" initial={reduce?false:{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduce?0:0.28, ease: [0.16, 1, 0.3, 1] }}>
        {children}
      </motion.div>
    </div>
  );
}

/** A company's logo on a small white tile; the first letter when no logo fits. */
export function LogoTile({ of, size = 'm', fallback, letter }: { of: Array<string | undefined | null>; size?: 's' | 'm' | 'l' | 'xl'; fallback?: ReactNode; letter?: string }) {
  const icon = { s: 14, m: 18, l: 24, xl: 30 }[size];
  const initial = (letter ?? of.find(Boolean) ?? '?').replace(/^[^a-z0-9]+/i, '').charAt(0).toUpperCase() || '?';
  return (
    <span className="cat-logo" data-size={size} aria-hidden="true">
      <BrandIcon of={of} size={icon} fallback={<span className="cat-logo-none">{fallback ?? initial}</span>} />
    </span>
  );
}

/** Real publisher logo for known source owners; an explicit source mark or native icon otherwise. */
export function SourceLogoTile({source,size='l',fallback}: {source?:string;size?:'s'|'m'|'l'|'xl';fallback?:ReactNode}) {
  const publisher=catalogPublisher(source);
  const icon={s:14,m:18,l:24,xl:30}[size];
  return <span className="cat-logo" data-size={size} role="img" aria-label={publisher?.label??'Local or unknown publisher'} title={publisher?.label??'Local or unknown publisher'}>
    <BrandIcon of={undefined} slug={publisher?.mark} size={icon} fallback={<span className="cat-logo-none">{fallback??(publisher?'GH':'U1')}</span>}/>
  </span>;
}

/** A search field with its icon, a spinner while it looks, and a way to clear it. */
export function SearchField({
  label,
  placeholder,
  value,
  onChange,
  busy,
  children,
  onSubmit,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  busy?: boolean;
  /** Buttons at the end of the field */
  children?: ReactNode;
  onSubmit?: () => void;
}) {
  const field = (
    <span className="cat-search">
      <SearchIcon aria-hidden="true" />
      <input type="search" aria-label={label} spellCheck={false} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />
      {busy && <LoaderCircle className="cat-spin" aria-hidden="true" />}
      {value && !busy && (
        <button type="button" className="cat-search-clear" aria-label="Clear search" onClick={() => onChange('')}>
          <X />
        </button>
      )}
    </span>
  );
  if (!onSubmit && !children) return <div className="cat-searchbar">{field}</div>;
  return (
    <form
      className="cat-searchbar"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit?.();
      }}
    >
      {field}
      {children}
    </form>
  );
}

/** A row of choices, one or several of them on. The highlight slides to the one picked. */
export function Pills<T extends string>({
  label,
  items,
  value,
  onChange,
  size,
}: {
  label: string;
  items: Array<{ id: T; label: ReactNode; logo?: string; kind?: string; title?: string }>;
  /** The id that is on, or the ids that are on */
  value: T | T[];
  onChange: (id: T) => void;
  size?: 's';
}) {
  const group = useId();
  const reduce=useReducedMotionPreference();
  const on = (id: T) => (Array.isArray(value) ? value.includes(id) : value === id);
  return (
    <div className="cat-pills" role="group" aria-label={label} data-size={size}>
      {items.map((item) => (
        <button key={item.id} type="button" aria-pressed={on(item.id)} data-kind={item.kind} title={item.title} onClick={() => onChange(item.id)}>
          {on(item.id) && !Array.isArray(value) && <motion.span layoutId={`pill-${group}`} className="cat-pill-glow" transition={reduce?{duration:0}:SPRING} />}
          {item.logo && <BrandIcon of={item.logo} size={14} />}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}

const FIT_TONE: Record<FitKind, Tone> = { fits: 'aqua', tight: 'ember', too_large: 'bad', cloud: 'neutral', unknown:'neutral' };

/** How well a model fits this computer's memory. */
export function Fit({ kind, label }: { kind: FitKind; label: string }) {
  return (
    <Badge tone={FIT_TONE[kind]} dot={kind !== 'cloud' && kind !== 'unknown'}>
      {label}
    </Badge>
  );
}

/** A ring that fills while something downloads. */
export function DownloadRing({ percent, label, size = 34 }: { percent: number; label: string; size?: number }) {
  const r = 15.5;
  const length = 2 * Math.PI * r;
  const share = Math.max(0, Math.min(100, percent)) / 100;
  return (
    <span className="ui-ring cat-download" data-tone="aqua" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} style={{ width: size, height: size }}>
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r={r} className="ui-ring-track" />
        <circle cx="18" cy="18" r={r} className="ui-ring-fill" strokeDasharray={length} strokeDashoffset={length * (1 - share)} />
      </svg>
      <span className="ui-ring-inner">{Math.round(percent)}</span>
    </span>
  );
}

/** A thin bar for a score out of a hundred. */
export function Meter({ label, value, lead }: { label: string; value: number; lead?: boolean }) {
  return (
    <span className="cat-meter" data-lead={lead || undefined}>
      <span className="cat-meter-label">{label}</span>
      <span className="cat-meter-track" aria-hidden="true">
        <i style={{ transform: `scaleX(${Math.max(0, Math.min(100, value)) / 100})` }} />
      </span>
      <span className="cat-meter-value num" aria-label={value > 0 ? `${label} ${value} of 100` : `${label} unknown`}>
        {value > 0 ? value : '–'}
      </span>
    </span>
  );
}

/** A part of a page: a heading, a short line under it, and room for an action. */
export function Section({ title, note, action, children, className }: { title?: ReactNode; note?: ReactNode; action?: ReactNode; children?: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section className={['cat-section', className].filter(Boolean).join(' ')} aria-labelledby={title ? id : undefined}>
      {(title || action) && (
        <header className="cat-section-head">
          <div>
            {title && <h3 id={id}>{title}</h3>}
            {note && <p>{note}</p>}
          </div>
          {action && <div className="cat-section-action">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/**
 * One thing in a catalogue: a model to get, a plugin, a skill, a bot, a connector or an app.
 * The logo and name lead, one line says what it is, and the foot holds its state and its one action.
 */
export function Card({
  logo,
  title,
  by,
  side,
  badges,
  children,
  facts,
  actions,
  foot,
  index = 0,
  on,
  selected,
  className,
  as = 'li',
  more,
}: {
  logo: ReactNode;
  title: ReactNode;
  by?: ReactNode;
  /** Top right: a switch, a trend, a state */
  side?: ReactNode;
  badges?: ReactNode;
  children?: ReactNode;
  facts?: ReactNode;
  actions?: ReactNode;
  /** A quiet line under the actions */
  foot?: ReactNode;
  index?: number;
  on?: boolean;
  selected?: boolean;
  className?: string;
  as?: 'li' | 'article';
  /** Shown below everything when the card is opened */
  more?: ReactNode;
}) {
  const reduce=useReducedMotionPreference();
  const Tag = as === 'li' ? motion.li : motion.article;
  return (
    <Tag
      className={['cat-card', className].filter(Boolean).join(' ')}
      data-on={on === undefined ? undefined : on}
      data-selected={selected || undefined}
      initial={reduce?false:{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduce?{duration:0}:{ ...SPRING, delay: Math.min(index, 14) * 0.025 }}
    >
      <header className="cat-card-head">
        {logo}
        <span className="cat-card-name">
          <b>{title}</b>
          {by && <small>{by}</small>}
        </span>
        {side && <span className="cat-card-side">{side}</span>}
      </header>
      {badges && <div className="cat-card-badges">{badges}</div>}
      {children && <div className="cat-card-body">{children}</div>}
      {facts && <div className="cat-card-facts">{facts}</div>}
      {(actions || foot) && (
        <footer className="cat-card-foot">
          {actions && <span className="cat-card-actions">{actions}</span>}
          {foot && <small className="cat-card-note">{foot}</small>}
        </footer>
      )}
      {more}
    </Tag>
  );
}

/** A grid of cards. */
export function Grid({ children, busy, label, className, wide }: { children: ReactNode; busy?: boolean; label?: string; className?: string; wide?: boolean }) {
  return (
    <ul className={['cat-grid', className].filter(Boolean).join(' ')} aria-busy={busy || undefined} aria-label={label} data-wide={wide || undefined}>
      {children}
    </ul>
  );
}

/** Grey shapes where cards are about to appear. */
export function Placeholders({ count = 6, tall }: { count?: number; tall?: boolean }) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="cat-card cat-ghost" data-tall={tall || undefined} aria-hidden="true">
          <span />
          <span />
          <span />
        </li>
      ))}
    </>
  );
}

/** A small live dot with its word: aqua for working or ready. */
export function Live({ children, tone = 'aqua' }: { children: ReactNode; tone?: Tone }) {
  return (
    <span className="cat-live" data-tone={tone}>
      <i aria-hidden="true" />
      {children}
    </span>
  );
}

/** A quiet line of text: what a list is, or why it is empty. */
export function Note({ children, alert }: { children: ReactNode; alert?: boolean }) {
  return (
    <p className="cat-note" role={alert ? 'alert' : undefined} data-alert={alert || undefined}>
      {children}
    </p>
  );
}

/** A toolbar above a list: usually search, then buttons. */
export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="cat-toolbar">{children}</div>;
}
