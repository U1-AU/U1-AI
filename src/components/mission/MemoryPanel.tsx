/** What U1 remembers: the memory store, with a filter, a form to add to it and a way to forget. */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Database, Plus, Trash2 } from 'lucide-react';
import {
  addCortex,
  deleteCortex,
  listCortex,
  type CortexConflict,
  type CortexEntry,
  type CortexScope,
  type CortexSource,
  type CortexValue,
  type TrustStatusResponse,
} from '../../lib/missionApi';
import { formatErr, formatTime, formatPct, formatCortexValue, plainStatus, CORTEX_SOURCES, type Notify } from './format';
import { Card, RefreshButton } from './parts';

/** See, add or forget what U1 keeps in mind. */
export function MemoryPanel({ trustStatus, reloadTrust, notify }: { trustStatus: TrustStatusResponse | null; reloadTrust: () => Promise<void>; notify: Notify }) {
  const uid = useId();
  const [cortexFilterScope, setCortexFilterScope] = useState('');
  const [cortexIncludeGlobal, setCortexIncludeGlobal] = useState(true);
  const [cortexIncludeExpired, setCortexIncludeExpired] = useState(false);
  const [cortexEntries, setCortexEntries] = useState<CortexEntry[]>([]);
  const [cortexConflicts, setCortexConflicts] = useState<CortexConflict[]>([]);
  const [cortexEnabled, setCortexEnabled] = useState<boolean | null>(null);
  const [cortexBypassed, setCortexBypassed] = useState(false);
  const [cortexLoading, setCortexLoading] = useState(false);
  const [cortexError, setCortexError] = useState<string | null>(null);
  const [cortexDeletingId, setCortexDeletingId] = useState<string | null>(null);

  const [cortexAddScope, setCortexAddScope] = useState('global');
  const [cortexAddKey, setCortexAddKey] = useState('');
  const [cortexAddValue, setCortexAddValue] = useState('');
  const [cortexAddFormat, setCortexAddFormat] = useState<'text' | 'json'>('text');
  const [cortexAddSource, setCortexAddSource] = useState<CortexSource>('explicit_user');
  const [cortexAddNote, setCortexAddNote] = useState('');
  const [cortexAddBusy, setCortexAddBusy] = useState(false);

  const knownCortexScopes = useMemo(() => {
    const set = new Set<string>(['global']);
    if (trustStatus?.cortex.byScope) {
      for (const scope of Object.keys(trustStatus.cortex.byScope)) {
        set.add(scope);
      }
    }
    return [...set];
  }, [trustStatus]);

  const loadCortexEntries = useCallback(async () => {
    setCortexLoading(true);
    setCortexError(null);
    const trimmedScope = cortexFilterScope.trim();
    if (trimmedScope && trimmedScope !== 'global' && !/^project:[A-Za-z0-9._-]{1,120}$/.test(trimmedScope)) {
      setCortexLoading(false);
      setCortexError('Leave the filter empty to see everything, or type global, or project: followed by a project name.');
      return;
    }
    try {
      const res = await listCortex({
        ...(trimmedScope ? { scope: trimmedScope as CortexScope } : {}),
        ...(trimmedScope.startsWith('project:') ? { includeGlobal: cortexIncludeGlobal } : {}),
        includeExpired: cortexIncludeExpired,
      });
      setCortexEntries(res.entries);
      setCortexConflicts(res.conflicts);
      setCortexEnabled(res.enabled);
      setCortexBypassed(res.temporarySessionBypassed);
    } catch (err) {
      setCortexError(formatErr(err));
    } finally {
      setCortexLoading(false);
    }
  }, [cortexFilterScope, cortexIncludeGlobal, cortexIncludeExpired]);

  const loadedOnce = useRef(false);
  useEffect(() => {
    if (loadedOnce.current) return;
    loadedOnce.current = true;
    void loadCortexEntries();
  }, [loadCortexEntries]);

  const handleAddCortex = async (event: FormEvent) => {
    event.preventDefault();
    const scope = cortexAddScope.trim();
    const key = cortexAddKey.trim();
    if (!scope || (scope !== 'global' && !/^project:[A-Za-z0-9._-]{1,120}$/.test(scope))) {
      setCortexError('Choose where this applies: global, or project: followed by a project name (letters, numbers, dots, dashes).');
      return;
    }
    if (!key) {
      setCortexError('Give the memory a short name.');
      return;
    }

    let parsedValue: CortexValue = cortexAddValue;
    if (cortexAddFormat === 'json') {
      try {
        const candidate = JSON.parse(cortexAddValue) as unknown;
        if (candidate === null) {
          setCortexError('The structured value cannot be empty.');
          return;
        }
        parsedValue = candidate as CortexValue;
      } catch {
        setCortexError('That structured value has a typo. Switch to plain text or fix it.');
        return;
      }
    }

    setCortexAddBusy(true);
    setCortexError(null);
    try {
      const res = await addCortex({
        scope: scope as CortexScope,
        key,
        value: parsedValue,
        source: cortexAddSource,
        ...(cortexAddNote.trim() ? { note: cortexAddNote.trim() } : {}),
      });
      if (!res.stored) {
        notify(`U1 did not save this memory (${res.reason ?? 'memory is turned off'}).`, 'info');
      } else {
        setCortexAddKey('');
        setCortexAddValue('');
        setCortexAddNote('');
        notify(`Saved "${key}" to memory.`, 'success');
      }
      await Promise.all([loadCortexEntries(), reloadTrust()]);
    } catch (err) {
      const msg = formatErr(err);
      setCortexError(msg);
      notify(`Could not save to memory: ${msg}`, 'error');
    } finally {
      setCortexAddBusy(false);
    }
  };

  const handleDeleteCortex = async (entry: CortexEntry) => {
    setCortexDeletingId(entry.id);
    setCortexError(null);
    try {
      await deleteCortex(entry.id);
      notify(`Forgot "${entry.key}".`, 'success');
      await Promise.all([loadCortexEntries(), reloadTrust()]);
    } catch (err) {
      const msg = formatErr(err);
      setCortexError(msg);
      notify(`Could not forget that memory: ${msg}`, 'error');
    } finally {
      setCortexDeletingId(null);
    }
  };

  return (
    <Card
      icon={Database}
      title="What U1 remembers"
      desc="See, add or forget the things U1 keeps in mind, for everything or for one project."
      action={
<div className="mc-actions">
        {cortexEnabled !== null && (
          <span className="mc-badge" data-tone={cortexEnabled ? 'good' : 'warn'}>
            {cortexEnabled ? 'Memory on' : 'Memory off'}
          </span>
        )}
        <RefreshButton busy={cortexLoading} onClick={() => void loadCortexEntries()} />
      </div>
}
    >
      <datalist id={`${uid}-cortex-scopes`}>
        {knownCortexScopes.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>

      <form
        className="mc-row"
        onSubmit={(e) => {
          e.preventDefault();
          void loadCortexEntries();
        }}
      >
        <div className="mc-field">
          <label className="mc-label" htmlFor={`${uid}-cx-filter`}>
            Show memories for (leave empty for all)
          </label>
          <input
            id={`${uid}-cx-filter`}
            list={`${uid}-cortex-scopes`}
            className="mc-input mc-mono"
            placeholder="Everything"
            value={cortexFilterScope}
            onChange={(e) => setCortexFilterScope(e.target.value)}
          />
        </div>
        <label className="mc-check" htmlFor={`${uid}-cx-inc-global`}>
          <input
            id={`${uid}-cx-inc-global`}
            type="checkbox"
            checked={cortexIncludeGlobal}
            onChange={(e) => setCortexIncludeGlobal(e.target.checked)}
          />
          <span>Include memories for everything</span>
        </label>
        <label className="mc-check" htmlFor={`${uid}-cx-inc-exp`}>
          <input
            id={`${uid}-cx-inc-exp`}
            type="checkbox"
            checked={cortexIncludeExpired}
            onChange={(e) => setCortexIncludeExpired(e.target.checked)}
          />
          <span>Include old ones</span>
        </label>
        <button type="submit" className="mc-btn" disabled={cortexLoading}>
          Show
        </button>
      </form>

      <hr className="mc-divider" />

      <form className="mc-form" onSubmit={(e) => void handleAddCortex(e)}>
        <strong className="mc-label">Add something to remember</strong>
        <div className="mc-row">
          <div className="mc-field mc-field-sm">
            <label className="mc-label" htmlFor={`${uid}-cx-scope`}>
              Applies to
            </label>
            <input
              id={`${uid}-cx-scope`}
              list={`${uid}-cortex-scopes`}
              className="mc-input mc-mono"
              placeholder="global or project:app"
              value={cortexAddScope}
              onChange={(e) => setCortexAddScope(e.target.value)}
              required
            />
          </div>
          <div className="mc-field mc-field-sm">
            <label className="mc-label" htmlFor={`${uid}-cx-key`}>
              Name
            </label>
            <input
              id={`${uid}-cx-key`}
              className="mc-input mc-mono"
              placeholder="For example, coding.style"
              value={cortexAddKey}
              onChange={(e) => setCortexAddKey(e.target.value)}
              required
            />
          </div>
          <div className="mc-field mc-field-sm">
            <label className="mc-label" htmlFor={`${uid}-cx-source`}>
              Where it came from
            </label>
            <select
              id={`${uid}-cx-source`}
              className="mc-select"
              value={cortexAddSource}
              onChange={(e) => setCortexAddSource(e.target.value as CortexSource)}
            >
              {CORTEX_SOURCES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div className="mc-field mc-field-sm">
            <label className="mc-label" htmlFor={`${uid}-cx-fmt`}>
              Kind
            </label>
            <select
              id={`${uid}-cx-fmt`}
              className="mc-select"
              value={cortexAddFormat}
              onChange={(e) => setCortexAddFormat(e.target.value as 'text' | 'json')}
            >
              <option value="text">Plain text</option>
              <option value="json">Structured (JSON)</option>
            </select>
          </div>
        </div>
        <div className="mc-row">
          <div className="mc-field">
            <label className="mc-label" htmlFor={`${uid}-cx-val`}>
              What to remember
            </label>
            <input
              id={`${uid}-cx-val`}
              className="mc-input"
              placeholder={cortexAddFormat === 'json' ? '{"strict": true}' : 'A preference or a fact'}
              value={cortexAddValue}
              onChange={(e) => setCortexAddValue(e.target.value)}
              required
            />
          </div>
          <div className="mc-field">
            <label className="mc-label" htmlFor={`${uid}-cx-note`}>
              Note (optional)
            </label>
            <input
              id={`${uid}-cx-note`}
              className="mc-input"
              placeholder="Why U1 should remember this"
              value={cortexAddNote}
              onChange={(e) => setCortexAddNote(e.target.value)}
            />
          </div>
          <button type="submit" className="mc-btn mc-btn-primary" disabled={cortexAddBusy}>
            <Plus size={14} aria-hidden="true" />
            {cortexAddBusy ? 'Saving…' : 'Remember'}
          </button>
        </div>
      </form>

      {cortexError && (
        <div className="mc-callout" data-tone="bad" role="alert">
          {cortexError}
        </div>
      )}

      {cortexBypassed && (
        <div className="mc-callout" data-tone="warn">
          This is a temporary chat, so U1 is not using its memory.
        </div>
      )}

      {cortexConflicts.length > 0 && (
        <div className="mc-callout" data-tone="warn">
          <strong>{cortexConflicts.length} memory(ies) disagree with each other</strong>
          <ul className="mc-sublist">
            {cortexConflicts.map((c) => (
              <li key={`${c.scope}:${c.key}`}>
                <code className="mc-mono">{c.scope}</code> / <code className="mc-mono">{c.key}</code>: {c.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {cortexLoading && cortexEntries.length === 0 && (
        <div className="mc-empty">Loading memories…</div>
      )}

      {!cortexLoading && !cortexError && cortexEntries.length === 0 && (
        <div className="mc-empty">
          <Database size={20} aria-hidden="true" />
          <strong>Nothing remembered here yet.</strong>
          <span>Add something above and it shows up here.</span>
        </div>
      )}

      {cortexEntries.length > 0 && (
        <ul className="mc-list">
          {cortexEntries.map((entry) => (
            <li key={entry.id} className="mc-item">
              <div className="mc-item-head">
                <div className="mc-item-title">
                  <span className="mc-mono">{entry.key}</span>
                  <span className="mc-badge" data-tone={entry.scope === 'global' ? 'accent' : 'neutral'}>
                    {entry.scope === 'global' ? 'Everything' : entry.scope.replace(/^project:/, 'Project ')}
                  </span>
                  <span className="mc-badge">
                    {CORTEX_SOURCES.find((s) => s.value === entry.source)?.label ?? plainStatus(entry.source)}
                  </span>
                </div>
                <button
                  type="button"
                  className="mc-btn mc-btn-sm mc-btn-danger"
                  disabled={cortexDeletingId === entry.id}
                  aria-label={`Forget ${entry.key}`}
                  onClick={() => void handleDeleteCortex(entry)}
                >
                  <Trash2 size={12} aria-hidden="true" />
                  {cortexDeletingId === entry.id ? 'Forgetting…' : 'Forget'}
                </button>
              </div>
              <pre className="mc-code">{formatCortexValue(entry.value)}</pre>
              <span className="mc-hint">
                Updated {formatTime(entry.updatedAt)}
                {entry.expiresAt ? ` · Forgotten after ${formatTime(entry.expiresAt)}` : ''}
                {entry.note ? ` · ${entry.note}` : ''}
              </span>
              <details className="mc-advanced">
                <summary>Advanced</summary>
                <div className="mc-advanced-body">
                  <span>Memory id: <code className="mc-mono">{entry.id}</code></span>
                  <span>Applies to: <code className="mc-mono">{entry.scope}</code></span>
                  <span>Source: <code className="mc-mono">{entry.source}</code></span>
                  <span>How sure U1 is: {formatPct(entry.confidence)}</span>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
