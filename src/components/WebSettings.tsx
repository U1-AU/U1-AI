import { useEffect, useState } from 'react';
import type { CommandRule, SearchService, SearchServiceState } from '../../shared/types';
import { rulesApi, searchApi } from '../lib/plugins';
import { shortFolderName } from '../lib/utils';

const SERVICES: Array<[SearchService, string]> = [
  ['free', 'Free search, no key'],
  ['brave', 'Brave Search'],
  ['tavily', 'Tavily'],
  ['searxng', 'My own SearXNG'],
];
const PLACES = { brave: 'https://api-dashboard.search.brave.com/app/keys', tavily: 'https://app.tavily.com/home' };
const say = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Which service answers web searches. */
export function SearchSettings() {
  const [state, setState] = useState<SearchServiceState>();
  const [picked, setPicked] = useState<SearchService>('free');
  const [key, setKey] = useState('');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    searchApi.state().then(
      (found) => {
        setState(found);
        setPicked(found.service);
        setAddress(found.address);
      },
      (error) => setNote(say(error)),
    );
  }, []);
  if (!state) return note ? <p role="alert">{note}</p> : null;
  const save = async (service: SearchService, change: { address?: string; key?: string } = {}) => {
    setBusy(true);
    setNote('');
    try {
      const { problem, ...next } = await searchApi.save(service, change);
      setState(next);
      setKey('');
      setNote(problem ? `Saved, but a test search failed: ${problem}` : 'Saved. A test search worked.');
    } catch (error) {
      setNote(say(error));
    }
    setBusy(false);
  };
  const named = SERVICES.find(([id]) => id === picked)![1];
  const hasKey = (picked === 'brave' || picked === 'tavily') && state.hasKey[picked];
  return (
    <>
      <label className="setting">
        <span>
          Search service
          <small>The free one can be slow or refuse at busy times. Brave and Tavily need a key from their site, and your searches go to them.</small>
        </span>
        <select
          value={picked}
          disabled={busy}
          onChange={(event) => {
            const next = event.target.value as SearchService;
            setPicked(next);
            setNote('');
            if (next === 'free' || ((next === 'brave' || next === 'tavily') && state.hasKey[next])) void save(next);
          }}
        >
          {SERVICES.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {picked !== 'free' && (
        <form
          className="stack-form search-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save(picked, picked === 'searxng' ? { address } : { key });
          }}
        >
          {picked === 'searxng' ? (
            <label>
              Its address
              <input required type="url" spellCheck={false} maxLength={500} placeholder="http://localhost:8080" value={address} onChange={(event) => setAddress(event.target.value)} />
              <small>JSON answers have to be switched on in its settings.</small>
            </label>
          ) : (
            <label>
              Key for {named}
              <input required type="password" autoComplete="off" placeholder={hasKey ? 'A key is saved' : ''} value={key} onChange={(event) => setKey(event.target.value)} />
              <small>
                It stays encrypted on this computer.{' '}
                <a className="link" href={PLACES[picked as 'brave' | 'tavily']} target="_blank" rel="noreferrer">
                  Get a key
                </a>
              </small>
            </label>
          )}
          <div className="form-actions">
            <button className="btn primary" disabled={busy}>
              {busy ? 'Testing…' : 'Save and test'}
            </button>
            {hasKey && (
              <button
                type="button"
                className="btn quiet"
                disabled={busy}
                onClick={() =>
                  void searchApi.forgetKey(picked as 'brave' | 'tavily').then((next) => {
                    setState(next);
                    setPicked(next.service);
                    setNote('The key was removed.');
                  }, (error) => setNote(say(error)))
                }
              >
                Remove the key
              </button>
            )}
          </div>
        </form>
      )}
      {note && <p role="status" className="connections-empty">{note}</p>}
    </>
  );
}

/** Commands that run without asking, each in one project. */
export function AllowedCommands() {
  const [rules, setRules] = useState<CommandRule[]>([]);
  useEffect(() => void rulesApi.list().then(setRules, () => {}), []);
  return (
    <details className="allowed-commands">
      <summary>{rules.length ? `${rules.length} ${rules.length === 1 ? 'command runs' : 'commands run'} without asking` : 'No command runs without asking yet'}</summary>
      {rules.length ? (
        <ul className="connections">
          {rules.map((rule) => (
            <li key={rule.root + rule.command}>
              <span>
                <code>{rule.command}</code>
                <small title={rule.root}>In {shortFolderName(rule.root)}</small>
              </span>
              <button type="button" className="link" aria-label={`Ask again before ${rule.command}`} onClick={() => void rulesApi.forget(rule).then(setRules, () => {})}>
                Ask again
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="connections-empty">Choose “Always allow in this project” when U1 asks about a command. Only the same command in the same project then runs by itself, without internet.</p>
      )}
    </details>
  );
}
