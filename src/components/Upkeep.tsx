import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, GitBranch, LoaderCircle, PackageX, RefreshCw, ShieldAlert, Sparkles, TriangleAlert, Wand2, Workflow } from 'lucide-react';
import type { UpkeepChange, UpkeepReport } from '../../shared/types';
import { api, type UpkeepRequest } from '../lib/api';
import { splitPatch } from '../lib/diff';
import { DiffView } from './code/DiffView';
import { ProgressBar } from './ProgressBar';
import { OwnerReleaseAccess } from './OwnerReleaseAccess';
import { VerifiedMacDownload } from './VerifiedMacDownload';
import { sure } from './Sure';
import { Badge } from '../ui';
import { Actions, Card, Field, Note, Switch } from './settings/kit';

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
  if (error) return <Note tone="bad" role="alert">{error}</Note>;
  if (!files) return <ProgressBar label="Reading the changes" />;
  if (!files.length) return <Note>Nothing has been changed yet.</Note>;
  return (
    <div className="st-patch custom-scroll">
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
    draft: 'Being written in an isolated workspace copy. Run tests when ready.',
    testing: `${change.step ?? 'Testing'}…`,
    ready: kind === 'check' ? 'Everything passed: the code check, every test and the build.' : `Every test passed. ${size}.`,
    failed: change.problem,
    installing: `${change.step ?? 'Installing'}… The app will restart automatically.`,
    installed: 'Installed.',
  }[state];
  return (
    <li className="st-change" data-state={state}>
      <div className="st-change-head">
        <span className="st-change-icon" aria-hidden="true">
          {working ? <LoaderCircle className="animate-spin" /> : state === 'failed' ? <TriangleAlert /> : state === 'draft' ? <Sparkles /> : <CheckCircle2 />}
        </span>
        <span className="st-change-text">
          <b>{change.title}</b>
          <small>{words}</small>
        </span>
        {state === 'testing' && <b className="st-change-percent num">{Math.round(change.percent)}%</b>}
      </div>
      {working && <ProgressBar percent={state === 'testing' ? change.percent : undefined} label={change.title} />}
      {state === 'ready' && Boolean(change.sensitive?.length) && (
        <p className="st-callout" data-tone="ember">
          <ShieldAlert aria-hidden="true" />
          <span>This changes security, testing or installer files: {change.sensitive!.join(', ')}. Read it before you install it.</span>
        </p>
      )}
      {state === 'failed' && change.log && (
        <details className="st-fold">
          <summary>
            <span>What went wrong</span>
          </summary>
          <pre className="st-log custom-scroll" tabIndex={0}>
            {change.log}
          </pre>
        </details>
      )}
      <div className="st-actions">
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
            Fix with AI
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

  if (!report)
    return (
      <Card title="Status" icon={RefreshCw}>
        <ProgressBar label="Checking update status" />
      </Card>
    );
  if (report.release) {
    const { installed, latest, arch, digest } = report.release;
    return (
      <Card title="Mac updates" icon={RefreshCw}>
        <Note>Installed {installed.slice(0, 7)} · {arch === 'arm64' ? 'Apple silicon' : 'Intel'}</Note>
        {latest && <Note role="status">{latest === installed ? 'Your build matches the latest release.' : `GitHub lists a different build (${latest.slice(0, 7)}). Review the release before replacing your app.`}</Note>}
        {blocked && <Note tone="ember">Outside connections are blocked. Update checks are paused.</Note>}
        {error && <Note tone="bad" role="alert">{error}</Note>}
        <button type="button" className="btn" disabled={Boolean(busy) || blocked} onClick={() => void act({ action: 'look' })}>
          {busy ? 'Checking…' : 'Check now'}
        </button>
        <OwnerReleaseAccess />
        <VerifiedMacDownload latest={latest} installed={installed} blocked={blocked} />
        {!blocked && <a className="btn quiet" href="https://github.com/U1-AU/U1-AI/releases/tag/latest" target="_blank" rel="noreferrer">Review Mac downloads</a>}
        {digest && <details><summary>Checksum for U1-Ai-macos-{arch}.zip</summary><code style={{ overflowWrap: 'anywhere' }}>{digest}</code></details>}
        <Switch label="Check GitHub when online" hint="Check for a published Mac build. You choose when to install it."
          checked={autoUpdateFromGithub} disabled={blocked && !autoUpdateFromGithub} onChange={(on) => onAutoUpdateFromGithub?.(on)} />
      </Card>
    );
  }
  if (!report.source)
    return (
      <Card title="Status" icon={RefreshCw}>
        <Note>{report.problem}</Note>
      </Card>
    );
  const { source, news, packages, missed, changes, checkedAt } = report;
  const has = (kind: UpkeepChange['kind']) => changes.some((change) => change.kind === kind && change.state !== 'installed');
  const fixable = packages.filter((item) => item.fixable).length;
  const fine = checkedAt && !news.length && !packages.length && !missed.length;
  const tone = fine ? 'aqua' : packages.length ? 'ember' : news.length ? 'iris' : 'neutral';

  return (
    <>
      <Card className="st-upkeep-card">
        <div className="st-upkeep-hero" data-tone={tone}>
          <span className="st-upkeep-orb" aria-hidden="true">
            {busy === 'look' ? <LoaderCircle className="animate-spin" /> : fine ? <CheckCircle2 /> : packages.length ? <PackageX /> : <RefreshCw />}
          </span>
          <span className="st-upkeep-words">
            <b className="display">
              {!checkedAt
                ? 'Not checked yet'
                : fine
                  ? 'U1 is up to date'
                  : [news.length && plural(news.length, 'new change', 'new changes'), packages.length && plural(packages.length, 'package problem')].filter(Boolean).join(' and ') || 'Part of the check could not be done'}
            </b>
            <small>
              Version {source.version}
              {source.from && ` from ${source.from}`}
              {checkedAt && `. Checked ${new Date(checkedAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`}
              {fine && '. No known package problems.'}
            </small>
          </span>
          <button type="button" className="btn" disabled={Boolean(busy) || blocked} onClick={() => void act({ action: 'look' })}>
            {busy === 'look' ? 'Checking…' : 'Check now'}
          </button>
        </div>
        {blocked && <Note tone="ember">Outside connections are blocked, so update checks are paused.</Note>}
        {!blocked &&
          missed.map((item) => (
            <Note key={item} tone="ember">
              {item}
            </Note>
          ))}
        {error && <Note tone="bad" role="alert">{error}</Note>}
      </Card>

      {news.length > 0 && (
        <Card
          title="What is new"
          icon={Sparkles}
          action={
            !has('update') && (
              <button type="button" className="btn primary" disabled={Boolean(busy) || working} onClick={() => void act({ action: 'prepare', kind: 'update' })}>
                Get and test it
              </button>
            )
          }
        >
          <ul className="st-bullets">
            {news.slice(0, all ? undefined : SHORT).map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
          {!all && news.length > SHORT && (
            <Actions>
              <button type="button" className="btn quiet" onClick={() => setAll(true)}>
                Show all {news.length}
              </button>
            </Actions>
          )}
        </Card>
      )}
      {packages.length > 0 && (
        <Card
          title="Packages with a known problem"
          icon={PackageX}
          action={
            fixable > 0 &&
            !has('patch') && (
              <button type="button" className="btn primary" disabled={Boolean(busy) || working} onClick={() => void act({ action: 'prepare', kind: 'patch' })}>
                Get safer versions
              </button>
            )
          }
        >
          <ul className="st-bullets">
            {packages.map((item) => (
              <li key={item.name}>
                <b>{item.name}</b> <Badge tone={item.severity === 'critical' || item.severity === 'high' ? 'bad' : 'ember'}>{item.severity}</Badge> {item.title}.{' '}
                {item.url?.startsWith('https://') && (
                  <a className="link" href={item.url} target="_blank" rel="noreferrer">
                    Details
                  </a>
                )}
                {!item.fixable && <small>No compatible patched version is available yet.</small>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {changes.length > 0 && (
        <Card title="Changes being prepared" icon={Workflow}>
          <ul className="st-changes">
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
        </Card>
      )}

      <Card title="Automatic updates" icon={GitBranch}>
        <Switch
          label="Daily update and security check"
          hint="Looks for updates and security problems. Downloaded candidate code is tested only after you choose to prepare it."
          checked={daily}
          onChange={onDaily}
        />
        <Switch
          label="Check GitHub when online"
          hint={`Looks for a newer U1 on GitHub whenever this computer connects, and shows what it finds here.${liveUpdate?.message ? ` Now: ${liveUpdate.message}` : ''}`}
          checked={autoUpdateFromGithub}
          disabled={blocked && !autoUpdateFromGithub}
          onChange={(on) => onAutoUpdateFromGithub?.(on)}
        />
        <Switch
          label="Install safe appearance updates by themselves"
          hint="Checks the official main branch every 15 minutes. Installs only tested documentation, styles and images, when you quit the desktop app. Code, permission and package changes still wait for you."
          checked={automatic}
          disabled={blocked && !automatic}
          onChange={onAutomatic}
        />
      </Card>

      <Card title="Improve U1 AI" icon={Wand2}>
        <form
          className="st-form"
          onSubmit={(event) => {
            event.preventDefault();
            void improve(goal.trim());
          }}
        >
          <Field label="What should change" hint="Changes are written in a separate copy, checked with every test, and wait for your yes before they are installed.">
            <textarea rows={2} value={goal} placeholder="Describe an improvement or a fix" onChange={(event) => setGoal(event.target.value)} />
          </Field>
          <div className="st-chips">
            {IDEAS.map((idea) => (
              <button key={idea} type="button" className="st-chip" onClick={() => setGoal(idea)}>
                {idea}
              </button>
            ))}
          </div>
          <Actions>
            <button className="btn primary" disabled={goal.trim().length < 4 || Boolean(busy)}>
              Start
            </button>
            <button type="button" className="btn" disabled={Boolean(busy) || working} onClick={() => void act({ action: 'prepare', kind: 'check' })}>
              Run every test
            </button>
          </Actions>
        </form>
      </Card>
    </>
  );
}
