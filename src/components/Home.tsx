import { motion } from 'framer-motion';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Activity, AlertCircle, ArrowRight, Boxes, CalendarClock, Check, Clover, CodeXml, Cpu, Download, Flower2, Gauge, LayoutGrid, MessageSquare, PanelLeft, PartyPopper, Snowflake, Sparkles } from 'lucide-react';
import { Badge, Empty, Panel, Ring, Sparkline, Stat } from '../ui';
import { BrandIcon } from './BrandIcon';
import { U1Logo } from './U1Logo';
import { ComputerCheck } from './ComputerCheck';
import { searchesOnly, tagsOfInstalled } from '../../shared/modelTags';
import { CLOUD, runsOnline, displayModelName } from '../../shared/models';
import { modelName, timeLeft, turnProgress } from '../../shared/progress';
import type { AnalyticsReport, Conversation, InstalledModel, LocalTask, Spending, SystemTelemetry, TurnInfo } from '../../shared/types';
import { api } from '../lib/api';
import { pullsApi } from '../lib/pulls';
import { taskStatus } from '../lib/taskStatus';
import { choosePriority, headline, homeChatActivity, isFailedTask, readPreference, writePreference } from '../lib/homePolicy';
import type { Library } from '../lib/useLibrary';
import { formatBytes, formatRelativeTime } from '../lib/utils';
import { useReducedMotionPreference } from '../lib/theme';
import { homeGreeting } from '../lib/seasonalGreeting';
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
        label: displayModelName(model),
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

type WidgetId = 'now' | 'recent' | 'computer' | 'week' | 'next' | 'models' | 'best';

function readHidden(): Set<WidgetId> {
  try {
    return new Set(JSON.parse(readPreference('hidden-widgets') ?? '[]') as WidgetId[]);
  } catch {
    return new Set();
  }
}

const SEASON_ICONS = {christmas:Snowflake,'new-year':PartyPopper,easter:Flower2,'st-patrick':Clover} as const;

