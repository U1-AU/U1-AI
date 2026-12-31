import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { X } from 'lucide-react';
import { reducedMotion } from '../../lib/theme';

/** How long a sheet takes to leave, so its close can be seen. */
const LEAVE_MS = 150;

/** Plays the leaving motion, then closes. Closes at once when motion is reduced. */
export function useLeave(onClose: () => void) {
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const leave = useCallback(() => {
    if (timer.current !== undefined) return;
    if (reducedMotion()) return latest.current();
    setLeaving(true);
    timer.current = window.setTimeout(() => latest.current(), LEAVE_MS);
  }, []);
  return { leaving, leave };
}

interface SheetProps {
  /** Words for the title bar */
  title: ReactNode;
  /** The icon beside the title */
  icon?: LucideIcon;
  /** One line under the title */
  about?: ReactNode;
  /** Width: s for a question, m for a form, l for work, xl for two columns */
  size?: 's' | 'm' | 'l' | 'xl';
  className?: string;
  /** What the close button says to a screen reader and on hover */
  closeLabel?: string;
  /** Clicking the shade around the sheet closes it. Off where closing loses work. */
  shadeCloses?: boolean;
  /** The element that takes the keyboard when the sheet opens */
  focus?: string;
  /** Renders the sheet's content as a form */
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  footer?: ReactNode;
  children?: ReactNode;
  onClose: () => void;
}

/** A modal sheet of glass in the middle of the window: a title bar, its content and a footer. */
export function Sheet({ title, icon: Icon, about, size = 'm', className, closeLabel = 'Close', shadeCloses = false, focus, onSubmit, footer, children, onClose }: SheetProps) {
  const titleId = useId();
  const { leaving, leave } = useLeave(onClose);
  const content = (
    <>
        <header className="ov-sheet-head">
          {Icon && (
            <span className="ov-tile" aria-hidden="true">
              <Icon />
            </span>
          )}
          <div className="ov-sheet-title">
            <h2 id={titleId}>{title}</h2>
            {about && <p>{about}</p>}
          </div>
          <button type="button" className="ov-icon-btn" aria-label={closeLabel} title={closeLabel} onClick={leave}>
            <X />
          </button>
        </header>
        {children}
        {footer && <footer className="ov-sheet-foot">{footer}</footer>}
    </>
  );
  return (
    <dialog
      className={['ov-surface ov-sheet', className].filter(Boolean).join(' ')}
      data-size={size}
      data-leaving={leaving || undefined}
      aria-labelledby={titleId}
      ref={(node) => {
        if (!node || node.open) return;
        node.showModal();
        if (focus) node.querySelector<HTMLElement>(focus)?.focus();
      }}
      onCancel={(event) => {
        event.preventDefault();
        leave();
      }}
      onClick={(event) => shadeCloses && event.target === event.currentTarget && leave()}
    >
      {onSubmit ? (
        <form className="ov-sheet-body" onSubmit={onSubmit}>
          {content}
        </form>
      ) : (
        <div className="ov-sheet-body">{content}</div>
      )}
    </dialog>
  );
}
