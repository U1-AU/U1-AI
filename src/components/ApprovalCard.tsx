import { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Globe, Loader2, Search, ShieldAlert, TriangleAlert, X } from 'lucide-react';
import { Badge } from '../ui';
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
    <dl className="chat-approval-input">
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

  const RISK: Record<ToolCallRecord['riskLevel'], [string, 'aqua' | 'ember' | 'bad']> = { safe: ['Safe', 'aqua'], modify: ['Changes files', 'ember'], danger: ['Risky', 'bad'] };

  return (
    <motion.section className="chat-approval" aria-label="Waiting for your approval" initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}>
      <header>
        <span className="chat-approval-icon" aria-hidden="true">
          <ShieldAlert />
        </span>
        <div>
          <h3>{describePending(calls)}</h3>
          <p>U1 is waiting for your yes before it goes on.</p>
        </div>
      </header>
      {(calls.length > 1 || filtered) && (
        <label className="chat-approval-filter">
          <Search aria-hidden="true" />
          <input aria-label="Search pending actions" placeholder="Search actions, paths or places" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      )}
      {filtered && <small className="chat-approval-hint">{listed.length} of {calls.length} actions shown. Clear the search to decide on them together.</small>}
      {(oneByOne || filtered) && calls.length > 1 && <small className="chat-approval-hint">Decide on earlier actions before you allow later ones.</small>}
      {listed.length > 0 && (
        <ul>
          {listed.map((call) => (
            <li key={call.id}>
              <div className="chat-approval-what">
                {call.command ? <code className="chat-approval-cmd">{call.command}</code> : <span>{call.summary}</span>}
                <span className="chat-approval-tags">
                  <Badge tone={RISK[call.riskLevel]?.[1] ?? 'neutral'} dot>
                    {RISK[call.riskLevel]?.[0] ?? call.riskLevel}
                  </Badge>
                  <Badge>{call.name.replace(/_/g, ' ')}</Badge>
                  {(call.network || call.name === 'web_search' || call.name === 'fetch_url' || call.name === 'mcp_call') && (
                    <Badge tone="iris">
                      <Globe aria-hidden="true" /> {call.name === 'mcp_call' ? 'May send data or open files' : 'Uses the internet'}
                    </Badge>
                  )}
                </span>
                {call.cwd && <small>In <code>{call.cwd}</code></small>}
                {call.targetPath && <small>File <code>{call.targetPath}</code></small>}
                {call.name === 'mcp_call' && (
                  <>
                    <small>Goes to {call.connectorTarget ?? 'a place U1 could not check. Ask for a new action'}</small>
                    <Input call={call} />
                  </>
                )}
                {call.name === 'fetch_url' && <small><code>{String(call.args.url ?? '')}</code></small>}
                {call.name === 'web_search' && <small>{String(call.args.query ?? '')}</small>}
                {call.diff && (
                  <details>
                    <summary>Review the file changes</summary>
                    <pre className="chat-approval-diff custom-scroll">{call.diff}</pre>
                  </details>
                )}
                {call.riskReasons?.map((reason) => (
                  <small key={reason} className="chat-approval-risk">
                    <TriangleAlert aria-hidden="true" /> {reason}
                  </small>
                ))}
              </div>
              {(oneByOne || filtered) && (
                <span className="chat-approval-one">
                  <button className="btn" disabled={blocked} onClick={() => onDecide([{ id: call.id, approved: false }])}>
                    Deny
                  </button>
                  <button className="btn" data-allow disabled={blocked || calls[0]?.id !== call.id} onClick={() => onDecide([{ id: call.id, approved: true }])}>
                    Allow
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <footer>
        <button className="btn" data-allow disabled={blocked || filtered} onClick={() => decide(() => true)}>
          {busy ? <Loader2 className="chat-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
          {calls.length > 1 ? 'Allow all' : 'Allow'}
        </button>
        <button className="btn" disabled={blocked} onClick={() => decide(() => false)}>
          <X aria-hidden="true" />
          {calls.length > 1 ? 'Deny all' : 'Deny'}
        </button>
        {mixed && (
          <button className="btn quiet" disabled={blocked || filtered} onClick={() => decide(safeEdit)}>
            Allow edits only
          </button>
        )}
        {calls.every(canRememberConnector) && (
          <button className="btn quiet" disabled={blocked || filtered} onClick={() => void remember(true)}>
            {calls.length > 1 ? 'Always allow these tools' : 'Always allow this tool'}
          </button>
        )}
        {calls.every((call) => call.canAlways) && (
          <button className="btn quiet" title="Only this exact command, only in this project, without internet. You can take it back in Settings, Permissions." disabled={blocked || filtered} onClick={() => void remember(false)}>
            Always allow in this project
          </button>
        )}
        {calls.length > 1 && (
          <button className="btn quiet chat-approval-mode" onClick={() => setOneByOne(!oneByOne)}>
            {oneByOne ? 'Decide together' : 'Decide one by one'}
          </button>
        )}
      </footer>
    </motion.section>
  );
}
