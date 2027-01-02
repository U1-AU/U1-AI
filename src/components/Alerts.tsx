import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Bell, BellOff, CheckCircle2, Clock, Hand, Info } from 'lucide-react';
import { age } from '../lib/chatGroups';
import type { ToastItem } from './Overlays';

export interface AlertItem extends Omit<ToastItem, 'id'> {
  id: string | number;
  pending?: boolean;
  snooze?: () => void;
  at: number;
  seen: boolean;
}

const LOOK = {
  success: { tone: 'aqua', icon: CheckCircle2 },
  error: { tone: 'bad', icon: AlertCircle },
  info: { tone: 'iris', icon: Info },
} as const;

/** The bell. It keeps what the short messages said, for when nobody was looking. */
export function Alerts({ items, onSeen, onClear }: { items: AlertItem[]; onSeen: () => void; onClear: () => void }) {
  const [open, setOpen] = useState(false);
  const fresh = items.filter((item) => !item.seen).length;
  const close = () => setOpen(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div className="alerts" onKeyDown={(event) => {
      if (event.key !== 'Escape' || !open) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      trigger.current?.focus({ preventScroll: true });
    }}>
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-label={fresh ? `Alerts, ${fresh} new` : 'Alerts'}
        title="Alerts"
        onClick={() => {
          setOpen(!open);
          onSeen();
        }}
      >
        <Bell data-ringing={fresh > 0} />
        {fresh > 0 && <i>{fresh > 9 ? '9+' : fresh}</i>}
      </button>
      <AnimatePresence>
        {open && (
          <>
            <button type="button" className="ov-shade" aria-label="Close alerts" onClick={close} />
            <motion.div
              className="ov-surface ov-menu ov-alerts"
              role="dialog"
              aria-label="Alerts"
              initial={{ opacity: 0, y: -8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97, transition: { duration: 0.14 } }}
              transition={{ type: 'spring', stiffness: 500, damping: 34 }}
            >
              <header className="ov-menu-head">
                <strong>Alerts</strong>
                {items.length > 0 && <span className="ov-count num">{items.length}</span>}
                {items.length > 0 && (
                  <button type="button" className="ov-chip" onClick={onClear}>
                    Clear completed
                  </button>
                )}
              </header>
              {items.length ? (
                <ul className="ov-alert-list custom-scroll">
                  {items.map((item, index) => {
                    const look = item.pending ? { tone: 'ember', icon: Hand } : LOOK[item.kind];
                    const Icon = look.icon;
                    return (
                      <motion.li
                        key={item.id}
                        data-kind={item.kind}
                        data-seen={item.seen}
                        data-tone={look.tone}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(index, 8) * 0.025, duration: 0.2 }}
                      >
                        <button
                          type="button"
                          className="ov-alert"
                          disabled={!item.open}
                          onClick={() => {
                            close();
                            item.open?.();
                          }}
                        >
                          <span className="ov-alert-icon" aria-hidden="true">
                            <Icon />
                          </span>
                          <span className="ov-alert-text">
                            <span>{item.message}</span>
                            {item.pending && <small className="alert-pending">Approval required</small>}
                          </span>
                          <time>{age(item.at)}</time>
                        </button>
                        {item.snooze && (
                          <button className="ov-icon-btn alert-snooze" type="button" title="Snooze for one hour" aria-label="Snooze for one hour" onClick={item.snooze}>
                            <Clock />
                          </button>
                        )}
                      </motion.li>
                    );
                  })}
                </ul>
              ) : (
                <div className="ov-empty">
                  <span className="ov-tile" aria-hidden="true">
                    <BellOff />
                  </span>
                  <b>All caught up</b>
                  <p>Finished work, approvals and problems appear here.</p>
                </div>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
