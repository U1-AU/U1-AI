import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, LoaderCircle, ShieldAlert, Sparkles, TriangleAlert } from 'lucide-react';
import type { UpkeepChange, UpkeepReport } from '../../shared/types';
import { api, type UpkeepRequest } from '../lib/api';
import { splitPatch } from '../lib/diff';
import { DiffView } from './code/DiffView';
import { ProgressBar } from './ProgressBar';
import { sure } from './Sure';

/** How many new changes to list before "Show all" */
const SHORT = 5;
const IDEAS = ['Find one bug and fix it', 'Make a slow part faster', 'Make one screen easier to use'];
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** What to ask the model that changes U1. The task names the rules that keep the running app safe. */
function taskFor(change: UpkeepChange): string {
  return `You are changing U1 itself, the app that we are talking in. This folder is a separate copy of its project, so the running app is not affected.

Goal: ${change.goal}

Read README.md first, then the files that matter. Make the smallest change that reaches the goal. When behaviour changes, add or update a test in tests/. Never remove or weaken a test. Keep words on the screen short and plain.

Packages are not installed in this copy, so do not run the tests. When you are done, tell me to press "Test this change" in Settings.`;
}

function Patch({ id }: { id: string }) {
  const [files, setFiles] = useState<Array<{ path: string; patch: string }>>();
  const [error, setError] = useState('');
  useEffect(() => {
    api.getUpkeepPatch(id).then(
      (patch) => setFiles(splitPatch(patch)),
      (failure: Error) => setError(failure.message),
    );
  }, [id]);
  if (error) return <p role="alert">{error}</p>;
  if (!files) return <ProgressBar label="Reading the changes" />;
  if (!files.length) return <p>Nothing has been changed yet.</p>;
  return (
    <div className="upkeep-patch custom-scroll">
      {files.map((file) => (
        <details key={file.path} open={files.length < 4}>
          <summary>{file.path}</summary>
          <DiffView path={file.path} patch={file.patch} />
        </details>
      ))}
    </div>
  );
}

function Change({
  change,
  busy,
  onAct,
  onFix,
}: {
  change: UpkeepChange;
  busy: boolean;
  onAct: (request: UpkeepRequest) => void;
  onFix: (change: UpkeepChange) => void;
}) {
  const [reading, setReading] = useState(false);
  const { id, kind, state } = change;
  const working = state === 'testing' || state === 'installing';
  const size = change.files ? `${plural(change.files, 'file')}, ${change.added} lines added, ${change.removed} removed` : '';
  const words = {
    draft: 'Being written in its own copy of U1. Test it when the model is done.',
    testing: `${change.step ?? 'Testing'}…`,
    ready: kind === 'check' ? 'Everything passed: the code check, every test and the build.' : `Every test passed. ${size}.`,
    failed: change.problem,
    installing: `${change.step ?? 'Installing'}… U1 closes and opens again by itself.`,
    installed: 'Installed.',
  }[state];
  return (
    <li className="upkeep-change" data-state={state}>
      <p>
        {working ? <LoaderCircle className="animate-spin" /> : state === 'failed' ? <TriangleAlert /> : state === 'draft' ? <Sparkles /> : <CheckCircle2 />}
        <span>
          <b>{change.title}</b>
          <small>{words}</small>
        </span>
        {state === 'testing' && <b className="percent">{Math.round(change.percent)}%</b>}
      </p>
      {working && <ProgressBar percent={state === 'testing' ? change.percent : undefined} label={change.title} />}
      {state === 'ready' && Boolean(change.sensitive?.length) && (
        <p className="upkeep-care">
          <ShieldAlert />
          <span>This changes how U1 protects, tests or installs itself: {change.sensitive!.join(', ')}. Read it before you install it.</span>
        </p>
      )}
      {state === 'failed' && change.log && (
        <details>
          <summary>What went wrong</summary>
          <pre className="custom-scroll" tabIndex={0}>{change.log}</pre>
        </details>
      )}
      <div className="form-actions">
        {state === 'ready' && kind !== 'check' && (
          <button type="button" className="btn primary" disabled={busy} onClick={() => onAct({ action: 'install', id })}>
            Install
          </button>
        )}
        {(state === 'draft' || (state === 'failed' && kind !== 'check')) && (
          <button type="button" className="btn" disabled={busy} onClick={() => onAct({ action: 'test', id })}>
            {state === 'draft' ? 'Test this change' : 'Test again'}
          </button>
        )}
        {state === 'failed' && change.log && (
          <button type="button" className="btn" disabled={busy} onClick={() => onFix(change)}>
            Ask U1 to fix it
          </button>
        )}
        {kind !== 'check' && state !== 'testing' && state !== 'installed' && (
          <button type="button" className="btn quiet" aria-expanded={reading} onClick={() => setReading(!reading)}>
            {reading ? 'Hide the changes' : 'Read the changes'}
          </button>
        )}
        {state === 'testing' && (
          <button type="button" className="btn quiet" onClick={() => onAct({ action: 'stop', id })}>
            Stop
          </button>
        )}
        {!working && (
          <button
            type="button"
            className="btn quiet"
            disabled={busy}
            onClick={() => {
              const lost = kind === 'improve' && state !== 'installed';
              void (lost ? sure(`Discard “${change.title}”?`, 'Discard', 'What was written for it is deleted.') : Promise.resolve(true)).then((yes) => yes && onAct({ action: 'discard', id }));
            }}
          >
            {state === 'installed' || kind === 'check' ? 'Clear' : 'Discard'}
          </button>
        )}
      </div>
      {reading && state !== 'installed' && <Patch key={change.commit} id={id} />}
    </li>
  );
}

