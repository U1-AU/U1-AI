/**
 * The small set of parts every page of Settings is built from, so each page reads the same way:
 * a card with a title, and rows that each say what they do on the left and hold their control on the right.
 */
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Panel, Toggle } from '../../ui';

/** A card on a settings page. Its direct children are its rows, which the search can show or hide one by one. */
export function Card({ title, icon, action, children, className }: { title?: ReactNode; icon?: LucideIcon; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Panel title={title} icon={icon} action={action} className={['st-card', className].filter(Boolean).join(' ')}>
      {children}
    </Panel>
  );
}

/**
 * One setting: what it does and its control. A row with a single field is a label, so a click on its words
 * reaches the field; a row that holds buttons or several controls is a plain block.
 */
export function Row({ label, hint, children, as = 'label', wide }: { label: ReactNode; hint?: ReactNode; children?: ReactNode; as?: 'label' | 'div'; wide?: boolean }) {
  const Tag = as;
  return (
    <Tag className="st-row" data-wide={wide || undefined}>
      <span className="st-row-text">
        <span className="st-row-label">{label}</span>
        {hint && <small>{hint}</small>}
      </span>
      {children && <span className="st-row-control">{children}</span>}
    </Tag>
  );
}

/** An on and off row. */
export function Switch({ label, hint, checked, onChange, disabled }: { label: ReactNode; hint?: ReactNode; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return <Toggle label={label} hint={hint} checked={checked} disabled={disabled} onChange={onChange} />;
}

/** A line of plain words inside a card: what a list holds, why something is off, what just happened. */
export function Note({ children, tone, role }: { children: ReactNode; tone?: 'bad' | 'good' | 'ember'; role?: 'status' | 'alert' }) {
  return (
    <p className="st-note" data-tone={tone} role={role}>
      {children}
    </p>
  );
}

/** A list of things with actions, such as memories, documents or paired phones. */
export function Items({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <ul className="st-items" aria-label={label}>
      {children}
    </ul>
  );
}

export function Item({ title, note, children, icon }: { title: ReactNode; note?: ReactNode; children?: ReactNode; icon?: ReactNode }) {
  return (
    <li className="st-item">
      {icon && (
        <span className="st-item-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="st-item-text">
        <span>{title}</span>
        {note && <small>{note}</small>}
      </span>
      {children && <span className="st-item-actions">{children}</span>}
    </li>
  );
}

/** Buttons under a form or a list. */
export function Actions({ children }: { children: ReactNode }) {
  return <div className="st-actions">{children}</div>;
}

/** A labelled field in a form: words above, the field, and a helper line under it. */
export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="st-field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

/** A part of a card that folds open, for long lists and rarely used forms. */
export function Fold({ title, count, children, open }: { title: ReactNode; count?: number; children: ReactNode; open?: boolean }) {
  return (
    <details className="st-fold" open={open}>
      <summary>
        <span>{title}</span>
        {count ? <span className="st-count num">{count}</span> : null}
      </summary>
      <div className="st-fold-body">{children}</div>
    </details>
  );
}
