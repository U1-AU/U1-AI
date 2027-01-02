import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, BookOpen, Bot as BotIcon, Download, ExternalLink, LoaderCircle, PackagePlus, Sparkles, Terminal, Wand2 } from 'lucide-react';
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
import { Badge, Panel } from '../ui';
import { errorText } from './catalog/discover';
import { CommunityRadar } from './catalog/plugins/CommunityRadar';
import { Card, Grid, LogoTile, SourceLogoTile, Note, Pills, Placeholders, SearchField, Section } from './catalog/parts';

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

const KINDS = {
  skill: { one: 'skill', many: 'skills', Icon: Wand2 },
  bot: { one: 'bot', many: 'bots', Icon: BotIcon },
  command: { one: 'command', many: 'commands', Icon: Terminal },
} as const;
const PAGE = 24;

const ownParts = (library: Library, pack: string) => partsOf(library.extras, pack);

function ItemRow({ item, checked, own, onCheck }: { item: PackItem; checked: boolean; own: boolean; onCheck: () => void }) {
  const [text, setText] = useState<string>();
  const [open, setOpen] = useState(false);
  const { Icon, one } = KINDS[item.kind];
  const read = () => {
    setOpen(!open);
    if (text === undefined) readItem(item).then((file) => setText([file.note, file.instructions].filter(Boolean).join('\n\n')), (error) => setText(errorText(error)));
  };
  return (
    <li className="cat-part" data-open={open || undefined}>
      <label className="cat-part-pick">
        <input type="checkbox" checked={checked} onChange={onCheck} />
        <span className="cat-part-icon" aria-hidden="true">
          <Icon />
        </span>
        <span className="cat-part-name">
          {item.name}
          <small>{own ? `${one}, pulled` : one}</small>
        </span>
      </label>
      <button type="button" className="btn quiet" aria-expanded={open} onClick={read}>
        <BookOpen /> {open ? 'Close' : 'Read'}
      </button>
      {open && (
        <pre className="cat-part-text custom-scroll" tabIndex={0}>
          {text ?? 'Reading…'}
        </pre>
      )}
    </li>
  );
}

