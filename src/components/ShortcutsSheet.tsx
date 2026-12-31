import { useEffect, useState } from 'react';
import { Keyboard, Search } from 'lucide-react';
import { useReturnFocus } from '../lib/focus';
import { Sheet } from './overlays/Sheet';
import { Keys } from './overlays/Keys';

export const SHORTCUTS_EVENT = 'u1:shortcuts';
/** Opens the sheet from anywhere, such as a menu. */
export const openShortcuts = () => window.dispatchEvent(new Event(SHORTCUTS_EVENT));

const GROUPS: Array<[string, Array<[string, string]>]> = [
  ['Anywhere', [['⌘ K', 'Search chats, models and actions'], ['⌘ N', 'New chat or task'], ['⌘ ,', 'Settings'], ['⌘ B', 'Show or hide the sidebar'], ['⌘ /', 'This list of shortcuts'], ['⌘ .', 'Stop everything U1 is doing']]],
  ['Screens', [['⌘ 1', 'Chat'], ['⌘ 2', 'Code']]],
  ['In a chat', [['⌘ F', 'Find in this chat'], ['Enter', 'Send'], ['Shift Enter', 'New line'], ['/', 'Pick a skill'], ['Tab', 'Use the suggested next step'], ['Esc', 'Close a menu or dismiss a suggestion']]],
  ['Voice', [['⌥ ⇧ Space', 'Dictate into any app'], ['Control Esc', 'Stop U1 using this Mac']]],
];

/** Every keyboard shortcut on one sheet, in two columns, with a search. */
export function ShortcutsSheet() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  useReturnFocus(open);
  useEffect(() => {
    const show = () => setOpen(true);
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key !== '/') return;
      const other = [...document.querySelectorAll('dialog[open]')].some((node) => !node.classList.contains('ov-shortcuts'));
      if (other) return;
      event.preventDefault();
      setOpen((now) => !now);
    };
    window.addEventListener(SHORTCUTS_EVENT, show);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener(SHORTCUTS_EVENT, show);
      window.removeEventListener('keydown', key);
    };
  }, []);
  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (keys: string, what: string, group: string) => words.every((word) => `${what} ${keys} ${group}`.toLowerCase().includes(word));
  const groups = GROUPS.map(([name, list]) => [name, list.filter(([keys, what]) => fits(keys, what, name))] as const).filter(([, list]) => list.length);

  if (!open) return null;
  return (
    <Sheet title="Keyboard shortcuts" icon={Keyboard} about="Press ⌘ / at any time to see this list." size="l" className="ov-shortcuts" shadeCloses focus=".ov-search input" onClose={() => setOpen(false)}>
      <label className="ov-search">
        <Search aria-hidden="true" />
        <input aria-label="Find a shortcut" placeholder="Find a shortcut" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <div className="ov-shortcut-groups custom-scroll">
        {groups.map(([name, list]) => (
          <section key={name} className="ov-shortcut-group">
            <h3>{name}</h3>
            <dl>
              {list.map(([keys, what]) => (
                <div key={keys}>
                  <dt>{what}</dt>
                  <dd>
                    <Keys keys={keys} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        {!groups.length && <p className="ov-none">No shortcut matches “{query.trim()}”.</p>}
      </div>
    </Sheet>
  );
}