/** Updates, security checks and improvements of U1 itself. Automatic cosmetic updates are opt-in. */
export function Upkeep({
  daily,
  automatic,
  onAutomatic,
  autoUpdateFromGithub = true,
  onAutoUpdateFromGithub,
  blocked,
  onDaily,
  onWrite,
}: {
  daily: boolean;
  automatic: boolean;
  onAutomatic: (on: boolean) => void;
  autoUpdateFromGithub?: boolean;
  onAutoUpdateFromGithub?: (on: boolean) => void;
  blocked: boolean;
  onDaily: (on: boolean) => void;
  /** Starts a task in a folder with a model that writes the change */
  onWrite: (task: { folder: string; title: string; prompt: string }) => Promise<void>;
}) {
  const [report, setReport] = useState<UpkeepReport>();
  const [liveUpdate, setLiveUpdate] = useState<{ state: string; message: string; lastCheckedAt?: string | null }>();
  const [busy, setBusy] = useState<UpkeepRequest['action']>();
  const [error, setError] = useState('');
  const [goal, setGoal] = useState('');
  const [all, setAll] = useState(false);
  const shown = useRef(true);

  const load = useCallback(() => api.getUpkeep().then((next) => shown.current && setReport(next), () => {}), []);
  const working = report?.changes.some((change) => change.state === 'testing' || change.state === 'installing') ?? false;
  useEffect(() => {
    shown.current = true;
    void load();
    return () => void (shown.current = false);
  }, [load]);
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const source = new EventSource('/api/upkeep/auto-update/events');
    const onStatus = (event: MessageEvent) => {
      try {
        const next = JSON.parse(String(event.data)) as { state: string; message: string; lastCheckedAt?: string | null };
        if (shown.current) setLiveUpdate(next);
        if (next.state === 'update_available' || next.state === 'review_required' || next.state === 'up_to_date') {
          void load();
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };
    source.addEventListener('status', onStatus);
    return () => {
      source.removeEventListener('status', onStatus);
      source.close();
    };
  }, [load]);
  useEffect(() => {
    if (!autoUpdateFromGithub || blocked) return;
    const onOnline = () => {
      void fetch('/api/upkeep/auto-update/check-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger: 'online_reconnect' }),
      }).catch(() => {});
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [autoUpdateFromGithub, blocked]);
  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(() => void load(), 1500);
    return () => window.clearInterval(timer);
  }, [working, load]);

  const act = async (request: UpkeepRequest) => {
    setBusy(request.action);
    setError('');
    try {
      const next = await api.actUpkeep(request);
      setReport(next);
      return next;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      void load();
    } finally {
      setBusy(undefined);
    }
  };
  const improve = async (text: string) => {
    const change = (await act({ action: 'improve', goal: text }))?.changes[0];
    if (!change) return;
    setGoal('');
    await onWrite({ folder: change.folder, title: change.title, prompt: taskFor(change) }).catch((failure: Error) => setError(failure.message));
  };

  if (!report) return <ProgressBar label="Looking at U1" />;
  if (!report.source) return <p className="connections-empty">{report.problem}</p>;
  const { source, news, packages, missed, changes, checkedAt } = report;
  const has = (kind: UpkeepChange['kind']) => changes.some((change) => change.kind === kind && change.state !== 'installed');
  const fixable = packages.filter((item) => item.fixable).length;
  const fine = checkedAt && !news.length && !packages.length && !missed.length;

  return (
    <div className="upkeep">
      <div className="upkeep-state" data-tone={fine ? 'good' : packages.length ? 'bad' : undefined}>
        <span>
          <b>
            {!checkedAt
              ? 'Not checked yet'
              : fine
                ? 'U1 is up to date, and its packages have no known problems'
                : [news.length && plural(news.length, 'new change', 'new changes'), packages.length && plural(packages.length, 'package problem')].filter(Boolean).join(' and ') || 'Part of the check could not be done'}
          </b>
          <small>
            Version {source.version}
            {source.from && ` from ${source.from}`}
            {checkedAt && `. Checked ${new Date(checkedAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`}
          </small>
        </span>
        <button type="button" className="btn" disabled={Boolean(busy) || blocked} onClick={() => void act({ action: 'look' })}>
          {busy === 'look' ? 'Checking…' : 'Check now'}
        </button>
      </div>
      {blocked && <p className="connections-empty">Outside connections are blocked, so U1 can’t look for updates.</p>}
      {!blocked && missed.map((item) => <p key={item} className="connections-empty">{item}</p>)}
      {error && <p role="alert">{error}</p>}

      {news.length > 0 && (
        <section className="upkeep-found">
          <header>
            <h4>What is new</h4>
            {!has('update') && (
              <button type="button" className="btn primary" disabled={Boolean(busy) || working} onClick={() => void act({ action: 'prepare', kind: 'update' })}>
                Get and test it
              </button>
            )}
          </header>
          <ul>
            {news.slice(0, all ? undefined : SHORT).map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
          {!all && news.length > SHORT && (
            <button type="button" className="link" onClick={() => setAll(true)}>
              Show all {news.length}
            </button>
          )}
        </section>
      )}
      {packages.length > 0 && (
        <section className="upkeep-found">
          <header>
            <h4>Packages with a known problem</h4>
            {fixable > 0 && !has('patch') && (
              <button type="button" className="btn primary" disabled={Boolean(busy) || working} onClick={() => void act({ action: 'prepare', kind: 'patch' })}>
                Get safer versions
              </button>
            )}
          </header>
          <ul>
            {packages.map((item) => (
              <li key={item.name}>
                <b>{item.name}</b> ({item.severity}): {item.title}.{' '}
                {item.url?.startsWith('https://') && (
                  <a className="link" href={item.url} target="_blank" rel="noreferrer">
                    Details
                  </a>
                )}
                {!item.fixable && <small>There is no safer version yet that is sure to work with U1.</small>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {changes.length > 0 && (
        <ul>
          {changes.map((change) => (
            <Change
              key={change.id}
              change={change}
              busy={Boolean(busy) || (working && change.state !== 'testing')}
              onAct={(request) => void act(request)}
              onFix={(failed) =>
                void improve(`Fix what made this fail: ${failed.title}\n\n${failed.problem}\nFix the cause, not the test. The end of its output:\n\n${failed.log?.slice(-2500)}`)
              }
            />
          ))}
        </ul>
      )}

      <label className="setting">
        <span>
          Look after U1 every day
          <small>It looks for updates and security problems, then prepares and tests a fix. Code and security changes need your review before installation.</small>
        </span>
        <input type="checkbox" role="switch" checked={daily} onChange={(event) => onDaily(event.target.checked)} />
      </label>

      <label className="setting">
        <span>
          Automatic GitHub updates when online
          <small>
            Checks GitHub automatically when connected to the internet and streams live update status here.
            {liveUpdate?.message ? ` Status: ${liveUpdate.message}` : ''}
          </small>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={autoUpdateFromGithub}
          disabled={blocked && !autoUpdateFromGithub}
          onChange={(event) => onAutoUpdateFromGithub?.(event.target.checked)}
        />
      </label>

      <label className="setting">
        <span>
          Automatically install safe appearance updates
          <small>Checks the official GitHub main branch every 15 minutes. Installs only tested documentation, styles and raster images when you quit the desktop app. Code, permissions and package changes still need review.</small>
        </span>
        <input type="checkbox" role="switch" checked={automatic} disabled={blocked && !automatic} onChange={(event) => onAutomatic(event.target.checked)} />
      </label>

      <form
        className="stack-form"
        onSubmit={(event) => {
          event.preventDefault();
          void improve(goal.trim());
        }}
      >
        <label>
          Improve U1
          <textarea rows={2} value={goal} placeholder="What should U1 do better?" onChange={(event) => setGoal(event.target.value)} />
          <small>A model writes the change in a separate copy of U1. You see each edit, U1 tests it, and you decide.</small>
        </label>
        <div className="chips">
          {IDEAS.map((idea) => (
            <button key={idea} type="button" onClick={() => setGoal(idea)}>
              {idea}
            </button>
          ))}
        </div>
        <div className="form-actions">
          <button className="btn primary" disabled={goal.trim().length < 4 || Boolean(busy)}>
            Start
          </button>
          <button type="button" className="btn" disabled={Boolean(busy) || working} onClick={() => void act({ action: 'prepare', kind: 'check' })}>
            Test all of U1
          </button>
        </div>
      </form>
    </div>
  );
}
