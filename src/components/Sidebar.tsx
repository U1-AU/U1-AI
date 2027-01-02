import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Archive,
  Box,
  Bot,
  CalendarClock,
  ChartNoAxesColumn,
  ChevronRight,
  ChevronUp,
  CodeXml,
  Ellipsis,
  Folder,
  FolderCode,
  FolderOpen,
  LayoutGrid,
  MessageSquare,
  PanelLeft,
  Pin,
  Plus,
  Puzzle,
  Search,
  Inbox,
  OctagonX,
  ShieldCheck,
  SquarePen,
} from 'lucide-react';
import { modelName, timeLeft, turnProgress } from '../../shared/progress';
import type { AppSettings, Conversation, DownloadJob, Project, TurnInfo } from '../../shared/types';
import { age, groupChats, type ChatFolder, type ChatRow } from '../lib/chatGroups';
import { ChatEditor, type ChatEdits } from './ChatEditor';
import type { DockTab, StudioView } from './ChatHeader';
import { Elapsed, ProgressBar } from './ProgressBar';
import { U1Logo } from './U1Logo';
import { AccountMenu } from './AccountMenu';
import { keepFocusIn } from '../lib/focus';

interface Props extends ChatEdits {
  turns: Record<string, TurnInfo>;
  downloads: DownloadJob[];
  /** Chats that finished while another one was open */
  unread: Set<string>;
  open: boolean;
  narrow: boolean;
  onClose: () => void;
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  /** Starts a chat, or a task in a folder */
  onNewChat: (where?: { project?: string; folder?: string }) => void;
  onSearch: () => void;
  alerts: ReactNode;
  engineOnline: boolean;
  workspaceReady: boolean;
  models: number;
  /** Outside connections are blocked */
  blocked: boolean;
  onDock: (tab: DockTab) => void;
  dock?: DockTab;
  view: StudioView;
  onHome: () => void;
  onView: (view: StudioView) => void;
  onTasks: () => void;
  inboxCount: number;
  /** How many things U1 is doing now */
  working: number;
  onStopAll: () => void;
  projects: Project[];
  theme?: AppSettings['theme'];
  onTheme?: (theme: AppSettings['theme']) => void;
}

/** Rows that a folder shows before "Show more" */
const IN_FOLDER = 5;
const IN_RECENT = 30;
const CLOSED = 'u1:closed-folders';
const SLIM = 'u1:sidebar-slim';
const MORE_KEY = 'u1:sidebar-more';

const NAV = [
  ['bots', 'Bots', Bot],
  ['models', 'Models', Box],
  ['plugins', 'Plugins', Puzzle],
] as const;
/** Used less often, so they wait under More */
const MORE = [
  ['companion', 'Personal activity', CalendarClock],
  ['apps', 'Library', LayoutGrid],
  ['mission', 'Mission control', ShieldCheck],
  ['analytics', 'Analytics', ChartNoAxesColumn],
] as const;

function Working({ chat, turn }: { chat: Conversation; turn: TurnInfo }) {
  const progress = turnProgress(chat, turn);
  const done = progress.steps?.filter((step) => step.state === 'done').length;
  return (
    <span className="side-progress">
      <ProgressBar percent={progress.percent} label={progress.title} />
      <small>
        {progress.steps ? `${done} of ${progress.steps.length} steps` : progress.now} <Elapsed since={progress.startedAt} />
      </small>
    </span>
  );
}

