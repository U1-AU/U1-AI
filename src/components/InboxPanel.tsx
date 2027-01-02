import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { CalendarClock, CalendarPlus, Check, CheckCheck, CircleAlert, Hand, Hammer, History, Inbox, OctagonX, Telescope, Wallet, type LucideIcon } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { money } from '../../shared/prices';
import type { InboxItem } from '../../shared/types';
import { age } from '../lib/chatGroups';
import type { useInbox } from '../lib/useInbox';

const ICONS = { approval: Hand, task: CalendarClock, work: Hammer, research: Telescope };
const KINDS = { approval: 'Needs you', task: 'Task', work: 'Work', research: 'Research' };

function Entry({ item, onOpen, onDone }: { item: InboxItem; onOpen: () => void; onDone?: () => void }) {
  const Icon = item.failed ? CircleAlert : ICONS[item.kind];
  const still = useReducedMotion();
  return (
    <motion.li
      layout={!still}
      initial={still ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={still ? { opacity: 0 } : { opacity: 0, x: 24 }}
      transition={{ duration: 0.2 }}
      className="inbox-card"
      data-kind={item.failed ? 'failed' : item.kind}
    >
      <button type="button" className="inbox-card-main" onClick={onOpen}>
        <span className="inbox-icon" aria-hidden>
          <Icon />
        </span>
        <span className="inbox-card-text">
          <b>{item.title}</b>
          {item.about && <small>{item.about}</small>}
          <span className="inbox-card-meta">
            <span className="inbox-tag">{item.failed ? 'Did not finish' : KINDS[item.kind]}</span>
            <time dateTime={new Date(item.at).toISOString()} title={new Date(item.at).toLocaleString()}>
              {age(item.at)}
            </time>
          </span>
        </span>
      </button>
      {onDone && (
        <button type="button" className="inbox-done" aria-label={`Mark ${item.title} as done`} title="Done" onClick={onDone}>
          <Check />
        </button>
      )}
    </motion.li>
  );
}

/** A section heading with its icon, how many there are, and one action. */
function Head({ icon: Icon, children, total, action }: { icon: LucideIcon; children: ReactNode; total?: number; action?: ReactNode }) {
  return (
    <h2 className="inbox-head">
      <span className="inbox-head-icon" aria-hidden>
        <Icon />
      </span>
      <span className="inbox-head-title">{children}</span>
      {total ? <span className="inbox-count">{total}</span> : null}
      {action}
    </h2>
  );
}

/** What an empty section says, with the one thing to do next. */
function Empty({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="inbox-empty">
      <span className="inbox-empty-icon" aria-hidden>
        <Icon />
      </span>
      <p>
        <b>{title}</b>
        <small>{children}</small>
      </p>
      {action}
    </div>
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
  const done = useRef<HTMLDetailsElement>(null);
  if (!inbox)
    return (
      <div className="inbox inbox-loading" aria-busy="true">
        {[0, 1, 2].map((index) => (
          <i key={index} className="inbox-skeleton" />
        ))}
      </div>
    );
  const { needs, running, next, spending } = inbox;
  const earlier = inbox.results.filter((item) => !fresh.includes(item));
  const limit = spending.limit || 0;
  const used = limit ? Math.min(1, spending.cost / limit) : 0;
  const showEarlier = () => {
    const details = done.current;
    if (!details) return;
    details.open = true;
    details.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  return (
    <div className="inbox custom-scroll">
      {inbox.briefing && <section className="inbox-section" data-section="briefing">
        <Head icon={CalendarClock}>Daily briefing · {inbox.briefing.day}</Head>
        <p className="companion-note">Scheduled for 11 am Melbourne time · saved locally</p>
        <ul>{inbox.briefing.sections.map(section=><li className="inbox-card" key={section.title}><div className="inbox-card-main"><span className="inbox-card-text"><b>{section.title}</b><small>{section.body}</small></span></div></li>)}</ul>
      </section>}
      {running.length > 0 && (
        <section className="inbox-section" data-section="running">
          <Head
            icon={Hammer}
            total={running.length}
            action={
              <button type="button" className="btn stop-all" onClick={onStop}>
                <OctagonX /> Stop everything
              </button>
            }
          >
            Working now
          </Head>
          <ul>
            {running.map((item) => (
              <li key={item.id} className="inbox-card" data-kind="running">
                <button type="button" className="inbox-card-main" disabled={!item.chatId} onClick={() => item.chatId && onOpenChat(item.chatId)}>
                  <span className="inbox-icon" aria-hidden>
                    <i className="spinner" />
                  </span>
                  <span className="inbox-card-text">
                    <b>{item.title}</b>
                    <span className="inbox-card-meta">
                      <span className="inbox-tag">Working</span>
                      {item.chatId && <span>Open to watch</span>}
                    </span>
                    <span className="inbox-progress" aria-hidden />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {needs.length > 0 && (
        <section className="inbox-section" data-section="needs">
          <Head icon={Hand} total={needs.length}>
            Needs your answer
          </Head>
          <ul>
            {needs.map((item) => (
              <Entry key={item.id} item={item} onOpen={() => onOpen(item)} />
            ))}
          </ul>
        </section>
      )}
      <section className="inbox-section" data-section="results">
        <Head
          icon={Inbox}
          total={fresh.length}
          action={
            fresh.length > 1 && (
              <button type="button" className="link" onClick={() => finish(fresh.map((item) => item.id))}>
                <CheckCheck /> Mark all as done
              </button>
            )
          }
        >
          New results
        </Head>
        {fresh.length ? (
          <ul>
            <AnimatePresence initial={false}>
              {fresh.map((item) => (
                <Entry key={item.id} item={item} onOpen={() => onOpen(item)} onDone={() => finish([item.id])} />
              ))}
            </AnimatePresence>
          </ul>
        ) : (
          <Empty
            icon={CheckCheck}
            title="You're all caught up"
            action={
              earlier.length > 0 ? (
                <button type="button" className="btn" onClick={showEarlier}>
                  <History /> See earlier results
                </button>
              ) : (
                <button type="button" className="btn" onClick={onTasks}>
                  <CalendarClock /> Give U1 a task
                </button>
              )
            }
          >
            Finished tasks, reports and work in folders land here.
          </Empty>
        )}
      </section>
      <section className="inbox-section" data-section="next">
        <Head
          icon={CalendarClock}
          total={next.length}
          action={
            next.length > 0 && (
              <button type="button" className="link" onClick={onTasks}>
                See all
              </button>
            )
          }
        >
          Coming up
        </Head>
        {next.length ? (
          <ul>
            {next.map((item) => (
              <li key={item.id} className="inbox-card" data-kind="next">
                <button type="button" className="inbox-card-main" onClick={onTasks}>
                  <span className="inbox-icon" aria-hidden>
                    <CalendarClock />
                  </span>
                  <span className="inbox-card-text">
                    <b>{item.title}</b>
                    <span className="inbox-card-meta">
                      <span className="inbox-tag">Scheduled</span>
                      <time dateTime={new Date(item.at).toISOString()}>
                        {new Date(item.at).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
                      </time>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty
            icon={CalendarPlus}
            title="Nothing planned yet"
            action={
              <button type="button" className="btn primary" onClick={onTasks}>
                <CalendarPlus /> Schedule a task
              </button>
            }
          >
            U1 can work while you sleep. Give it something for tonight.
          </Empty>
        )}
      </section>
      <div className="inbox-cost">
        <span className="inbox-head-icon" aria-hidden>
          <Wallet />
        </span>
        <p>
          <span>
            {spending.cost ? `Cloud models cost about ${money(spending.today)} today and ${money(spending.cost)} this month.` : 'Everything ran on this computer this month, so it cost nothing.'}
          </span>
          {limit > 0 && (
            <span
              className="inbox-meter"
              role="meter"
              aria-label="Spent this month"
              aria-valuemin={0}
              aria-valuemax={limit}
              aria-valuenow={Math.min(spending.cost, limit)}
              aria-valuetext={`${money(spending.cost)} of ${money(limit)}`}
              data-level={used >= 1 ? 'over' : used >= 0.8 ? 'near' : 'ok'}
            >
              <i style={{ width: `${used * 100}%` }} />
            </span>
          )}
        </p>
        <button type="button" className="link" onClick={onLimits}>
          {spending.dailyLimit || spending.limit ? 'Change the limits' : 'Set a limit'}
        </button>
      </div>
      {earlier.length > 0 && (
        <details ref={done} className="inbox-earlier">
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
