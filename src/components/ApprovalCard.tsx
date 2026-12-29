import { useState } from 'react';
import { Globe, Loader2, TriangleAlert } from 'lucide-react';
import type { ToolCallRecord } from '../../shared/types';
import { canRememberConnector } from '../../shared/approvalPolicy';
import { sure } from './Sure';
import { describePending, isEdit } from '../lib/taskStatus';

export interface Decision {
  id: string;
  approved: boolean;
  /** Stop asking about this tool of a connector */
  always?: boolean;
}

/** What a connector tool will receive, so that the person knows what leaves this computer */
function Input({ call }: { call: ToolCallRecord }) {
  const entries = Object.entries((call.args.arguments ?? {}) as Record<string, unknown>);
  if (!entries.length) return null;
  return (
    <dl>
      {entries.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One decision for everything the agent is waiting on, with a way to decide item by item. */
export function ApprovalCard({
  calls,
  busy,
  onDecide,
}: {
  calls: ToolCallRecord[];
  busy: boolean;
  onDecide: (decisions: Decision[]) => void;
}) {
  const [oneByOne, setOneByOne] = useState(false);
  const [query, setQuery] = useState('');
  const [confirming, setConfirming] = useState(false);
  const filtered = Boolean(query.trim());
  const blocked = busy || confirming;
  const remember = async (connector: boolean) => {
    setConfirming(true);
    try {
      if (await sure('Remember this permission?', 'Allow and remember', connector ? 'After successful execution, these connector tools may run in any chat with any arguments without asking. Revoke in connector settings.' : 'After successful execution, these exact offline commands may run in this project without asking. Revoke in Settings, Permissions.')) {
        onDecide(calls.map(call => ({ id: call.id, approved: true, always: true })));
      }
    } finally { setConfirming(false); }
  };
  const decide = (approve: (call: ToolCallRecord) => boolean) =>
    onDecide(calls.map((call) => ({ id: call.id, approved: approve(call) })));
  const safeEdit = (call: ToolCallRecord) => isEdit(call) && call.name !== 'delete_file' && call.riskLevel !== 'danger';
  const mixed = calls.some(safeEdit) && !calls.every(safeEdit);
  const listed = calls.filter(call => [call.summary, call.name, call.command, call.targetPath, call.cwd, call.connectorTarget, call.riskLevel, ...(call.riskReasons ?? [])].filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <section className="approval" aria-label="Waiting for your approval">
      <h3>{describePending(calls)}</h3>
      {(calls.length > 1 || filtered) && <input className="approval-filter" aria-label="Search pending actions" placeholder="Search action, path or scope…" value={query} onChange={event => setQuery(event.target.value)} />}
      {filtered && <small>{listed.length} of {calls.length} actions shown. Clear search to approve together.</small>}
      {(oneByOne || filtered) && calls.length > 1 && <small>Decide on earlier actions before approving later ones.</small>}
      {listed.length > 0 && (
        <ul>
          {listed.map((call) => (
            <li key={call.id}>
              <div>
                {call.command ? <code>{call.command}</code> : <span>{call.summary}</span>}
                <small>Risk: {call.riskLevel} · {call.name}</small>
                {call.cwd && <small>Workspace: <code>{call.cwd}</code></small>}
                {call.targetPath && <small>File: <code>{call.targetPath}</code></small>}
                {call.name === 'mcp_call' && <>
                  <small>Destination: {call.connectorTarget ?? 'Unverified — request a new action'} </small>
                  <Input call={call} />
                </>}
                {call.name === 'fetch_url' && <small><code>{String(call.args.url ?? '')}</code></small>}
                {call.name === 'web_search' && <small>{String(call.args.query ?? '')}</small>}
                {call.diff && <details><summary>Review file changes</summary><pre className="approval-diff">{call.diff}</pre></details>}
                {(call.network || call.name === 'web_search' || call.name === 'fetch_url' || call.name === 'mcp_call') && (
                  <small>
                    <Globe /> {call.name === 'mcp_call' ? 'May send data or access files' : 'Uses the internet'}
                  </small>
                )}
                {call.riskReasons?.map((reason) => (
                  <small key={reason} data-risk>
                    <TriangleAlert /> {reason}
                  </small>
                ))}
              </div>
              {(oneByOne || filtered) && (
                <span>
                  <button className="btn" disabled={blocked} onClick={() => onDecide([{ id: call.id, approved: false }])}>
                    Reject
                  </button>
                  <button className="btn" disabled={blocked || calls[0]?.id !== call.id} onClick={() => onDecide([{ id: call.id, approved: true }])}>
                    Approve
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <footer>
        <button className="btn primary" disabled={blocked || filtered} onClick={() => decide(() => true)}>
          {busy && <Loader2 className="animate-spin" />}
          {calls.length > 1 ? 'Approve all' : 'Approve'}
        </button>
        {calls.every(canRememberConnector) && (
          <button className="btn" disabled={blocked || filtered} onClick={() => void remember(true)}>
            {calls.length > 1 ? 'Always allow these tools' : 'Always allow this tool'}
          </button>
        )}
        {calls.every((call) => call.canAlways) && (
          <button className="btn" title="Only this exact command, only in this project, without internet. You can take it back in Settings, Permissions." disabled={blocked || filtered} onClick={() => void remember(false)}>
            Always allow in this project
          </button>
        )}
        {mixed && (
          <button className="btn" disabled={blocked || filtered} onClick={() => decide(safeEdit)}>
            Approve edits only
          </button>
        )}
        <button className="btn" disabled={blocked} onClick={() => decide(() => false)}>
          {calls.length > 1 ? 'Reject all' : 'Reject'}
        </button>
        {calls.length > 1 && (
          <button className="btn quiet" onClick={() => setOneByOne(!oneByOne)}>
            {oneByOne ? 'Decide together' : 'Decide one by one'}
          </button>
        )}
      </footer>
    </section>
  );
}
