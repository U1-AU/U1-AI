import { useEffect, useState, type FormEvent } from 'react';
import { Bot as BotIcon, Download, Loader2, Plug, Puzzle, Wand2 } from 'lucide-react';
import type { AppSettings, Bot, PluginItem, Skill } from '../../shared/types';
import { api } from '../lib/api';
import type { FoundSkill } from '../../shared/connectors';
import { MORE_PLUGINS } from '../lib/more';
import { ONLINE_SKILLS, parseSkill } from '../lib/starters';
import { SUPERPOWERS } from '../lib/superpowers';
import type { Library } from '../lib/useLibrary';
import { Connectors } from './Connectors';
import { BrandLogo } from './BrandLogo';
import type { InstalledPlugin, PluginOnDisk } from '../../shared/plugins';
import { pluginsApi } from '../lib/plugins';
import { InstalledPlugins, type RunPlugin } from './InstalledPlugins';
import { PluginStore } from './PluginStore';
import { sure } from './Sure';
import { BrandIcon } from './BrandIcon';

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

const TABS = [
  ['store', 'Find', Download],
  ['plugins', 'Plugins', Puzzle],
  ['skills', 'Skills', Wand2],
  ['bots', 'Bots', BotIcon],
  ['connectors', 'Connectors', Plug],
] as const;

interface Draft {
  id?: string;
  name: string;
  description: string;
  instructions: string;
  model?: string;
  hue?: number;
  /** Something to know about a downloaded skill, and where it came from */
  note?: string;
  link?: string;
}
const EMPTY: Draft = { name: '', description: '', instructions: '' };

