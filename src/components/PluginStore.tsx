import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowLeft, Bot as BotIcon, Download, ExternalLink, LoaderCircle, PackagePlus, Search, Terminal, Wand2 } from 'lucide-react';
import type { InstalledPlugin } from '../../shared/plugins';
import type { Pack, PackItem, StorePlugin } from '../../shared/pulls';
import type { Library } from '../lib/useLibrary';
import { api } from '../lib/api';
import { pullItems, pullsApi, readItem } from '../lib/pulls';
import { pluginsApi } from '../lib/plugins';
import { holds, PluginDetails, type RunPlugin } from './InstalledPlugins';
import { OWN_PACKS, addPack, partsOf, type OwnPack } from '../lib/packs';
import { ProgressBar } from './ProgressBar';
import { sure } from './Sure';
import { BrandIcon } from './BrandIcon';

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

const KINDS = {
  skill: { one: 'skill', many: 'skills', Icon: Wand2 },
  bot: { one: 'bot', many: 'bots', Icon: BotIcon },
  command: { one: 'command', many: 'commands', Icon: Terminal },
} as const;
const PAGE = 24;
const say = (error: unknown) => (error instanceof Error ? error.message : String(error));

const ownParts = (library: Library, pack: string) => partsOf(library.extras, pack);

function ItemRow({ item, checked, own, onCheck }: { item: PackItem; checked: boolean; own: boolean; onCheck: () => void }) {
  const [text, setText] = useState<string>();
  const [open, setOpen] = useState(false);
  const { Icon, one } = KINDS[item.kind];
  const read = () => {
    setOpen(!open);
    if (text === undefined) readItem(item).then((file) => setText([file.note, file.instructions].filter(Boolean).join('\n\n')), (error) => setText(say(error)));
  };
  return (
    <li>
      <label>
        <input type="checkbox" checked={checked} onChange={onCheck} />
        <Icon />
        <span>
          {item.name}
          <small>{own ? `${one}, pulled` : one}</small>
        </span>
      </label>
      <button type="button" className="link" aria-expanded={open} onClick={read}>
        {open ? 'Close' : 'Read'}
      </button>
      {open && <pre className="custom-scroll" tabIndex={0}>{text ?? 'Reading…'}</pre>}
    </li>
  );
}

