import { useState } from 'react';
import { ExternalLink, LoaderCircle, Plug, Puzzle, ShieldAlert } from 'lucide-react';
import type { InstalledPlugin, PluginConnector, PluginOnDisk } from '../../shared/plugins';
import { pluginsApi, type PluginState } from '../lib/plugins';
import { pluginScopeSummary, pluginSearchFields } from '../../shared/pluginScopes';
import { sure } from './Sure';
import { Badge } from '../ui';
import { BrandIcon } from './BrandIcon';
import { Card, Grid, SourceLogoTile, Section } from './catalog/parts';

export type RunPlugin = (work: () => Promise<PluginState>, done?: string) => Promise<boolean>;

/** When the hooks of a plugin run, in the words of the person */
const MOMENTS: Record<string, string> = {
  SessionStart: 'When a chat begins',
  UserPromptSubmit: 'When you send a message',
  PreToolUse: 'Before a tool runs',
  PostToolUse: 'After a tool finishes',
  Stop: 'When a response completes',
};
const MADE_FOR = { Claude: 'Claude format', Codex: 'Codex format', both: 'Claude + Codex formats' } as const;
function FormatMark({format}:{format:InstalledPlugin['madeFor']}) { return <span className="cat-format-mark" title={MADE_FOR[format]}>{format!=='Codex'&&<BrandIcon of={undefined} slug="anthropic" size={14}/>} {format!=='Claude'&&<BrandIcon of={undefined} slug="openai" size={14}/>}<span>{MADE_FOR[format]}</span></span>; }

