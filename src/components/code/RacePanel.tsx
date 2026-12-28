import { supportsChat } from '../../../shared/modelTags';
import { runsOnline } from '../../../shared/models';
import { FileCheck2, Download } from 'lucide-react';
import { request } from '../../lib/local';
import { useCallback, useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { InstalledModel, Race, RaceEntry } from '../../../shared/types';
import { evidenceLabels, raceEvidence } from '../../../shared/raceEvidence';
import { racesApi } from '../../lib/local';
import { formatDuration, formatRelativeTime } from '../../lib/utils';
import { MarkdownImage } from '../MarkdownImage';
import { DiffView } from './DiffView';

const STATE: Record<RaceEntry['state'], string> = {
  waiting: 'Waiting',
  answering: 'Working',
  testing: 'Running tests',
  done: 'Finished',
  failed: 'Failed',
  stopped: 'Stopped',
};
const isActive = (race: Race) => race.entries.some((entry) => ['waiting', 'answering', 'testing'].includes(entry.state));

function result(entry: RaceEntry, testCommand: string): string {
  if (!testCommand) return 'Not run';
  if (entry.test) {
    const fixes = entry.corrections ? `, after ${entry.corrections} ${entry.corrections === 1 ? 'correction' : 'corrections'}` : '';
    return (entry.test.timedOut ? 'Timed out' : entry.test.exitCode === 0 ? 'Passed' : 'Failed') + fixes;
  }
  return entry.state === 'done' ? 'Not run, no changes' : '';
}

function RaceResult({ race, busy, onKeep }: { race: Race; busy: boolean; onKeep: (index: number) => void }) {
  const [open, setOpen] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function download() {
    setError('');
    setSaving(true);
    try {
      const data = await request('/api/races/' + encodeURIComponent(race.id) + '/passport');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      link.download = 'u1-evidence-' + race.id + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  }
  const total = (entry: RaceEntry, key: 'added' | 'removed') => entry.files.reduce((sum, file) => sum + file[key], 0);
  const shown = race.entries[open];
  const rows: Array<[string, (entry: RaceEntry) => React.ReactNode]> = [
    ['State', (entry) => STATE[entry.state]],
    ['Original check', (entry) => entry.baselineTest ? (entry.baselineTest.timedOut ? 'Timed out' : entry.baselineTest.exitCode === 0 ? 'Passed' : 'Failed') : 'Not recorded'],
    ['Evidence', (entry) => evidenceLabels[raceEvidence(entry, race.testCommand).verdict]],
    ['Tests', (entry) => <span data-result={entry.test && (entry.test.exitCode === 0 && !entry.test.timedOut ? 'good' : 'bad')}>{result(entry, race.testCommand)}</span>],
    ['Time', (entry) => (entry.durationMs ? formatDuration(entry.durationMs) : '')],
    ['Speed', (entry) => (entry.tokensPerSecond ? `${entry.tokensPerSecond} tokens/s` : '')],
    [
      'Changes',
      (entry) =>
        entry.files.length > 0 ? (
          <>
            {entry.files.length} {entry.files.length === 1 ? 'file' : 'files'} <b data-kind="add">+{total(entry, 'added')}</b>{' '}
            <b data-kind="remove">−{total(entry, 'removed')}</b>
          </>
        ) : entry.state === 'done' ? (
          'None'
        ) : (
          ''
        ),
    ],
  ];
  return (
    <>
      <table className="race-table">
        <thead>
          <tr>
            <th />
            {race.entries.map((entry, index) => (
              <th key={entry.model}>
                <button type="button" aria-pressed={open === index} title={entry.model} onClick={() => setOpen(index)}>
                  {entry.model}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, render]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {race.entries.map((entry) => (
                <td key={entry.model}>{render(entry)}</td>
              ))}
            </tr>
          ))}
          {!isActive(race) && (
            <tr>
              <th />
              {race.entries.map((entry, index) => (
                <td key={entry.model}>
                  {race.kept === index ? (
                    'Kept'
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy || race.kept !== undefined || entry.state !== 'done' || !entry.files.length}
                      onClick={() => onKeep(index)}
                    >
                      {race.entries.length === 1 ? 'Copy into the project' : 'Keep this one'}
                    </button>
                  )}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
      <section className="passport" aria-label="Evidence Passport">
        <header><FileCheck2 size={17} /> Evidence Passport</header>
        <code title={race.base}>{race.base.slice(0, 12)} · {race.environment?.platform ?? 'Unknown platform'}</code>
        <p>Checks run inside the project copy. Review the diff before accepting changes.</p>
        <p>JSON includes file paths and model names. Source text, prompts and logs are omitted.</p>
        <button type="button" className="btn" disabled={saving || isActive(race)} onClick={download}>
          <Download size={14} /> {isActive(race) ? 'Export after completion' : saving ? 'Preparing…' : 'Export JSON'}
        </button>
        {error && <p role="alert">{error}</p>}
      </section>
      {raceEvidence(shown, race.testCommand).verificationFiles.length > 0 && (
        <p role="status">Review changes to verification files before keeping this result: {raceEvidence(shown, race.testCommand).verificationFiles.join(', ')}.</p>
      )}
      {shown.baselineTest && (
        <details className="race-output">
          <summary>Original commit test output</summary>
          <pre tabIndex={0}>{shown.baselineTest.output}</pre>
        </details>
      )}
      {shown.error && <p role="alert">{shown.error}</p>}
      {shown.files.map((file) => (
        <article key={file.path} className="change">
          <header>
            <span className="change-name" title={file.path}>
              {file.path}
            </span>
          </header>
          {file.note && <p className="muted">{file.note}</p>}
          {file.patch && <DiffView path={file.path} patch={file.patch} />}
        </article>
      ))}
      {shown.answer && (
        <details className="race-output">
          <summary>What it said</summary>
          <div className="aether-prose">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ img: MarkdownImage }}>
              {shown.answer}
            </ReactMarkdown>
          </div>
        </details>
      )}
      {shown.test && (
        <details className="race-output">
          <summary>Test output</summary>
          <pre tabIndex={0}>{shown.test.output}</pre>
        </details>
      )}
    </>
  );
}

/** Gives the same task to two models, each in its own copy of the project. It also shows what scheduled tasks made. */
export function RacePanel({
  root,
  models,
  busy,
  dirty,
  onKept,
  onToast,
  openId,
}: {
  root: string;
  models: InstalledModel[];
  busy: boolean;
  /** The folder has changes that the copies will not contain */
  dirty: boolean;
  onKept: () => void;
  openId?: string;
  onToast: (message: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const names = models.filter((model) => supportsChat(model) && !model.remote && !runsOnline(model.name)).map((model) => model.name);
  const [races, setRaces] = useState<Race[] | null>(null);
  const [selected, setSelected] = useState<string>();
  const [task, setTask] = useState('');
  const [first, setFirst] = useState(names[0] ?? '');
  const [second, setSecond] = useState(names[1] ?? '');
  const [testCommand, setTestCommand] = useState('');
  const [working, setWorking] = useState(false);

  const load = useCallback(async () => {
    const data = await racesApi.list(root);
    setRaces(data.races);
    return data;
  }, [root]);
  useEffect(() => {
    load().then(
      (data) => {
        setTestCommand(data.testCommand);
        setSelected(openId ?? data.races.find(isActive)?.id);
      },
      (error) => onToast(String(error), 'error'),
    );
  }, [load, onToast, openId]);
  const active = races?.some(isActive);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => void load().catch(() => {}), 1000);
    return () => window.clearInterval(timer);
  }, [active, load]);

  const act = async (work: () => Promise<unknown>) => {
    setWorking(true);
    try {
      await work();
      await load();
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setWorking(false);
    }
  };
  const race = races?.find((item) => item.id === selected);

  if (race) {
    return (
      <div className="panel-body">
        <div className="panel-scroll custom-scroll race">
          <h3>{race.task}</h3>
          <RaceResult
            key={race.id}
            race={race}
            busy={busy || working}
            onKeep={(index) =>
              void act(async () => {
                await racesApi.keep(race.id, index);
                onKept();
                onToast(`Copied the result of ${race.entries[index].model} into your project`, 'success');
              })
            }
          />
        </div>
        <footer className="panel-footer">
          <span>{race.testCommand && <code>{race.testCommand}</code>}</span>
          {isActive(race) && (
            <button type="button" className="btn" onClick={() => void act(() => racesApi.stop(race.id))}>
              Stop
            </button>
          )}
          <button type="button" className="btn quiet" onClick={() => setSelected(undefined)}>
            All results
          </button>
        </footer>
      </div>
    );
  }

  const choose = (label: string, value: string, set: (name: string) => void) => (
    <label>
      {label}
      <select value={value} onChange={(event) => set(event.target.value)}>
        {names.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="panel-body">
      <div className="panel-scroll custom-scroll">
        {names.length < 2 ? (
          <div className="panel-empty">
            <strong>Install a second model to race</strong>
            <p>Two models get the same task, and you keep the better result.</p>
          </div>
        ) : (
          <form
            className="stack-form"
            onSubmit={(event) => {
              event.preventDefault();
              void act(async () => {
                const started = await racesApi.start({ root, task, models: [first, second], testCommand });
                setTask('');
                setSelected(started.id);
              });
            }}
          >
            <p>Two models do the same task, one after the other, each in its own copy of the project. You keep the better result.</p>
            <label>
              Task
              <textarea rows={4} required minLength={4} value={task} onChange={(event) => setTask(event.target.value)} />
            </label>
            <div>
              {choose('First model', first, setFirst)}
              {choose('Second model', second, setSecond)}
            </div>
            <label>
              Test command
              <input spellCheck={false} value={testCommand} placeholder="Leave empty to skip tests" onChange={(event) => setTestCommand(event.target.value)} />
              <small>Runs on the original commit and each candidate. Requires the macOS sandbox. Review the command first.</small>
            </label>
            {dirty && <small>The copies start from your last commit, so your uncommitted changes are not in them.</small>}
            <button className="btn primary" disabled={working || active || first === second || !task.trim()}>
              Start race
            </button>
          </form>
        )}
        {Boolean(races?.length) && (
          <div className="history-list">
            <h3 className="panel-label">Earlier results</h3>
            {races!.map((item) => (
              <div key={item.id}>
                <button type="button" className="link" onClick={() => setSelected(item.id)}>
                  {item.task}
                </button>
                <small>
                  {item.scheduled && 'Scheduled, '}
                  {isActive(item) ? 'Running' : item.kept !== undefined ? item.entries[item.kept].model : formatRelativeTime(item.createdAt)}
                </small>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
