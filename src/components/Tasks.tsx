import { useEffect, useState } from 'react';
import {
  CalendarClock,
  Clock3,
  Pause,
  Pencil,
  Play,
  Plus,
  Square,
  Trash2,
  X,
  ArrowUpRight,
} from 'lucide-react';
import type { LocalTask, InstalledModel, TaskRunReceipt, TaskTrigger, Bot } from '../../shared/types';
import { ModelSelect } from './ModelSelect';
import { studio } from '../lib/studio';
import { sure } from './Sure';

function localTime(time: number) {
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const REPEATS: Record<LocalTask['repeat'], string> = { once: 'Once', hourly: 'Every hour', daily: 'Every day', weekdays: 'Monday to Friday', weekly: 'Every week' };
const TRIGGERS: Record<TaskTrigger['kind'], [string, TaskTrigger]> = {
  file: ['When a file or folder changes', { kind: 'file', path: '' }],
  page: ['When a web page changes', { kind: 'page', url: '' }],
  price: ['When a price crosses a line', { kind: 'price', symbol: '', when: 'above', price: 0 }],
};

/** What starts a task, in a few words */
function startsWhen(task: LocalTask): string {
  const { trigger } = task;
  if (!trigger) return REPEATS[task.repeat];
  if (trigger.kind === 'file') return `When ${trigger.path} changes`;
  if (trigger.kind === 'page') return `When ${trigger.url.replace(/^https?:\/\//, '')} changes`;
  return `When ${trigger.symbol} goes ${trigger.when} ${trigger.price}`;
}

function TriggerFields({ trigger, onChange }: { trigger: TaskTrigger; onChange: (trigger: TaskTrigger) => void }) {
  if (trigger.kind === 'file')
    return (
      <label>
        File or folder
        <input required spellCheck={false} maxLength={1000} value={trigger.path} placeholder="~/Downloads" onChange={(event) => onChange({ ...trigger, path: event.target.value })} />
        <small>Polls every few seconds and passes new file contents (up to five files) to the model.</small>
      </label>
    );
  if (trigger.kind === 'page')
    return (
      <label>
        Address of the page
        <input required type="url" spellCheck={false} maxLength={1000} value={trigger.url} placeholder="https://…" onChange={(event) => onChange({ ...trigger, url: event.target.value })} />
        <small>Checks every 15 minutes and sends only detected page changes to the model.</small>
      </label>
    );
  return (
    <>
      <div className="schedule">
        <label>
          Symbol
          <input required spellCheck={false} maxLength={20} value={trigger.symbol} placeholder="BTC-USD" onChange={(event) => onChange({ ...trigger, symbol: event.target.value })} />
        </label>
        <label>
          Goes
          <select value={trigger.when} onChange={(event) => onChange({ ...trigger, when: event.target.value as 'above' | 'below' })}>
            <option value="above">Above</option>
            <option value="below">Below</option>
          </select>
        </label>
        <label>
          Price
          <input required type="number" min="0" step="any" value={trigger.price || ''} onChange={(event) => onChange({ ...trigger, price: Number(event.target.value) })} />
        </label>
      </div>
      <p>Checks every 15 minutes (prices may be delayed up to a day). Sends alerts only — never places trades.</p>
    </>
  );
}

const runLabels: Record<TaskRunReceipt['status'], string> = {
  running: 'Running', succeeded: 'Completed', failed: 'Failed', stopped: 'Stopped', interrupted: 'Interrupted',
};

function RunHistory({ task, onResult }: { task: LocalTask; onResult: (task: LocalTask) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<TaskRunReceipt[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let live = true;
    void studio<TaskRunReceipt[]>(`tasks/${encodeURIComponent(task.id)}/history`).then(
      (history) => { if (live) { setRows(history); setError(''); } },
      () => { if (live) setError('Run history could not be loaded. Reopen it to try again.'); },
    );
    return () => { live = false; };
  }, [open, task.id, task.lastRun, task.finishedAt]);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)} className="task-history">
      <summary>Run history</summary>
      {error && <p role="alert">{error}</p>}
      {!rows && !error && <p role="status">Loading history…</p>}
      {rows?.length === 0 && <p>No runs have been recorded yet.</p>}
      <ul>
        {rows?.map((run) => (
          <li key={run.id}>
            <time dateTime={new Date(run.startedAt).toISOString()}>{new Date(run.startedAt).toLocaleString()}</time>
            {' · '}{runLabels[run.status]}{' · '}{run.model}
            {run.status === 'succeeded' && run.resultId && (
              <button type="button" className="link" onClick={() => {
                void onResult({ ...task, raceId: undefined, resultId: run.resultId }).catch(() => setError('This result could not be opened.'));
              }}>Open chat</button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function Tasks({
  models,
  model,
  folders,
  onClose,
  onResult,
  reviewId,
  initialBot,
}: {
  models: InstalledModel[];
  model: string;
  onClose: () => void;
  /** Folders that were used before */
  folders: string[];
  onResult: (task: LocalTask) => Promise<void>;
  reviewId?: string;
  initialBot?: Bot;
}) {
  const [tasks, setTasks] = useState<LocalTask[]>([]);
  const [draft, edit] = useState<LocalTask | undefined>(()=> initialBot ? {id:'',botId:initialBot.id,name:initialBot.name.slice(0,90),prompt:initialBot.description || 'Provide a useful update based on your specialty.',model:initialBot.model || model,repeat:'once',nextRun:Date.now()+3600_000,enabled:true} : undefined);
  const [error, fail] = useState('');
  const [busy, working] = useState(false);
  const load = async () => setTasks(await studio<LocalTask[]>('tasks'));
  useEffect(() => {
    const refresh = () => void load().catch((e) => fail(e.message));
    refresh();
    const timer = setInterval(refresh, 3500);
    return () => clearInterval(timer);
  }, []);
  async function action(fn: () => Promise<unknown>) {
    working(true);
    fail('');
    try {
      await fn();
      await load();
      edit(undefined);
    } catch (e) {
      fail(e instanceof Error ? e.message : 'This did not work');
    } finally {
      working(false);
    }
  }
  return (
    <dialog
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      className="editor tasks"
      onCancel={onClose}
    >
      <h2>
        <span>
          <CalendarClock /> {draft ? (draft.id ? 'Edit this task' : 'Schedule a task') : 'Scheduled tasks'}
        </span>
        <button title="Close tasks" onClick={onClose}>
          <X />
        </button>
      </h2>
      {draft ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void action(() => studio(draft.id ? 'tasks/' + draft.id + '/edit' : 'tasks', draft));
          }}
        >
          <label>
            Name
            <input
              required
              autoFocus
              maxLength={90}
              value={draft.name}
              placeholder="Daily language practice"
              onChange={(e) => edit({ ...draft, name: e.target.value })}
            />
          </label>
          {draft.kind !== 'reminder' && !draft.botId && <label>
            Work on
            <select value={draft.folder ?? ''} onChange={(e) => edit({ ...draft, folder: e.target.value || undefined })}>
              <option value="">Nothing, only answer the prompt</option>
              {[...new Set([...folders, ...(draft.folder ? [draft.folder] : [])])].map((folder) => (
                <option key={folder} value={folder}>
                  {folder}
                </option>
              ))}
            </select>
          </label>}
          <label>
            {draft.kind === 'reminder' ? 'Reminder text' : draft.folder ? 'What should it do?' : 'Prompt'}
            <textarea
              rows={5}
              maxLength={16000}
              required
              value={draft.prompt}
              placeholder={draft.folder ? 'Find functions without tests and write tests for them.' : 'Give me five Italian phrases, then quiz me on them.'}
              onChange={(e) => edit({ ...draft, prompt: e.target.value })}
            />
          </label>
          {draft.kind !== 'reminder' && !draft.botId && <label>
            Start
            <select
              value={draft.trigger?.kind ?? ''}
              onChange={(event) => edit({ ...draft, trigger: event.target.value ? TRIGGERS[event.target.value as TaskTrigger['kind']][1] : undefined })}
            >
              <option value="">At a time</option>
              {Object.entries(TRIGGERS).map(([kind, [label]]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
            </select>
          </label>}
          {draft.trigger && <TriggerFields trigger={draft.trigger} onChange={(trigger) => edit({ ...draft, trigger })} />}
          {!draft.trigger && <div className="schedule">
            <label>
              Next run
              <input
                required
                type="datetime-local"
                value={draft.nextRun ? localTime(draft.nextRun) : ''}
                onChange={(e) => edit({ ...draft, nextRun: new Date(e.target.value).getTime() })}
              />
            </label>
            <label>
              Repeat
              <select
                value={draft.repeat}
                onChange={(e) => edit({ ...draft, repeat: e.target.value as LocalTask['repeat'] })}
              >
                {Object.entries(REPEATS).map(([repeat, label]) => (
                  <option key={repeat} value={repeat}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>}
          {!draft.folder && draft.kind !== 'reminder' && (
            <label className="setting">
              <span>
                Search the web first
                <small>Searches the web before answering and includes source links.</small>
              </span>
              <input type="checkbox" role="switch" checked={Boolean(draft.web)} onChange={(event) => edit({ ...draft, web: event.target.checked || undefined })} />
            </label>
          )}
          {draft.kind !== 'reminder' && <label>
            Model
            <ModelSelect label="Model" models={models} value={draft.model} onChange={(name) => edit({ ...draft, model: name })} />
          </label>}
          {draft.folder && (
            <label>
              Test command
              <input spellCheck={false} maxLength={2000} value={draft.testCommand ?? ''} placeholder="npm test" onChange={(e) => edit({ ...draft, testCommand: e.target.value })} />
            </label>
          )}
          <p>
            {draft.kind === 'reminder' ? 'Delivers the reminder locally without a model. ' : draft.botId ? 'Runs this bot in read-only mode with its reviewed instructions; changing the bot requires reviewing the schedule again. ' : draft.folder
              ? 'Runs in an isolated copy of your latest commit for up to three hours, retrying failed tests up to twice. Your project only updates when you accept the result. '
              : 'Runs without modifying files or invoking local tools. '}
            {draft.trigger ? 'The app must stay open to monitor triggers.' : 'The app must be open and the device awake at start time; missed runs start on next launch.'}
          </p>
          <footer>
            <button
              type="button"
              onClick={() => {
                edit(undefined);
                fail('');
              }}
            >
              Cancel
            </button>
            <button className="save" disabled={busy}>
              Save
            </button>
          </footer>
        </form>
      ) : (
        <>
          <p>Run scheduled prompts or background project tasks automatically on a schedule or when files, pages, or prices change.</p>
          {[...tasks].sort((a, b) => Number(b.id === reviewId) - Number(a.id === reviewId)).map((t) => {
            const command = (name: string) => () =>
              void action(() => studio('tasks/' + t.id + '/' + name, {}));
            return (
              <article key={t.id} data-review={t.id === reviewId ? true : undefined}>
                <h3>{t.name}</h3>
                <p>{t.prompt}</p>
                <small>
                  <Clock3 size={14} />
                  {t.running
                    ? 'Running…'
                    : t.enabled
                      ? t.trigger
                        ? 'Watching'
                        : new Date(t.nextRun).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
                      : t.lastRun && t.repeat === 'once'
                        ? 'Finished'
                        : 'Paused'}{' '}
                  · {startsWhen(t)} · {models.find((m) => m.name === t.model)?.label ?? t.model}
                </small>
                {t.folder && <small>In a copy of {t.folder}{t.testCommand && `, checked with ${t.testCommand}`}</small>}
                {t.error && <p role="alert">{t.error}</p>}
                <footer>
                  {t.running ? (
                    <button onClick={command('stop')}>
                      <Square />
                      Stop
                    </button>
                  ) : (
                    <>
                      <button disabled={busy} onClick={command('run')} title="Run now">
                        <Play />
                        Run now
                      </button>
                      <button
                        disabled={busy}
                        title={t.enabled ? 'Pause task' : 'Resume task'}
                        onClick={command(t.enabled ? 'pause' : 'resume')}
                      >
                        {t.enabled ? <Pause /> : <><CalendarClock /> Resume</>}
                      </button>
                      <button
                        title="Edit task"
                        onClick={() =>
                          edit({ ...t, nextRun: Math.max(t.nextRun, Date.now() + 3600000), enabled: true })
                        }
                      >
                        <Pencil />
                      </button>
                      <button
                        title="Delete task"
                        onClick={() => {
                          void sure('Delete this schedule?', 'Delete', 'The chats that it made stay.').then((yes) => yes && command('delete')());
                        }}
                      >
                        <Trash2 />
                      </button>
                    </>
                  )}
                  {!t.running && (t.raceId || t.resultId) && (
                    <button className="open-result" onClick={() => void action(() => onResult(t))}>
                      Last result
                      <ArrowUpRight />
                    </button>
                  )}
                </footer>
                <RunHistory task={t} onResult={onResult} />
              </article>
            );
          })}
          {!tasks.length && (
            <div className="empty-tasks">
              <Clock3 />
              Nothing scheduled yet. Try missing tests for a project tonight, or daily language practice.
            </div>
          )}
          <footer>
            <button
              disabled={!models.length}
              className="save"
              onClick={() =>
                edit({
                  id: '',
                  name: '',
                  prompt: '',
                  repeat: 'once',
                  nextRun: Date.now() + 3600000,
                  enabled: true,
                  model: models.find((m) => m.name === model)?.name ?? models[0]?.name,
                })
              }
            >
              <Plus />
              Schedule a task
            </button>
          </footer>
          {!models.length && <p>Get a model first, then schedule a task.</p>}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}