function Detail({ plugin, library, installed, run, onBack, onToast }: { plugin: StorePlugin; library: Library; installed?: InstalledPlugin; run: RunPlugin; onBack: () => void; onToast: Toast }) {
  const [installing, setInstalling] = useState(false);
  const [pack, setPack] = useState<Pack>();
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; of: number }>();
  const own = ownParts(library, plugin.name);
  const has = (item: PackItem) => own.some((part) => part.item.name === item.name && (part.kind === 'bots') === (item.kind === 'bot'));
  useEffect(() => {
    let alive = true;
    pullsApi.pack(plugin.link, plugin.parts).then(
      (found) => {
        if (!alive) return;
        setPack(found);
        // A large collection would fill every menu, so then the person picks.
        if (found.items.length <= 30) setPicked(new Set(found.items.map((item) => item.link)));
      },
      (failure) => alive && setError(say(failure)),
    );
    return () => {
      alive = false;
    };
  }, [plugin]);

  const pull = async (items: PackItem[], updating = false) => {
    setProgress({ done: 0, of: items.length });
    const result = await pullItems(items, plugin.name, library.extras, (done) => setProgress({ done, of: items.length }));
    library.setExtras(result.extras);
    setProgress(undefined);
    if (result.failed.length) onToast(`Could not pull ${result.failed.slice(0, 3).join(', ')}${result.failed.length > 3 ? ' and more' : ''}. Try again in a minute.`, 'error');
    else if (updating) onToast(result.changed ? `Updated ${result.changed} of ${items.length} parts of ${plugin.name}` : `${plugin.name} is up to date`, 'success');
    else onToast(`Pulled ${plugin.name}. Skills are under Options in the message box, and bots are in the Bots tab.`, 'success');
  };
  const remove = async () => {
    if (!(await sure(`Remove everything that came with ${plugin.name}?`, 'Remove', 'You can pull it again.'))) return;
    try {
      for (const { kind, item } of own) library.setExtras(await api.deleteExtra(kind, item.id));
      onToast(`Removed ${plugin.name}`, 'success');
    } catch (failure) {
      onToast(say(failure), 'error');
    }
  };
  const chosen = pack?.items.filter((item) => picked.has(item.link)) ?? [];
  const counts = (['skill', 'bot', 'command'] as const).flatMap((kind) => {
    const count = pack?.items.filter((item) => item.kind === kind).length ?? 0;
    return count ? [`${count} ${count === 1 ? KINDS[kind].one : KINDS[kind].many}`] : [];
  });
  return (
    <section className="pack">
      <button type="button" className="btn quiet" onClick={onBack}>
        <ArrowLeft /> All plugins
      </button>
      <h3 className="store-name"><BrandIcon of={[plugin.name, plugin.by]} size={22} />{plugin.name}</h3>
      <p>{installed?.about || plugin.about}</p>
      <p className="muted">
        By {plugin.by}
        {installed ? `. ${holds(installed)}` : counts.length > 0 && `. It has ${counts.join(', ')}`}.{' '}
        <a className="link" href={plugin.link} target="_blank" rel="noreferrer">
          See it on GitHub <ExternalLink />
        </a>
      </p>
      {error && <p role="alert">{error}</p>}
      {!pack && !error && (
        <p className="muted">
          <LoaderCircle className="animate-spin" /> Looking inside…
        </p>
      )}
      {installed ? (
        <PluginDetails plugin={installed} run={run} />
      ) : (
        <div className="plugin-install">
          <button
            type="button"
            className="btn primary"
            disabled={installing}
            onClick={async () => {
              setInstalling(true);
              await run(() => pluginsApi.install(plugin.link, plugin.name, plugin.parts), `Installed ${plugin.name}. U1 uses its skills when they fit, and you can pick them with / in the message box.`);
              setInstalling(false);
            }}
          >
            {installing ? <LoaderCircle className="animate-spin" /> : <PackagePlus />}
            {installing ? 'Installing…' : 'Install'}
          </button>
          <p className="muted">Keeps the plugin as it was made, with its scripts and connectors. Nothing in it runs until you allow it.</p>
        </div>
      )}
      {pack && pack.items.length > 0 && !installed && (
        <details className="pack-parts" open={own.length > 0}>
          <summary>Or pull single parts that you can change</summary>
          {(
            <>
              <div className="pack-actions">
                <button type="button" className="btn primary" disabled={Boolean(progress) || !chosen.length} onClick={() => void pull(chosen)}>
                  <Download />
                  {chosen.length === pack.items.length ? 'Pull everything' : `Pull ${chosen.length}`}
                </button>
                {own.length > 0 && (
                  <>
                    <button type="button" className="btn" disabled={Boolean(progress)} onClick={() => void pull(pack.items.filter(has), true)}>
                      Update
                    </button>
                    <button type="button" className="btn quiet" disabled={Boolean(progress)} onClick={() => void remove()}>
                      Remove
                    </button>
                  </>
                )}
                <button type="button" className="link" onClick={() => setPicked(new Set(chosen.length === pack.items.length ? [] : pack.items.map((item) => item.link)))}>
                  {chosen.length === pack.items.length ? 'Choose none' : 'Choose all'}
                </button>
              </div>
              {progress && (
                <p className="pack-progress" role="status">
                  <ProgressBar percent={(progress.done / progress.of) * 100} label={`Pulling ${plugin.name}`} />
                  <small>
                    {progress.done} of {progress.of}
                  </small>
                </p>
              )}
              <p className="muted">These are instructions that steer a model. They are written by others, so read a part before you rely on it. An update replaces your own changes.</p>
              <ul className="pack-list">
                {pack.items.map((item) => (
                  <ItemRow
                    key={item.link}
                    item={item}
                    own={has(item)}
                    checked={picked.has(item.link)}
                    onCheck={() => {
                      const next = new Set(picked);
                      if (!next.delete(item.link)) next.add(item.link);
                      setPicked(next);
                    }}
                  />
                ))}
              </ul>
            </>
          )}
        </details>
      )}
    </section>
  );
}

