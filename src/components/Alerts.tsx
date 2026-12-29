import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, Clock, X } from 'lucide-react';
import { age } from '../lib/chatGroups';
import type { ToastItem } from './Overlays';

export interface AlertItem extends Omit<ToastItem, 'id'> {
  id: string | number;
  pending?: boolean;
  snooze?: () => void;
  at: number;
  seen: boolean;
}

/** The bell. It keeps what the short messages said, for when nobody was looking. */
export function Alerts({ items, onSeen, onClear }: { items: AlertItem[]; onSeen: () => void; onClear: () => void }) {
  const [open, setOpen] = useState(false);
  const fresh = items.filter((item) => !item.seen).length;
  const close = () => setOpen(false);
  return (
    <div className="alerts" onKeyDown={(event) => event.key === 'Escape' && close()}>
      <button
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
            <button type="button" className="menu-shade" aria-label="Close alerts" onClick={close} />
            <motion.div className="alerts-list custom-scroll" role="dialog" aria-label="Alerts" initial={{ opacity: 0, y: -8, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.98 }} transition={{ duration: 0.18 }}>
              <header>
                <strong>Alerts</strong>
                {items.length > 0 && (
                  <button type="button" onClick={onClear}>
                    <X /> Clear completed
                  </button>
                )}
              </header>
              {items.length ? (
                <ul>
                  {items.map((item) => (
                    <li key={item.id} data-kind={item.kind} data-seen={item.seen}>
                      <div className="alert-row">
                      <button
                        type="button"
                        disabled={!item.open}
                        onClick={() => {
                          close();
                          item.open?.();
                        }}
                      >
                        <span>{item.message}</span>
                        <time>{age(item.at)}</time>
                      </button>
                      {item.snooze && <button className="alert-snooze" type="button" title="Snooze for one hour" aria-label="Snooze for one hour" onClick={item.snooze}><Clock /></button>}
                      </div>
                      {item.pending && <small className="alert-pending">Approval required</small>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Finished work, approvals and problems appear here.</p>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
