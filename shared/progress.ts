import type { Conversation, DownloadJob, PlanStep, SystemTelemetry, TurnInfo } from './types.js';

export interface Progress {
  id: string;
  title: string;
  /** What is happening now */
  now: string;
  startedAt: number;
  /** From 0 to 100. Missing when nobody can know how much is left */
  percent?: number;
  steps?: PlanStep[];
}

export function planPercent(steps: PlanStep[]): number {
  // A step that has begun counts for half.
  const done = steps.reduce((sum, step) => sum + (step.state === 'done' ? 1 : step.state === 'doing' ? 0.5 : 0), 0);
  return Math.round((done / steps.length) * 100);
}

/** What a running answer is doing, in words that a person understands. */
export function turnProgress(conversation: Conversation, turn: TurnInfo): Progress {
  const start = conversation.messages.findLastIndex((message) => message.role === 'user');
  const answers = conversation.messages.slice(start + 1);
  const last = answers.at(-1);
  const steps = answers.findLast((message) => message.plan)?.plan;
  const running = last?.toolCalls?.findLast((call) => call.status === 'running');
  const actions = answers.flatMap((message) => message.toolCalls ?? []).length;
  const now =
    turn.state === 'queued'
      ? 'Waiting for its turn'
      : (running?.summary ??
        steps?.find((step) => step.state === 'doing')?.title ??
        (last?.statusNote || (last?.image ? 'Making a picture' : last?.content && !last.toolCalls?.length ? 'Writing the answer' : last?.thinking ? 'Thinking' : 'Starting')));
  return {
    id: conversation.id,
    title: conversation.title,
    now: actions && !steps ? `${now} · ${actions} ${actions === 1 ? 'action' : 'actions'} so far` : now,
    startedAt: turn.startedAt,
    percent: steps && planPercent(steps),
    steps,
  };
}

export function timeLeft(job: DownloadJob): string {
  if (!job.bytesPerSec || !job.total) return '';
  const seconds = (job.total - job.completed) / job.bytesPerSec;
  return seconds < 60 ? 'less than a minute left' : seconds < 5400 ? `${Math.round(seconds / 60)} min left` : `${Math.round(seconds / 3600)} hours left`;
}

export interface Warning {
  id: string;
  text: string;
  /** `bad` needs attention now, and `news` is not a problem */
  tone: 'news' | 'warn' | 'bad';
  action?: 'models' | 'system' | 'unload' | 'upkeep';
}

const GB = 1024 ** 3;

/** Problems on this computer that would make answers slow or fail. */
export function computerWarnings(now: SystemTelemetry | null): Warning[] {
  if (!now) return [];
  const list: Warning[] = [];
  const used = now.ramUsedBytes / now.ramTotalBytes;
  if (used >= 0.93) {
    list.push({
      id: 'memory',
      tone: 'bad',
      text: `Memory is almost full (${Math.round(used * 100)}%). Answers may become very slow.`,
      action: now.runningModels.length ? 'unload' : undefined,
    });
  }
  if (now.diskTotalBytes && now.diskFreeBytes < 8 * GB) {
    list.push({ id: 'disk', tone: now.diskFreeBytes < 2 * GB ? 'bad' : 'warn', text: `Only ${(now.diskFreeBytes / GB).toFixed(1)} GB of storage is free.`, action: 'models' });
  }
  const limit = now.thermal?.cpuSpeedLimit ?? 100;
  if (limit < 80) list.push({ id: 'heat', tone: 'warn', text: `This computer slowed itself to ${limit}% because of heat or battery settings.` });
  const battery = now.thermal?.batteryPercent;
  if (now.thermal?.powerSource === 'Battery' && battery !== undefined && battery <= 15) {
    list.push({ id: 'battery', tone: 'warn', text: `The battery is at ${battery}%. Local models use a lot of power.` });
  }
  if (now.upkeep) list.push({ id: `upkeep:${now.upkeep.id}`, tone: now.upkeep.bad ? 'warn' : 'news', text: now.upkeep.text, action: 'upkeep' });
  return list;
}

/** A Hugging Face download by its model name, without the site and the account. */
export const modelName = (model: string) => model.replace(/^hf\.co\/[^/]+\//, '').replace(/-GGUF(?=:|$)/i, '');
