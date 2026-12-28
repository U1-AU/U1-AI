import '../home-refresh.css';
import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Activity, CalendarClock, CodeXml, Cpu, Download, Gauge, History, MessageSquare, PanelLeft, Puzzle } from 'lucide-react';
import { supportsChat } from '../../shared/modelTags';
import { CLOUD, runsOnline } from '../../shared/models';
import { RECOMMENDED, suits } from '../../shared/recommended';
import { modelName, timeLeft, turnProgress } from '../../shared/progress';
import type { AnalyticsReport, Conversation, InstalledModel, LocalTask, Spending, SystemTelemetry, TurnInfo } from '../../shared/types';
import { api } from '../lib/api';
import { pullsApi } from '../lib/pulls';
import { taskStatus } from '../lib/taskStatus';
import type { Library } from '../lib/useLibrary';
import { formatBytes, formatRelativeTime } from '../lib/utils';
import { Halo } from './Halo';
import { Orbit, type Body } from './Orbit';
import { Elapsed, ProgressBar } from './ProgressBar';

const COMPANIES = { ...CLOUD, ollama: { name: 'Ollama online', color: '#78baff' } };
/** More would hide each other */
const MAX_LOCAL = window.innerWidth < 800 ? 5 : 9;

const companyOf = (model: InstalledModel): keyof typeof COMPANIES | undefined => model.cloud ?? (model.remote || runsOnline(model.name) ? 'ollama' : undefined);

function bodiesOf(library: Library, turns: TurnInfo[], telemetry: SystemTelemetry | null): Body[] {
  const working = new Set(turns.filter((turn) => turn.state === 'running').map((turn) => turn.model));
  const loaded = new Set(telemetry?.runningModels.map((model) => model.name));
  const size = (bytes: number) => Math.min(1, Math.sqrt(bytes / 30e9));
  const local = library.models
    .filter((model) => !companyOf(model) && supportsChat(model))
    .map((model): Body => {
      const near = loaded.has(model.name) || model.loaded || working.has(model.name);
      return {
        id: model.name,
        label: modelName(model.name),
        detail: working.has(model.name) ? 'Working' : near ? 'In memory' : model.sizeBytes ? formatBytes(model.sizeBytes) : 'On this computer',
        ring: near ? 0 : 1,
        size: size(model.sizeBytes),
        working: working.has(model.name),
      };
    })
    .sort((a, b) => a.ring - b.ring || b.size - a.size)
    .slice(0, MAX_LOCAL);
  const online = (Object.keys(COMPANIES) as Array<keyof typeof COMPANIES>).flatMap((id): Body[] => {
    const models = library.models.filter((model) => companyOf(model) === id);
    if (!models.length) return [];
    const { name: label, color } = COMPANIES[id];
    const busy = models.some((model) => working.has(model.name));
    return [{ id: `company:${id}`, label, detail: busy ? 'Working' : `${models.length} ${models.length === 1 ? 'model' : 'models'}`, ring: 2, size: 0.5, color, working: busy }];
  });
  const coming = library.downloads
    .filter((job) => job.state === 'downloading' && !local.some((body) => body.id === job.model))
    .map((job): Body => ({ id: job.model, label: modelName(job.model), detail: 'Downloading', ring: 2, size: size(job.total), percent: job.percent }));
  return [...local, ...online, ...coming];
}

/** One sentence that says how things are. */
export function headline(waiting: number, running: number, downloading: number): string {
  const parts = [
    waiting && `${waiting} ${waiting === 1 ? 'thing needs' : 'things need'} you`,
    running && `${running} ${running === 1 ? 'job is' : 'jobs are'} running`,
    downloading && `${downloading} ${downloading === 1 ? 'model is' : 'models are'} on the way`,
  ].filter(Boolean) as string[];
  if (!parts.length) return 'All quiet.';
  const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  return `${text}.`;
}

