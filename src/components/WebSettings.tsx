import { useEffect, useState } from 'react';
import type { CommandRule, SearchService, SearchServiceState } from '../../shared/types';
import { rulesApi, searchApi } from '../lib/plugins';
import { shortFolderName } from '../lib/utils';
import { Actions, Field, Fold, Item, Items, Note, Row } from './settings/kit';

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
  if (!state) return note ? <Note tone="bad" role="alert">{note}</Note> : null;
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
      <Row label="Search service" hint="The free one can be slow or refuse at busy times. Brave and Tavily need a key from their site, and your searches go to them.">
        <select
          className="st-select"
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
      </Row>
      {picked !== 'free' && (
        <form
          className="st-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save(picked, picked === 'searxng' ? { address } : { key });
          }}
        >
          {picked === 'searxng' ? (
            <Field label="Its address" hint="JSON answers have to be switched on in its settings.">
              <input required type="url" spellCheck={false} maxLength={500} placeholder="http://localhost:8080" value={address} onChange={(event) => setAddress(event.target.value)} />
            </Field>
          ) : (
            <Field
              label={`Key for ${named}`}
              hint={
                <>
                  It stays encrypted on this computer.{' '}
                  <a className="link" href={PLACES[picked as 'brave' | 'tavily']} target="_blank" rel="noreferrer">
                    Get a key
                  </a>
                </>
              }
            >
              <input required type="password" autoComplete="off" placeholder={hasKey ? 'A key is saved' : ''} value={key} onChange={(event) => setKey(event.target.value)} />
            </Field>
          )}
          <Actions>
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
          </Actions>
        </form>
      )}
      {note && <Note role="status">{note}</Note>}
    </>
  );
}

/** Commands that run without asking, each in one project. */
export function AllowedCommands() {
  const [rules, setRules] = useState<CommandRule[]>([]);
  useEffect(() => void rulesApi.list().then(setRules, () => {}), []);
  return (
    <Fold title={rules.length ? `${rules.length} ${rules.length === 1 ? 'command runs' : 'commands run'} without asking` : 'No command runs without asking yet'} count={rules.length}>
      {rules.length ? (
        <Items>
          {rules.map((rule) => (
            <Item key={rule.root + rule.command} title={<code>{rule.command}</code>} note={<span title={rule.root}>In {shortFolderName(rule.root)}</span>}>
              <button type="button" className="btn quiet" aria-label={`Ask again before ${rule.command}`} onClick={() => void rulesApi.forget(rule).then(setRules, () => {})}>
                Ask again
              </button>
            </Item>
          ))}
        </Items>
      ) : (
        <Note>Choose “Always allow in this project” when U1 asks about a command. Only the same command in the same project then runs by itself, without internet.</Note>
      )}
    </Fold>
  );
}
