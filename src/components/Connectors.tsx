import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2, Plug, Search } from 'lucide-react';
import { CONNECTOR_GROUPS, startsProgram, SUGGESTED_CONNECTORS, type SuggestedConnector } from '../../shared/connectors';
import type { FoundConnector, McpServerConfig } from '../../shared/types';
import { api } from '../lib/api';
import { sure } from './Sure';
import { BrandIcon } from './BrandIcon';

interface Draft {
  name: string;
  target: string;
  /** One "NAME=value" on each line */
  keys: string;
  /** What was typed for each key of a suggested connector */
  given: Record<string, string>;
  suggested?: SuggestedConnector;
}
const EMPTY: Draft = { name: '', target: '', keys: '', given: {} };

/** Reads "NAME=value" or "Name: value" lines. */
function readKeys(text: string): Record<string, string> {
  return Object.fromEntries(
    text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const match = /^([\w-]+)\s*[=:]\s*(.+)$/.exec(line);
        if (!match) throw new Error('Write each key as NAME=value, one on each line.');
        return [match[1], match[2]];
      }),
  );
}

const RISK = 'It runs as a program on this computer, with the same access to your files and the internet as you have. Add it only if you trust who made it.';

function stateOf(server: McpServerConfig): string {
  if (!server.enabled) return 'Off';
  if (server.status === 'online') return server.toolCount === 1 ? '1 tool' : `${server.toolCount ?? 0} tools`;
  if (server.status === 'error') return server.lastError ?? 'No answer';
  return 'Not checked yet';
}

