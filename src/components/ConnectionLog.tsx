import { useEffect, useState } from 'react';
import type { OutsideConnection } from '../../shared/types';
import { connectionsApi } from '../lib/local';
import { formatRelativeTime } from '../lib/utils';
import { Actions, Items, Note } from './settings/kit';

const RESULT: Record<OutsideConnection['result'], string> = {
  ok: 'Connected',
  failed: 'Failed',
  blocked: 'Blocked',
  possible: 'Could connect',
};

/** Every attempt that U1 made to reach another computer, newest first. */
export function ConnectionLog() {
  const [entries, setEntries] = useState<OutsideConnection[] | null>(null);
  const [limit, setLimit] = useState(8);
  useEffect(() => {
    const load = () => void connectionsApi.list().then(setEntries, () => {});
    load();
    const timer = window.setInterval(load, 3000);
    return () => window.clearInterval(timer);
  }, []);
  if (!entries) return null;
  if (!entries.length) return <Note>No outside connections yet. Each one U1 makes shows here, newest first.</Note>;
  return (
    <>
      <Items label="Outside connections">
        {entries.slice(0, limit).map((entry) => (
          <li key={entry.id} className="st-item st-conn" title={[entry.method, entry.path, entry.status].filter(Boolean).join(' ')}>
            <span className="st-conn-dot" data-result={entry.result} aria-hidden="true" />
            <span className="st-item-text">
              <span>{entry.host}</span>
              <small>{entry.purpose}</small>
            </span>
            <span className="st-conn-result" data-result={entry.result}>
              {RESULT[entry.result]}
              <small>{formatRelativeTime(entry.at)}</small>
            </span>
          </li>
        ))}
      </Items>
      <Actions>
        {entries.length > limit && (
          <button type="button" className="btn quiet" onClick={() => setLimit(limit + 40)}>
            Show more
          </button>
        )}
        <button type="button" className="btn quiet" onClick={() => void connectionsApi.clear().then(() => setEntries([]))}>
          Clear the record
        </button>
      </Actions>
    </>
  );
}
