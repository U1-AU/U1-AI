import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Code2, CornerDownLeft, FileText, Folder, MessageSquare, Plug, Search } from 'lucide-react';
import { api } from '../lib/api';
import type { Conversation, InstalledModel, McpServerConfig, Project } from '../../shared/types';
import { BrandIcon } from './BrandIcon';
import { useReturnFocus } from '../lib/focus';
import { age } from '../lib/chatGroups';
import { buildCommands, rank, type Command, type PaletteActions } from './overlays/palette/commands';
import { PrismInput } from './overlays/palette/PrismInput';
import { Keys } from './overlays/Keys';
import { useLeave } from './overlays/Sheet';
import { listPaletteFiles, paletteMetadata, visiblePaletteResults, type PalettePreview } from '../lib/paletteSearch';
import { ResultPreview } from './overlays/palette/ResultPreview';

type SearchCommand = Command & { preview?: PalettePreview };

/** The words typed, marked where they appear in a label. */
function marked(label: string, words: string[]): ReactNode {
  if (!words.length) return label;
  const pattern = new RegExp(`(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return label.split(pattern).map((part, index) => (index % 2 ? <mark key={index}>{part}</mark> : <Fragment key={index}>{part}</Fragment>));
}

/** Universal local search and commands, opened with ⌘K. */
export function CommandPalette({
  models,
  recent = [],
  projects = [],
  connections = [],
  conversations = [],
  workspace = null,
  conversationId,
  onProjectChat,
  onClose,
  ...actions
}: PaletteActions & {
  models: InstalledModel[];
  /** The latest chats, shown first before anything is typed */
  recent?: Conversation[];
  projects?: Project[];
  connections?: McpServerConfig[];
  conversations?: Conversation[];
  workspace?: string | null;
  conversationId?: string;
  onProjectChat: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [preview, setPreview] = useState<PalettePreview>();
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const { leaving, leave } = useLeave(onClose);
  // When the menu closes, the keyboard goes back to where it was.
  useReturnFocus(true);

  const wanted = query.trim().toLowerCase();
  const words = wanted.split(/\s+/).filter(Boolean);
  // The app passes new functions on every render, so the list is built for the models and the words only.
  const latest = useRef(actions);
  latest.current = actions;
  const commands = useMemo(
    () =>
      buildCommands(
        new Proxy({} as PaletteActions, { get: (_, key: keyof PaletteActions) => (...args: never[]) => (latest.current[key] as (...input: never[]) => void)(...args) }),
        models,
      ),
    [models],
  );
  const matching = useMemo(() => rank(commands, wanted), [commands, wanted]);

  // Chat and document text stay on the local server. File search is filename-only in the attached folder.
  const resultKey = JSON.stringify([wanted, workspace, conversationId]);
  const [results, setResults] = useState<{ key: string; hits: SearchCommand[]; incomplete: boolean; warning: string } | null>(null);
  const searching = wanted.length >= 2 && results?.key !== resultKey;
  const remote = visiblePaletteResults(resultKey, results);
  const warning = results?.key === resultKey ? results.warning : '';
  const incomplete = results?.key === resultKey && results.incomplete;
  useEffect(() => {
    if (wanted.length < 2) return;
    const stop = new AbortController();
    const timer = window.setTimeout(async () => {
      const [text, files] = await Promise.allSettled([
        api.search(wanted, stop.signal),
        workspace ? listPaletteFiles(wanted, workspace, conversationId, stop.signal) : Promise.resolve({ paths: [], incomplete: false }),
      ]);
      if (stop.signal.aborted) return;
      const hits: SearchCommand[] = [];
      if (text.status === 'fulfilled') {
        for (const kind of ['chat', 'doc'] as const) {
          for (const hit of text.value.filter(item => item.kind === kind).slice(0, 8)) {
            hits.push({
              id: kind + ' ' + hit.id,
              group: kind === 'chat' ? 'Chats' : 'Knowledge documents',
              label: hit.title,
              about: hit.snippet.replace(/[[\]]/g, ''),
              icon: kind === 'chat' ? MessageSquare : FileText,
              run: () => latest.current.onOpenChat(hit.id),
              ...(kind === 'doc' && { preview: { kind: 'doc', id: hit.id, title: hit.title } as const }),
            });
          }
        }
      }
      if (files.status === 'fulfilled' && workspace) {
        for (const path of files.value.paths.slice(0, 8)) {
          hits.push({
            id: 'file ' + path, group: 'Attached folder filenames', label: path, about: 'Read-only local preview', icon: FileText,
            run: () => undefined, preview: { kind:'file', title:path, root:workspace, conversationId, path },
          });
        }
      }
      setResults({
        key: resultKey, hits,
        incomplete: files.status === 'fulfilled' && files.value.incomplete,
        warning: [text.status === 'rejected' && 'Chat or document search unavailable.', files.status === 'rejected' && 'Attached folder search unavailable.'].filter(Boolean).join(' '),
      });
      setIndex(0);
    }, 160);
    return () => { window.clearTimeout(timer); stop.abort(); };
  }, [wanted, workspace, conversationId, resultKey]);

  const metadata: SearchCommand[] = paletteMetadata(wanted, projects, connections).map(item => ({
    id: item.kind + ' ' + item.id,
    group: item.kind === 'project' ? 'Projects' : item.kind === 'source' ? 'Project reference filenames' : 'Enabled connections',
    label: item.title,
    about: item.subtitle,
    icon: item.kind === 'project' ? Folder : item.kind === 'source' ? FileText : Plug,
    run: () => undefined,
    preview: item,
  }));
  const recents: Command[] = wanted
    ? []
    : recent.map((chat) => ({
        id: 'recent ' + chat.id,
        group: 'Recent chats',
        label: chat.title,
        meta: age(chat.updatedAt),
        icon: chat.mode === 'chat' ? MessageSquare : Code2,
        run: () => latest.current.onOpenChat(chat.id),
      }));
  const found: SearchCommand[] = [...recents, ...remote, ...metadata, ...matching];
  const at = Math.min(index, Math.max(0, found.length - 1));
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at, wanted]);

  const run = (item?: SearchCommand) => {
    if (!item) return;
    if (item.preview) { setPreview(item.preview); return; }
    onClose();
    item.run();
  };
  // Rows are grouped where their group changes.
  const groups: Array<{ name: string; rows: Array<{ item: SearchCommand; i: number }> }> = [];
  found.forEach((item, i) => {
    if (groups.at(-1)?.name !== item.group) groups.push({ name: item.group, rows: [] });
    groups.at(-1)!.rows.push({ item, i });
  });

  return (
    <dialog
      className="ov-surface ov-palette"
      aria-label="Search and commands"
      data-leaving={leaving || undefined}
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (preview) setPreview(undefined); else leave();
      }}
      onClick={(event) => event.target === event.currentTarget && leave()}
      onKeyDown={(event) => {
        if (preview) return;
        const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
        if (step && found.length) {
          event.preventDefault();
          setIndex((at + step + found.length) % found.length);
        }
        if ((event.key === 'Home' || event.key === 'End') && event.ctrlKey && found.length) {
          event.preventDefault();
          setIndex(event.key === 'Home' ? 0 : found.length - 1);
        }
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          run(found[at]);
        }
      }}
    >
      {preview ? (
        <>
          <div className="ov-palette-search">
            <button className="btn quiet" autoFocus type="button" aria-label="Back to search" onClick={() => setPreview(undefined)}><ArrowLeft /></button>
            <strong className="truncate">{preview.title}</strong>
          </div>
          <div className="ov-palette-list ov-search-preview custom-scroll" aria-label="Local search preview">
            <ResultPreview item={preview} projects={projects} connections={connections} conversations={conversations} workspace={workspace}
              conversationId={conversationId} onSelect={setPreview}
              onOpenChat={id => { onClose(); latest.current.onOpenChat(id); }}
              onProjectChat={id => { onClose(); onProjectChat(id); }} />
          </div>
          <footer className="ov-palette-foot"><span>Local search preview</span><span className="ov-palette-hint"><Keys keys="esc" /> Back</span></footer>
        </>
      ) : (
      <>
      <div className="ov-palette-search" data-searching={searching || undefined}>
        <Search aria-hidden="true" />
        <PrismInput
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={found[at] && `command-${at}`}
          aria-label="Search chats, projects, files, models and connections"
          placeholder="Search chats, projects, files, models and connections"
          maxLength={160}
          spellCheck={false}
          value={query}
          onChange={(event) => {
            if (event.target.value.trim().toLowerCase() !== wanted) setResults(null);
            setQuery(event.target.value);
            setIndex(0);
          }}
        />
        <Keys keys="esc" />
        <i className="ov-palette-beam" aria-hidden="true" />
      </div>
      <div id={listId} role="listbox" aria-label="Commands" className="ov-palette-list custom-scroll" ref={list}>
        {groups.map((group) => (
          <div key={group.name} role="group" aria-label={group.name} className="ov-group">
            <p className="ov-group-title" role="presentation">
              {group.name}
            </p>
            {group.rows.map(({ item, i }) => {
              const selected = i === at;
              return (
                <div
                  key={item.id}
                  id={`command-${i}`}
                  role="option"
                  tabIndex={-1}
                  aria-selected={selected}
                  className="ov-row"
                  data-tone={item.tone}
                  onMouseMove={() => i !== at && setIndex(i)}
                  onClick={() => run(item)}
                >
                  {selected && <motion.span layoutId="palette-glow" className="ov-row-glow" transition={{ type: 'spring', stiffness: 640, damping: 44, mass: 0.6 }} />}
                  <span className="ov-row-icon" aria-hidden="true">
                    {item.brand ? <BrandIcon of={item.brand} size={16} fallback={<item.icon />} /> : <item.icon />}
                  </span>
                  <span className="ov-row-text">
                    <span className="ov-row-label">{marked(item.label, words)}</span>
                    {item.about && <em>{item.about}</em>}
                  </span>
                  {item.meta && <small className="ov-row-meta">{item.meta}</small>}
                  {item.keys && <Keys keys={item.keys} />}
                  {selected && <CornerDownLeft className="ov-row-enter" aria-hidden="true" />}
                </div>
              );
            })}
          </div>
        ))}
        {(warning || incomplete) && <p className="ov-search-note" role="status">{warning} {incomplete ? 'File search is bounded; further filenames may exist.' : ''}</p>}
        {!found.length && (
          <div className="ov-none">
            <b>Nothing matches “{query.trim()}”</b>
            <span>{searching ? 'Searching local chats, documents and attached folder…' : 'Try fewer words or a different project, file or screen.'}</span>
          </div>
        )}
      </div>
      <footer className="ov-palette-foot">
        <span className="ov-palette-count num">{found.length === 1 ? '1 result' : `${found.length} results`}</span>
        <span className="ov-palette-hint">
          <Keys keys="↑ ↓" /> Move
        </span>
        <span className="ov-palette-hint">
          <Keys keys="↵" /> Open
        </span>
        <span className="ov-palette-hint">
          <Keys keys="esc" /> Close
        </span>
      </footer>
      </>
      )}
    </dialog>
  );
}
