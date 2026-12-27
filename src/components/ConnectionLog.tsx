import { useEffect, useState } from 'react';
import type { OutsideConnection } from '../../shared/types';
import { connectionsApi } from '../lib/local';
import { formatRelativeTime } from '../lib/utils';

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
  if (!entries.length) return <p className="connections-empty">No outside connections yet.</p>;
  return (
    <>
      <ul className="connections">
        {entries.slice(0, limit).map((entry) => (
          <li key={entry.id} title={[entry.method, entry.path, entry.status].filter(Boolean).join(' ')}>
            <span>
              {entry.host}
              <small>{entry.purpose}</small>
            </span>
            <span data-result={entry.result}>
              {RESULT[entry.result]}
              <small>{formatRelativeTime(entry.at)}</small>
            </span>
          </li>
        ))}
      </ul>
      <div className="connections-actions">
        {entries.length > limit && (
          <button type="button" className="link" onClick={() => setLimit(limit + 40)}>
            Show more
          </button>
        )}
        <button type="button" className="link" onClick={() => void connectionsApi.clear().then(() => setEntries([]))}>
          Clear the record
        </button>
      </div>
    </>
  );
}
