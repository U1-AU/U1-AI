import { useState } from 'react';
import { ExternalLink, LoaderCircle, Plug, Puzzle, ShieldAlert } from 'lucide-react';
import type { InstalledPlugin, PluginConnector, PluginOnDisk } from '../../shared/plugins';
import { pluginsApi, type PluginState } from '../lib/plugins';
import { pluginScopeSummary, pluginSearchFields } from '../../shared/pluginScopes';
import { BrandLogo } from './BrandLogo';
import { sure } from './Sure';
import { BrandIcon } from './BrandIcon';

export type RunPlugin = (work: () => Promise<PluginState>, done?: string) => Promise<boolean>;

/** When the hooks of a plugin run, in the words of the person */
const MOMENTS: Record<string, string> = {
  SessionStart: 'When a chat begins',
  UserPromptSubmit: 'When you send a message',
  PreToolUse: 'Before a tool runs',
  PostToolUse: 'After a tool finishes',
  Stop: 'When a response completes',
};
const MADE_FOR = { Claude: 'Compatible plugin', Codex: 'Compatible plugin', both: 'Compatible plugin' } as const;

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
    if (program && !(await sure(`Run ${connector.name} locally on this device?`, 'Add', `${connector.target}\n\nThis connector runs a local program from the plugin with your account permissions.`))) return;
    setBusy(true);
    const keys = Object.fromEntries((connector.keys ?? []).map(({ name, prefix = '' }) => [name, given[name]?.trim().startsWith(prefix) ? given[name].trim() : prefix + (given[name] ?? '').trim()]));
    if (await run(() => pluginsApi.connect(plugin.id, connector.name, keys), `Added ${connector.name}. Test it or sign in under Connectors.`)) setAsking(false);
    setBusy(false);
  };
  return (
    <li>
      <label>
        <BrandIcon of={[connector.name, connector.target]} size={18} fallback={<Plug />} />
        <span>
          {connector.name}
          <small>{connector.problem ?? (program ? `Runs on your computer: ${connector.target}` : `Connects to ${connector.target}`)}</small>
        </span>
      </label>
      {connector.added ? (
        <small>Added</small>
      ) : (
        !connector.problem && (
          <button type="button" className="btn" disabled={busy} aria-expanded={connector.keys?.length ? asking : undefined} onClick={() => (connector.keys?.length ? setAsking(!asking) : void add())}>
            {connector.keys?.length ? 'Add a key' : 'Add'}
          </button>
        )
      )}
      {asking && (
        <form
          className="stack-form"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          {connector.keys!.map((key, index) => (
            <label key={key.name}>
              {key.label}
              <input required autoFocus={!index} type="password" autoComplete="off" value={given[key.name] ?? ''} onChange={(event) => setGiven({ ...given, [key.name]: event.target.value })} />
            </label>
          ))}
          <small>It stays in a private file on this computer.</small>
          <button className="btn primary" disabled={busy}>
            Save and add
          </button>
        </form>
      )}
    </li>
  );
}

/** One plugin with all its files: what it holds, what it runs by itself, and its switches. */
export function PluginDetails({ plugin, run }: { plugin: InstalledPlugin; run: RunPlugin }) {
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
    <div className="plugin-details">
      {lists.map(
        ([label, parts]) =>
          parts.length > 0 && (
            <details key={label}>
              <summary>
                {label} <small>{parts.length}</small>
              </summary>
              <ul>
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
          <ul className="pack-list">
            {plugin.connectors.map((connector) => (
              <Connector key={connector.name} plugin={plugin} connector={connector} run={run} />
            ))}
          </ul>
        </>
      )}
      {hooks.length > 0 && (
        <section className="plugin-hooks" data-on={plugin.hooksOn}>
          <label>
            <ShieldAlert />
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
                {MOMENTS[hook.event] ?? hook.event}
                {hook.matcher && hook.event.endsWith('ToolUse') && ` (${hook.matcher.replace(/\|/g, ', ')})`}
                <code>{readable(hook.command)}</code>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(plugin.unused.length > 0 || hooks.length < plugin.hooks.length) && (
        <p className="muted">
          Some entries are not used by this runtime ({[...plugin.unused, ...(hooks.length < plugin.hooks.length ? [count(plugin.hooks.length - hooks.length, 'other hook')] : [])].join(', ')}), so parts of this plugin may behave differently.
        </p>
      )}
      <span className="item-actions">
        <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => void work('update', () => pluginsApi.update(plugin.id), `${plugin.title} has the newest files`)}>
          {busy === 'update' && <LoaderCircle className="animate-spin" />}
          {online ? 'Update' : 'Copy again'}
        </button>
        <button
          type="button"
          className="btn quiet"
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
      </span>
    </div>
  );
}

/** Installed plugins with their files, plus compatible plugins detected on disk. */
export function InstalledPlugins({ installed, onDisk, matches, run }: { installed: InstalledPlugin[]; onDisk: PluginOnDisk[]; matches: (...texts: string[]) => boolean; run: RunPlugin }) {
  const [open, setOpen] = useState<string>();
  const [copying, setCopying] = useState('');
  const shown = installed.filter((plugin) => matches(...pluginSearchFields(plugin)));
  const others = onDisk.filter((item) => matches(item.name, item.app) && !installed.some((plugin) => plugin.from === item.path || plugin.title === item.name));
  return (
    <>
      {shown.length > 0 && (
        <ul className="ext-grid installed-plugins">
          {shown.map((plugin) => (
            <li key={plugin.id} data-on={plugin.enabled} data-open={open === plugin.id}>
              <label>
                <BrandIcon of={plugin.title} size={18} fallback={<Puzzle />} />
                <b>{plugin.title}</b>
                <input
                  type="checkbox"
                  role="switch"
                  checked={plugin.enabled}
                  onChange={() => void run(() => pluginsApi.change(plugin.id, { enabled: !plugin.enabled }))}
                />
              </label>
              <p>{plugin.about}</p>
              <small className="muted">
                {MADE_FOR[plugin.madeFor]}
                {plugin.version && `, version ${plugin.version}`}. {holds(plugin)}.
              </small>
              <small className="muted">{pluginScopeSummary(plugin)}</small>
              {plugin.hooks.some((hook) => !hook.unused) && !plugin.hooksOn && open !== plugin.id && (
                <button type="button" className="link" onClick={() => setOpen(plugin.id)}>
                  It wants to run programs by itself. Look first
                </button>
              )}
              <button type="button" className="link" aria-expanded={open === plugin.id} onClick={() => setOpen(open === plugin.id ? undefined : plugin.id)}>
                {open === plugin.id ? 'Close' : 'Details'}
              </button>
              {open === plugin.id && <PluginDetails plugin={plugin} run={run} />}
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <details className="on-disk">
          <summary>
            {count(others.length, 'compatible plugin')} detected on this device
          </summary>
          <ul className="pack-list">
            {others.map((item) => (
              <li key={item.path}>
                <label>
                  <BrandLogo id={item.name} name={item.name} size={22} />
                  <span>
                    {item.name}
                    <small>Detected locally</small>
                  </span>
                </label>
                <button
                  type="button"
                  className="btn"
                  disabled={Boolean(copying)}
                  onClick={async () => {
                    setCopying(item.path);
                    await run(() => pluginsApi.copy(item.path), `Installed ${item.name}`);
                    setCopying('');
                  }}
                >
                  {copying === item.path ? 'Importing…' : 'Import'}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