export const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`;

/** "12 skills, 3 commands and 1 bot" */
export function holds(plugin: InstalledPlugin): string {
  const parts = [
    [plugin.skills.length, 'skill'],
    [plugin.commands.length, 'command'],
    [plugin.agents.length, 'bot'],
    [plugin.connectors.length, 'connector'],
  ] as const;
  const list = parts.filter(([number]) => number).map(([number, word]) => count(number, word));
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : (list[0] ?? 'No compatible tools detected');
}

/** The command as people read it, without the name of the plugin's own folder */
const readable = (command: string) => command.replace(/\$\{?(?:CLAUDE_)?PLUGIN_ROOT\}?\//g, '');

function Connector({ plugin, connector, run }: { plugin: InstalledPlugin; connector: PluginConnector; run: RunPlugin }) {
  const [asking, setAsking] = useState(false);
  const [given, setGiven] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const program = !connector.target.startsWith('https://');
  const add = async () => {
    if (!(await sure(program?`Run ${connector.name} locally on this device?`:`Connect to ${connector.name}?`, 'Add connector', program?`${connector.target}\n\nThis connector runs a local program from the plugin with your account permissions.`:`${connector.target}\n\nThe external service can receive tool inputs and may use your account or incur provider fees. Review its permissions before connecting.`))) return;
    setBusy(true);
    const keys = Object.fromEntries((connector.keys ?? []).map(({ name, prefix = '' }) => [name, given[name]?.trim().startsWith(prefix) ? given[name].trim() : prefix + (given[name] ?? '').trim()]));
    if (await run(() => pluginsApi.connect(plugin.id, connector.name, keys), `Added ${connector.name}. Test it or sign in under Connectors.`)) setAsking(false);
    setBusy(false);
  };
  return (
    <li className="cat-row">
      <div className="cat-row-main">
        <SourceLogoTile source={plugin.from} size="m" fallback={<Plug />} />
        <span className="cat-row-name">
          <b>{connector.name}</b>
          <small>{connector.problem ?? (program ? `Runs on your computer: ${connector.target}` : `Connects to ${connector.target}`)}</small>
        </span>
        <span className="cat-row-actions">
          {connector.added ? (
            <Badge tone="aqua" dot>
              Added
            </Badge>
          ) : (
            !connector.problem && (
              <button type="button" className="btn" disabled={busy} aria-expanded={connector.keys?.length ? asking : undefined} onClick={() => (connector.keys?.length ? setAsking(!asking) : void add())}>
                {connector.keys?.length ? 'Add a key' : 'Add'}
              </button>
            )
          )}
        </span>
      </div>
      {asking && (
        <form
          className="cat-form cat-row-form"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          {connector.keys!.map((key, index) => (
            <label key={key.name}>
              {key.label}
              <input className="cat-field" required autoFocus={!index} type="password" autoComplete="off" value={given[key.name] ?? ''} onChange={(event) => setGiven({ ...given, [key.name]: event.target.value })} />
            </label>
          ))}
          <small>It stays in a private file on this computer.</small>
          <div className="cat-form-actions">
            <button className="btn primary" disabled={busy}>
              Save and add
            </button>
          </div>
        </form>
      )}
    </li>
  );
}

/** One plugin with all its files: what it holds, what it runs by itself, and its switches. */
export function PluginDetails({ plugin, run,conversationId }: { plugin: InstalledPlugin; run: RunPlugin;conversationId?:string }) {
  const [busy, setBusy] = useState('');
  const work = async (name: string, change: () => Promise<PluginState>, done?: string) => {
    setBusy(name);
    await run(change, done);
    setBusy('');
  };
  const hooks = plugin.hooks.filter((hook) => !hook.unused);
  const lists = [
    ['Skills', plugin.skills],
    ['Commands', plugin.commands],
    ['Bots', plugin.agents],
  ] as const;
  const online = plugin.from.startsWith('http');
  return (
    <div className="cat-plugin-details">
      {lists.map(
        ([label, parts]) =>
          parts.length > 0 && (
            <details key={label} className="cat-read">
              <summary>
                {label} <span className="cat-count num">{parts.length}</span>
              </summary>
              <ul className="cat-read-list">
                {parts.map((part) => (
                  <li key={part.name}>
                    <b>{label === 'Commands' ? `/${part.name}` : part.name}</b>
                    {part.about && <small>{part.about}</small>}
                  </li>
                ))}
              </ul>
            </details>
          ),
      )}
      {plugin.connectors.length > 0 && (
        <>
          <h4>Connectors</h4>
          <ul className="cat-rows">
            {plugin.connectors.map((connector) => (
              <Connector key={connector.name} plugin={plugin} connector={connector} run={run} />
            ))}
          </ul>
        </>
      )}
      {hooks.length > 0 && (
        <section className="cat-hooks" data-on={plugin.hooksOn}>
          <label className="cat-hooks-switch">
            <span className="cat-hooks-icon" aria-hidden="true">
              <ShieldAlert />
            </span>
            <span>
              Runs by itself
              <small>{plugin.hooksOn ? 'On. An update that changes any file switches this off again.' : 'Off until you read it and switch it on.'}</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label={`Let ${plugin.title} run programs by itself`}
              checked={plugin.hooksOn}
              disabled={Boolean(busy)}
              onChange={() =>
                plugin.hooksOn
                  ? void work('hooks', () => pluginsApi.change(plugin.id, { hooksOn: false }))
                  : void sure(
                      `Let ${plugin.title} run these by itself?`,
                      'Switch on',
                      `${hooks.map((hook) => readable(hook.command)).join('\n')}\n\nThese hooks can read files and modify their own folder or your project without network access. They can interrupt or send context to the assistant, but cannot approve actions on your behalf.`,
                    ).then((yes) => (yes ? work('hooks', () => pluginsApi.change(plugin.id, { hooksOn: true })) : undefined))
              }
            />
          </label>
          <ul>
            {hooks.map((hook, index) => (
              <li key={index}>
                <span>
                  {MOMENTS[hook.event] ?? hook.event}
                  {hook.matcher && hook.event.endsWith('ToolUse') && ` (${hook.matcher.replace(/\|/g, ', ')})`}
                </span>
                <code>{readable(hook.command)}</code>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(plugin.unused.length > 0 || hooks.length < plugin.hooks.length) && (
        <p className="cat-note">
          Some entries are not used by this runtime ({[...plugin.unused, ...(hooks.length < plugin.hooks.length ? [count(plugin.hooks.length - hooks.length, 'other hook')] : [])].join(', ')}), so parts of this plugin may behave differently.
        </p>
      )}
      <div className="cat-form-actions">
        {plugin.reviewedSource?<p className="cat-note">Reviewed text only · {plugin.reviewedSource.license} · <code>{plugin.reviewedSource.commit.slice(0,12)}</code>. To update, pull and review a new source.</p>:<button type="button" className="btn" disabled={Boolean(busy)} onClick={() => void sure('Review updated external files?', 'Update disabled','Fetching new files disables the plugin and its connectors until you review them again.').then(yes=>{if(yes)return work('update', () => pluginsApi.update(plugin.id,conversationId), `${plugin.title} updated and disabled`);})}>
          {busy === 'update' && <LoaderCircle className="cat-spin" />}
          {online ? 'Update' : 'Copy again'}
        </button>}
        <button
          type="button"
          className="btn quiet danger"
          disabled={Boolean(busy)}
          onClick={() => void sure(`Remove ${plugin.title}?`, 'Remove', 'Its skills, bots and connectors go too, with their keys. You can install it again.').then((yes) => (yes ? work('remove', () => pluginsApi.remove(plugin.id), `Removed ${plugin.title}`) : undefined))}
        >
          Remove
        </button>
        {online && (
          <a className="link" href={plugin.from} target="_blank" rel="noreferrer">
            See it on GitHub <ExternalLink />
          </a>
        )}
      </div>
    </div>
  );
}

/** Installed plugins with their files, plus compatible plugins detected on disk. */
export function InstalledPlugins({ installed, onDisk, matches, run,conversationId }: { conversationId?:string; installed: InstalledPlugin[]; onDisk: PluginOnDisk[]; matches: (...texts: string[]) => boolean; run: RunPlugin }) {
  const [open, setOpen] = useState<string>();
  const [copying, setCopying] = useState('');
  const shown = installed.filter((plugin) => matches(...pluginSearchFields(plugin)));
  const others = onDisk.filter((item) => matches(item.name, item.app) && !installed.some((plugin) => plugin.from === item.path || plugin.title === item.name));
  return (
    <>
      {shown.length > 0 && (
        <Section title="Installed" note="Plugins kept as they were made, with their own skills, bots and connectors.">
          <Grid label="Installed plugins" wide>
            {shown.map((plugin, index) => {
              const wants = plugin.hooks.some((hook) => !hook.unused) && !plugin.hooksOn;
              return (
                <Card
                  key={plugin.id}
                  index={index}
                  on={plugin.enabled}
                  className="cat-installed-plugin"
                  logo={<SourceLogoTile source={plugin.from} fallback={<Puzzle />} />}
                  title={plugin.title}
                  by={<><FormatMark format={plugin.madeFor}/>{plugin.version?' · '+plugin.version:''}</>}
                  side={<input type="checkbox" role="switch" aria-label={`Use ${plugin.title}`} checked={plugin.enabled} onChange={() => void run(() => pluginsApi.change(plugin.id, { enabled: !plugin.enabled }))} />}
                  badges={
                    <>
                      <Badge>{holds(plugin)}</Badge>
                      <Badge tone={plugin.enabled?'aqua':'neutral'}>{plugin.enabled?'Enabled':'Disabled'}</Badge>
                      {(plugin.hooks.length>0||plugin.connectors.length>0)&&<Badge tone="ember">Separate hook / MCP approval</Badge>}
                      {!plugin.hooks.length&&!plugin.connectors.length&&<Badge>Instruction features</Badge>}
                      {wants && open !== plugin.id && (
                        <button type="button" className="cat-badge-btn" onClick={() => setOpen(plugin.id)}>
                          <Badge tone="ember" dot>
                            Wants to run programs, look first
                          </Badge>
                        </button>
                      )}
                    </>
                  }
                  facts={<small className="cat-quiet">{pluginScopeSummary(plugin)}</small>}
                  actions={
                    <button type="button" className="btn quiet" aria-expanded={open === plugin.id} onClick={() => setOpen(open === plugin.id ? undefined : plugin.id)}>
                      {open === plugin.id ? 'Close' : 'Details'}
                    </button>
                  }
                  more={open === plugin.id && <PluginDetails plugin={plugin} run={run} conversationId={conversationId} />}
                >
                  {plugin.about && <p className="cat-clamp">{plugin.about}</p>}
                </Card>
              );
            })}
          </Grid>
        </Section>
      )}
      {others.length > 0 && (
        <details className="cat-disclosure ui-panel">
          <summary>{count(others.length, 'compatible plugin')} found on this computer</summary>
          <ul className="cat-rows">
            {others.map((item) => (
              <li key={item.path} className="cat-row">
                <div className="cat-row-main">
                  <SourceLogoTile size="m" fallback={<Puzzle />} />
                  <span className="cat-row-name">
                    <b>{item.name}</b>
                    <small>Found locally · <FormatMark format={item.app}/></small>
                  </span>
                  <span className="cat-row-actions">
                    <button
                      type="button"
                      className="btn"
                      disabled={Boolean(copying)}
                      onClick={async () => {
                        if(!await sure('Copy local plugin files?', 'Import disabled','This copies the local plugin, including any scripts, without activating its skills, hooks or connectors.'))return;
                        setCopying(item.path);
                        await run(() => pluginsApi.copy(item.path,conversationId), `Installed ${item.name} disabled`);
                        setCopying('');
                      }}
                    >
                      {copying === item.path ? 'Importing…' : 'Import'}
                    </button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
