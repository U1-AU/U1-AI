import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion, type PanInfo } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';
import { X } from 'lucide-react';

/**
 * Every short message, warning and notice floats in one stack in the lower right corner of the window,
 * newest at the bottom. The stack rises above the message box when the two would meet, so it never covers it.
 */
const GAP = 18;
const AVOID = '.composer-ring, [data-composer]';

let host: HTMLDivElement | null = null;
let users = 0;
let timer: number | undefined;

function lift() {
  if (!host) return;
  const stack = host.getBoundingClientRect();
  const composer = document.querySelector<HTMLElement>(AVOID)?.getBoundingClientRect();
  let rise = 0;
  if (composer && stack.height > 0 && composer.width > 0) {
    const left = window.innerWidth - GAP - stack.width;
    const top = window.innerHeight - GAP - stack.height;
    if (composer.right > left && composer.bottom > top) rise = Math.max(0, window.innerHeight - composer.top + 10 - GAP);
  }
  host.style.setProperty('--ov-lift', `${Math.round(rise)}px`);
}

function useHost() {
  const [node, setNode] = useState<HTMLDivElement | null>(host);
  useEffect(() => {
    if (!host) {
      host = document.createElement('div');
      host.className = 'ov-notices';
      document.body.append(host);
    }
    users += 1;
    if (users === 1) timer = window.setInterval(lift, 600);
    setNode(host);
    lift();
    return () => {
      users -= 1;
      if (users > 0) return;
      window.clearInterval(timer);
      host?.remove();
      host = null;
    };
  }, []);
  return node;
}

/** A group of notices in the shared stack. `label` names it for screen readers. */
export function NoticeLayer({ label, children, live = 'polite', className }: { label: string; children: ReactNode; live?: 'polite' | 'off'; className?: string }) {
  const node = useHost();
  if (!node) return null;
  return createPortal(
    <div className={['ov-notice-group', className].filter(Boolean).join(' ')} role="status" aria-live={live} aria-label={label}>
      {children}
    </div>,
    node,
  );
}

export type NoticeTone = 'iris' | 'aqua' | 'ember' | 'bad' | 'neutral';

/** One card in the stack: what happened, what you can do about it, and a way to put it away. */
export function Notice({
  tone = 'neutral',
  icon: Icon,
  title,
  children,
  actions,
  onDismiss,
  dismissLabel = 'Dismiss',
  live,
  className,
}: {
  tone?: NoticeTone;
  icon?: LucideIcon;
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  /** Something in it is moving now, such as a download */
  live?: boolean;
  className?: string;
}) {
  const swipe = (_: unknown, info: PanInfo) => {
    if (onDismiss && (info.offset.x > 90 || info.velocity.x > 600)) onDismiss();
  };
  return (
    <motion.div
      layout
      className={['ov-notice', className].filter(Boolean).join(' ')}
      data-tone={tone}
      data-live={live || undefined}
      initial={{ opacity: 0, y: 18, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1, x: 0 }}
      exit={{ opacity: 0, x: 40, scale: 0.96, transition: { duration: 0.18 } }}
      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
      drag={onDismiss ? 'x' : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={{ left: 0.05, right: 0.6 }}
      onDragEnd={swipe}
    >
      {Icon && (
        <span className="ov-notice-icon" aria-hidden="true">
          <Icon />
        </span>
      )}
      <div className="ov-notice-text">
        {title && <strong>{title}</strong>}
        {children}
      </div>
      {actions && <div className="ov-notice-actions">{actions}</div>}
      {onDismiss && (
        <button type="button" className="ov-icon-btn ov-notice-close" aria-label={dismissLabel} title={dismissLabel} onClick={onDismiss}>
          <X />
        </button>
      )}
    </motion.div>
  );
}