function Editor({
  title,
  draft,
  models,
  onSave,
  onCancel,
}: {
  title: string;
  draft: Draft;
  /** Given for bots, which can have their own model */
  models?: Array<{ name: string; label?: string }>;
  onSave: (draft: Draft) => Promise<void>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(draft);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    await onSave(value);
    setBusy(false);
  };
  return (
    <form className="stack-form ext-editor" onSubmit={(event) => void submit(event)}>
      <h3>{title}</h3>
      {draft.link && (
        <p>
          Read this before you save it, because a skill steers what the model does.{' '}
          <a className="link" href={draft.link} target="_blank" rel="noreferrer">
            See it on GitHub
          </a>
        </p>
      )}
      {draft.note && <p className="note">{draft.note}</p>}
      <label>
        Name
        <input autoFocus required maxLength={60} value={value.name} onChange={(event) => setValue({ ...value, name: event.target.value })} />
      </label>
      <label>
        What it does
        <input maxLength={200} value={value.description} onChange={(event) => setValue({ ...value, description: event.target.value })} />
      </label>
      <label>
        Instructions
        <textarea required rows={7} maxLength={12000} value={value.instructions} onChange={(event) => setValue({ ...value, instructions: event.target.value })} />
      </label>
      {models && (
        <label>
          Model
          <select value={value.model ?? ''} onChange={(event) => setValue({ ...value, model: event.target.value || undefined })}>
            <option value="">The one in use</option>
            {models.map((model) => (
              <option key={model.name} value={model.name}>
                {model.label ?? model.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="form-actions">
        <button className="btn primary" disabled={busy}>
          Save
        </button>
        <button type="button" className="btn quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Extensions and integrations: plugins, skills, bots, and connectors. */
export function PluginsPanel({
  library,
  firstTab = 'plugins',
  onSettings,
  onUseSkill,
  onStartBot,
  onToast,
}: {
  library: Library;
  firstTab?: (typeof TABS)[number][0];
  onSettings: (settings: AppSettings) => void;
  onUseSkill: (id: string) => void;
  onStartBot: (bot: Bot) => Promise<void>;
  onToast: Toast;
}) {
  const { plugins, setPlugins, mcpServers, setMcpServers, extras, setExtras, models } = library;
  const [tab, setTab] = useState<(typeof TABS)[number][0]>(firstTab);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Draft | null>(null);
  const [link, setLink] = useState('');
  const [found, setFound] = useState<FoundSkill[] | null>(null);
  const [getting, setGetting] = useState('');
  const [online, setOnline] = useState(false);
  const [botGoal, setBotGoal] = useState('');
  const [buildingBot, setBuildingBot] = useState(false);
  const [skillFocus, setSkillFocus] = useState('');
  const [discoveringSkills, setDiscoveringSkills] = useState(false);

  const discoverProjectSkills = async (e: React.FormEvent) => {
    e.preventDefault();
    if (discoveringSkills) return;
    setDiscoveringSkills(true);
    try {
      const res = await fetch('/api/skills/discover-and-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ focus: skillFocus.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.extras) setExtras(data.extras);
      setSkillFocus('');
      onToast(data.summary || 'Created tailored project skills.', 'success');
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setDiscoveringSkills(false);
    }
  };

  const buildCustomBot = async (e: React.FormEvent) => {
    e.preventDefault();
    const goal = botGoal.trim();
    if (!goal || buildingBot) return;
    setBuildingBot(true);
    try {
      const res = await fetch('/api/bots/build-from-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: goal }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.extras) setExtras(data.extras);
      setBotGoal('');
      onToast(data.summary || `Built custom bot "${data.bot?.name ?? 'Bot'}"`, 'success');
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBuildingBot(false);
    }
  };

  const run = async (work: () => Promise<unknown>, done?: string) => {
    try {
      await work();
      if (done) onToast(done, 'success');
      return true;
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error), 'error');
      return false;
    }
  };
  const [installed, setInstalled] = useState<InstalledPlugin[]>([]);
  const [onDisk, setOnDisk] = useState<PluginOnDisk[]>([]);
  useEffect(() => {
    let alive = true;
    pluginsApi.list().then(
      (state) => {
        if (!alive) return;
        setInstalled(state.installed);
        setOnDisk(state.onDisk);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);
  const runPlugin: RunPlugin = (work, done) =>
    run(async () => {
      const state = await work();
      setInstalled(state.installed);
      setExtras(state.extras);
      setMcpServers(state.mcpServers);
    }, done);
  const matches = (...texts: string[]) => texts.join(' ').toLowerCase().includes(query.trim().toLowerCase());
  const open = (next: typeof tab) => {
    setTab(next);
    setEditing(null);
  };
  const saveExtra = async (kind: 'bots' | 'skills', draft: Draft) => {
    const { id, note: _note, link: _link, ...body } = draft;
    if (await run(async () => setExtras(await api.saveExtra(kind, body, id)), `Saved ${draft.name}`)) setEditing(null);
  };
  const removeExtra = (kind: 'bots' | 'skills', item: Bot | Skill) => {
    void sure(`Delete ${item.name}?`, 'Delete').then((yes) => yes && run(async () => setExtras(await api.deleteExtra(kind, item.id))));
  };
  const addPlugin = (plugin: (typeof MORE_PLUGINS)[number]) =>
    run(async () => setPlugins((await api.addPlugin(plugin)).plugins), `Added ${plugin.name}. It is on for every chat.`);
  /** Shown for review first, like a skill from a file */
  const download = async (from: string, known?: { name: string; about: string }) => {
    setGetting(from);
    await run(async () => {
      const result = await api.downloadSkill(from);
      if ('skills' in result) return setFound(result.skills);
      const skill = parseSkill(result.text, from.split('/').at(-2) ?? 'Skill');
      setEditing({ ...skill, ...(known && { name: known.name, description: known.about }), link: result.link });
    });
    setGetting('');
  };
  const toggle = (plugin: PluginItem) =>
    run(async () => {
      const result = await api.togglePlugin(plugin.id, !plugin.enabled);
      setPlugins(result.plugins);
      if (result.settings) onSettings(result.settings);
    });

  const morePlugins = MORE_PLUGINS.filter((plugin) => matches(plugin.name, plugin.description, plugin.category) && !plugins.some((item) => item.name === plugin.name));
  const onlineSkills = ONLINE_SKILLS.filter((skill) => matches(skill.name, skill.about, skill.by) && !extras.skills.some((item) => item.name === skill.name));

  return (
    <div className="models extensions">
      <div role="tablist" className="panel-tabs">
        {TABS.map(([id, label, Icon]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => open(id)}>
            <Icon /> {label}
          </button>
        ))}
      </div>
      <div key={tab} className="panel-scroll custom-scroll">
        {editing ? (
          <Editor
            key={editing.id ?? 'new'}
            title={editing.id ? `Change ${editing.name}` : tab === 'bots' ? 'New bot' : tab === 'skills' ? 'New skill' : 'New plugin'}
            draft={editing}
            models={tab === 'bots' ? models : undefined}
            onCancel={() => setEditing(null)}
            onSave={async (draft) => {
              if (tab !== 'plugins') return saveExtra(tab as 'bots' | 'skills', draft);
              const saved = await run(async () => {
                const result = await api.addPlugin({ name: draft.name, description: draft.description, category: 'custom', instruction: draft.instructions });
                setPlugins(result.plugins);
              }, `Added ${draft.name}`);
              if (saved) setEditing(null);
            }}
          />
        ) : (
          <div className="ext">
            {tab === 'store' && <PluginStore library={library} installed={installed} run={runPlugin} onToast={onToast} />}
            {tab !== 'connectors' && tab !== 'store' && (
              <div className="ext-bar">
                <input type="search" aria-label="Search" placeholder={`Search ${tab}`} value={query} onChange={(event) => setQuery(event.target.value)} />
                {tab === 'skills' && (
                  <label className="btn">
                    Import
                    <input
                      type="file"
                      hidden
                      accept=".md,.txt"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        // Shown for review first, because a skill steers what the model does.
                        if (file) void file.text().then((text) => setEditing(parseSkill(text, file.name)));
                      }}
                    />
                  </label>
                )}
                <button type="button" className="btn primary" onClick={() => setEditing(EMPTY)}>
                  New
                </button>
              </div>
            )}

            {tab === 'plugins' && (
              <>
                <p className="muted">
                  Drop in any SKILL.md, MCP, or external agent plugin — U1 AI adapts and runs it natively.{' '}
                  <button type="button" className="link" onClick={() => open('store')}>
                    Find more
                  </button>
                </p>
                <InstalledPlugins installed={installed} onDisk={onDisk} matches={matches} run={runPlugin} />
                {installed.length > 0 && <h3>Small helpers for every chat</h3>}
                <ul className="ext-grid">
                  {plugins
                    .filter((plugin) => matches(plugin.name, plugin.description, plugin.category))
                    .map((plugin, index) => (
                      <li key={plugin.id} data-on={plugin.enabled} data-kind={plugin.category} style={{ '--i': index } as React.CSSProperties}>
                        <label>
                          <BrandIcon of={plugin.name} size={18} fallback={<Puzzle />} />
                          <b>{plugin.name}</b>
                          <input type="checkbox" role="switch" checked={plugin.enabled} onChange={() => void toggle(plugin)} />
                        </label>
                        <p>{plugin.description}</p>
                        {!plugin.builtin && (
                          <button
                            type="button"
                            className="link"
                            onClick={() => void sure(`Delete ${plugin.name}?`, 'Delete').then((yes) => yes && run(async () => setPlugins((await api.deletePlugin(plugin.id)).plugins)))}
                          >
                            Delete
                          </button>
                        )}
                      </li>
                    ))}
                </ul>
                {morePlugins.length > 0 && <h3>Add more</h3>}
                <ul className="ext-grid">
                  {morePlugins.map((plugin, index) => (
                    <li key={plugin.name} data-kind={plugin.category} style={{ '--i': index } as React.CSSProperties}>
                      <label>
                        <BrandLogo id={plugin.name} name={plugin.name} size={24} />
                        <b>{plugin.name}</b>
                      </label>
                      <p>{plugin.description}</p>
                      <button type="button" className="btn" onClick={() => void addPlugin(plugin)}>
                        Add
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {tab === 'skills' && (
              <>
                <p className="muted">A skill is a way of working for one chat. Pick one here, or under Options in the message box.</p>
                <div className="chips" role="group" aria-label="Where skills come from">
                  <button type="button" aria-pressed={!online} onClick={() => setOnline(false)}>
                    On this device
                  </button>
                  <button type="button" aria-pressed={online} onClick={() => setOnline(true)}>
                    Download from GitHub
                  </button>
                </div>
                {!online && (
                  <>
                  <form className="ext-row" style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }} onSubmit={(e) => void discoverProjectSkills(e)}>
                    <input
                      className="field"
                      style={{ flex: '1 1 220px' }}
                      value={skillFocus}
                      onChange={(e) => setSkillFocus(e.target.value)}
                      placeholder="Optional focus (e.g. API security, React testing, deployment)…"
                      aria-label="Project skill focus"
                    />
                    <button type="submit" className="btn primary" disabled={discoveringSkills}>
                      {discoveringSkills ? <><Loader2 className="animate-spin" /> Scanning project…</> : <><Wand2 /> Find &amp; Create Project Skills</>}
                    </button>
                  </form>
                  <ul className="ext-grid">
                    {extras.skills
                      .filter((skill) => matches(skill.name, skill.description))
                      .map((skill) => (
                        <li key={skill.id} data-on="true">
                          <label>
                            <BrandIcon of={skill.name} size={18} fallback={<Wand2 />} />
                            <b>{skill.name}</b>
                          </label>
                          <p>{skill.description}</p>
                          {(skill.plugin ?? skill.from?.pack) && <small className="muted">From {skill.plugin ?? skill.from!.pack}</small>}
                          <span className="item-actions">
                            <button type="button" className="link" onClick={() => onUseSkill(skill.id)}>
                              Use
                            </button>
                            {!skill.plugin && (
                              <>
                                <button type="button" className="link" onClick={() => setEditing(skill)}>
                                  Change
                                </button>
                                <button type="button" className="link" onClick={() => removeExtra('skills', skill)}>
                                  Delete
                                </button>
                              </>
                            )}
                          </span>
                        </li>
                      ))}
                    {SUPERPOWERS.filter((skill) => matches(skill.label, skill.shortDesc)).map((skill, index) => (
                      <li key={skill.id} style={{ '--i': index } as React.CSSProperties}>
                        <label>
                          <BrandLogo id={skill.id} name={skill.label} size={24} />
                          <b>{skill.label}</b>
                        </label>
                        <p>{skill.shortDesc}</p>
                        <button type="button" className="link" onClick={() => onUseSkill(skill.id)}>
                          Use
                        </button>
                      </li>
                    ))}
                  </ul>
                  </>
                )}
                {online && (
                  <>
                    <form
                      className="ext-bar"
                      onSubmit={(event) => {
                        event.preventDefault();
                        setFound(null);
                        void download(link);
                      }}
                    >
                      <input required spellCheck={false} aria-label="Link to a skill" placeholder="Paste a link to a skill or a repository" value={link} onChange={(event) => setLink(event.target.value)} />
                      <button className="btn" disabled={Boolean(getting)}>
                        {getting === link && getting ? <Loader2 className="animate-spin" /> : <Download />}
                        Get it
                      </button>
                    </form>
                    {found && (
                      <div className="chips" role="group" aria-label="Skills at this link">
                        {found.map((skill) => (
                          <button key={skill.link} type="button" disabled={Boolean(getting)} onClick={() => void download(skill.link)}>
                            {skill.name}
                          </button>
                        ))}
                      </div>
                    )}
                    <ul className="ext-grid">
                      {onlineSkills.map((skill, index) => (
                        <li key={skill.link} style={{ '--i': Math.min(index, 12) } as React.CSSProperties}>
                          <label>
                            <BrandIcon of={[skill.name, skill.by]} size={18} fallback={<Wand2 />} />
                            <b>{skill.name}</b>
                          </label>
                          <p>{skill.about}</p>
                          <span className="item-actions">
                            <button type="button" className="btn" disabled={Boolean(getting)} onClick={() => void download(skill.link, skill)}>
                              {getting === skill.link ? 'Getting it…' : 'Get'}
                            </button>
                            <small className="muted">By {skill.by}</small>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}

            {tab === 'bots' && (
              <>
                <p className="muted">
                  Bots can do anything — no pre-selected jobs. Describe what you want below (or type <code>build a bot to …</code> in any chat) and U1 AI will research the web and build the right custom bot for you.
                </p>
                <form className="ext-row" style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }} onSubmit={(e) => void buildCustomBot(e)}>
                  <input
                    className="field"
                    style={{ flex: '1 1 240px' }}
                    value={botGoal}
                    onChange={(e) => setBotGoal(e.target.value)}
                    placeholder="Build a bot to… (e.g. monitor & trade funded accounts or crypto with strict risk rules)"
                    aria-label="Describe any bot you want U1 AI to build"
                  />
                  <button type="submit" className="btn primary" disabled={buildingBot || botGoal.trim().length < 3}>
                    {buildingBot ? <><Loader2 className="animate-spin" /> Researching &amp; building…</> : <><Wand2 /> Research &amp; Build Bot</>}
                  </button>
                </form>
                <ul className="ext-grid">
                  {extras.bots
                    .filter((bot) => matches(bot.name, bot.description))
                    .map((bot) => (
                      <li key={bot.id} data-on="true" className="bot" style={{ '--hue': bot.hue } as React.CSSProperties}>
                        <label>
                          <i>{bot.name[0].toUpperCase()}</i>
                          <b>{bot.name}</b>
                        </label>
                        <p>{bot.description}</p>
                        {(bot.plugin ?? bot.from?.pack) && <small className="muted">From {bot.plugin ?? bot.from!.pack}</small>}
                        <span className="item-actions">
                          <button type="button" className="btn primary" onClick={() => void run(() => onStartBot(bot))}>
                            Chat
                          </button>
                          {!bot.plugin && (
                            <>
                              <button type="button" className="link" onClick={() => setEditing(bot)}>
                                Change
                              </button>
                              <button type="button" className="link" onClick={() => removeExtra('bots', bot)}>
                                Delete
                              </button>
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                </ul>
                {extras.bots.length === 0 && (
                  <p className="muted">No custom bots yet. Describe any task above or say “build a bot to …” in any chat.</p>
                )}
              </>
            )}

            {tab === 'connectors' && <Connectors servers={mcpServers} onServers={setMcpServers} onToast={onToast} />}
          </div>
        )}
      </div>
    </div>
  );
}
