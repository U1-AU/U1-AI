import { motion } from 'framer-motion';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertCircle, ArrowRight, BookOpen, CalendarClock, CodeXml, Download, Gauge, GraduationCap, Image, Lightbulb, MessageSquare, PanelLeft, PenLine, Puzzle } from 'lucide-react';
import { U1Logo } from './U1Logo';
import { searchesOnly, tagsOfInstalled } from '../../shared/modelTags';
import { CLOUD, runsOnline } from '../../shared/models';
import { RECOMMENDED, suits } from '../../shared/recommended';
import { modelName, timeLeft, turnProgress } from '../../shared/progress';
import type { AnalyticsReport, Conversation, InstalledModel, LocalTask, Spending, SystemTelemetry, TurnInfo } from '../../shared/types';
import { api } from '../lib/api';
import { pullsApi } from '../lib/pulls';
import { taskStatus } from '../lib/taskStatus';
import { choosePriority, headline, homeChatActivity, isFailedTask, readPreference, writePreference } from '../lib/homePolicy';
import type { Library } from '../lib/useLibrary';
import { formatBytes, formatRelativeTime } from '../lib/utils';
import { useReducedMotionPreference } from '../lib/theme';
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
    .filter((model) => !companyOf(model) && !searchesOnly(tagsOfInstalled(model)))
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
  resumeProject?: Conversation;
  resumeOnLaunch: boolean;
  onResumeOnLaunchChange: (enabled: boolean) => void;
  onOpenSidebar?: () => void;
  onOpenChat: (id: string) => void;
  onOpenTask: (task: LocalTask) => void;
  onTasks: () => void;
  onReviewTask: (id: string) => void;
  onUseModel: (name: string) => void;
  onModels: (tab?: 'suggested' | 'cloud') => void;
  onPlugins: () => void;
  onAnalytics: () => void;
  onCode: () => void;
  onPull: (model: string) => void;
}

/** Ways to begin. Each puts a first line in the message box; Code opens the Code screen. */
const STARTS = [
  ['Write', PenLine, 'Help me write '],
  ['Learn', GraduationCap, 'Teach me about '],
  ['Code', CodeXml, ''],
  ['Picture', Image, 'Make a picture of '],
  ['Research', BookOpen, 'Research and compare '],
  ['Plan', Lightbulb, 'Help me plan '],
] as const;

