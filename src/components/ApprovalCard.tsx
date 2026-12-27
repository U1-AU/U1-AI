import { useState } from 'react';
import { Globe, Loader2, TriangleAlert } from 'lucide-react';
import type { ToolCallRecord } from '../../shared/types';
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
  const decide = (approve: (call: ToolCallRecord) => boolean) =>
    onDecide(calls.map((call) => ({ id: call.id, approved: approve(call) })));
  const safeEdit = (call: ToolCallRecord) => isEdit(call) && call.name !== 'delete_file';
  const mixed = calls.some(safeEdit) && !calls.every(safeEdit);
  const listed = calls.filter((call) => oneByOne || !safeEdit(call));

  return (
    <section className="approval" aria-label="Waiting for your approval">
      <h3>{describePending(calls)}</h3>
      {listed.length > 0 && (
        <ul>
          {listed.map((call) => (
            <li key={call.id}>
              <div>
                {call.command ? <code>{call.command}</code> : <span>{call.summary}</span>}
                {call.name === 'mcp_call' && <Input call={call} />}
                {call.network && (
                  <small>
                    <Globe /> Uses the internet
                  </small>
                )}
                {call.riskReasons?.map((reason) => (
                  <small key={reason} data-risk>
                    <TriangleAlert /> {reason}
                  </small>
                ))}
              </div>
              {oneByOne && (
                <span>
                  <button className="btn" disabled={busy} onClick={() => onDecide([{ id: call.id, approved: false }])}>
                    Reject
                  </button>
                  <button className="btn" disabled={busy} onClick={() => onDecide([{ id: call.id, approved: true }])}>
                    Approve
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <footer>
        <button className="btn primary" disabled={busy} onClick={() => decide(() => true)}>
          {busy && <Loader2 className="animate-spin" />}
          {calls.length > 1 ? 'Approve all' : 'Approve'}
        </button>
        {calls.every((call) => call.name === 'mcp_call') && (
          <button className="btn" disabled={busy} onClick={() => onDecide(calls.map((call) => ({ id: call.id, approved: true, always: true })))}>
            {calls.length > 1 ? 'Always allow these tools' : 'Always allow this tool'}
          </button>
        )}
        {calls.every((call) => call.canAlways) && (
          <button className="btn" title="Only this exact command, only in this project, without internet. You can take it back in Settings, Permissions." disabled={busy} onClick={() => onDecide(calls.map((call) => ({ id: call.id, approved: true, always: true })))}>
            Always allow in this project
          </button>
        )}
        {mixed && (
          <button className="btn" disabled={busy} onClick={() => decide(safeEdit)}>
            Approve edits only
          </button>
        )}
        <button className="btn" disabled={busy} onClick={() => decide(() => false)}>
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