/** The last two or three minutes of one measurement. */
function Trace({ values, max, label, now }: { values: number[]; max: number; label: string; now: string }) {
  const points = values.map((value, index) => `${(index / Math.max(1, values.length - 1)) * 100},${30 - Math.min(1, value / max) * 28}`);
  return (
    <figure className="trace">
      <figcaption>
        {label} <b>{now}</b>
      </figcaption>
      {values.length > 1 && (
        <svg viewBox="0 0 100 31" preserveAspectRatio="none" role="img" aria-label={`${label}, now ${now}`}>
          <polygon points={`0,31 ${points.join(' ')} 100,31`} />
          <polyline points={points.join(' ')} />
        </svg>
      )}
    </figure>
  );
}

function Meter({ label, now, share }: { label: string; now: string; share: number }) {
  return (
    <div className="meter" data-tone={share > 0.93 ? 'bad' : share > 0.82 ? 'warn' : undefined}>
      <span>
        {label} <b>{now}</b>
      </span>
      <i role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
        <i style={{ transform: `scaleX(${Math.min(1, share)})` }} />
      </i>
    </div>
  );
}

const when = (time: number) => new Date(time).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });

export interface HomeProps {
  library: Library;
  conversations: Conversation[];
  turns: Record<string, TurnInfo>;
  tasks: LocalTask[];
  telemetry: SystemTelemetry | null;
  cpuHistory: number[];
  analytics: boolean;
  composer: ReactNode;
  onOpenSidebar?: () => void;
  onOpenChat: (id: string) => void;
  onOpenTask: (task: LocalTask) => void;
  onTasks: () => void;
  onUseModel: (name: string) => void;
  onModels: (tab?: 'suggested' | 'cloud') => void;
  onPlugins: () => void;
  onAnalytics: () => void;
  onCode: () => void;
  onPull: (model: string) => void;
}

