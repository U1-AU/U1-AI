import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  ArrowRight, BookOpen, Bug, CodeXml, Compass, Files, FlaskConical, Folder, FolderOpen,
  GitBranch, GitCompareArrows, History, Monitor, PanelRight, SearchCheck, Terminal, X, type LucideIcon,
} from 'lucide-react';
import type {
  AppSettings,
  ArtifactItem,
  AuditEntry,
  Conversation,
  InstalledModel,
  ProjectChanges,
} from '../../../shared/types';
import { api } from '../../lib/api';
import { countChanges, type LineComment } from '../../lib/diff';
import { isEdit, pendingCalls } from '../../lib/taskStatus';
import { useStickToBottom } from '../../lib/useStickToBottom';
import { useTerminal } from '../../lib/local';
import { shortFolderName } from '../../lib/utils';
import type { Decision } from '../ApprovalCard';
import { CanvasPanel } from '../CanvasPanel';
import { SidebarButton } from '../ChatHeader';
import { Transcript, type TranscriptActions } from '../Transcript';
import { Worktrees } from '../Worktrees';
import { ChangesPanel } from './ChangesPanel';
import { FilesPanel } from './FilesPanel';
import { HistoryPanel } from './HistoryPanel';
import { AppPreview } from './AppPreview';
import { ProjectSkyline } from './ProjectSkyline';
import { RacePanel } from './RacePanel';
import { TerminalPanel } from './TerminalPanel';
import '../../code-refresh.css';

const TABS = [
  { id: 'changes', label: 'Changes', Icon: GitCompareArrows },
  { id: 'files', label: 'Files', Icon: Files },
  { id: 'preview', label: 'Preview', Icon: Monitor },
  { id: 'terminal', label: 'Terminal', Icon: Terminal },
  { id: 'history', label: 'History', Icon: History },
  { id: 'race', label: 'Race', Icon: FlaskConical },
] as const;
type Tab = (typeof TABS)[number]['id'];

interface Props {
  onOpenSidebar?: () => void;
  conversation: Conversation | null;
  workspacePath: string | null;
  settings: AppSettings;
  models: InstalledModel[];
  auditLog: AuditEntry[];
  artifacts: ArtifactItem[];
  activeArtifactId: string | null;
  onSelectArtifact: (id: string) => void;
  resolvingIds: Set<string>;
  speakingId: string | null;
  busy: boolean;
  composer: ReactNode;
  transcriptActions: TranscriptActions;
  onDecide: (decisions: Decision[], reply?: string) => void;
  onSend: (prompt: string) => void;
  onOpenFolder: () => void;
  onAttach: (path: string) => Promise<void>;
  onDetach: () => Promise<void>;
  onToast: (message: string, kind?: 'info' | 'success' | 'error') => void;
  /** The result of a scheduled task to show. A new object shows it again */
  openRace?: { id: string };
}

const STARTERS: Array<[string, string, LucideIcon]> = [
  ['Explain this project', 'Look through this project, then explain how it is organised and where to start reading.', Compass],
  ['Review my changes', 'Review my uncommitted changes for bugs, missed cases and security risks.', SearchCheck],
  ['Find and fix a bug', 'Look for a real bug in this project. Explain it, then propose the smallest fix.', Bug],
  ['Add tests', 'Find the most important code without tests and add tests in the style this project already uses.', FlaskConical],
];

const WRITE_GUIDE =
  'Look through this project, then write an AGENTS.md at its top level for coding assistants. Say in under 60 lines what the project is, how it is organised, how to run, test and check it, and the conventions its code already follows. Only state what you found in the files.';

const readComments = (id?: string): LineComment[] => {
  try {
    return id ? JSON.parse(sessionStorage.getItem('u1:comments:' + id) ?? '[]') : [];
  } catch {
    return [];
  }
};

