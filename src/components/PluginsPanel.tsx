import { useEffect, useState } from 'react';
import { Bot as BotIcon, Download, FileUp, Plug, Plus, Puzzle, Wand2 } from 'lucide-react';
import type { AppSettings, Bot, PluginItem, Skill } from '../../shared/types';
import { api } from '../lib/api';
import type { FoundSkill } from '../../shared/connectors';
import { MORE_PLUGINS } from '../lib/more';
import { parseSkill } from '../lib/starters';
import type { Library } from '../lib/useLibrary';
import type { InstalledPlugin, PluginOnDisk } from '../../shared/plugins';
import { pluginsApi } from '../lib/plugins';
import { Connectors } from './Connectors';
import { type RunPlugin } from './InstalledPlugins';
import { PluginSourcePull } from './PluginSourcePull';
import { PluginStore } from './PluginStore';
import { sure } from './Sure';
import { errorText } from './catalog/discover';
import { CatalogFrame, SearchField, Toolbar } from './catalog/parts';
import { EMPTY, Editor, type Draft } from './catalog/plugins/Editor';
import { PluginsTab } from './catalog/plugins/PluginsTab';
import { SkillsTab } from './catalog/plugins/SkillsTab';
import { BotsTab } from './catalog/plugins/BotsTab';

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

const TABS = [
  { id: 'store', label: 'Find', icon: Download },
  { id: 'plugins', label: 'Plugins', icon: Puzzle },
  { id: 'skills', label: 'Skills', icon: Wand2 },
  { id: 'bots', label: 'Bots', icon: BotIcon },
  { id: 'connectors', label: 'Connectors', icon: Plug },
] as const;

type TabId = (typeof TABS)[number]['id'];

