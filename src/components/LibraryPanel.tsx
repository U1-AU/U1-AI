import { useCallback, useEffect, useRef, useState } from 'react';
import { Blocks, BriefcaseBusiness, ExternalLink, Focus, Github, GraduationCap, Image, LoaderCircle, Monitor, PenLine, Search, SquareCode, Star, type LucideIcon } from 'lucide-react';
import type { ArtifactItem, MadeImage } from '../../shared/types';
import { api } from '../lib/api';
import { GitCloneBar, MacCompanionAppsView } from './AppSourcesExtra';
import { StudyPanel, type StudySource } from './StudyPanel';
import { STARTERS, TOOLS, type Tool } from '../lib/tools';

const TABS = [
  ['tools', 'Tools', Blocks],
  ['study', 'Study', GraduationCap],
  ['code', 'GitHub', Github],
  ['mac', 'Mac apps', Monitor],
] as const;
export type LibraryTab = 'tools' | 'study' | 'code' | 'mac' | 'practice' | 'pictures' | 'spaces' | 'datasets';

const ICONS: Record<Tool['group'], LucideIcon> = { Business: BriefcaseBusiness, 'Text and code': SquareCode, Pictures: Image, 'Sound, 3D and focus': Focus };
const CODE = [
  ['trending-ai', 'New in AI'],
  ['local-ai', 'Runs on your computer'],
  ['agents', 'Agents'],
  ['web-ui', 'Web design'],
  ['all-time', 'Most starred'],
] as const;

interface Found {
  id: string;
  title: string;
  owner: string;
  about: string;
  kind: string;
  likes: number;
  url: string;
}
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

/** Open-source repositories on GitHub. */
function Online({ onAsk }: { onAsk: (text: string) => void }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<(typeof CODE)[number][0]>('trending-ai');
  const [items, setItems] = useState<Found[]>();
  const [error, setError] = useState('');
  const latest = useRef(0);

  const load = useCallback(async (text: string, kind: typeof filter) => {
    const request = ++latest.current;
    setItems(undefined);
    setError('');
    let found: Found[] = [];
    let failure = '';
    try {
      const data = await api.getGitHubTrending(text, kind);
      failure = data.error ?? '';
      found = data.repos.map((repo) => ({
        id: repo.fullName,
        title: repo.fullName.split('/')[1] ?? repo.fullName,
        owner: repo.fullName.split('/')[0],
        about: repo.description,
        kind: repo.language,
        likes: repo.stars,
        url: repo.url,
      }));
    } catch (caught) {
      failure = caught instanceof Error ? caught.message : String(caught);
    }
    // A slow answer to an earlier search must not replace a newer one.
    if (request !== latest.current) return;
    setItems(found);
    setError(failure && 'GitHub could not be reached. Check your internet connection, and that Settings allows outside connections.');
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void load(query.trim(), filter), query ? 350 : 0);
    return () => clearTimeout(timer);
  }, [query, filter, load]);

  return (
    <>
      <p className="muted">Community open-source repositories. Review before cloning or running.</p>
      <label className="hub-search">
        <Search />
        <input aria-label="Search" spellCheck={false} placeholder="Search projects" value={query} onChange={(event) => setQuery(event.target.value)} />
        {!items && <LoaderCircle className="animate-spin" />}
      </label>
      <div className="chips" role="group" aria-label="Kind">
        {CODE.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="muted">
          {error}{' '}
          <button type="button" className="link" onClick={() => void load(query.trim(), filter)}>
            Try again
          </button>
        </p>
      )}
      <div className="hub-grid" aria-busy={!items}>
        {items
          ? items.map((item, index) => (
              <article key={item.id} className="hub-card found" style={{ '--i': Math.min(index, 12) } as React.CSSProperties}>
                <b>{item.title}</b>
                <small>{item.owner}</small>
                {item.about && <p>{item.about}</p>}
                <p>
                  <span>
                    <Star /> {compact.format(item.likes)}
                  </span>
                  {item.kind && <span>{item.kind}</span>}
                  <button
                    type="button"
                    className="link"
                    onClick={() => onAsk(`Explain what the GitHub project ${item.id} is for, and how to try it safely on this computer: ${item.url}`)}
                  >
                    Ask about this
                  </button>
                  <a href={item.url} target="_blank" rel="noreferrer" aria-label={`Open ${item.title}`}>
                    <ExternalLink />
                  </a>
                </p>
              </article>
            ))
          : Array.from({ length: 6 }, (_, index) => <div key={index} className="hub-card skeleton" />)}
      </div>
      {items?.length === 0 && !error && <p className="muted">Nothing found. Try a shorter word.</p>}
    </>
  );
}