function Detail({ plugin, library, installed, run, onBack, onToast,conversationId }: { conversationId?:string; plugin: StorePlugin; library: Library; installed?: InstalledPlugin; run: RunPlugin; onBack: () => void; onToast: Toast }) {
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
      (failure) => alive && setError(errorText(failure)),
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
      onToast(errorText(failure), 'error');
    }
  };
  const chosen = pack?.items.filter((item) => picked.has(item.link)) ?? [];
  const counts = (['skill', 'bot', 'command'] as const).flatMap((kind) => {
    const count = pack?.items.filter((item) => item.kind === kind).length ?? 0;
    return count ? [`${count} ${count === 1 ? KINDS[kind].one : KINDS[kind].many}`] : [];
  });
  return (
    <motion.section className="cat-detail" aria-label={plugin.name} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
      <button type="button" className="btn quiet cat-back" onClick={onBack}>
        <ArrowLeft /> All plugins
      </button>
      <header className="cat-detail-hero">
        <SourceLogoTile source={plugin.link} size="xl" />
        <div>
          <h3 className="display">{plugin.name}</h3>
          <p>{installed?.about || plugin.about}</p>
          <p className="cat-detail-meta">
            <span>By {plugin.by}</span>
            {installed ? <span>{holds(installed)}</span> : counts.length > 0 && <span>{counts.join(', ')}</span>}
            <a className="link" href={plugin.link} target="_blank" rel="noreferrer">
              See it on GitHub <ExternalLink />
            </a>
          </p>
        </div>
        {installed ? (
          <Badge tone="aqua" dot>
            Installed
          </Badge>
        ) : (
          <button
            type="button"
            className="btn primary cat-detail-install"
            disabled={installing}
            onClick={async () => {
              if(!await sure('Install external plugin files?', 'Install disabled','This copies the repository files, including any scripts. Skills, hooks and connectors remain disabled until separately reviewed and enabled.'))return;
              setInstalling(true);
              await run(() => pluginsApi.install(plugin.link, plugin.name, plugin.parts,conversationId), `Installed ${plugin.name} disabled. Review its permissions before enabling.`);
              setInstalling(false);
            }}
          >
            {installing ? <LoaderCircle className="cat-spin" /> : <PackagePlus />}
            {installing ? 'Installing…' : 'Install'}
          </button>
        )}
      </header>
      {!installed && <Note>Full import copies repository files and starts disabled. Claude/Codex compatibility varies; scripts and MCP connectors have separate permission gates. Use Pull plugin from source for a pinned text-only review.</Note>}
      {error && <Note alert>{error}</Note>}
      {!pack && !error && (
        <p className="cat-loading" role="status">
          <LoaderCircle className="cat-spin" aria-hidden="true" /> Looking inside…
        </p>
      )}
      {installed ? (
        <Panel>
          <PluginDetails plugin={installed} run={run} conversationId={conversationId} />
        </Panel>
      ) : (
        pack &&
        pack.items.length > 0 && (
          <details className="cat-disclosure ui-panel" open={own.length > 0}>
            <summary>Or pull single parts that you can change</summary>
            <div className="cat-pack-actions">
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
              <p className="cat-pack-progress" role="status">
                <ProgressBar percent={(progress.done / progress.of) * 100} label={`Pulling ${plugin.name}`} />
                <small className="num">
                  {progress.done} of {progress.of}
                </small>
              </p>
            )}
            <p className="cat-panel-text">These are instructions that steer a model. They are written by others, so read a part before you rely on it. An update replaces your own changes.</p>
            <ul className="cat-parts">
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
          </details>
        )
      )}
    </motion.section>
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
      onToast(errorText(failure), 'error');
    }
    setBusy('');
  };
  const remove = async (pack: OwnPack) => {
    if (!(await sure(`Remove everything that came with ${pack.name}?`, 'Remove', 'You can add it again, but your own changes to it are lost.'))) return;
    try {
      for (const { kind, item } of ownParts(library, pack.name)) library.setExtras(await api.deleteExtra(kind, item.id));
      onToast(`Removed ${pack.name}`, 'success');
    } catch (failure) {
      onToast(errorText(failure), 'error');
    }
  };
  return (
    <Section title="Made for U1" note="Sets of bots and skills that come with U1. Read them first, or add them with one press.">
      <Grid label="Made for U1" className="cat-featured">
        {OWN_PACKS.map((pack, index) => {
          const parts = [...pack.bots, ...pack.skills];
          const added = ownParts(library, pack.name);
          const missing = parts.filter((part) => !added.some(({ item }) => item.name === part.name)).length;
          return (
            <Card
              key={pack.name}
              index={index}
              className="cat-pack"
              on={added.length > 0 ? missing === 0 : undefined}
              logo={
                <span className="cat-logo cat-pack-mark" data-size="l" aria-hidden="true">
                  <Sparkles />
                </span>
              }
              title={pack.name}
              by={`${pack.bots.length} ${pack.bots.length === 1 ? 'bot' : 'bots'}, ${pack.skills.length} skills`}
              side={
                added.length > 0 && (
                  <Badge tone="aqua" dot>
                    {missing ? 'Partly added' : 'Added'}
                  </Badge>
                )
              }
              actions={
                <>
                  {missing > 0 && (
                    <button type="button" className="btn primary" disabled={Boolean(busy)} onClick={() => void add(pack)}>
                      {busy === pack.name ? 'Adding…' : added.length ? `Add the other ${missing}` : 'Add'}
                    </button>
                  )}
                  {added.length > 0 && (
                    <button type="button" className="btn quiet" disabled={Boolean(busy)} onClick={() => void remove(pack)}>
                      Remove
                    </button>
                  )}
                  <button type="button" className="btn quiet" aria-expanded={reading === pack.name} onClick={() => setReading(reading === pack.name ? undefined : pack.name)}>
                    <BookOpen /> {reading === pack.name ? 'Close' : 'Read'}
                  </button>
                </>
              }
              more={
                <AnimatePresence initial={false}>
                  {reading === pack.name && (
                    <motion.div className="cat-card-more" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                      {parts.map((part) => (
                        <details key={part.name} className="cat-read">
                          <summary>{part.name}</summary>
                          <p>{part.instructions}</p>
                        </details>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              }
            >
              <p className="cat-clamp">{pack.about}</p>
            </Card>
          );
        })}
      </Grid>
    </Section>
  );
}

/** Plugins that others share on GitHub, to look into and pull. */
export function PluginStore({ library, installed, run, onToast,conversationId,onPullSource }: { onPullSource?:(url:string)=>void; library: Library; installed: InstalledPlugin[]; run: RunPlugin; onToast: Toast;conversationId?:string }) {
  const [plugins, setPlugins] = useState<StorePlugin[]>();
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<StorePlugin>();
  const [view,setView]=useState<'trending'|'catalog'>('trending');
  const load = () => {
    setError('');
    pullsApi.store().then(setPlugins, (failure) => setError(errorText(failure)));
  };
  const installedAs = (plugin: StorePlugin) => installed.find((item) => item.from === plugin.link && item.name.length > 0 && (!plugin.parts || String(item.parts) === String(plugin.parts)));
  if (open) return <Detail conversationId={conversationId} plugin={open} library={library} installed={installedAs(open)} run={run} onBack={() => setOpen(undefined)} onToast={onToast} />;

  const link = /^(https?:\/\/)?(www\.)?github\.com\/[\w.-]+\/[\w.-]+/i.test(query.trim()) ? query.trim() : '';
  const words = query.trim().toLowerCase().split(/\s+/);
  const isOwn = (plugin: StorePlugin) => Boolean(installedAs(plugin)) || ownParts(library, plugin.name).length > 0;
  const groups = [...new Set((plugins ?? []).map((plugin) => plugin.group))].sort((a, b) => Number(a === 'Other') - Number(b === 'Other') || a.localeCompare(b));
  const found = (plugins ?? [])
    .filter((plugin) => (group === 'Yours' ? isOwn(plugin) : !group || plugin.group === group) && words.every((word) => `${plugin.name} ${plugin.about} ${plugin.by}`.toLowerCase().includes(word)))
    .sort((a, b) => Number(b.name.toLowerCase().includes(words[0])) - Number(a.name.toLowerCase().includes(words[0])));
  const lookInside = () => {
    if (link) setOpen({ id: link, name: link.split('/').filter(Boolean).at(-1)!.replace(/\.git$/, '').replace(/[-_]+/g, ' '), about: 'From the link that you pasted.', by: link.split('github.com/')[1].split('/')[0], group: '', link });
  };
  return (
    <>
      <SearchField
        label="Search plugins, or paste a GitHub link"
        placeholder="Search plugins, or paste a GitHub link"
        value={query}
        onChange={(value) => {
          setQuery(value);
          setShown(PAGE);
        }}
        onSubmit={lookInside}
      >
        {link && <button className="btn primary">Look inside</button>}
      </SearchField>
      <Section title="Discover community tools">
        <Pills label="Discovery ranking" items={[
          {id:'trending',label:'GitHub Community'},{id:'catalog',label:'Browse catalog'},
        ]} value={view} onChange={value=>{setView(value);setShown(PAGE);if(value==='catalog'&&!plugins)load();}} />
        {view==='trending'&&<CommunityRadar initialKind="plugins" chooseCategory query={query} conversationId={conversationId} onPullSource={onPullSource}/>}
      </Section>
      {!query && !group && <OwnPacks library={library} onToast={onToast} />}
      {view==='catalog'&&<Section title="Shared by others"  note="Plugins people publish on GitHub. U1 shows what is inside before anything is added.">
        <Pills
          label="Kind"
          items={['', ...groups, 'Yours'].map((name) => ({ id: name, label: name || 'All' }))}
          value={group}
          onChange={(name) => {
            setGroup(name);
            setShown(PAGE);
          }}
        />
        {error && (
          <Note alert>
            {error}{' '}
            <button type="button" className="link" onClick={load}>
              Try again
            </button>
          </Note>
        )}
        {!link && (
          <Grid busy={!plugins && !error} label="Plugins">
            {!plugins && !error && <Placeholders />}
            {found.slice(0, shown).map((plugin, index) => {
              const inst = installedAs(plugin);
              const own = isOwn(plugin);
              return (
                <Card
                  key={plugin.id}
                  index={index % PAGE}
                  on={own || undefined}
                  logo={<SourceLogoTile source={plugin.link} size="l" />}
                  title={plugin.name}
                  by={`By ${plugin.by}`}
                  side={
                    own && (
                      <Badge tone="aqua" dot>
                        {inst ? 'Installed' : 'Pulled'}
                      </Badge>
                    )
                  }
                  badges={plugin.group && <Badge>{plugin.group}</Badge>}
                  actions={
                    <button type="button" className={own ? 'btn' : 'btn primary'} onClick={() => setOpen(plugin)}>
                      {own ? 'Change' : 'Look inside'}
                    </button>
                  }
                >
                  <p className="cat-clamp">{plugin.about}</p>
                </Card>
              );
            })}
          </Grid>
        )}
        {!link && found.length > shown && (
          <div className="cat-more-row">
            <button type="button" className="btn" onClick={() => setShown(shown + PAGE)}>
              Show more of {found.length}
            </button>
          </div>
        )}
        {!link && plugins && !found.length && <Note>{group === 'Yours' ? 'You have not installed or pulled a plugin from these lists yet.' : 'No plugin matches. Try one word, or paste a link to any plugin on GitHub.'}</Note>}
      </Section>}
    </>
  );
}
