import { supportsChat } from '../../shared/modelTags';
import type { AssistantMode, AttachmentItem, ChatMessage, InstalledModel, ModelPerformanceStat } from '../../shared/types';
import { isOpen, modelTags } from '../../shared/modelTags';

export type TaskKind = 'vision' | 'coding' | 'deep' | 'writing' | 'quick' | 'general';

export interface SmartRouteDecision {
  model: string;
  /** Why, in a few words that a person understands */
  reason: string;
  category: TaskKind;
  switched: boolean;
}

const CODE_RE =
  /```|\b(code|bug|debug|refactor|typescript|javascript|python|react|html|css|svg|website|landing page|game|api|sql|regex|script|bash|terminal|git|exception|stack trace|npm|node|tailwind|unity|godot|shader|unit tests?)\b/i;
const WRITING_RE = /\b(write|essay|email|letter|story|blog|article|rewrite|summari[sz]e|summary|proofread|poem|caption|proposal|pitch|tone|grammar|draft)\b/i;
const DEEP_RE =
  /\b(architecture|trade-?offs?|compare|strategy|maths?|prove|proof|calculate|derive|algorithm|complexity|plan|roadmap|analy[sz]e|research|why|step by step|business|invest|pricing|decide|should i)\b/i;

/** Billions of parameters: all of them, and the part that works on each word */
function sizeOf(model: InstalledModel): { all: number; active: number } {
  const told = model.parameterSize?.match(/([\d.]+)\s*([MB])/i);
  const named = model.name.match(/(?:^|[:\-_/])(\d+(?:\.\d+)?)b\b/i);
  const all = told ? Number(told[1]) / (told[2].toUpperCase() === 'M' ? 1000 : 1) : named ? Number(named[1]) : model.sizeBytes / 0.62e9;
  const part = model.name.match(/\ba(\d+(?:\.\d+)?)b\b/i);
  const mixture = model.capabilities?.some((item) => item === 'moe' || item === 'mixture');
  return { all: Math.max(all, 0.1), active: part ? Number(part[1]) : mixture ? all / 10 : Math.max(all, 0.1) };
}

/** "qwen3.8:27b" is version 3.8 of qwen */
function versionOf(name: string): { family: string; version: number } | undefined {
  const match = name.replace(/^.*\//, '').match(/^([a-z]+)[-_]?(\d+(?:\.\d+)?)/i);
  return match ? { family: match[1].toLowerCase(), version: Number(match[2]) } : undefined;
}

/** For each kind of work: the words a second that feel right, and how much a cleverer model counts */
const NEEDS: Record<TaskKind, { speed: number; quality: number; reason: string }> = {
  quick: { speed: 12, quality: 0.5, reason: 'a quick question' },
  general: { speed: 8, quality: 0.9, reason: 'an everyday question' },
  writing: { speed: 7, quality: 1, reason: 'writing' },
  vision: { speed: 5, quality: 1, reason: 'a picture' },
  coding: { speed: 5, quality: 1.1, reason: 'code' },
  deep: { speed: 4, quality: 1.2, reason: 'a hard question' },
};

function taskOf(prompt: string, attachments: AttachmentItem[], mode: AssistantMode): TaskKind {
  if (attachments.some((item) => item.kind === 'image')) return 'vision';
  if (mode !== 'chat' || CODE_RE.test(prompt)) return 'coding';
  if (DEEP_RE.test(prompt) || prompt.length > 400) return 'deep';
  if (WRITING_RE.test(prompt)) return 'writing';
  return prompt.length < 75 && attachments.length === 0 ? 'quick' : 'general';
}

/**
 * Picks the model on this computer that fits a message.
 *
 * It uses what a model says about itself and what was measured here, never a list of names,
 * so a model that came out yesterday is judged like any other.
 */
export function pickSmartModel(params: {
  prompt: string;
  attachments: AttachmentItem[];
  mode: AssistantMode;
  installed: InstalledModel[];
  currentModel: string;
  modelStats?: ModelPerformanceStat[];
  /** The memory of this computer, in bytes */
  memoryBytes?: number;
  cpuSpeedLimit?: number;
  powerSource?: 'AC' | 'Battery' | 'Unknown';
}): SmartRouteDecision {
  const { attachments, mode, installed, currentModel, modelStats = [], memoryBytes, cpuSpeedLimit, powerSource } = params;
  const task = taskOf(params.prompt.trim(), attachments, mode);
  const need = NEEDS[task];
  const tagsOf = new Map(installed.map((model) => [model.name, modelTags(model)]));
  const has = (model: InstalledModel, id: string) => tagsOf.get(model.name)!.some((tag) => tag.id === id);

  // A model on another company's computers is only used when the person picks it.
  let able = installed.filter((model) => !model.cloud && !model.remote && supportsChat(model) && !has(model, 'images'));
  const narrow = (test: (model: InstalledModel) => boolean) => {
    const rest = able.filter(test);
    if (rest.length) able = rest;
  };
  if (task === 'vision') narrow((model) => has(model, 'vision'));
  if (mode !== 'chat') narrow((model) => has(model, 'tools'));
  // The model, its context and everything else that is open have to fit.
  if (memoryBytes) narrow((model) => model.sizeBytes * 1.15 + 3e9 < memoryBytes);
  if (!able.length) return { model: currentModel, reason: 'the only choice', category: task, switched: false };

  const stats = new Map(modelStats.map((item) => [item.model, item]));
  // Speed goes down in step with the part of a model that works, so measured models tell what to expect of the others.
  const rates = able
    .flatMap((model) => {
      const speed = stats.get(model.name)?.avgTokPerSec;
      return speed ? [speed * sizeOf(model).active] : [];
    })
    .sort((a, b) => a - b);
  const rate = rates[Math.floor(rates.length / 2)] ?? 50;
  const saving = powerSource === 'Battery' || (cpuSpeedLimit !== undefined && cpuSpeedLimit < 60);

  const score = (model: InstalledModel) => {
    const { all, active } = sizeOf(model);
    const measured = stats.get(model.name);
    let points = need.quality * Math.log2(all ** 0.7 * active ** 0.3);
    const own = versionOf(model.name);
    const newest = own && Math.max(...able.map((other) => versionOf(other.name)).flatMap((other) => (other?.family === own.family ? [other.version] : [])));
    if (own && newest) points -= need.quality * Math.min(1.2, (newest - own.version) * 0.6);
    if (has(model, 'code')) points += task === 'coding' ? 1.2 : -0.5;
    if (task === 'deep' && has(model, 'reasoning')) points += 0.4;
    // Taking the refusals out of a model costs some accuracy.
    if (isOpen(tagsOf.get(model.name)!) && model.name !== currentModel) points -= 0.5;
    const speed = measured?.avgTokPerSec || rate / active;
    points -= 1.3 * Math.max(0, Math.log2((need.speed * (saving ? 2 : 1)) / speed));
    // A model that isn't open yet has to be read from the disk first.
    if (!model.loaded) points -= task === 'quick' ? Math.min(2, model.sizeBytes / 11e9) : Math.min(1.5, model.sizeBytes / 15e9);
    // Staying with one model keeps the chat it has already read.
    if (model.name === currentModel) points += 0.3;
    if (measured) {
      const good = (measured.editsKept ?? 0) + (measured.testsPassed ?? 0) + (measured.racesWon ?? 0);
      const total = good + (measured.editsRejected ?? 0) + (measured.testsFailed ?? 0) + (measured.racesLost ?? 0);
      // Results on this computer count only once there are enough of them to mean something.
      if (total >= 8) points += (good / total - 0.5) * 2;
      points += Math.max(-1.5, Math.min(1.5, (measured.upVotes - measured.downVotes) * 0.3));
    }
    return points;
  };
  const best = able.map((model) => ({ model, points: score(model) })).reduce((a, b) => (b.points > a.points ? b : a)).model;
  return { model: best.name, reason: need.reason, category: task, switched: best.name !== currentModel };
}

export interface FollowUpSuggestion {
  label: string;
  prompt: string;
}

export function getSmartFollowUps(message: ChatMessage): FollowUpSuggestion[] {
  const content = message.content || '';
  if (!content.trim() || message.streaming) return [];

  const hasHtml = /```html|<!doctype html|<svg[\s>]/i.test(content);
  if (hasHtml) {
    return [
      { label: 'More interactive', prompt: 'Upgrade the previous HTML prototype with richer interactivity, smooth hover states, and keyboard/touch controls. Return the complete updated single-file HTML.' },
      { label: 'Polish visuals', prompt: 'Elevate the visual design, typography, spacing, and motion polish of the previous prototype. Return the complete updated HTML.' },
      { label: 'Mobile friendly', prompt: 'Make the previous prototype fully responsive on both mobile and desktop screens. Return the complete updated HTML.' },
    ];
  }

  const hasCode = /```[a-z]/i.test(content);
  if (hasCode) {
    return [
      { label: 'Review for bugs', prompt: 'Audit the code you just wrote for subtle bugs, edge cases, and security issues, and show fixes.' },
      { label: 'Add tests', prompt: 'Write clean, minimal unit tests covering the main cases and edge cases of the code above.' },
      { label: 'Simplify', prompt: 'Simplify and optimize the code above for clarity and performance without changing behavior.' },
    ];
  }

  // For any other answer, the message box already offers a next message that fits it.
  return [];
}
