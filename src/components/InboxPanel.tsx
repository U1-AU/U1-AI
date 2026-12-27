import { AnimatePresence, motion } from 'framer-motion';
import { CalendarClock, Check, CircleAlert, Hand, Hammer, OctagonX, Telescope } from 'lucide-react';
import { money } from '../../shared/prices';
import type { InboxItem } from '../../shared/types';
import { age } from '../lib/chatGroups';
import type { useInbox } from '../lib/useInbox';

const ICONS = { approval: Hand, task: CalendarClock, work: Hammer, research: Telescope };

function Entry({ item, onOpen, onDone }: { item: InboxItem; onOpen: () => void; onDone?: () => void }) {
  const Icon = item.failed ? CircleAlert : ICONS[item.kind];
  return (
    <motion.li layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.2 }} data-kind={item.failed ? 'failed' : item.kind}>
      <button type="button" onClick={onOpen}>
        <Icon />
        <span>
          <b>{item.title}</b>
          <small>{item.about}</small>
        </span>
        <time>{age(item.at)}</time>
      </button>
      {onDone && (
        <button type="button" className="inbox-done" aria-label={`Mark ${item.title} as done`} title="Done" onClick={onDone}>
          <Check />
        </button>
      )}
    </motion.li>
  );
}

/** One place for everything that U1 finished or waits for, so that nothing has to be looked for in the chats. */
export function InboxPanel({
  state: { inbox, fresh, finish },
  onOpen,
  onOpenChat,
  onStop,
  onTasks,
  onLimits,
}: {
  state: ReturnType<typeof useInbox>;
  onOpen: (item: InboxItem) => void;
  onOpenChat: (id: string) => void;
  onStop: () => void;
  onTasks: () => void;
  onLimits: () => void;
}) {
  if (!inbox) return <div className="inbox" aria-busy="true" />;
  const { needs, running, next, spending } = inbox;
  const earlier = inbox.results.filter((item) => !fresh.includes(item));
  return (
    <div className="inbox custom-scroll">
      {running.length > 0 && (
        <section>
          <h2>
            Working now
            <button type="button" className="btn stop-all" onClick={onStop}>
              <OctagonX /> Stop everything
            </button>
          </h2>
          <ul>
            {running.map((item) => (
              <li key={item.id}>
                <button type="button" disabled={!item.chatId} onClick={() => item.chatId && onOpenChat(item.chatId)}>
                  <i className="spinner" />
                  <span>
                    <b>{item.title}</b>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {needs.length > 0 && (
        <section>
          <h2>Needs your answer</h2>
          <ul>
            {needs.map((item) => (
              <Entry key={item.id} item={item} onOpen={() => onOpen(item)} />
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2>
          New results
          {fresh.length > 1 && (
            <button type="button" className="link" onClick={() => finish(fresh.map((item) => item.id))}>
              Mark all as done
            </button>
          )}
        </h2>
        {fresh.length ? (
          <ul>
            <AnimatePresence initial={false}>
              {fresh.map((item) => (
                <Entry key={item.id} item={item} onOpen={() => onOpen(item)} onDone={() => finish([item.id])} />
              ))}
            </AnimatePresence>
          </ul>
        ) : (
          <p className="muted">Nothing new. Finished tasks, reports and work in folders land here.</p>
        )}
      </section>
      <section>
        <h2>
          Coming up
          <button type="button" className="link" onClick={onTasks}>
            {next.length ? 'See all' : 'Schedule a task'}
          </button>
        </h2>
        {next.length ? (
          <ul>
            {next.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={onTasks}>
                  <CalendarClock />
                  <span>
                    <b>{item.title}</b>
                  </span>
                  <time>{new Date(item.at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</time>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">U1 can work while you sleep. Give it something for tonight.</p>
        )}
      </section>
      <p className="muted inbox-cost">
        {spending.cost ? `Cloud models cost about ${money(spending.today)} today and ${money(spending.cost)} this month.` : 'Everything ran on this computer this month, so it cost nothing.'}{' '}
        <button type="button" className="link" onClick={onLimits}>
          {spending.dailyLimit || spending.limit ? 'Change the limits' : 'Set a limit'}
        </button>
      </p>
      {earlier.length > 0 && (
        <details>
          <summary>Done ({earlier.length})</summary>
          <ul>
            {earlier.map((item) => (
              <Entry key={item.id} item={item} onOpen={() => onOpen(item)} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