/** Sets that come with U1. One press adds them, and they can be read first. */
function OwnPacks({ library, onToast }: { library: Library; onToast: Toast }) {
  const [reading, setReading] = useState<string>();
  const [busy, setBusy] = useState('');
  const add = async (pack: OwnPack) => {
    setBusy(pack.name);
    try {
      library.setExtras(await addPack(pack, library.extras));
      onToast(`Added ${pack.name}. Skills are under Options in the message box, and bots are in the Bots tab.`, 'success');
    } catch (failure) {
      onToast(say(failure), 'error');
    }
    setBusy('');
  };
  const remove = async (pack: OwnPack) => {
    if (!(await sure(`Remove everything that came with ${pack.name}?`, 'Remove', 'You can add it again, but your own changes to it are lost.'))) return;
    try {
      for (const { kind, item } of ownParts(library, pack.name)) library.setExtras(await api.deleteExtra(kind, item.id));
      onToast(`Removed ${pack.name}`, 'success');
    } catch (failure) {
      onToast(say(failure), 'error');
    }
  };
  return (
    <>
      <h3>Made for U1</h3>
      <ul className="ext-grid own-packs">
        {OWN_PACKS.map((pack) => {
          const parts = [...pack.bots, ...pack.skills];
          const added = ownParts(library, pack.name);
          const missing = parts.filter((part) => !added.some(({ item }) => item.name === part.name)).length;
          return (
            <li key={pack.name}>
              <b>{pack.name}</b>
              <p>{pack.about}</p>
              <span className="item-actions">
                {missing > 0 && (
                  <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => void add(pack)}>
                    {busy === pack.name ? 'Adding…' : added.length ? `Add the other ${missing}` : 'Add'}
                  </button>
                )}
                {added.length > 0 && (
                  <button type="button" className="btn quiet" disabled={Boolean(busy)} onClick={() => void remove(pack)}>
                    Remove
                  </button>
                )}
                <button type="button" className="link" aria-expanded={reading === pack.name} onClick={() => setReading(reading === pack.name ? undefined : pack.name)}>
                  {reading === pack.name ? 'Close' : `${pack.bots.length} ${pack.bots.length === 1 ? 'bot' : 'bots'}, ${pack.skills.length} skills`}
                </button>
              </span>
              {reading === pack.name && (
                <div className="own-pack-text">
                  {parts.map((part) => (
                    <details key={part.name}>
                      <summary>{part.name}</summary>
                      <p>{part.instructions}</p>
                    </details>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <h3>Shared by others</h3>
    </>
  );
}

/** Plugins that others share on GitHub, to look into and pull. */
export function PluginStore({ library, installed, run, onToast }: { library: Library; installed: InstalledPlugin[]; run: RunPlugin; onToast: Toast }) {
  const [plugins, setPlugins] = useState<StorePlugin[]>();
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<StorePlugin>();
  const load = () => {
    setError('');
    pullsApi.store().then(setPlugins, (failure) => setError(say(failure)));
  };
  useEffect(load, []);
  const installedAs = (plugin: StorePlugin) => installed.find((item) => item.from === plugin.link && item.name.length > 0 && (!plugin.parts || String(item.parts) === String(plugin.parts)));
  if (open) return <Detail plugin={open} library={library} installed={installedAs(open)} run={run} onBack={() => setOpen(undefined)} onToast={onToast} />;

  const link = /^(https?:\/\/)?(www\.)?github\.com\/[\w.-]+\/[\w.-]+/i.test(query.trim()) ? query.trim() : '';
  const words = query.trim().toLowerCase().split(/\s+/);
  const isOwn = (plugin: StorePlugin) => Boolean(installedAs(plugin)) || ownParts(library, plugin.name).length > 0;
  const groups = [...new Set((plugins ?? []).map((plugin) => plugin.group))].sort((a, b) => Number(a === 'Other') - Number(b === 'Other') || a.localeCompare(b));
  const found = (plugins ?? [])
    .filter((plugin) => (group === 'Yours' ? isOwn(plugin) : !group || plugin.group === group) && words.every((word) => `${plugin.name} ${plugin.about} ${plugin.by}`.toLowerCase().includes(word)))
    .sort((a, b) => Number(b.name.toLowerCase().includes(words[0])) - Number(a.name.toLowerCase().includes(words[0])));
  return (
    <>
      <form
        className="hub-search"
        onSubmit={(event) => {
          event.preventDefault();
          if (link) setOpen({ id: link, name: link.split('/').filter(Boolean).at(-1)!.replace(/\.git$/, '').replace(/[-_]+/g, ' '), about: 'From the link that you pasted.', by: link.split('github.com/')[1].split('/')[0], group: '', link });
        }}
      >
        <Search />
        <input
          aria-label="Search plugins, or paste a GitHub link"
          spellCheck={false}
          placeholder="Search plugins, or paste a GitHub link"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setShown(PAGE);
          }}
        />
        {link && <button className="btn primary">Look inside</button>}
      </form>
      {!query && !group && <OwnPacks library={library} onToast={onToast} />}
      <div className="chips" role="group" aria-label="Kind">
        {['', ...groups, 'Yours'].map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={group === name}
            onClick={() => {
              setGroup(name);
              setShown(PAGE);
            }}
          >
            {name || 'All'}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="muted">
          {error}{' '}
          <button type="button" className="link" onClick={load}>
            Try again
          </button>
        </p>
      )}
      {!link && (
        <ul className="ext-grid store-grid" aria-busy={!plugins && !error}>
          {!plugins && !error && Array.from({ length: 6 }, (_, index) => <li key={index} className="skeleton" />)}
          {found.slice(0, shown).map((plugin, index) => (
            <li key={plugin.id} style={{ '--i': Math.min(index % PAGE, 10) } as CSSProperties}>
              <b className="store-name"><BrandIcon of={[plugin.name, plugin.by]} size={18} />{plugin.name}</b>
              <p>{plugin.about}</p>
              <span className="item-actions">
                <button type="button" className="btn" onClick={() => setOpen(plugin)}>
                  {isOwn(plugin) ? 'Change' : 'Look inside'}
                </button>
                <small className="muted">
                  {installedAs(plugin) ? 'Installed, by' : isOwn(plugin) ? 'Pulled, by' : 'By'} {plugin.by}
                </small>
              </span>
            </li>
          ))}
        </ul>
      )}
      {!link && found.length > shown && (
        <button type="button" className="btn store-more" onClick={() => setShown(shown + PAGE)}>
          Show more of {found.length}
        </button>
      )}
      {!link && plugins && !found.length && <p className="muted">{group === 'Yours' ? 'You have not installed or pulled a plugin from these lists yet.' : 'No plugin matches. Try one word, or paste a link to any plugin on GitHub.'}</p>}
    </>
  );
}
