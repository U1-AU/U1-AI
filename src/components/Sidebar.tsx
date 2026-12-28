import { useMemo, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import '../shell-refresh.css';
import {
  Archive,
  Box,
  CalendarClock,
  ChartNoAxesColumn,
  Cpu,
  ChevronRight,
  CodeXml,
  Compass,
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
  Settings2,
  SquarePen,
} from 'lucide-react';
import { modelName, timeLeft, turnProgress } from '../../shared/progress';
import type { Conversation, DownloadJob, Project, TurnInfo } from '../../shared/types';
import { age, groupChats, type ChatFolder, type ChatRow } from '../lib/chatGroups';
import { ChatEditor, type ChatEdits } from './ChatEditor';
import type { DockTab, StudioView } from './ChatHeader';
import { Elapsed, ProgressBar } from './ProgressBar';
import { U1Logo } from './U1Logo';

interface Props extends ChatEdits {
  turns: Record<string, TurnInfo>;
  downloads: DownloadJob[];
  /** Chats that finished while another one was open */
  unread: Set<string>;
  open: boolean;
  onClose: () => void;
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  /** Starts a chat, or a task in a folder */
  onNewChat: (where?: { project?: string; folder?: string }) => void;
  onSearch: () => void;
  alerts: ReactNode;
  engineOnline: boolean;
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
}

/** Rows that a folder shows before "Show more" */
const IN_FOLDER = 5;
const IN_RECENT = 30;
const CLOSED = 'u1:closed-folders';

const NAV = [
  ['mission', 'Mission Control', Compass],
  ['models', 'Models', Box],
  ['plugins', 'Plugins', Puzzle],
  ['apps', 'Library', LayoutGrid],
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

function storedFolders(): string[] {
  try {
    const folders: unknown = JSON.parse(localStorage.getItem(CLOSED) ?? '[]');
    return Array.isArray(folders) ? folders.filter((key): key is string => typeof key === 'string') : [];
  } catch {
    return [];
  }
}

export function Sidebar(p: Props) {
  const reduceMotion = useReducedMotion();
  const [editing, setEditing] = useState<{ chat?: Conversation; project?: Project }>();
  const [closed, setClosed] = useState(storedFolders);
  const [more, setMore] = useState<Record<string, number>>({});
  const groups = useMemo(
    () => groupChats(p.conversations, p.turns, p.projects, (id) => Boolean(sessionStorage.getItem('u1:draft:' + id))),
    [p.conversations, p.turns, p.projects],
  );
  const downloading = p.downloads.filter((job) => job.state === 'downloading');
  const toggle = (key: string) => {
    const next = closed.includes(key) ? closed.filter((item) => item !== key) : [...closed, key];
    setClosed(next);
    try {
      localStorage.setItem(CLOSED, JSON.stringify(next.slice(-60)));
    } catch {
      // The sidebar can still change when browser storage is unavailable.
    }
  };

  const row = ({ chat, state, detail }: ChatRow) => (
    <motion.div layout="position" key={chat.id} className="side-row" data-active={chat.id === p.activeId} data-state={state} exit={{ opacity: 0, x: -8 }} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }}>
      {chat.id === p.activeId && <motion.i layoutId="open-chat" className="side-here" transition={{ type: 'spring', stiffness: 460, damping: 38 }} />}
      <button type="button" title={`${chat.title}\n${detail}`} aria-current={chat.id === p.activeId || undefined} onClick={() => p.onSelect(chat.id)}>
        <span className="side-title">{chat.title}</span>
        {state === 'running' ? (
          <i className="spinner" aria-label="Working" />
        ) : state === 'needs' ? (
          <i className="dot" data-tone="wait" aria-label="Needs you" />
        ) : p.unread.has(chat.id) ? (
          <i className="dot" aria-label="Finished since you last looked" />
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

  return (
    <>
      <AnimatePresence initial={false}>
        {p.open && (
          <motion.div key="shade" className="rail-shade" aria-hidden="true" onClick={p.onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
        )}
        {p.open && (
          <motion.aside key="rail" className="rail workspace-rail" aria-label="Sidebar" initial={{ marginLeft: reduceMotion ? 0 : -268, opacity: 0 }} animate={{ marginLeft: 0, opacity: 1 }} exit={{ marginLeft: reduceMotion ? 0 : -268, opacity: 0 }} transition={{ duration: reduceMotion ? 0 : 0.28, ease: [0.2, 0.8, 0.2, 1] }}>
            <div className="brand">
              <button type="button" className="workspace-brand" title="Home" aria-label="U1 AI, home" onClick={p.onHome}>
                <span className="workspace-mark" aria-hidden="true"><U1Logo size={23} /></span>
                <span className="wordmark">U1 AI</span>
              </button>
              {p.alerts}
              <button type="button" title="Close sidebar (⌘B)" aria-label="Close sidebar" onClick={p.onClose}>
                <PanelLeft />
              </button>
            </div>
            <div className="view-switch" role="group" aria-label="Chat or Code">
              {([['chat', 'Chat', MessageSquare, '⌘1'], ['code', 'Code', CodeXml, '⌘2']] as const).map(([id, label, Icon, keys]) => (
                <button key={id} type="button" title={`${label} (${keys})`} aria-pressed={p.view === id} onClick={() => p.onView(id)}>
                  {p.view === id && <motion.i layoutId="view" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
                  <span>
                    <Icon /> {label}
                  </span>
                </button>
              ))}
            </div>
            <nav className="rail-nav" aria-label="Main">
              <button type="button" className="workspace-create" onClick={() => p.onNewChat()}>
                <SquarePen /> {p.view === 'code' ? 'New task' : 'New chat'} <kbd>⌘N</kbd>
              </button>
              <button type="button" onClick={p.onSearch}>
                <Search /> Search <kbd>⌘K</kbd>
              </button>
              <button type="button" aria-pressed={p.dock === 'inbox'} onClick={() => p.onDock('inbox')}>
                <Inbox /> Inbox {p.inboxCount > 0 && <b className="count">{p.inboxCount}</b>}
              </button>
              <button type="button" onClick={p.onTasks}>
                <CalendarClock /> Scheduled
              </button>
              {NAV.slice(0, 1).map(([id, name, Icon]) => (
                <button key={id} type="button" aria-pressed={p.dock === id} onClick={() => p.onDock(id)}>
                  <Icon /> {name}
                </button>
              ))}
              <div className="workspace-tools" role="group" aria-label="Workspace tools">
                {NAV.slice(1).map(([id, name, Icon]) => (
                  <button key={id} type="button" aria-pressed={p.dock === id} onClick={() => p.onDock(id)}>
                    <Icon /> {name}
                  </button>
                ))}
              </div>
            </nav>
            <div className="rail-scroll custom-scroll">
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
              {groups.pinned.length > 0 && section('Pinned', rows('pinned', groups.pinned, 20), <Pin />)}
              {section(
                'Projects',
                groups.folders.length ? groups.folders.map(folder) : <p>Group chats that share instructions and files.</p>,
                <button type="button" aria-label="Create project" title="Create project" onClick={() => setEditing({ project: { id: crypto.randomUUID(), name: '', instructions: '', isolated: true } })}>
                  <Plus />
                </button>,
              )}
              {section('Recent', groups.recent.length ? rows('recent', groups.recent, IN_RECENT) : <p>Your chats appear here.</p>)}
              {groups.archived.length > 0 && (
                <details className="side-archive">
                  <summary>
                    <Archive /> Archived <small>{groups.archived.length}</small>
                  </summary>
                  {rows('archived', groups.archived, 20)}
                </details>
              )}
            </div>
            <footer className="rail-foot">
              <AnimatePresence>
                {p.working > 0 && (
                  <motion.button type="button" className="stop-all" title="Stop everything U1 is doing (⌘.)" onClick={p.onStopAll} initial={{ height: 0, opacity: 0 }} animate={{ height: 36, opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
                    <OctagonX /> Stop everything
                  </motion.button>
                )}
              </AnimatePresence>
              <button type="button" className="workspace-settings" aria-pressed={p.dock === 'system'} onClick={() => p.onDock('system')}>
                <span className="workspace-engine" data-online={p.engineOnline} aria-hidden="true">
                  <Cpu /><i />
                </span>
                <span>
                  <b>Settings</b>
                  <small>
                    {!p.engineOnline ? 'Local engine is offline' : p.blocked ? 'Outside connections blocked' : `${p.models} ${p.models === 1 ? 'model' : 'models'} ready`}
                  </small>
                </span>
                <Settings2 aria-hidden="true" />
              </button>
            </footer>
          </motion.aside>
        )}
      </AnimatePresence>
      {editing && <ChatEditor {...editing} projects={p.projects} onRename={p.onRename} onTogglePin={p.onTogglePin} onDelete={p.onDelete} onArchive={p.onArchive} onProjects={p.onProjects} onMove={p.onMove} onClose={() => setEditing(undefined)} />}
    </>
  );
}