/** A greeting for the time of day on this computer. */
function greeting(now = new Date()) {
  const hour = now.getHours();
  return hour < 5 ? 'Working late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** The first screen: what runs, what waits, every model, and how this computer is doing. */
export function Home(p: HomeProps) {
  const reduceMotion = useReducedMotionPreference();
  const { library, telemetry } = p;
  const [report, setReport] = useState<AnalyticsReport>();
  const [spent, setSpent] = useState<Spending>();
  const [orbit, setOrbit] = useState(() => readPreference('orbit') !== 'off');
  const [compact, setCompact] = useState(() => readPreference('density') === 'compact');
  const priority = choosePriority(p.conversations, p.turns, p.tasks);
  const running = Object.values(p.turns);
  const busy = running.length;
  // Read again when an answer has ended, because the numbers have changed then.
  useEffect(() => {
    if (p.analytics) api.getAnalytics('7').then(setReport, () => {});
    pullsApi.spending().then(setSpent, () => {});
  }, [busy, p.analytics]);

  const bodies = useMemo(() => bodiesOf(library, Object.values(p.turns), telemetry), [library, p.turns, telemetry]);
  const chats = p.conversations.filter((chat) => chat.messages.length && !chat.archived).sort((a, b) => b.updatedAt - a.updatedAt);
  const activity = homeChatActivity(p.conversations, p.turns);
  const waiting = activity.waiting;
  const working = activity.running.map((chat) => turnProgress(chat, p.turns[chat.id]));
  const downloads = library.downloads.filter((job) => job.state === 'downloading');
  const activeTasks = p.tasks.filter((task) => task.running);
  const failedTasks = p.tasks.filter(isFailedTask);
  const failed = activity.failed.length + failedTasks.length;
  const ready = p.tasks.filter((task) => !task.running && task.finishedAt && Date.now() - task.finishedAt < 24 * 3600_000 && (task.resultId || task.raceId) && !task.error).slice(0, 2);
  const next = p.tasks.filter((task) => task.enabled && !task.running && !task.trigger && !ready.includes(task) && !failedTasks.includes(task)).sort((a, b) => a.nextRun - b.nextRun).slice(0, 2);
  const recent = chats.filter((chat) => !p.turns[chat.id] && !waiting.includes(chat) && !activity.failed.includes(chat)).slice(0, 4);
  const have = new Set(library.models.map((model) => model.name));
  const computer = library.hardware?.computer;
  const toPull = computer ? RECOMMENDED.filter((model) => model.use !== 'open' && suits(model, computer) && !have.has(model.id) && !downloads.some((job) => job.model === model.id)).slice(0, 3) : [];
  const thermal = telemetry?.thermal;
  const speed = report?.models.find((model) => !model.cloud && model.speed)?.speed;
  const written = (report?.total.read ?? 0) + (report?.total.written ?? 0);
  const quiet = !waiting.length && !working.length && !activeTasks.length && !downloads.length && !ready.length && !next.length && !failed;

  return (
    <div className="home custom-scroll" data-density={compact ? "compact" : "spacious"} data-orbit={orbit ? "on" : "off"}>
      {p.onOpenSidebar && (
        <button type="button" className="btn quiet home-open" aria-label="Open sidebar" title="Open sidebar (⌘B)" onClick={p.onOpenSidebar}>
          <PanelLeft />
        </button>
      )}
      <div className="home-tools" aria-label="Home preferences">
        <button type="button" aria-pressed={orbit} onClick={() => { setOrbit(!orbit); writePreference('orbit', orbit ? 'off' : 'on'); }}>Model orbit</button>
        <button type="button" aria-pressed={compact} onClick={() => { setCompact(!compact); writePreference('density', compact ? 'spacious' : 'compact'); }}>Compact layout</button>
        <label><input type="checkbox" checked={p.resumeOnLaunch} onChange={(event) => p.onResumeOnLaunchChange(event.target.checked)} /> Resume project on launch</label>
      </div>
      {priority && (
        <section className="home-priority" aria-label="Needs attention" data-kind={priority.kind}>
          <AlertCircle aria-hidden="true" />
          <div>
            <strong>{priority.kind === 'approval' ? 'Approval needed' : 'Needs attention'}</strong>
            <p>{priority.kind === 'task-error' ? priority.task.name : priority.chat.title}</p>
            <small>{priority.kind === 'approval' ? `${priority.count} pending action${priority.count === 1 ? '' : 's'}` : 'The last run failed. Review the result before retrying.'}</small>
          </div>
          <button type="button" className="btn" onClick={() => priority.kind === 'task-error' ? p.onReviewTask(priority.task.id) : p.onOpenChat(priority.chat.id)}>
            {priority.kind === 'approval' ? 'Review approval' : 'Review failure'} <ArrowRight aria-hidden="true" />
          </button>
        </section>
      )}
      {p.resumeProject && (
        <button type="button" className="home-resume" onClick={() => p.onOpenChat(p.resumeProject!.id)}>
          <CodeXml aria-hidden="true" /><span>Continue project <strong>{p.resumeProject.title}</strong></span><ArrowRight aria-hidden="true" />
        </button>
      )}
      <div className="home-start">
        {orbit && <div className="home-sky">
          <Halo mood={working.length || activeTasks.length ? 'thinking' : 'idle'} />
          <Orbit
            bodies={bodies}
            onPick={(body) => {
              if (body.percent !== undefined) p.onModels();
              else if (body.id.startsWith('company:')) p.onModels('cloud');
              else p.onUseModel(body.id);
            }}
          />
        </div>}
        <motion.h1 className="greet" initial={reduceMotion ? false : 'hidden'} animate="shown" variants={{ shown: { transition: { staggerChildren: 0.045 } } }}>
          <span className="greet-mark" aria-hidden="true"><U1Logo size={40} /></span>
          {greeting().split(' ').map((word, index) => (
            <motion.span key={index} className="greet-word" variants={{ hidden: { opacity: 0, y: 14, filter: 'blur(10px)' }, shown: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.55, ease: [0.2, 0.8, 0.2, 1] } } }}>
              {word}{' '}
            </motion.span>
          ))}
        </motion.h1>
        {bodies.length ? p.composer : (
          <button type="button" className="btn primary home-first" onClick={() => p.onModels('suggested')}>
            <Download /> Pull your first model
          </button>
        )}
        <motion.div className="starts" role="group" aria-label="Start with" initial={reduceMotion ? false : 'hidden'} animate="shown" variants={{ shown: { transition: { staggerChildren: 0.05, delayChildren: 0.35 } } }}>
          {STARTS.map(([label, Icon, text]) => (
            <motion.button
              key={label}
              type="button"
              className="start-chip"
              variants={{ hidden: { opacity: 0, y: 8 }, shown: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 420, damping: 30 } } }}
              whileHover={reduceMotion ? undefined : { y: -2 }}
              whileTap={reduceMotion ? undefined : { scale: 0.97 }}
              onClick={() => (label === 'Code' ? p.onCode() : window.dispatchEvent(new CustomEvent('u1:focus-composer', { detail: text })))}
            >
              <Icon aria-hidden="true" /> {label}
            </motion.button>
          ))}
        </motion.div>
      </div>

      <h2 className="home-state">{headline(waiting.length, working.length + activeTasks.length, downloads.length, failed)}</h2>
      <div className="home-columns">
        <section aria-labelledby="home-now">
          <h2 id="home-now">Now</h2>
          <ul>
            {waiting.map((chat) => (
              <li key={`chat:${chat.id}`} data-tone="wait">
                <button type="button" onClick={() => p.onOpenChat(chat.id)}>
                  <b>{chat.title}</b>
                  <small>{taskStatus(chat, undefined).detail}</small>
                </button>
              </li>
            ))}
            {activity.failed.map((chat) => (
              <li key={`chat:${chat.id}`} data-tone="wait">
                <button type="button" onClick={() => p.onOpenChat(chat.id)}>
                  <b>{chat.title}</b>
                  <small>{taskStatus(chat, undefined).detail} — review</small>
                </button>
              </li>
            ))}
            {failedTasks.map((task) => (
              <li key={`task:${task.id}`} data-tone="wait">
                <button type="button" onClick={() => p.onReviewTask(task.id)}>
                  <b>{task.name}</b>
                  <small>Scheduled task failed — review</small>
                </button>
              </li>
            ))}
            {working.map((job) => (
              <li key={`chat:${job.id}`} data-tone="run">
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
              <li key={`task:${task.id}`} data-tone="run">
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
              <li key={`download:${job.id}`} data-tone="run">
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
              <li key={`task:${task.id}`} data-tone="done">
                <button type="button" onClick={() => p.onOpenTask(task)}>
                  <b>{task.name}</b>
                  <small>Finished {formatRelativeTime(task.finishedAt!)}. See the result</small>
                </button>
              </li>
            ))}
            {next.map((task) => (
              <li key={`task:${task.id}`}>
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
          <h2 id="home-recent">Pick up where you left off</h2>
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
          <h2 id="home-pull">Pull something new</h2>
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
          <h2 id="home-computer">This computer</h2>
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