/** The tools of other apps, for every model that can use tools. */
export function Connectors({
  servers,
  onServers,
  onToast,
}: {
  servers: McpServerConfig[];
  onServers: (servers: McpServerConfig[]) => void;
  onToast: (message: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [found, setFound] = useState<FoundConnector[] | null>(null);
  const [busy, setBusy] = useState('');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [online, setOnline] = useState<{ query: string; list: SuggestedConnector[] } | null>(null);
  /** The connector whose sign-in page is open in the browser */
  const [signing, setSigning] = useState<{ id: string; page: string; until: number } | null>(null);
  const latest = useRef({ onServers, onToast });
  latest.current = { onServers, onToast };

  const run = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await work();
      return true;
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error), 'error');
      return false;
    } finally {
      setBusy('');
    }
  };
  const change = (id: string, path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) =>
    run(id, async () => onServers(await api.connectors(path, method, body)));

  useEffect(() => {
    if (!signing) return;
    // The browser finishes the sign-in with the server, so this only looks whether it has.
    const timer = setInterval(async () => {
      const list = await api.readConnectors().catch(() => undefined);
      const server = list?.find((item) => item.id === signing.id);
      if (list && (!server || server.signedIn)) {
        latest.current.onServers(list);
        setSigning(null);
        if (server) latest.current.onToast(`Signed in to ${server.name}`, 'success');
      } else if (Date.now() > signing.until) setSigning(null);
    }, 2000);
    return () => clearInterval(timer);
  }, [signing]);
  const signIn = (id: string) =>
    run(id, async () => {
      const page = await api.signIn(id);
      setSigning({ id, page, until: Date.now() + 10 * 60_000 });
      window.open(page, '_blank', 'noreferrer');
    });
  const search = (event: FormEvent) => {
    event.preventDefault();
    const wanted = query.trim();
    if (wanted.length > 1) void run('search', async () => setOnline({ query: wanted, list: await api.searchConnectors(wanted) }));
  };

  /** A new connector is checked at once, so that the person sees whether it works. */
  const added = async (list: McpServerConfig[]) => {
    onServers(list);
    setDraft(null);
    setBusy(list[0].id);
    const tested = await api.connectors(`/${list[0].id}/test`, 'POST');
    onServers(tested);
    const server = tested.find((item) => item.id === list[0].id);
    if (server?.status === 'online') onToast(`${server.name} is ready, with ${stateOf(server)}`, 'success');
    else if (server?.needsSignIn && !server.keyNames?.length) await signIn(server.id);
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    void run('new', async () => {
      const wanted = draft.suggested?.keys ?? [];
      const keys = wanted.length
        ? Object.fromEntries(
            wanted.map(({ name, prefix = '' }) => {
              const value = (draft.given[name] ?? '').trim();
              return [name, value && !value.startsWith(prefix) ? prefix + value : value];
            }),
          )
        : readKeys(draft.keys);
      // The form has just said what a program can do.
      await added(await api.connectors('', 'POST', { name: draft.name, target: draft.target, keys, trusted: true }));
    });
  };
  const bring = async (item: FoundConnector) => {
    if (startsProgram(item.target) && !(await sure(`Add ${item.name}?`, 'Add', `${item.target}\n\n${RISK}`))) return;
    void run(item.target, async () => {
      await added(await api.connectors('/found', 'POST', { app: item.app, target: item.target, trusted: true }));
      setFound((list) => list?.filter((other) => other !== item) ?? null);
    });
  };

  if (draft) {
    const { suggested } = draft;
    return (
      <form className="stack-form" onSubmit={add}>
        <h3>{suggested ? `Add ${suggested.name}` : 'Add a connector'}</h3>
        {suggested && <p>{suggested.about}</p>}
        {suggested?.maker && (
          <p className="note">
            Published by {suggested.maker}. U1 has not checked it.{' '}
            {suggested.page && (
              <a className="link" href={suggested.page} target="_blank" rel="noreferrer">
                Read about it
              </a>
            )}
          </p>
        )}
        {suggested?.signIn && <p>Your browser opens next, so that you can sign in there. U1 never sees your password.</p>}
        <label>
          Name
          <input required autoFocus={!suggested} maxLength={60} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </label>
        <label>
          Command or web address
          <input
            required
            spellCheck={false}
            autoCapitalize="off"
            placeholder="npx -y some-connector, or https://example.com/mcp"
            value={draft.target}
            onChange={(event) => setDraft({ ...draft, target: event.target.value })}
          />
        </label>
        {suggested?.keys?.length ? (
          suggested.keys.map((key, index) => (
            <label key={key.name}>
              {key.label}
              <input
                required
                autoFocus={!index}
                type="password"
                autoComplete="off"
                value={draft.given[key.name] ?? ''}
                onChange={(event) => setDraft({ ...draft, given: { ...draft.given, [key.name]: event.target.value } })}
              />
              <small>
                {key.from && (
                  <>
                    <a className="link" href={key.from} target="_blank" rel="noreferrer">
                      Get one
                    </a>
                    .{' '}
                  </>
                )}
                It stays in a private file on this computer, and only this connector receives it.
              </small>
            </label>
          ))
        ) : (
          !suggested && (
            <label>
              Keys, if it needs any
              <textarea rows={2} spellCheck={false} autoComplete="off" placeholder="API_KEY=…" value={draft.keys} onChange={(event) => setDraft({ ...draft, keys: event.target.value })} />
              <small>One on each line. They stay in a private file on this computer.</small>
            </label>
          )
        )}
        {draft.target.trim() && (
          <p className="note">{startsProgram(draft.target) ? RISK : 'What a model sends to this connector goes to this address.'}</p>
        )}
        <div className="form-actions">
          <button className="btn primary" disabled={busy === 'new'}>
            {busy === 'new' && <Loader2 className="animate-spin" />}
            Add
          </button>
          <button type="button" className="btn quiet" onClick={() => setDraft(null)}>
            Cancel
          </button>
        </div>
      </form>
    );
  }

  const words = query.trim().toLowerCase();
  const isAdded = (item: SuggestedConnector) => servers.some((server) => server.name === item.name);
  const suggestions = SUGGESTED_CONNECTORS.filter(
    (item) => !isAdded(item) && (!group || item.group === group) && `${item.name} ${item.about} ${item.group}`.toLowerCase().includes(words),
  );
  const cards = (list: SuggestedConnector[]) => (
    <ul className="ext-grid">
      {list.map((item, index) => (
        <li key={item.target} style={{ '--i': Math.min(index, 12) } as React.CSSProperties}>
          <label>
            <span className="brand-tile"><BrandIcon of={[item.name, item.target, item.page, item.maker]} size={20} fallback={<Plug />} /></span>
            <b>{item.name}</b>
          </label>
          <p>{item.about}</p>
          {item.maker && <small className="muted">{item.maker}</small>}
          <span className="item-actions">
            <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => setDraft({ ...EMPTY, name: item.name, target: item.target, suggested: item })}>
              Add
            </button>
            <small className="muted">
              {startsProgram(item.target) ? 'Runs on this computer' : 'Online'}
              {item.signIn ? ', with sign-in' : item.keys?.length ? ', with a key' : ''}
            </small>
          </span>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <div className="ext-bar">
        <p className="muted">A connector gives models the tools of another app, in chats and in code. U1 asks before a tool runs.</p>
        <button type="button" className="btn primary" onClick={() => setDraft(EMPTY)}>
          New
        </button>
      </div>

      {servers.length > 0 && (
        <ul className="connector-list">
          {servers.map((server) => (
            <li key={server.id} data-state={!server.enabled ? 'off' : (server.status ?? 'untested')}>
              <div>
                <span className="brand-tile"><BrandIcon of={[server.name, server.url, server.command, server.args?.join(" ")]} size={20} fallback={<Plug />} /></span>
                <span>
                  <b>{server.name}</b>
                  <small role="status">{busy === server.id ? 'Connecting. The first time can take a minute.' : stateOf(server)}</small>
                </span>
                <span className="item-actions">
                  {server.needsSignIn && server.enabled && (
                    <button type="button" className="btn primary" disabled={Boolean(busy)} onClick={() => void signIn(server.id)}>
                      Sign in
                    </button>
                  )}
                  <button
                    type="button"
                    className="link"
                    disabled={Boolean(busy) || !server.enabled}
                    onClick={() => void change(server.id, `/${server.id}/test`, 'POST')}
                  >
                    Check
                  </button>
                  <button
                    type="button"
                    className="link"
                    disabled={Boolean(busy)}
                    onClick={() => void sure(`Remove ${server.name} and its keys?`, 'Remove').then((yes) => yes && change(server.id, `/${server.id}`, 'DELETE'))}
                  >
                    Remove
                  </button>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={`Use ${server.name}`}
                    checked={server.enabled}
                    onChange={() => void change('', `/${server.id}`, 'PATCH', { enabled: !server.enabled })}
                  />
                </span>
              </div>
              {signing?.id === server.id && (
                <p className="note">
                  Finish signing in in your browser.{' '}
                  <a className="link" href={signing.page} target="_blank" rel="noreferrer">
                    Open the page again
                  </a>
                </p>
              )}
              <details>
                <summary>{server.allowed?.length ? `Details · ${server.allowed.length} allowed without asking` : 'Details'}</summary>
                <code>{server.url ?? [server.command, ...(server.args ?? [])].join(' ')}</code>
                {Boolean(server.keyNames?.length) && <p>Saved keys: {server.keyNames!.join(', ')}</p>}
                <ul>
                  {server.tools?.map((tool) => {
                    const allowed = server.allowed?.includes(tool.name) ?? false;
                    return (
                      <li key={tool.name}>
                        <span>
                          {tool.title ?? tool.name}
                          {tool.description && <small>{tool.description}</small>}
                        </span>
                        <select
                          aria-label={`${tool.title ?? tool.name}: ask first?`}
                          value={allowed ? 'always' : 'ask'}
                          onChange={(event) =>
                            void change('', `/${server.id}`, 'PATCH', {
                              allowed: [...(server.allowed ?? []).filter((name) => name !== tool.name), ...(event.target.value === 'always' ? [tool.name] : [])],
                            })
                          }
                        >
                          <option value="ask">Ask first</option>
                          <option value="always">Always allow</option>
                        </select>
                      </li>
                    );
                  })}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      )}

      <h3>From your other apps</h3>
      {found === null ? (
        <p className="muted found">
          U1 can use the connectors you already have in Claude, Claude Code, Codex, Cursor and VS Code.
          <button type="button" className="btn" disabled={busy === 'find'} onClick={() => void run('find', async () => setFound(await api.findConnectors()))}>
            Look for them
          </button>
        </p>
      ) : found.length ? (
        <ul className="connections">
          {found.map((item) => (
            <li key={item.target}>
              <span>
                {item.name}
                <small>
                  {item.app} · {item.target}
                </small>
              </span>
              <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => bring(item)}>
                {busy === item.target ? 'Adding…' : 'Add'}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No other connectors were found in those apps.</p>
      )}

      <h3>Add more</h3>
      <form className="ext-bar" onSubmit={search}>
        <input
          type="search"
          aria-label="Search connectors"
          placeholder="Search by app or by what it does"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOnline(null);
          }}
        />
        <button className="btn" disabled={busy === 'search' || words.length < 2}>
          {busy === 'search' ? <Loader2 className="animate-spin" /> : <Search />}
          Search online
        </button>
      </form>
      <div className="chips" role="group" aria-label="Kind of connector">
        {['', ...CONNECTOR_GROUPS].map((name) => (
          <button key={name} type="button" aria-pressed={group === name} onClick={() => setGroup(name)}>
            {name || 'All'}
          </button>
        ))}
      </div>
      {suggestions.length > 0 ? cards(suggestions) : !online && <p className="muted">Nothing here matches. Press Search online to look in the public directory.</p>}
      {online && (
        <>
          <h3>From the public directory</h3>
          <p className="muted">
            {online.list.length
              ? 'Anyone can publish here, and U1 has not checked these. Look at who made one before you add it.'
              : `The directory has nothing for “${online.query}” that U1 can add.`}
          </p>
          {cards(online.list.filter((item) => !SUGGESTED_CONNECTORS.some((known) => known.target === item.target)))}
        </>
      )}
    </>
  );
}