/** The first screen: what runs, what waits, every model, and how this computer is doing. */
export function Home(p: HomeProps) {
  const { library, telemetry } = p;
  const reduceMotion = useReducedMotion();
  const [report, setReport] = useState<AnalyticsReport>();
  const [spent, setSpent] = useState<Spending>();
  const running = Object.values(p.turns);
  const busy = running.length;
  // Read again when an answer has ended, because the numbers have changed then.
  useEffect(() => {
    if (p.analytics) api.getAnalytics('7').then(setReport, () => {});
    pullsApi.spending().then(setSpent, () => {});
  }, [busy, p.analytics]);

  const bodies = useMemo(() => bodiesOf(library, Object.values(p.turns), telemetry), [library, p.turns, telemetry]);
  const chats = p.conversations.filter((chat) => chat.messages.length && !chat.archived).sort((a, b) => b.updatedAt - a.updatedAt);
  const waiting = chats.filter((chat) => taskStatus(chat, p.turns[chat.id]).group === 'needs');
  const working = running.flatMap((turn) => {
    const chat = p.conversations.find((item) => item.id === turn.conversationId);
    return chat ? [turnProgress(chat, turn)] : [];
  });
  const downloads = library.downloads.filter((job) => job.state === 'downloading');
  const activeTasks = p.tasks.filter((task) => task.running);
  const ready = p.tasks.filter((task) => !task.running && task.finishedAt && Date.now() - task.finishedAt < 24 * 3600_000 && (task.resultId || task.raceId) && !task.error).slice(0, 2);
  const next = p.tasks.filter((task) => task.enabled && !task.running && !task.trigger && !ready.includes(task)).sort((a, b) => a.nextRun - b.nextRun).slice(0, 2);
  const recent = chats.filter((chat) => !p.turns[chat.id] && !waiting.includes(chat)).slice(0, 4);
  const have = new Set(library.models.map((model) => model.name));
  const computer = library.hardware?.computer;
  const toPull = computer ? RECOMMENDED.filter((model) => model.use !== 'open' && suits(model, computer) && !have.has(model.id) && !downloads.some((job) => job.model === model.id)).slice(0, 3) : [];
  const thermal = telemetry?.thermal;
  const speed = report?.models.find((model) => !model.cloud && model.speed)?.speed;
  const written = (report?.total.read ?? 0) + (report?.total.written ?? 0);
  const quiet = !waiting.length && !working.length && !activeTasks.length && !downloads.length && !ready.length && !next.length;

  return (
    <div className="home u1-home custom-scroll">
      {p.onOpenSidebar && (
        <button type="button" className="btn quiet home-open" aria-label="Open sidebar" title="Open sidebar (⌘B)" onClick={p.onOpenSidebar}>
          <PanelLeft />
        </button>
      )}
      <div className="home-start">
        <div className="home-sky">
          <Halo mood={working.length || activeTasks.length ? 'thinking' : 'idle'} />
          <Orbit
            bodies={bodies}
            onPick={(body) => {
              if (body.percent !== undefined) p.onModels();
              else if (body.id.startsWith('company:')) p.onModels('cloud');
              else p.onUseModel(body.id);
            }}
          />
        </div>
        <motion.h1 initial={reduceMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion ? 0 : 0.35 }}>
          What should we work on?
        </motion.h1>
        {bodies.length ? p.composer : (
          <button type="button" className="btn primary home-first" onClick={() => p.onModels('suggested')}>
            <Download /> Pull your first model
          </button>
        )}
      </div>

      <div className="home-overview">
        <h2>Workspace</h2>
        <p className="home-summary"><Activity aria-hidden="true" /> {headline(waiting.length, working.length + activeTasks.length, downloads.length)}</p>
      </div>
      <div className="home-columns">
        <section aria-labelledby="home-now">
          <h2 id="home-now"><Activity aria-hidden="true" /> Activity</h2>
          <ul>
            {waiting.map((chat) => (
              <li key={chat.id} data-tone="wait">
                <button type="button" onClick={() => p.onOpenChat(chat.id)}>
                  <b>{chat.title}</b>
                  <small>{taskStatus(chat, undefined).detail}</small>
                </button>
              </li>
            ))}
            {working.map((job) => (
              <li key={job.id} data-tone="run">
                <button type="button" onClick={() => p.onOpenChat(job.id)}>
                  <b>{job.title}</b>
                  <small>
                    {job.now}, <Elapsed since={job.startedAt} />
                  </small>
                  <ProgressBar percent={job.percent} label={job.title} />
                </button>
              </li>
            ))}
            {activeTasks.map((task) => (
              <li key={task.id} data-tone="run">
                <button type="button" onClick={() => p.onOpenTask(task)}>
                  <b>{task.name}</b>
                  <small>
                    Scheduled task{task.lastRun && <>, <Elapsed since={task.lastRun} /></>}
                  </small>
                  <ProgressBar label={task.name} />
                </button>
              </li>
            ))}
            {downloads.map((job) => (
              <li key={job.id} data-tone="run">
                <button type="button" onClick={() => p.onModels()}>
                  <b>
                    {modelName(job.model)} {Math.round(job.percent)}%
                  </b>
                  <small>{timeLeft(job) || job.status}</small>
                  <ProgressBar percent={job.percent} label={`Downloading ${job.model}`} />
                </button>
              </li>
            ))}
            {ready.map((task) => (
              <li key={task.id} data-tone="done">
                <button type="button" onClick={() => p.onOpenTask(task)}>
                  <b>{task.name}</b>
                  <small>Finished {formatRelativeTime(task.finishedAt!)}. See the result</small>
                </button>
              </li>
            ))}
            {next.map((task) => (
              <li key={task.id}>
                <button type="button" onClick={p.onTasks}>
                  <b>{task.name}</b>
                  <small>Starts {when(task.nextRun)}</small>
                </button>
              </li>
            ))}
            {quiet && (
              <li>
                <button type="button" onClick={p.onTasks}>
                  <b>Plan something for tonight</b>
                  <small>U1 can work while you sleep, and show you the result in the morning.</small>
                </button>
              </li>
            )}
          </ul>
        </section>

        <section aria-labelledby="home-recent">
          <h2 id="home-recent"><History aria-hidden="true" /> Recent work</h2>
          <ul>
            {recent.map((chat) => (
              <li key={chat.id}>
                <button type="button" onClick={() => p.onOpenChat(chat.id)}>
                  <b>
                    {chat.mode === 'chat' ? <MessageSquare aria-label="Chat" /> : <CodeXml aria-label="Code" />}
                    {chat.title}
                  </b>
                  <small>{formatRelativeTime(chat.updatedAt)}</small>
                </button>
              </li>
            ))}
            {!recent.length && <li className="muted">Your chats and tasks appear here.</li>}
          </ul>
          <p className="home-links">
            <button type="button" className="link" onClick={p.onCode}>
              <CodeXml /> New coding task
            </button>
            <button type="button" className="link" onClick={p.onTasks}>
              <CalendarClock /> Schedule one
            </button>
          </p>
        </section>

        <section aria-labelledby="home-pull">
          <h2 id="home-pull"><Download aria-hidden="true" /> Suggested models</h2>
          <ul>
            {toPull.map((model) => (
              <li key={model.id} className="home-pull">
                <span>
                  <b>{model.title}</b>
                  <small>
                    {model.sizeGb} GB. {model.usedFor.slice(0, 2).join(', ')}.
                  </small>
                </span>
                <button type="button" className="btn" onClick={() => p.onPull(model.id)}>
                  Pull
                </button>
              </li>
            ))}
            {!toPull.length && <li className="muted">You have every suggested model that fits.</li>}
          </ul>
          <p className="home-links">
            <button type="button" className="link" onClick={() => p.onModels('suggested')}>
              <Download /> More models
            </button>
            <button type="button" className="link" onClick={p.onPlugins}>
              <Puzzle /> Plugins, skills and bots
            </button>
          </p>
        </section>

        <section aria-labelledby="home-computer" className="home-computer">
          <h2 id="home-computer"><Cpu aria-hidden="true" /> This computer</h2>
          {telemetry ? (
            <>
              <Trace label="Processor" values={p.cpuHistory} max={100} now={`${Math.round(telemetry.cpuPercent)}%`} />
              <Meter label="Memory" now={`${formatBytes(telemetry.ramUsedBytes)} of ${formatBytes(telemetry.ramTotalBytes, 0)}`} share={telemetry.ramUsedBytes / telemetry.ramTotalBytes} />
              <dl>
                {telemetry.diskTotalBytes > 0 && (
                  <div>
                    <dt>Free storage</dt>
                    <dd>{formatBytes(telemetry.diskFreeBytes, 0)}</dd>
                  </div>
                )}
                {thermal?.batteryPercent !== undefined && (
                  <div>
                    <dt>{thermal.powerSource === 'Battery' ? 'On battery' : 'Plugged in'}</dt>
                    <dd>{thermal.batteryPercent}%</dd>
                  </div>
                )}
                {p.analytics && report && (
                  <div>
                    <dt>Answers this week</dt>
                    <dd title={`${written.toLocaleString()} tokens read and written`}>{report.total.answers.toLocaleString()}</dd>
                  </div>
                )}
                {speed !== undefined && (
                  <div>
                    <dt>Local speed</dt>
                    <dd>{Math.round(speed)} tokens/s</dd>
                  </div>
                )}
                {spent && (spent.cost > 0 || spent.limit > 0) && (
                  <div>
                    <dt>Cloud this month</dt>
                    <dd>
                      ${spent.cost.toFixed(2)}
                      {spent.limit > 0 && ` of $${spent.limit.toFixed(2)}`} US
                    </dd>
                  </div>
                )}
              </dl>
            </>
          ) : (
            <p className="muted">Measuring…</p>
          )}
          <p className="home-links">
            <button type="button" className="link" onClick={p.onAnalytics}>
              <Gauge /> Analytics
            </button>
          </p>
        </section>
      </div>
    </div>
  );
}