/** Built-in tools, study decks, GitHub repositories, and Mac companion apps. */
export function LibraryPanel({
  tab,
  onTab,
  source,
  onSourceUsed,
  blocked: _blocked,
  onOpen,
  onWrite,
  onMakePicture: _onMakePicture,
  onOpenFolder,
  onToast,
}: {
  tab: LibraryTab;
  onTab: (tab: LibraryTab) => void;
  /** An answer to make study cards from */
  source?: StudySource;
  onSourceUsed: () => void;
  /** Outside connections are blocked in Settings */
  blocked: boolean;
  onOpen: (artifact: ArtifactItem) => void;
  onWrite: (text: string) => void;
  /** Changes a picture when one is given */
  onMakePicture: (from?: MadeImage) => void;
  onOpenFolder?: (dirPath: string) => Promise<void>;
  onToast?: (message: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [query, setQuery] = useState('');
  const activeTab = tab === 'study' || tab === 'code' || tab === 'mac' ? tab : 'tools';
  const has = (item: { title: string; about: string }) => `${item.title} ${item.about}`.toLowerCase().includes(query.trim().toLowerCase());
  const tools = TOOLS.filter(has);
  const starters = STARTERS.filter(has);

  return (
    <div className="models extensions">
      <div role="tablist" className="panel-tabs">
        {TABS.map(([id, label, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={activeTab === id} onClick={() => onTab(id)}>
            <Icon /> {label}
          </button>
        ))}
      </div>
      <div className="panel-scroll custom-scroll">
        <div className="ext">
          {activeTab === 'study' ? (
            <StudyPanel source={source} onUsed={onSourceUsed} />
          ) : activeTab === 'mac' ? (
            <MacCompanionAppsView onToast={onToast} />
          ) : activeTab === 'code' ? (
            <>
              <GitCloneBar onOpenFolder={onOpenFolder} onToast={onToast} />
              <Online onAsk={onWrite} />
            </>
          ) : (
            <>
              <div className="ext-bar">
                <input type="search" aria-label="Search" placeholder="Search tools" value={query} onChange={(event) => setQuery(event.target.value)} />
              </div>
              {starters.length > 0 && (
                <>
                  <h3>Make something</h3>
                  <p className="muted">Puts a beginning in the message box for you to finish.</p>
                  <ul className="tool-rows">
                    {starters.map((starter, index) => (
                      <li key={starter.title} style={{ '--i': index } as React.CSSProperties}>
                        <button type="button" onClick={() => onWrite(starter.text)}>
                          <PenLine />
                          <b>{starter.title}</b>
                          <small>{starter.about}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {(Object.keys(ICONS) as Array<Tool['group']>).map((group) => {
                const Icon = ICONS[group];
                const shown = tools.filter((tool) => tool.group === group);
                return (
                  shown.length > 0 && (
                    <section key={group}>
                      <h3>{group}</h3>
                      <ul className="tool-rows">
                        {shown.map((tool, index) => (
                          <li key={tool.id} style={{ '--i': index } as React.CSSProperties}>
                            <button
                              type="button"
                              onClick={() => onOpen({ id: `tool-${tool.id}`, title: tool.title, language: 'html', kind: 'html', content: tool.html, createdAt: Date.now(), tool: true })}
                            >
                              <Icon />
                              <b>{tool.title}</b>
                              <small>{tool.about}</small>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )
                );
              })}
              {tools.length + starters.length === 0 && <p className="muted">Nothing found. Try a shorter word.</p>}
              {tools.length > 0 && <p className="muted">These tools run on this computer. They work without the internet.</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