export function Sidebar(p: Props) {
  const [editing, setEditing] = useState<{ chat?: Conversation; project?: Project }>();
  const [closed, setClosed] = useState<string[]>(() => JSON.parse(localStorage.getItem(CLOSED) ?? '[]') as string[]);
  const [more, setMore] = useState<Record<string, number>>({});
  const [slim, setSlim] = useState(() => localStorage.getItem(SLIM) === 'on');
  const [menuOpen, setMenuOpen] = useState(false);
  const narrow = p.narrow;
  const modal = p.open && narrow;
  const rail = useRef<HTMLElement>(null);
  const wasModal = useRef(false);
  const returnTo = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const box = rail.current;
    // An exiting animated drawer stays mounted briefly; it must not stay in the tab order.
    if (box) box.inert = !p.open;
    if (modal && !wasModal.current) {
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      box?.querySelector<HTMLButtonElement>('.sb-collapse')?.focus({ preventScroll: true });
    } else if (!modal && wasModal.current && !p.open) {
      const current = document.activeElement;
      // Navigation may already have deliberately focused a composer, a dialog or a new page.
      if (!current || current === document.body || box?.contains(current)) {
        const previous = returnTo.current;
        const target = previous?.isConnected && previous !== document.body && !previous.closest('[inert]')
          ? previous : document.querySelector<HTMLElement>('.studio > main [aria-label="Open sidebar"]');
        target?.focus({ preventScroll: true });
      }
      returnTo.current = null;
    }
    wasModal.current = modal;
  }, [modal, p.open]);
  const [moreOpen, setMoreOpen] = useState(() => localStorage.getItem(MORE_KEY) === 'on');
  const setMoreSaved = (next: boolean) => {
    setMoreOpen(next);
    localStorage.setItem(MORE_KEY, next ? 'on' : 'off');
  };
  const setSlimSaved = (next: boolean) => {
    setSlim(next);
    localStorage.setItem(SLIM, next ? 'on' : 'off');
  };
  const groups = useMemo(
    () => groupChats(p.conversations, p.turns, p.projects, (id) => Boolean(sessionStorage.getItem('u1:draft:' + id))),
    [p.conversations, p.turns, p.projects],
  );
  const downloading = p.downloads.filter((job) => job.state === 'downloading');
  const toggle = (key: string) => {
    const next = closed.includes(key) ? closed.filter((item) => item !== key) : [...closed, key];
    setClosed(next);
    localStorage.setItem(CLOSED, JSON.stringify(next.slice(-60)));
  };

  const row = ({ chat, state, detail }: ChatRow) => (
    <motion.div layout="position" key={chat.id} className="side-row" data-active={chat.id === p.activeId} data-state={state} exit={{ opacity: 0, x: -8 }} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }}>
      {chat.id === p.activeId && <motion.i layoutId="open-chat" className="side-here" transition={{ type: 'spring', stiffness: 460, damping: 38 }} />}
      <button type="button" title={`${chat.title}\n${detail}`} aria-current={chat.id === p.activeId || undefined} onClick={() => p.onSelect(chat.id)}>
        <span className="side-title">{chat.title}</span>
        {state === 'running' ? (
          <i className="spinner" role="img" aria-label="Working" />
        ) : state === 'needs' ? (
          <i className="dot" data-tone="wait" role="img" aria-label="Needs you" />
        ) : p.unread.has(chat.id) ? (
          <i className="dot" role="img" aria-label="Finished since you last looked" />
        ) : (
          <time>{age(chat.updatedAt)}</time>
        )}
        {state === 'running' && <Working chat={chat} turn={p.turns[chat.id]} />}
        {state === 'needs' && <small className="side-detail">{detail}</small>}
      </button>
      <button type="button" className="side-more" aria-label={`Options for ${chat.title}`} title="Rename, pin, move, archive or delete" onClick={() => setEditing({ chat })}>
        <Ellipsis />
      </button>
    </motion.div>
  );
  const rows = (key: string, list: ChatRow[], step: number) => {
    const shown = more[key] ?? step;
    return (
      <>
        <AnimatePresence initial={false}>{list.slice(0, shown).map(row)}</AnimatePresence>
        {list.length > shown && (
          <button type="button" className="side-show" onClick={() => setMore({ ...more, [key]: shown + Math.max(20, step) })}>
            Show more
          </button>
        )}
      </>
    );
  };
  const section = (label: string, content: ReactNode, action?: ReactNode) => (
    <section aria-label={label}>
      <h2>
        {label}
        {action}
      </h2>
      {content}
    </section>
  );
  const folder = (item: ChatFolder) => {
    const open = !closed.includes(item.key);
    const Icon = open ? FolderOpen : item.path ? FolderCode : Folder;
    return (
      <div key={item.key} className="side-folder">
        <div className="side-row">
          <button type="button" aria-expanded={open} title={item.path} onClick={() => toggle(item.key)}>
            <Icon className="side-icon" />
            <ChevronRight className="side-chevron" />
            <span className="side-title">{item.name}</span>
          </button>
          {item.project && (
            <button type="button" className="side-more" aria-label={`Edit ${item.name}`} title="Edit project" onClick={() => setEditing({ project: item.project })}>
              <Ellipsis />
            </button>
          )}
          <button
            type="button"
            className="side-more"
            aria-label={item.project ? `New chat in ${item.name}` : `New task in ${item.name}`}
            title={item.project ? 'New chat in this project' : 'New task in this folder'}
            onClick={() => p.onNewChat(item.project ? { project: item.key } : { folder: item.path })}
          >
            <SquarePen />
          </button>
        </div>
        <AnimatePresence initial={false}>
          {open && (
            <motion.div className="side-children" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}>
              {item.rows.length ? rows(item.key, item.rows, IN_FOLDER) : <p>No chats yet</p>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  const slimNow = slim && !narrow;
  const status = !p.engineOnline ? 'Local engine is offline' : p.blocked ? 'Outside connections blocked' : `${p.models} ${p.models === 1 ? 'model' : 'models'} ready`;
  // In the slim sidebar the labels are hidden, so each button carries its name itself.
  const navItem = (key: string, label: string, Icon: typeof Search, run: () => void, extra?: ReactNode, pressed?: boolean, keys?: string, spoken = label, expanded?: boolean) => (
    <button key={key} type="button" className="sb-item" aria-pressed={pressed || undefined} aria-expanded={expanded} aria-label={slimNow ? spoken : undefined} title={slimNow ? `${label}${keys ? ` (${keys})` : ''}` : undefined} onClick={run}>
      <Icon className="sb-glyph" />
      <span className="sb-label">{label}</span>
      {extra}
      {keys && <kbd className="sb-keys">{keys}</kbd>}
    </button>
  );

  return (
    <>
      <AnimatePresence initial={false}>
        {p.open && (
          <motion.div key="shade" className="rail-shade" aria-hidden="true" onClick={p.onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
        )}
        {p.open && (
          <motion.aside
            key="rail"
            ref={rail}
            role={modal ? 'dialog' : undefined}
            aria-modal={modal || undefined}
            onKeyDown={(event) => {
              if (!modal || event.defaultPrevented) return;
              if (event.key === 'Escape' && !menuOpen && !event.ctrlKey && !event.metaKey && !event.altKey) {
                event.preventDefault();
                p.onClose();
              } else keepFocusIn(event, rail.current);
            }}
            className="rail sb"
            data-slim={slimNow || undefined}
            aria-label="Sidebar"
            initial={{ x: -24, opacity: 0 }}
            animate={{ x: 0, opacity: 1, width: slimNow ? 64 : 280 }}
            exit={{ x: -24, opacity: 0, width: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 38, mass: 0.8 }}
          >
            <div className="sb-head">
              <button type="button" className="sb-brand" title="Home" aria-label="U1 AI, home" onClick={p.onHome}>
                <U1Logo size={30} ready={p.workspaceReady} />
                <span className="sb-word">U1 AI</span>
              </button>
              {!slimNow && p.alerts}
              <button
                type="button"
                className="sb-icon-btn sb-collapse"
                title={slimNow ? 'Expand sidebar (⌘B)' : narrow ? 'Close sidebar (⌘B)' : 'Collapse sidebar'}
                aria-label={slimNow ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={() => (narrow ? p.onClose() : setSlimSaved(!slim))}
              >
                <PanelLeft />
              </button>
            </div>

            <button type="button" className="sb-new" aria-label={slimNow ? (p.view === 'code' ? 'New task' : 'New chat') : undefined} title={slimNow ? `${p.view === 'code' ? 'New task' : 'New chat'} (⌘N)` : undefined} onClick={() => p.onNewChat()}>
              <span className="sb-new-plus"><Plus /></span>
              <span className="sb-label">{p.view === 'code' ? 'New task' : 'New chat'}</span>
              <kbd className="sb-keys">⌘N</kbd>
            </button>

            <div className="sb-modes" role="group" aria-label="Chat or Code">
              {([['chat', 'Chat', MessageSquare, '⌘1'], ['code', 'Code', CodeXml, '⌘2']] as const).map(([id, label, Icon, keys]) => (
                <button key={id} type="button" title={`${label} (${keys})`} aria-pressed={p.view === id} onClick={() => p.onView(id)}>
                  {p.view === id && <motion.i layoutId="sb-mode" transition={{ type: 'spring', stiffness: 460, damping: 34 }} />}
                  <Icon />
                  <span className="sb-label">{label}</span>
                </button>
              ))}
            </div>

            <nav className="sb-nav" aria-label="Main">
              {navItem('search', 'Search', Search, p.onSearch, undefined, false, '⌘K')}
              {navItem('inbox', 'Inbox', Inbox, () => p.onDock('inbox'), p.inboxCount > 0 ? <b className="sb-count">{p.inboxCount}</b> : undefined, p.dock === 'inbox', undefined, p.inboxCount > 0 ? `Inbox (${p.inboxCount})` : 'Inbox')}
              {navItem('scheduled', 'Scheduled', CalendarClock, p.onTasks)}
              {NAV.map(([id, name, Icon]) => navItem(id, name, Icon, () => p.onDock(id), undefined, p.dock === id))}
              {navItem('more', moreOpen ? 'Less' : 'More', moreOpen ? ChevronUp : Ellipsis, () => setMoreSaved(!moreOpen), undefined, false, undefined, undefined, moreOpen)}
              <AnimatePresence initial={false}>
                {(moreOpen || MORE.some(([id]) => p.dock === id)) && (
                  <motion.div className="sb-more" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 38 }}>
                    {MORE.map(([id, name, Icon]) => navItem(id, name, Icon, () => p.onDock(id), undefined, p.dock === id))}
                  </motion.div>
                )}
              </AnimatePresence>
            </nav>

            <div className="rail-scroll sb-scroll custom-scroll">
              {downloading.length > 0 &&
                section(
                  'Downloads',
                  downloading.map((job) => (
                    <button key={job.id} type="button" className="side-progress" onClick={() => p.onDock('models')}>
                      <span>
                        {modelName(job.model)} <b className="percent">{Math.round(job.percent)}%</b>
                      </span>
                      <ProgressBar percent={job.percent} label={`Downloading ${job.model}`} />
                      <small>{timeLeft(job) || job.status}</small>
                    </button>
                  )),
                )}
              {groups.needs.length > 0 && section('Needs you', rows('needs', groups.needs, 20))}
              {groups.pinned.length > 0 && section('Starred', rows('pinned', groups.pinned, 20), <Pin />)}
              {section(
                'Projects',
                groups.folders.length ? groups.folders.map(folder) : <p>Group chats that share instructions and files.</p>,
                <button type="button" aria-label="Create project" title="Create project" onClick={() => setEditing({ project: { id: crypto.randomUUID(), name: '', instructions: '', isolated: true } })}>
                  <Plus />
                </button>,
              )}
              {section('Recents', groups.recent.length ? rows('recent', groups.recent, IN_RECENT) : <p>Your chats appear here.</p>)}
              {groups.archived.length > 0 && (
                <details className="side-archive">
                  <summary>
                    <Archive /> Archived <small>{groups.archived.length}</small>
                  </summary>
                  {rows('archived', groups.archived, 20)}
                </details>
              )}
            </div>

            <footer className="rail-foot sb-foot">
              <AnimatePresence>
                {p.working > 0 && (
                  <motion.button type="button" className="stop-all sb-stop" aria-label={slimNow ? 'Stop everything' : undefined} title="Stop everything U1 is doing (⌘.)" onClick={p.onStopAll} initial={{ height: 0, opacity: 0 }} animate={{ height: 36, opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                    <OctagonX /> <span className="sb-label">Stop everything</span>
                  </motion.button>
                )}
              </AnimatePresence>
              <AccountMenu
                open={menuOpen}
                onOpenChange={setMenuOpen}
                status={status}
                online={p.engineOnline}
                working={p.working}
                slim={slimNow}
                theme={p.theme}
                onTheme={p.onTheme}
                onSettings={() => p.onDock('system')}
                onModels={() => p.onDock('models')}
                onPlugins={() => p.onDock('plugins')}
                onLibrary={() => p.onDock('apps')}
                onShortcuts={p.onSearch}
              />
            </footer>
          </motion.aside>
        )}
      </AnimatePresence>
      {editing && <ChatEditor {...editing} projects={p.projects} onRename={p.onRename} onTogglePin={p.onTogglePin} onDelete={p.onDelete} onArchive={p.onArchive} onProjects={p.onProjects} onMove={p.onMove} onClose={() => setEditing(undefined)} />}
    </>
  );
}
