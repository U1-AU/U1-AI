import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Code2, CornerDownLeft, MessageSquare, Search } from 'lucide-react';
import { api } from '../lib/api';
import type { Conversation, InstalledModel } from '../../shared/types';
import { BrandIcon } from './BrandIcon';
import { useReturnFocus } from '../lib/focus';
import { age } from '../lib/chatGroups';
import { buildCommands, rank, type Command, type PaletteActions } from './overlays/palette/commands';
import { PrismInput } from './overlays/palette/PrismInput';
import { Keys } from './overlays/Keys';
import { useLeave } from './overlays/Sheet';

/** The words typed, marked where they appear in a label. */
function marked(label: string, words: string[]): ReactNode {
  if (!words.length) return label;
  const pattern = new RegExp(`(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return label.split(pattern).map((part, index) => (index % 2 ? <mark key={index}>{part}</mark> : <Fragment key={index}>{part}</Fragment>));
}

/** The command menu: one field that finds chats, screens, models and actions, opened with ⌘K. */
export function CommandPalette({
  models,
  recent = [],
  onClose,
  ...actions
}: PaletteActions & {
  models: InstalledModel[];
  /** The latest chats, shown first before anything is typed */
  recent?: Conversation[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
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

  // What was said in a chat is searched on the server, which has all of it.
  const [chats, setChats] = useState<Command[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (wanted.length < 2) {
      setSearching(false);
      return setChats([]);
    }
    const stop = new AbortController();
    setSearching(true);
    const timer = window.setTimeout(() => {
      api.search(wanted, stop.signal).then(
        (hits) => {
          setSearching(false);
          setChats(
            hits
              .filter((hit) => hit.kind === 'chat')
              .slice(0, 8)
              .map((hit) => ({ id: 'chat ' + hit.id, group: 'Chats', label: hit.title, about: hit.snippet.replace(/[[\]]/g, ''), icon: MessageSquare, run: () => latest.current.onOpenChat(hit.id) })),
          );
        },
        () => setSearching(false),
      );
    }, 120);
    return () => {
      window.clearTimeout(timer);
      stop.abort();
    };
  }, [wanted]);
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
  const found = [...recents, ...chats, ...matching];
  const at = Math.min(index, Math.max(0, found.length - 1));
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at, wanted]);

  const run = (item?: Command) => {
    if (!item) return;
    onClose();
    item.run();
  };
  // Rows are grouped where their group changes.
  const groups: Array<{ name: string; rows: Array<{ item: Command; i: number }> }> = [];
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
        leave();
      }}
      onClick={(event) => event.target === event.currentTarget && leave()}
      onKeyDown={(event) => {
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
      <div className="ov-palette-search" data-searching={searching || undefined}>
        <Search aria-hidden="true" />
        <PrismInput
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={found[at] && `command-${at}`}
          aria-label="Search chats, screens, models and actions"
          placeholder="Search chats, screens, models and actions"
          spellCheck={false}
          value={query}
          onChange={(event) => {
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
        {!found.length && (
          <div className="ov-none">
            <b>Nothing matches “{query.trim()}”</b>
            <span>{searching ? 'Still looking through your chats…' : 'Try fewer words, or the name of a screen or model.'}</span>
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
    </dialog>
  );
}
