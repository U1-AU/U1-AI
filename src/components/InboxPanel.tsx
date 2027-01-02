import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, Bot, CalendarClock, CalendarPlus, Check, CheckCheck, CircleAlert, Clock, Folder, Github, Hand, Hammer, History, Inbox, OctagonX, RotateCcw, Server, Telescope, Wallet, type LucideIcon } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { money } from '../../shared/prices';
import type { InboxItem } from '../../shared/types';
import { age } from '../lib/chatGroups';
import type { useInbox } from '../lib/useInbox';

const ICONS = { approval: Hand, task: CalendarClock, work: Hammer, research: Telescope };
const KINDS = { approval: 'Approval needed', task: 'Scheduled task', work: 'Project work', research: 'Research' };
const SOURCES = { approval: 'Chat approval', task: 'Task scheduler', work: 'Workspace', research: 'Research chat' };
const ACTIONS = { approval: 'Review request', task: 'View task', work: 'Open conversation', research: 'Open report' };
const briefingKind = (title: string): { icon: LucideIcon; source: string; kind: string } => {
  if (title === 'GitHub repositories') return {icon: Github, source:'GitHub', kind:'github'};
  if (title === 'Project activity' || title.startsWith('Project: ')) return {icon:Folder, source:'Saved projects', kind:'work'};
  if (title.startsWith('Bot: ')) return {icon:Bot, source:'Saved bots', kind:'task'};
  if (title === 'Tasks & reminders') return {icon:CalendarClock, source:'Task scheduler', kind:'task'};
  if (title === 'System & models' || title === 'Launch diagnostics') return {icon:Server, source:'Local system', kind:'system'};
  if (title === 'Trading overview') return {icon:Wallet, source:'Trading briefing', kind:'research'};
  return {icon:Inbox, source:'U1 Inbox', kind:'briefing'};
};
function Timestamp({ at, relative = false }: { at: number; relative?: boolean }) {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return <span>Time unavailable</span>;
  return <time dateTime={date.toISOString()} title={date.toLocaleString()}><Clock aria-hidden="true" /> {relative ? `${age(at)} · ` : ''}{date.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</time>;
}


function Entry({ item, onOpen, onDone, onUnread, read }: { item: InboxItem; onOpen: () => void; onDone?: () => void; onUnread?: () => void; read?: boolean }) {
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
      data-read={read ? 'done' : item.kind === 'approval' ? 'action' : 'new'}
    >
      <button type="button" className="inbox-card-main" onClick={onOpen}>
        <span className="inbox-icon" aria-hidden>
          <Icon />
        </span>
        <span className="inbox-card-text">
          <b>{item.title}</b>
          <span className="inbox-card-meta">
            <span className="inbox-tag">{KINDS[item.kind]}</span>
            <span>{SOURCES[item.kind]}</span>
            <span className="inbox-read">{item.failed ? 'Failed · ' : ''}{read ? 'Done' : item.kind === 'approval' ? 'Action required' : 'New'}</span>
          </span>
          <small className="inbox-summary">{item.about || 'Open the original item for details.'}</small>
          <span className="inbox-card-meta">
            <Timestamp at={item.at} relative />
            <span className="inbox-open-action">{ACTIONS[item.kind]} <ArrowUpRight aria-hidden="true" /></span>
          </span>
        </span>
      </button>
      {onDone && (
        <button type="button" className="inbox-done" aria-label={`Mark ${item.title} as done`} title="Done" onClick={onDone}>
          <Check />
        </button>
      )}
      {onUnread && <button type="button" className="inbox-done" aria-label={`Mark ${item.title} as new`} title="Mark as new" onClick={onUnread}><RotateCcw /></button>}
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
  state: { inbox, fresh, finish, error, load },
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
  const still = useReducedMotion();
  if (!inbox && error) return <div className="inbox"><div role="alert"><Empty icon={CircleAlert} title="Inbox could not load" action={<button className="btn" onClick={() => void load()}><RotateCcw /> Retry</button>}>U1 could not retrieve saved activity. Try again.</Empty></div></div>;
  if (!inbox)
    return (
      <div className="inbox inbox-loading" aria-busy="true">
        {[0, 1, 2].map((index) => (
          <i key={index} className="inbox-skeleton" />
        ))}
      </div>
    );
  const { needs, running, next, spending } = inbox;
  const freshIds = new Set(fresh.map(item => item.id));
  const earlier = inbox.results.filter((item) => !freshIds.has(item.id));
  const limit = spending.limit || 0;
  const used = limit ? Math.min(1, spending.cost / limit) : 0;
  const showEarlier = () => {
    const details = done.current;
    if (!details) return;
    details.open = true;
    details.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  };
  return (
    <div className="inbox custom-scroll">
      {error && <div className="inbox-refresh-error" role="status"><CircleAlert /> Showing previously loaded activity. Refresh failed. <button className="btn" onClick={() => void load()}>Retry</button></div>}
      <div className="inbox-overview" aria-label="Inbox summary">
        <span><Hand aria-hidden="true" /><b>{needs.length}</b><small>Need approval</small></span>
        <span><Inbox aria-hidden="true" /><b>{fresh.length}</b><small>New results</small></span>
        <span><Hammer aria-hidden="true" /><b>{running.length}</b><small>Working now</small></span>
        <span><CalendarClock aria-hidden="true" /><b>{next.length}</b><small>Upcoming (shown)</small></span>
      </div>
      {inbox.briefing && <section className="inbox-section" data-section="briefing">
        <Head icon={CalendarClock} total={inbox.briefing.sections.length}>Daily briefing · {inbox.briefing.day}</Head>
        <p className="inbox-briefing-caption"><Timestamp at={inbox.briefing.at} /> · Scheduled for 11 am Melbourne time · saved snapshot</p>
        {!inbox.briefing.sections.length && <p className="inbox-briefing-caption">No briefing categories were selected when this snapshot was saved.</p>}
        <ul>{inbox.briefing.sections.map((section, index)=>{
          const { icon: Icon, source, kind } = briefingKind(section.title);
          return <li className="inbox-card" data-kind={kind} key={`${section.title}:${index}`}><div className="inbox-card-main"><span className="inbox-icon" aria-hidden="true"><Icon /></span><span className="inbox-card-text"><b>{section.title}</b><span className="inbox-card-meta"><span className="inbox-tag">Briefing</span><span>{source}</span></span><small className="inbox-summary">{section.body}</small></span></div></li>;
        })}</ul>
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
                      <span>{item.chatId ? 'Conversation' : 'Background job'}</span>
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
                      <span>Task scheduler</span><Timestamp at={item.at} />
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
            Scheduled work runs while U1 is open and your computer is awake.
          </Empty>
        )}
      </section>
      <div className="inbox-cost">
        <span className="inbox-head-icon" aria-hidden>
          <Wallet />
        </span>
        <p>
          <span>
            {spending.cost ? `Cloud models cost about ${money(spending.today)} today and ${money(spending.cost)} this month.` : 'No cloud model spending recorded this month.'}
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
              <Entry key={item.id} item={item} read onOpen={() => onOpen(item)} onUnread={() => finish([item.id], true)} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
