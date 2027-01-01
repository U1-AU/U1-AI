import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Search, X } from 'lucide-react';
import { PART_GROUPS, PART_INFO, PARTS, type Part } from '../SettingsPart';

/** The list on the left of Settings: a search that filters as you type, and the parts in their groups. */
export function SettingsNav({
  part,
  query,
  counts,
  onQuery,
  onShow,
}: {
  part: Part;
  query: string;
  /** During a search, how many rows each part still shows */
  counts: Record<string, number>;
  onQuery: (query: string) => void;
  onShow: (part: Part) => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  const searching = Boolean(query.trim());
  // Command or Control and F look in Settings while it is open.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        event.stopImmediatePropagation();
        box.current?.focus();
        box.current?.select();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  return (
    <nav className="st-nav" aria-label="Settings">
      <label className="st-search" data-filled={searching || undefined}>
        <Search aria-hidden="true" />
        <input
          ref={box}
          type="search"
          aria-label="Search settings"
          placeholder="Search settings"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query) {
              event.stopPropagation();
              onQuery('');
            }
          }}
        />
        {searching ? (
          <button type="button" className="st-search-clear" aria-label="Clear the search" onClick={() => onQuery('')}>
            <X />
          </button>
        ) : (
          <kbd aria-hidden="true">⌘F</kbd>
        )}
      </label>
      <div className="st-nav-list custom-scroll">
        {PART_GROUPS.map((group) => (
          <div key={group} className="st-nav-group" role="group" aria-label={group}>
            <span className="st-nav-label">{group}</span>
            {PARTS.filter((name) => PART_INFO[name].group === group).map((name) => {
              const Icon = PART_INFO[name].icon;
              const current = !searching && part === name;
              const hits = counts[name] ?? 0;
              return (
                <button
                  key={name}
                  type="button"
                  className="st-nav-item"
                  aria-current={current ? 'page' : undefined}
                  data-miss={(searching && !hits) || undefined}
                  onClick={() => onShow(name)}
                >
                  {current && <motion.i className="st-nav-glow" layoutId="st-nav-here" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                  <span className="st-nav-icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <span className="st-nav-name">{name}</span>
                  {searching && hits > 0 && <span className="st-count num">{hits}</span>}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}