/** The first screen: a message box first, then live widgets for what runs, what waits and how this computer is doing. */
export function Home(p: HomeProps) {
  const reduceMotion = useReducedMotionPreference();
  const { library, telemetry } = p;
  const [report, setReport] = useState<AnalyticsReport>();
  const [spent, setSpent] = useState<Spending>();
  const [orbit, setOrbit] = useState(() => readPreference('orbit') !== 'off');
  const [seasonal,setSeasonal] = useState(() => readPreference('seasonal-greetings') !== 'off');
  const [now,setNow] = useState(()=>new Date());
  useEffect(()=>{
    const refresh=()=>setNow(new Date());
    const timer=window.setInterval(refresh,30_000);
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refresh);
    return()=>{window.clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};
  },[]);
  const welcome=homeGreeting(now,seasonal);
  const SeasonIcon=welcome.occasion ? SEASON_ICONS[welcome.occasion] : undefined;
  const [compact, setCompact] = useState(() => readPreference('density') === 'compact');
  const [hidden, setHidden] = useState<Set<WidgetId>>(readHidden);
  const [editing, setEditing] = useState(false);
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
  const next = p.tasks.filter((task) => task.enabled && !task.running && !task.trigger && !ready.includes(task) && !failedTasks.includes(task)).sort((a, b) => a.nextRun - b.nextRun).slice(0, 4);
  const recent = chats.filter((chat) => !p.turns[chat.id] && !waiting.includes(chat) && !activity.failed.includes(chat)).slice(0, 5);
  const thermal = telemetry?.thermal;
  const speed = report?.models.find((model) => !model.cloud && model.speed)?.speed;
  const written = (report?.total.read ?? 0) + (report?.total.written ?? 0);
  const live = working.length + activeTasks.length + downloads.length;
  const needs = waiting.length + failed;
  const local = library.models.filter((model) => !companyOf(model) && !searchesOnly(tagsOfInstalled(model)));
  const inMemory = new Set([...(telemetry?.runningModels.map((model) => model.name) ?? []), ...library.models.filter((model) => model.loaded).map((model) => model.name)]);
  const perDay = report?.steps.map((step) => step.local.answers + step.cloud.answers) ?? [];
  const show = (id: WidgetId) => editing || !hidden.has(id);
  const toggle = (id: WidgetId) => {
    const nextHidden = new Set(hidden);
    if (nextHidden.has(id)) nextHidden.delete(id);
    else nextHidden.add(id);
    setHidden(nextHidden);
    writePreference('hidden-widgets', JSON.stringify([...nextHidden]));
  };
  const card = (id: WidgetId, index: number) => ({
    initial: reduceMotion ? false : { opacity: 0, y: 14 },
    animate: { opacity: hidden.has(id) ? 0.4 : 1, y: 0 },
    transition: { delay: reduceMotion ? 0 : 0.25 + index * 0.05, duration: 0.45, ease: [0.16, 1, 0.3, 1] as const },
    'data-widget': id,
    'data-hidden': hidden.has(id) || undefined,
  });
  const hideButton = (id: WidgetId, name: string) =>
    editing ? (
      <button type="button" className="home-widget-toggle" aria-pressed={!hidden.has(id)} onClick={() => toggle(id)}>
        {hidden.has(id) ? `Show ${name}` : `Hide ${name}`}
      </button>
    ) : undefined;
  let order = 0;

  return (
    <div className="home custom-scroll" data-density={compact ? 'compact' : 'spacious'} data-orbit={orbit ? 'on' : 'off'} data-live={live > 0 || undefined}>
      {p.onOpenSidebar && (
        <button type="button" className="btn quiet home-open" aria-label="Open sidebar" title="Open sidebar (⌘B)" onClick={p.onOpenSidebar}>
          <PanelLeft />
        </button>
      )}
      <div className="home-tools" aria-label="Home preferences">
        <button type="button" aria-pressed={editing} onClick={() => setEditing(!editing)}>
          {editing ? <Check aria-hidden="true" /> : <LayoutGrid aria-hidden="true" />} {editing ? 'Done' : 'Widgets'}
        </button>
        <button type="button" aria-pressed={orbit} onClick={() => { setOrbit(!orbit); writePreference('orbit', orbit ? 'off' : 'on'); }}>Model orbit</button>
        <button type="button" aria-pressed={compact} onClick={() => { setCompact(!compact); writePreference('density', compact ? 'spacious' : 'compact'); }}>Compact</button>
        <button type="button" className="home-season-toggle" aria-pressed={seasonal} aria-label="Seasonal greetings" title="Show greetings for Christmas, New Year, Easter and St Patrick’s Day" onClick={()=>{setSeasonal(!seasonal);writePreference('seasonal-greetings',seasonal?'off':'on');}}><Sparkles aria-hidden="true"/><span>Seasons</span></button>
        <label><input type="checkbox" checked={p.resumeOnLaunch} onChange={(event) => p.onResumeOnLaunchChange(event.target.checked)} /> Resume project on launch</label>
      </div>

      <div className="home-start">
        {orbit && bodies.length > 0 && (
          <div className="home-sky" aria-hidden={false}>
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
        )}
        <motion.h1 className="greet" initial={reduceMotion ? false : 'hidden'} animate="shown" variants={{ shown: { transition: { staggerChildren: 0.05 } } }}>
          <span className="greet-mark" aria-hidden="true"><U1Logo size={42} /></span>
          {welcome.text.split(' ').map((word, index) => (
            <motion.span key={index} className="greet-word" variants={{ hidden: { opacity: 0, y: 16, filter: 'blur(12px)' }, shown: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.6, ease: [0.16, 1, 0.3, 1] } } }}>
              {word}{' '}
            </motion.span>
          ))}
          {SeasonIcon && <SeasonIcon className="greet-season-icon" aria-hidden="true" data-occasion={welcome.occasion} size={24} strokeWidth={1.6} />}
        </motion.h1>
        <motion.p className="home-pulse" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: reduceMotion ? 0 : 0.35 }} role="status">
          <i data-tone={needs ? 'ember' : live ? 'aqua' : 'iris'} aria-hidden="true" />
          {headline(waiting.length, working.length + activeTasks.length, downloads.length, failed)}
        </motion.p>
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
        {p.composer}
        {!bodies.length && (
          <div className="home-model-help">
            <p>Reminders and bot creation work now. Add a model for everyday chat.</p>
            <button type="button" className="btn primary home-first" onClick={() => p.onModels('suggested')}>
              <Download /> Pull your first model
            </button>
          </div>
        )}
      </div>

      <div className="home-deck" data-editing={editing || undefined}>
        {show('now') && (
          <motion.div className={needs || live || ready.length ? 'home-widget home-widget-wide' : 'home-widget'} {...card('now', order++)}>
            <Panel title="Now" icon={Activity} tone={needs ? 'ember' : live ? 'aqua' : undefined} live={live > 0} action={hideButton('now', 'Now')}>
              <ul className="home-list">
                {waiting.map((chat) => (
                  <li key={`chat:${chat.id}`} data-tone="ember">
                    <button type="button" onClick={() => p.onOpenChat(chat.id)}>
                      <b>{chat.title}</b>
                      <small>{taskStatus(chat, undefined).detail}</small>
                      <Badge tone="ember" dot>Waits for you</Badge>
                    </button>
                  </li>
                ))}
                {activity.failed.map((chat) => (
                  <li key={`failed:${chat.id}`} data-tone="bad">
                    <button type="button" onClick={() => p.onOpenChat(chat.id)}>
                      <b>{chat.title}</b>
                      <small>{taskStatus(chat, undefined).detail}</small>
                      <Badge tone="bad">Review</Badge>
                    </button>
                  </li>
                ))}
                {failedTasks.map((task) => (
                  <li key={`task:${task.id}`} data-tone="bad">
                    <button type="button" onClick={() => p.onReviewTask(task.id)}>
                      <b>{task.name}</b>
                      <small>The scheduled run failed</small>
                      <Badge tone="bad">Review</Badge>
                    </button>
                  </li>
                ))}
                {working.map((job) => (
                  <li key={`run:${job.id}`} data-tone="aqua">
                    <button type="button" onClick={() => p.onOpenChat(job.id)}>
                      <b>{job.title}</b>
                      <small>{job.now}, <Elapsed since={job.startedAt} /></small>
                      <ProgressBar percent={job.percent} label={job.title} />
                    </button>
                  </li>
                ))}
                {activeTasks.map((task) => (
                  <li key={`active:${task.id}`} data-tone="aqua">
                    <button type="button" onClick={() => p.onOpenTask(task)}>
                      <b>{task.name}</b>
                      <small>Scheduled task{task.lastRun && <>, <Elapsed since={task.lastRun} /></>}</small>
                      <ProgressBar label={task.name} />
                    </button>
                  </li>
                ))}
                {downloads.map((job) => (
                  <li key={`download:${job.id}`} data-tone="aqua">
                    <button type="button" onClick={() => p.onModels()}>
                      <b>{modelName(job.model)} <span className="num">{Math.round(job.percent)}%</span></b>
                      <small>{timeLeft(job) || job.status}</small>
                      <ProgressBar percent={job.percent} label={`Downloading ${job.model}`} />
                    </button>
                  </li>
                ))}
                {ready.map((task) => (
                  <li key={`ready:${task.id}`} data-tone="good">
                    <button type="button" onClick={() => p.onOpenTask(task)}>
                      <b>{task.name}</b>
                      <small>Finished {formatRelativeTime(task.finishedAt!)}</small>
                      <Badge tone="aqua">See the result</Badge>
                    </button>
                  </li>
                ))}
              </ul>
              {!needs && !live && !ready.length && (
                <Empty icon={Sparkles} title="All clear" action={<button type="button" className="btn" onClick={p.onTasks}><CalendarClock /> Schedule a task</button>}>
                  Nothing waits for you and nothing is running. U1 can work in the background while you do something else.
                </Empty>
              )}
            </Panel>
          </motion.div>
        )}

        {show('recent') && (
          <motion.div className="home-widget" {...card('recent', order++)}>
            <Panel title="Pick up" icon={MessageSquare} action={hideButton('recent', 'Pick up')}>
              <ul className="home-list home-list-tight">
                {recent.map((chat) => (
                  <li key={chat.id}>
                    <button type="button" onClick={() => p.onOpenChat(chat.id)}>
                      <span className="home-list-icon" aria-hidden="true">{chat.mode === 'chat' ? <MessageSquare /> : <CodeXml />}</span>
                      <b>{chat.title}</b>
                      <small>{formatRelativeTime(chat.updatedAt)}</small>
                    </button>
                  </li>
                ))}
              </ul>
              {!recent.length && <Empty title="No chats yet">Your chats and coding tasks show up here.</Empty>}
            </Panel>
          </motion.div>
        )}

        {show('computer') && (
          <motion.div className="home-widget" {...card('computer', order++)}>
            <Panel title="This computer" icon={Cpu} tone="aqua" action={hideButton('computer', 'This computer')}>
              {telemetry ? (
                <div className="home-computer">
                  <div className="home-cpu">
                    <Stat label="Processor" value={`${Math.round(telemetry.cpuPercent)}%`} />
                    <Sparkline values={p.cpuHistory} max={100} label={`Processor, now ${Math.round(telemetry.cpuPercent)}%`} height={44} />
                  </div>
                  <div className="home-rings">
                    <div>
                      <Ring share={telemetry.ramUsedBytes / telemetry.ramTotalBytes} label="Memory in use" size={52}>
                        {Math.round((telemetry.ramUsedBytes / telemetry.ramTotalBytes) * 100)}
                      </Ring>
                      <span>Memory<small>{formatBytes(telemetry.ramUsedBytes)} of {formatBytes(telemetry.ramTotalBytes, 0)}</small></span>
                    </div>
                    {telemetry.diskTotalBytes > 0 && (
                      <div>
                        <Ring share={1 - telemetry.diskFreeBytes / telemetry.diskTotalBytes} label="Storage in use" size={52}>
                          {Math.round((1 - telemetry.diskFreeBytes / telemetry.diskTotalBytes) * 100)}
                        </Ring>
                        <span>Storage<small>{formatBytes(telemetry.diskFreeBytes, 0)} free</small></span>
                      </div>
                    )}
                    {thermal?.batteryPercent !== undefined && (
                      <div>
                        <Ring share={thermal.batteryPercent / 100} tone={thermal.batteryPercent < 20 ? 'ember' : 'good'} label="Battery" size={52}>
                          {thermal.batteryPercent}
                        </Ring>
                        <span>{thermal.powerSource === 'Battery' ? 'On battery' : 'Plugged in'}<small>Battery</small></span>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <p className="home-measuring">Measuring…</p>
              )}
            </Panel>
          </motion.div>
        )}

        {show('week') && (
          <motion.div className="home-widget" {...card('week', order++)}>
            <Panel title="This week" icon={Gauge} tone="iris" action={hideButton('week', 'This week') ?? <button type="button" className="link" onClick={p.onAnalytics}>Analytics</button>}>
              {p.analytics && report ? (
                <div className="home-week">
                  <div className="home-week-stats">
                    <Stat label="Answers" value={report.total.answers.toLocaleString()} />
                    <Stat label="Tokens" value={written >= 1000 ? `${(written / 1000).toFixed(written >= 100_000 ? 0 : 1)}k` : String(written)} />
                    {speed !== undefined && <Stat label="Local speed" value={Math.round(speed)} note="tokens a second" />}
                    {spent && (spent.cost > 0 || spent.limit > 0) && <Stat label="Cloud this month" value={`$${spent.cost.toFixed(2)}`} note={spent.limit > 0 ? `of $${spent.limit.toFixed(2)} US` : 'US'} />}
                  </div>
                  <Sparkline values={perDay} label="Answers each day this week" height={46} />
                </div>
              ) : (
                <Empty title={p.analytics ? 'Counting starts with your next answer' : 'Counting is off'} action={<button type="button" className="btn" onClick={p.onAnalytics}><Gauge /> Open analytics</button>}>
                  Numbers stay on this computer.
                </Empty>
              )}
            </Panel>
          </motion.div>
        )}

        {show('next') && (
          <motion.div className="home-widget" {...card('next', order++)}>
            <Panel title="Up next" icon={CalendarClock} action={hideButton('next', 'Up next') ?? <button type="button" className="link" onClick={p.onTasks}>All tasks</button>}>
              <ul className="home-list home-list-tight">
                {next.map((task) => (
                  <li key={task.id}>
                    <button type="button" onClick={p.onTasks}>
                      <b>{task.name}</b>
                      <small><time>{when(task.nextRun)}</time></small>
                    </button>
                  </li>
                ))}
              </ul>
              {!next.length && <Empty title="Nothing scheduled" action={<button type="button" className="btn" onClick={p.onTasks}><CalendarClock /> Schedule one</button>}>Give U1 a job for tonight, or every morning.</Empty>}
            </Panel>
          </motion.div>
        )}

        {show('models') && (
          <motion.div className="home-widget" {...card('models', order++)}>
            <Panel title="Models" icon={Boxes} action={hideButton('models', 'Models') ?? <button type="button" className="link" onClick={() => p.onModels()}>Manage</button>}>
              <ul className="home-list home-list-tight home-models">
                {local.slice(0, 5).map((model) => (
                  <li key={model.name}>
                    <button type="button" onClick={() => p.onUseModel(model.name)}>
                      <span className="home-model-logo"><BrandIcon of={[model.name, model.label, model.family, model.cloud]} size={16} fallback={<Boxes />} /></span>
                      <b>{displayModelName(model)}</b>
                      <small>{inMemory.has(model.name) ? <Badge tone="aqua" dot>In memory</Badge> : model.sizeBytes ? formatBytes(model.sizeBytes) : 'On this computer'}</small>
                    </button>
                  </li>
                ))}
              </ul>
              {!local.length && <Empty title="No models yet" action={<button type="button" className="btn primary" onClick={() => p.onModels('suggested')}><Download /> Get a model</button>}>Pull one that suits this computer.</Empty>}
            </Panel>
          </motion.div>
        )}

        {show('best') && (
          <motion.div className="home-widget home-widget-full" {...card('best', order++)}>
            {editing && <div className="home-widget-edit">{hideButton('best', 'Best for this computer')}</div>}
            <ComputerCheck
              hardware={library.hardware}
              installed={library.models.map((model) => model.name)}
              downloads={library.downloads}
              onPull={p.onPull}
              onUse={p.onUseModel}
              onMore={() => p.onModels('suggested')}
            />
          </motion.div>
        )}
      </div>
      {editing && <p className="home-edit-note">Pick the widgets you want on Home. Your choice stays on this computer.</p>}
    </div>
  );
}
