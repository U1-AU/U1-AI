/** Small parts every Mission Control tab shares: the card, the refresh button and the status tiles. */
import type { ReactNode } from 'react';
import { RefreshCw, type LucideIcon } from 'lucide-react';
import { Panel } from '../../ui';

type Tone = 'iris' | 'aqua' | 'ember' | 'good' | 'bad' | 'neutral';

/** A Mission Control card: the shared Panel with a line under the title that says what it is for. */
export function Card({
  icon,
  title,
  desc,
  action,
  tone,
  live,
  wide,
  children,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  desc?: ReactNode;
  action?: ReactNode;
  tone?: Tone;
  live?: boolean;
  /** Spans every column of the grid it sits in. */
  wide?: boolean;
  children?: ReactNode;
}) {
  return (
    <Panel icon={icon} title={title} action={action} tone={tone} live={live} className={wide ? 'mc-card mc-card-wide' : 'mc-card'} as="article">
      {desc && <p className="mc-card-desc">{desc}</p>}
      {children}
    </Panel>
  );
}

/** A small button that loads something again, turning while it does. */
export function RefreshButton({ busy, onClick, label = 'Refresh' }: { busy: boolean; onClick: () => void; label?: string }) {
  return (
    <button type="button" className="mc-btn mc-btn-sm" onClick={onClick} disabled={busy}>
      <RefreshCw size={12} aria-hidden="true" className={busy ? 'mc-spin' : undefined} />
      {label}
    </button>
  );
}

/** One tile in the status strip at the top of Mission Control. */
export function StatusTile({
  icon: Icon,
  label,
  value,
  note,
  tone,
  live,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  note?: ReactNode;
  tone?: Tone;
  live?: boolean;
}) {
  return (
    <div className="mc-tile" data-tone={tone}>
      <span className="mc-tile-icon" aria-hidden="true">
        <Icon />
        {live && <i className="mc-tile-pulse" />}
      </span>
      <span className="mc-tile-text">
        <span className="mc-tile-label">{label}</span>
        <b className={typeof value === 'number' ? 'mc-tile-value num' : 'mc-tile-value'}>{value}</b>
        {note && <small className="mc-tile-note">{note}</small>}
      </span>
    </div>
  );
}
