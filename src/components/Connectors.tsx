import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Loader2, Plug, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { CONNECTOR_GROUPS, startsProgram, SUGGESTED_CONNECTORS, type SuggestedConnector } from '../../shared/connectors';
import type { FoundConnector, McpServerConfig } from '../../shared/types';
import { api } from '../lib/api';
import { CommunityRadar } from './catalog/plugins/CommunityRadar';
import { sure } from './Sure';
import { Badge, Panel } from '../ui';
import { Card, Grid, Live, LogoTile, SourceLogoTile, Note, Pills, SearchField, Section } from './catalog/parts';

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

function ConnectorMark({item,size='l'}:{item:{name:string;target:string;page?:string};size?:'m'|'l'}) {
  const known=SUGGESTED_CONNECTORS.find(entry=>entry.name===item.name&&entry.target===item.target);
  return known?<LogoTile of={[known.name,known.target]} size={size} fallback={<Plug/>}/>:<SourceLogoTile source={item.page} size={size} fallback={<Plug/>}/>;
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
  conversationId,
  onServers,
  onToast,
}: {
  servers: McpServerConfig[];
  conversationId?:string;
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
  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    if(!await sure('Approve this connector?', 'Add connector', draft.target+'\n\n'+(startsProgram(draft.target)?RISK:'This external service can receive tool inputs and may use your account or incur provider fees.')))return;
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
    if (!(await sure(`Add ${item.name}?`, 'Add connector', item.target+'\n\n'+(startsProgram(item.target)?RISK:'This external service may receive tool inputs and use your account.')))) return;
    void run(item.target, async () => {
      await added(await api.connectors('/found', 'POST', { app: item.app, target: item.target, trusted: true }));
      setFound((list) => list?.filter((other) => other !== item) ?? null);
    });
  };

  if (draft) {
    const { suggested } = draft;
    return (
      <div className="cat-editor">
        <button type="button" className="btn quiet cat-back" onClick={() => setDraft(null)}>
          <ArrowLeft /> Back
        </button>
        <Panel
          title={
            <span className="cat-feature-title">
              {suggested && <ConnectorMark item={suggested} size="m" />}
              {suggested ? `Add ${suggested.name}` : 'Add a connector'}
            </span>
          }
        >
          {suggested && <p className="cat-panel-text">{suggested.about}</p>}
          {suggested?.maker && (
            <p className="cat-callout" data-tone="ember">
              Published by {suggested.maker}. U1 has not checked it.{' '}
              {suggested.page && (
                <a className="link" href={suggested.page} target="_blank" rel="noreferrer">
                  Read about it
                </a>
              )}
            </p>
          )}
          {suggested?.signIn && <p className="cat-panel-text">Your browser opens next, so that you can sign in there. U1 never sees your password.</p>}
          <form className="cat-form" onSubmit={add}>
            <label>
              Name
              <input className="cat-field" required autoFocus={!suggested} maxLength={60} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
            </label>
            <label>
              Command or web address
              <input
                className="cat-field cat-mono"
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
                    className="cat-field"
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
                  <textarea className="cat-field cat-mono" rows={2} spellCheck={false} autoComplete="off" placeholder="API_KEY=…" value={draft.keys} onChange={(event) => setDraft({ ...draft, keys: event.target.value })} />
                  <small>One on each line. They stay in a private file on this computer.</small>
                </label>
              )
            )}
            {draft.target.trim() && <p className="cat-callout" data-tone={startsProgram(draft.target) ? 'ember' : undefined}>{startsProgram(draft.target) ? RISK : 'What a model sends to this connector goes to this address.'}</p>}
            <div className="cat-form-actions">
              <button className="btn primary" disabled={busy === 'new'}>
                {busy === 'new' && <Loader2 className="cat-spin" />}
                Add
              </button>
              <button type="button" className="btn quiet" onClick={() => setDraft(null)}>
                Cancel
              </button>
            </div>
          </form>
        </Panel>
      </div>
    );
  }

  const words = query.trim().toLowerCase();
  const isAdded = (item: SuggestedConnector) => servers.some((server) => server.name === item.name);
  const suggestions = SUGGESTED_CONNECTORS.filter(
    (item) => !isAdded(item) && (!group || item.group === group) && `${item.name} ${item.about} ${item.group}`.toLowerCase().includes(words),
  );
  const cards = (list: SuggestedConnector[]) => (
    <Grid label="Connectors to add">
      {list.map((item, index) => (
        <Card
          key={item.target}
          index={index}
          logo={<ConnectorMark item={item} />}
          title={item.name}
          by={item.maker}
          badges={
            <>
              <Badge>{startsProgram(item.target) ? 'Runs on this computer' : 'Online'}</Badge>
              {item.signIn ? <Badge>Sign-in</Badge> : item.keys?.length ? <Badge>Needs a key</Badge> : null}
            </>
          }
          actions={
            <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => setDraft({ ...EMPTY, name: item.name, target: item.target, suggested: item })}>
              <Plus /> Add
            </button>
          }
        >
          <p className="cat-clamp">{item.about}</p>
        </Card>
      ))}
    </Grid>
  );
  return (
    <>
      <CommunityRadar initialKind="connectors" conversationId={conversationId} />
      <div className="cat-toolbar">
        <Note>A connector gives models the tools of another app, in chats and in code. U1 asks before a tool runs.</Note>
        <button type="button" className="btn primary" onClick={() => setDraft(EMPTY)}>
          <Plus /> New
        </button>
      </div>

      {servers.length > 0 && (
        <Section title="Connected">
          <ul className="cat-rows cat-connected">
            {servers.map((server) => {
              const state = !server.enabled ? 'off' : (server.status ?? 'untested');
              return (
                <li key={server.id} className="cat-row" data-state={state} data-off={!server.enabled || undefined}>
                  <div className="cat-row-main">
                    <ConnectorMark item={{name:server.name,target:server.url??[server.command,...(server.args??[])].join(' ')}}/>
                    <span className="cat-row-name">
                      <b>{server.name}</b>
                      <small role="status">
                        {busy === server.id ? (
                          'Connecting. The first time can take a minute.'
                        ) : state === 'online' ? (
                          <Live>{stateOf(server)}</Live>
                        ) : state === 'error' ? (
                          <span className="cat-bad">{stateOf(server)}</span>
                        ) : (
                          stateOf(server)
                        )}
                      </small>
                    </span>
                    <span className="cat-row-actions">
                      {server.needsSignIn && server.enabled && (
                        <button type="button" className="btn primary" disabled={Boolean(busy)} onClick={() => void signIn(server.id)}>
                          Sign in
                        </button>
                      )}
                      <button type="button" className="cat-icon-btn" disabled={Boolean(busy) || !server.enabled} aria-label={`Check ${server.name}`} title="Check" onClick={() => void change(server.id, `/${server.id}/test`, 'POST')}>
                        <RefreshCw className={busy === server.id ? 'cat-spin' : undefined} />
                      </button>
                      <button
                        type="button"
                        className="cat-icon-btn"
                        data-danger
                        disabled={Boolean(busy)}
                        aria-label={`Remove ${server.name}`}
                        title="Remove"
                        onClick={() => void sure(`Remove ${server.name} and its keys?`, 'Remove').then((yes) => yes && change(server.id, `/${server.id}`, 'DELETE'))}
                      >
                        <Trash2 />
                      </button>
                      <input type="checkbox" role="switch" aria-label={`Use ${server.name}`} checked={server.enabled} onChange={() => void change('', `/${server.id}`, 'PATCH', { enabled: !server.enabled })} />
                    </span>
                  </div>
                  {signing?.id === server.id && (
                    <p className="cat-callout" data-tone="ember">
                      Finish signing in in your browser.{' '}
                      <a className="link" href={signing.page} target="_blank" rel="noreferrer">
                        Open the page again
                      </a>
                    </p>
                  )}
                  <details className="cat-read">
                    <summary>{server.allowed?.length ? `Details, ${server.allowed.length} allowed without asking` : 'Details'}</summary>
                    <code className="cat-code">{server.url ?? [server.command, ...(server.args ?? [])].join(' ')}</code>
                    {Boolean(server.keyNames?.length) && <p className="cat-panel-text">Saved keys: {server.keyNames!.join(', ')}</p>}
                    <ul className="cat-tools">
                      {server.tools?.map((tool) => {
                        const allowed = server.allowed?.includes(tool.name) ?? false;
                        return (
                          <li key={tool.name}>
                            <span>
                              {tool.title ?? tool.name}
                              {tool.description && <small>{tool.description}</small>}
                            </span>
                            <select
                              className="cat-select"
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
              );
            })}
          </ul>
        </Section>
      )}

      <Section
        title="From your other apps"
        note={found === null ? 'Bring in connectors already set up in other apps on this computer.' : undefined}
        action={
          found === null && (
            <button type="button" className="btn" disabled={busy === 'find'} onClick={() => void run('find', async () => setFound(await api.findConnectors()))}>
              {busy === 'find' ? <Loader2 className="cat-spin" /> : <Search />}
              Look for them
            </button>
          )
        }
      >
        {found !== null &&
          (found.length ? (
            <ul className="cat-rows">
              {found.map((item) => (
                <li key={item.target} className="cat-row">
                  <div className="cat-row-main">
                    <ConnectorMark item={item} size="m" />
                    <span className="cat-row-name">
                      <b>{item.name}</b>
                      <small className="cat-facts">
                        <span>{item.app}</span>
                        <span className="cat-mono">{item.target}</span>
                      </small>
                    </span>
                    <span className="cat-row-actions">
                      <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => bring(item)}>
                        {busy === item.target ? 'Adding…' : 'Add'}
                      </button>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Note>No other connectors were found in those apps.</Note>
          ))}
      </Section>

      <Section title="Add more">
        <SearchField
          label="Search connectors"
          placeholder="Search by app or by what it does"
          value={query}
          onChange={(value) => {
            setQuery(value);
            setOnline(null);
          }}
          onSubmit={() => {
            const wanted = query.trim();
            if (wanted.length > 1) void run('search', async () => setOnline({ query: wanted, list: await api.searchConnectors(wanted) }));
          }}
        >
          <button className="btn" disabled={busy === 'search' || words.length < 2}>
            {busy === 'search' ? <Loader2 className="cat-spin" /> : <Search />}
            Search online
          </button>
        </SearchField>
        <Pills label="Kind of connector" items={['', ...CONNECTOR_GROUPS].map((name) => ({ id: name, label: name || 'All' }))} value={group} onChange={setGroup} />
        {suggestions.length > 0 ? cards(suggestions) : !online && <Note>Nothing here matches. Press Search online to look in the public directory.</Note>}
      </Section>
      {online && (
        <Section
          title="From the public directory"
          note={online.list.length ? 'Anyone can publish here, and U1 has not checked these. Look at who made one before you add it.' : `No matching connectors found for “${online.query}”.`}
        >
          {cards(online.list.filter((item) => !SUGGESTED_CONNECTORS.some((known) => known.target === item.target)))}
        </Section>
      )}
    </>
  );
}