/** Asks the server for something and reads its answer, or its error. */
async function post(path: string, body: unknown) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/** Plugins, skills, bots and connectors, as one store. */
export function PluginsPanel({
  library,
  conversationId,
  allowWebResearch,
  firstTab = 'plugins',
  onSettings,
  onUseSkill,
  onStartBot,
  onScheduleBot,
  onToast,
}: {
  library: Library;
  conversationId?: string;
  allowWebResearch?: boolean;
  firstTab?: TabId;
  onSettings: (settings: AppSettings) => void;
  onUseSkill: (id: string) => void;
  onStartBot: (bot: Bot) => Promise<void>;
  onScheduleBot: (bot: Bot) => void;
  onToast: Toast;
}) {
  const { plugins, setPlugins, mcpServers, setMcpServers, extras, setExtras, models } = library;
  const [tab, setTab] = useState<TabId>(firstTab);
  const [query, setQuery] = useState('');
  const [pullSource,setPullSource]=useState<string|null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [found, setFound] = useState<FoundSkill[] | null>(null);
  const [getting, setGetting] = useState('');
  const [buildingBot, setBuildingBot] = useState(false);
  const [discoveringSkills, setDiscoveringSkills] = useState(false);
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

  const run = async (work: () => Promise<unknown>, done?: string) => {
    try {
      await work();
      if (done) onToast(done, 'success');
      return true;
    } catch (error) {
      onToast(errorText(error), 'error');
      return false;
    }
  };
  const runPlugin: RunPlugin = (work, done) =>
    run(async () => {
      const state = await work();
      setInstalled(state.installed);
      setExtras(state.extras);
      setMcpServers(state.mcpServers);
    }, done);

  const discoverProjectSkills = async (focus: string) => {
    if (discoveringSkills) return false;
    setDiscoveringSkills(true);
    try {
      const web = Boolean(allowWebResearch && await sure('Use public references?', 'Search', 'Only a general specialty query is shared. Cancel creates the skill without web research.'));
      const data = await post('/api/skills/discover-and-create', { focus: focus.trim() || undefined, conversationId, web });
      if (data.extras) setExtras(data.extras);
      onToast(data.summary || 'Made skills for this project.', 'success');
      return true;
    } catch (error) {
      onToast(errorText(error), 'error');
      return false;
    } finally {
      setDiscoveringSkills(false);
    }
  };
  const buildCustomBot = async (goal: string) => {
    if (!goal || buildingBot) return false;
    setBuildingBot(true);
    try {
      const web = Boolean(allowWebResearch && await sure('Use public references?', 'Search', 'Only a general specialty query is shared. Cancel creates the bot without web research.'));
      const data = await post('/api/bots/build-from-prompt', { prompt: goal, conversationId, web });
      if (data.extras) setExtras(data.extras);
      onToast(data.summary || `Built ${data.bot?.name ?? 'the bot'}`, 'success');
      return true;
    } catch (error) {
      onToast(errorText(error), 'error');
      return false;
    } finally {
      setBuildingBot(false);
    }
  };

  const matches = (...texts: string[]) => texts.join(' ').toLowerCase().includes(query.trim().toLowerCase());
  const open = (next: TabId) => {
    setPullSource(null);
    setTab(next);
    setEditing(null);
  };
  const saveExtra = async (kind: 'bots' | 'skills', draft: Draft) => {
    const { id, note: _note, link, ...body } = draft;
    if(link&&kind==='skills')body.from={link,pack:body.from?.pack};
    if (await run(async () => setExtras(await api.saveExtra(kind, body, id)), `Saved ${draft.name}`)) setEditing(null);
  };
  const removeExtra = (kind: 'bots' | 'skills', item: Bot | Skill) => {
    void sure(`Delete ${item.name}?`, 'Delete').then((yes) => yes && run(async () => setExtras(await api.deleteExtra(kind, item.id))));
  };
  const addPlugin = (plugin: (typeof MORE_PLUGINS)[number]) => run(async () => setPlugins((await api.addPlugin(plugin)).plugins), `Added ${plugin.name}. It is on for every chat.`);
  const deletePlugin = (plugin: PluginItem) => void sure(`Delete ${plugin.name}?`, 'Delete').then((yes) => yes && run(async () => setPlugins((await api.deletePlugin(plugin.id)).plugins)));
  /** Shown for review first, like a skill from a file */
  const download = async (from: string, known?: { name: string; about: string }) => {
    setGetting(from);
    await run(async () => {
      const result = await api.downloadSkill(from);
      if ('skills' in result) return setFound(result.skills);
      const skill = parseSkill(result.text, from.split('/').at(-2) ?? 'Skill');
      setEditing({ ...skill, ...(known && { name: known.name, description: known.about }), link: result.link, from:{link:result.link},note:[skill.note,'Only the instruction file is imported. Review it before saving; external scripts, hooks, account permissions and supporting files are not installed.'].filter(Boolean).join(' ') });
    });
    setGetting('');
  };
  const toggle = (plugin: PluginItem) =>
    run(async () => {
      const result = await api.togglePlugin(plugin.id, !plugin.enabled);
      setPlugins(result.plugins);
      if (result.settings) onSettings(result.settings);
    });

  const counts: Partial<Record<TabId, number>> = { plugins: installed.length + plugins.filter((plugin) => plugin.enabled).length, skills: extras.skills.length, bots: extras.bots.length, connectors: mcpServers.length };
  const tabs = TABS.map((item) => ({ ...item, count: counts[item.id] }));
  const searchable = tab === 'plugins' || tab === 'skills' || tab === 'bots';

  return (
    <CatalogFrame className="cat-plugins" tabs={tabs} tab={tab} onTab={open} label="Plugins">
      {pullSource!==null ? <PluginSourcePull initialLink={pullSource} key={(conversationId??'global')+':'+pullSource} conversationId={conversationId} run={runPlugin} onClose={()=>setPullSource(null)}/> : editing ? (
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
        <>
          {(tab==='plugins'||tab==='store')&&<button type="button" className="btn" onClick={()=>setPullSource('')}><Download/> Pull plugin from source</button>}
          {searchable && (
            <Toolbar>
              <SearchField label="Search" placeholder={`Search ${tab}`} value={query} onChange={setQuery} />
              {tab === 'skills' && (
                <label className="btn">
                  <FileUp /> Import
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
                <Plus /> New
              </button>
            </Toolbar>
          )}
          {tab === 'store' && <PluginStore onPullSource={setPullSource} conversationId={conversationId} library={library} installed={installed} run={runPlugin} onToast={onToast} />}
          {tab === 'plugins' && (
            <PluginsTab
              onPullSource={setPullSource}
              conversationId={conversationId}
              plugins={plugins}
              installed={installed}
              onDisk={onDisk}
              matches={matches}
              runPlugin={runPlugin}
              onToggle={(plugin) => void toggle(plugin)}
              onDelete={deletePlugin}
              onAdd={(plugin) => void addPlugin(plugin)}
              onFind={() => open('store')}
            />
          )}
          {tab === 'skills' && (
            <SkillsTab
              conversationId={conversationId}
              skills={extras.skills}
              matches={matches}
              getting={getting}
              found={found}
              onUse={onUseSkill}
              onChange={(skill) => setEditing(skill)}
              onDelete={(skill) => removeExtra('skills', skill)}
              onDiscover={discoverProjectSkills}
              discovering={discoveringSkills}
              onDownload={(from, known) => void download(from, known)}
              onClearFound={() => setFound(null)}
            />
          )}
          {tab === 'bots' && (
            <BotsTab
              conversationId={conversationId}
              bots={extras.bots}
              matches={matches}
              building={buildingBot}
              onBuild={buildCustomBot}
              onReviewPreset={setEditing}
              onChat={(bot) => void run(() => onStartBot(bot))}
              onSchedule={onScheduleBot}
              onChange={(bot) => setEditing(bot)}
              onDelete={(bot) => removeExtra('bots', bot)}
            />
          )}
          {tab === 'connectors' && <Connectors conversationId={conversationId} servers={mcpServers} onServers={setMcpServers} onToast={onToast} />}
        </>
      )}
    </CatalogFrame>
  );
}