export function CodeScreen(props: Props) {
  const { conversation, workspacePath: root, busy, onToast } = props;
  const [tab, setTab] = useState<Tab>('changes');
  const tabsId = useId();
  const toolbar = useRef<HTMLDivElement>(null);
  const panelToggle = useRef<HTMLButtonElement>(null);
  const [panelOpen, setPanelOpen] = useState(
    () => sessionStorage.getItem('u1:panel') !== 'closed' && window.innerWidth >= 1100,
  );
  const [width, setWidth] = useState(() => Number(localStorage.getItem('u1:panel-width')) || 540);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [changes, setChanges] = useState<ProjectChanges | null>(null);
  const [error, setError] = useState('');
  const [comments, setComments] = useState<LineComment[]>(() => readComments(conversation?.id));
  const terminal = useTerminal(root);
  const [showApp, setShowApp] = useState(true);
  const [openFile, setOpenFile] = useState<{ path: string }>();

  const pending = useMemo(() => pendingCalls(conversation), [conversation]);
  const { ref: scroll, onScroll } = useStickToBottom(conversation?.messages, pending.length);
  const updateComments = useCallback(
    (update: (previous: LineComment[]) => LineComment[]) => setComments(update),
    [],
  );
  useEffect(() => {
    if (conversation?.id) sessionStorage.setItem('u1:comments:' + conversation.id, JSON.stringify(comments));
  }, [comments, conversation?.id]);

  const { openRace } = props;
  useEffect(() => {
    if (!openRace) return;
    setTab('race');
    setPanelOpen(true);
  }, [openRace]);

  // Refresh after each finished action, when a turn ends, and when the window regains focus.
  const finished = conversation?.messages.reduce(
    (sum, message) => sum + (message.toolCalls?.filter((call) => call.resolvedAt).length ?? 0),
    0,
  );
  const refresh = useCallback(async () => {
    if (!root) return setChanges(null);
    try {
      setChanges(await api.getChanges(root));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [root]);
  useEffect(() => setChanges(null), [root]);
  useEffect(() => sessionStorage.setItem('u1:panel', panelOpen ? 'open' : 'closed'), [panelOpen]);
  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 150);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh, finished, busy]);

  // Bring the proposals into view as soon as they need a decision.
  useEffect(() => {
    if (pending.some(isEdit)) setTab('changes');
  }, [pending]);

  const totals = useMemo(() => {
    const sum = { added: 0, removed: 0 };
    const parts = [
      ...(changes?.files ?? []),
      ...pending.filter(isEdit).map((call) => countChanges(call.diff ?? '')),
    ];
    for (const part of parts) {
      sum.added += part.added;
      sum.removed += part.removed;
    }
    return sum;
  }, [changes, pending]);

  const resize = (event: React.PointerEvent) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const target = event.currentTarget as HTMLElement;
    const right = (target.parentElement as HTMLElement).getBoundingClientRect().right;
    let next = width;
    const move = (e: PointerEvent) => {
      next = Math.round(Math.max(340, Math.min(right - 420, window.innerWidth * 0.65, right - e.clientX)));
      setWidth(next);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener(
      'pointerup',
      () => {
        target.removeEventListener('pointermove', move);
        localStorage.setItem('u1:panel-width', String(next));
      },
      { once: true },
    );
  };

  const closePanel = () => {
    setPanelOpen(false);
    window.requestAnimationFrame(() => panelToggle.current?.focus());
  };
  const navigateTab = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = {
      ArrowLeft: (index + TABS.length - 1) % TABS.length,
      ArrowRight: (index + 1) % TABS.length,
      Home: 0,
      End: TABS.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const id = TABS[next].id;
    setTab(id);
    toolbar.current?.querySelector<HTMLButtonElement>(`[data-tab="${id}"]`)?.focus();
  };

  const empty = !conversation?.messages.length;

  return (
    <div className="code-screen" data-workbench={Boolean(root && panelOpen)}>
      <section className="code-main" data-empty={empty} aria-label="Conversation">
        <header className="code-head">
          <SidebarButton onOpen={props.onOpenSidebar} />
          <div className="code-identity">
            <span className="code-mark" aria-hidden="true"><CodeXml /></span>
            <strong>{empty ? 'New coding task' : conversation.title}</strong>
          </div>
          {root && (
            <div className="place">
              <button type="button" aria-expanded={placeOpen} onClick={() => setPlaceOpen(!placeOpen)} title={root}>
                {changes?.branch ? <GitBranch /> : <FolderOpen />}
                <span>
                  {shortFolderName(root)}
                  {changes?.branch && ` / ${changes.branch}`}
                </span>
              </button>
              {placeOpen && (
                <>
                  <button className="menu-shade" aria-label="Close menu" onClick={() => setPlaceOpen(false)} />
                  <div className="menu place-menu">
                    <p className="muted">{root}</p>
                    {changes?.guides && changes.guides.length > 0 && (
                      <p className="follows">
                        <BookOpen /> Follows {changes.guides.map((guide) => guide.path).join(', ')}
                      </p>
                    )}
                    {changes?.guides?.length === 0 && (
                      <button
                        type="button"
                        disabled={busy}
                        title="An AGENTS.md file. U1, Codex and other coding apps read it at the start of every task."
                        onClick={() => (setPlaceOpen(false), props.onSend(WRITE_GUIDE))}
                      >
                        Write project instructions
                      </button>
                    )}
                    <button type="button" disabled={busy} onClick={() => (setPlaceOpen(false), props.onOpenFolder())}>
                      Change folder
                    </button>
                    <button type="button" disabled={busy} onClick={() => (setPlaceOpen(false), void props.onDetach())}>
                      Detach folder
                    </button>
                    {changes?.source === 'git' && (
                      <Worktrees key={root} root={root} onAttach={props.onAttach} blocked={busy || pending.length > 0} />
                    )}
                  </div>
                </>
              )}
            </div>
          )}
          <span className="grow" />
          {(pending.length > 0 || busy) && (
            <span className="code-task-status" role="status" data-pending={pending.length > 0}>
              <i aria-hidden="true" />
              {pending.length > 0 ? 'Needs review' : 'Working'}
            </span>
          )}
          {root && (
            <button
              ref={panelToggle}
              type="button"
              className="btn quiet code-workbench-toggle"
              aria-expanded={panelOpen}
              aria-label={panelOpen ? 'Hide workspace panel' : 'Show workspace panel'}
              aria-controls={panelOpen ? `${tabsId}-workbench` : undefined}
              title={panelOpen ? 'Hide workspace panel' : 'Show workspace panel'}
              onClick={() => {
                if (panelOpen) {
                  closePanel();
                  return;
                }
                setPanelOpen(true);
                if (window.matchMedia('(max-width: 1099px)').matches) {
                  window.requestAnimationFrame(() => toolbar.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus());
                }
              }}
            >
              <PanelRight />
              {!panelOpen && totals.added + totals.removed > 0 && (
                <>
                  <b data-kind="add">+{totals.added}</b> <b data-kind="remove">−{totals.removed}</b>
                </>
              )}
            </button>
          )}
        </header>

        <div
          ref={scroll}
          className="code-scroll custom-scroll"
          onScroll={onScroll}
        >
          <div className="code-column">
            {!root && empty ? (
              <div className="code-start">
                <span className="code-start-mark" aria-hidden="true"><FolderOpen /></span>
                <h2>Open a project</h2>
                <p>Choose the folder you want U1 to read and work in.</p>
                <ul className="recent-folders">
                  {props.settings.recentWorkspaces.slice(0, 5).map((path, index) => (
                    <li key={path} style={{ '--i': index } as React.CSSProperties}>
                      <button type="button" title={path} onClick={() => void props.onAttach(path)}>
                        <Folder />
                        <strong>{shortFolderName(path)}</strong>
                        <span>{path.replace(/^\/Users\/[^/]+/, '~')}</span>
                        <ArrowRight />
                      </button>
                    </li>
                  ))}
                  <li style={{ '--i': 5 } as React.CSSProperties}>
                    <button type="button" data-open onClick={props.onOpenFolder}>
                      <FolderOpen />
                      <strong>Open a folder</strong>
                    </button>
                  </li>
                </ul>
              </div>
            ) : empty ? (
              <div className="code-start">
                <span className="code-start-mark" aria-hidden="true"><CodeXml /></span>
                <h2>What should we build?</h2>
                <div className="code-quick-tools" aria-label="Project tools">
                  <button className="btn" type="button" onClick={() => { setTab('files'); setPanelOpen(true); }}>
                    <Files /> Files
                  </button>
                  <button className="btn" type="button" onClick={() => { setTab('preview'); setPanelOpen(true); }}>
                    <Monitor /> Preview
                  </button>
                </div>
                <ProjectSkyline
                  root={root!}
                  changes={changes}
                  onOpen={(path) => {
                    setOpenFile({ path });
                    setTab('files');
                    setPanelOpen(true);
                  }}
                />
              </div>
            ) : (
              <Transcript
                conversation={conversation}
                actions={{
                  ...props.transcriptActions,
                  openArtifact: (artifact) => {
                    props.transcriptActions.openArtifact(artifact);
                    setShowApp(false);
                    setTab('preview');
                    setPanelOpen(true);
                  },
                }}
                busy={busy}
                speakingId={props.speakingId}
                resolvingIds={props.resolvingIds}
                onDecide={props.onDecide}
                diffsElsewhere={panelOpen}
              />
            )}
          </div>
        </div>
        {props.composer}
        {root && empty && (
          <div className="starters">
            {STARTERS.map(([label, prompt, Icon]) => (
              <button key={label} type="button" onClick={() => props.onSend(prompt)}>
                <Icon /> {label}
              </button>
            ))}
            {changes?.guides && changes.guides.length > 0 && <p>U1 follows the instructions in {changes.guides.map((guide) => guide.path).join(', ')}.</p>}
          </div>
        )}
      </section>

      {panelOpen && root && (
        <aside id={`${tabsId}-workbench`} className="code-panel workspace-panel" aria-label="Workspace tools" style={{ width }}>
          <div className="panel-resize" onPointerDown={resize} title="Drag to resize" />
          <div className="code-workspace-tools">
            <div className="workspace-tabs" ref={toolbar} role="tablist" aria-label="Workspace tools">
              {TABS.map(({ id, label, Icon }, index) => (
                <button
                  key={id}
                  id={`${tabsId}-${id}`}
                  type="button"
                  role="tab"
                  data-tab={id}
                  aria-controls={`${tabsId}-panel`}
                  aria-selected={tab === id}
                  aria-label={id === 'changes' && totals.added + totals.removed > 0 ? `Changes, ${totals.added} added, ${totals.removed} removed` : label}
                  tabIndex={tab === id ? 0 : -1}
                  onKeyDown={(event) => navigateTab(event, index)}
                  onClick={() => setTab(id)}
                >
                  <Icon aria-hidden="true" />
                  <span>{label}</span>
                  {id === 'preview' && terminal.serverUrl && <i aria-hidden="true" className="workspace-preview-live" />}
                </button>
              ))}
            </div>
            <button className="btn quiet workspace-close" type="button" aria-label="Close workspace panel" title="Close workspace panel" onClick={closePanel}>
              <X />
            </button>
          </div>
          <div className="workspace-tool-content" id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${tab}`}>
          {tab === 'changes' && (
            <ChangesPanel
              root={root}
              changes={changes}
              error={error}
              pending={pending}
              busy={busy}
              comments={comments}
              onComments={updateComments}
              onSendReview={(text) =>
                pending.length
                  ? props.onDecide(pending.map((call) => ({ id: call.id, approved: false })), text)
                  : props.onSend(text)
              }
              onChanges={setChanges}
              onToast={onToast}
            />
          )}
          {tab === 'preview' && terminal.serverUrl && props.artifacts.length > 0 && (
            <div className="preview-choice">
              <button type="button" aria-pressed={showApp} onClick={() => setShowApp(true)}>
                Running app
              </button>
              <button type="button" aria-pressed={!showApp} onClick={() => setShowApp(false)}>
                Canvas
              </button>
            </div>
          )}
          {tab === 'preview' && terminal.serverUrl && (showApp || !props.artifacts.length) && (
            <AppPreview url={terminal.serverUrl} />
          )}
          {tab === 'preview' && !(terminal.serverUrl && (showApp || !props.artifacts.length)) && (
            <CanvasPanel
              offline={props.settings.blockOutside}
              artifacts={props.artifacts}
              activeId={props.activeArtifactId}
              onSelectId={props.onSelectArtifact}
            />
          )}
          {tab === 'files' && (
            <FilesPanel openFile={openFile} root={root} changes={changes} busy={busy} onAsk={props.onSend} onSaved={() => void refresh()} />
          )}
          {tab === 'terminal' && (
            <TerminalPanel
              root={root}
              runs={terminal.runs}
              serverUrl={terminal.serverUrl}
              busy={busy}
              onPreview={() => {
                setShowApp(true);
                setTab('preview');
              }}
              onAsk={props.onSend}
              onToast={onToast}
            />
          )}
          {tab === 'race' && (
            <RacePanel
              key={openRace?.id}
              openId={openRace?.id}
              root={root}
              models={props.models}
              busy={busy}
              dirty={Boolean(changes?.files.length)}
              onKept={() => void refresh()}
              onToast={onToast}
            />
          )}
          {tab === 'history' && (
            <HistoryPanel
              root={root}
              conversationId={conversation?.id}
              auditLog={props.auditLog}
              busy={busy}
              onRestored={() => void refresh()}
              onToast={onToast}
            />
          )}
          </div>
        </aside>
      )}
    </div>
  );
}
