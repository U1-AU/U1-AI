import fs from 'node:fs';
import path from 'node:path';
import { cloudProviderOf, runsOnline } from '../shared/models.js';
import { costOf, hasPrice, money, type TokenUse } from '../shared/prices.js';
import type { AppSettings, Conversation, Spending } from '../shared/types.js';
import { isThisComputer } from './connections.js';
import { DATA_DIR, store } from './store.js';
import { projectPrivacy } from './projectPrivacy.js';

// ---------------------------------------------------------------- projects that stay on this computer

export function isLocalOnly(conversation: Pick<Conversation, 'projectId'> | undefined): boolean {
  return projectPrivacy(conversation?.projectId, store.getSettings().projects).localOnly;
}

/** Whether what this model reads goes to another computer. */
export function modelTransportLeavesComputer(model: string, settings: Pick<AppSettings, 'provider' | 'localApiUrl' | 'ollamaUrl'>): boolean {
  const engine = settings.provider === 'local_api' ? settings.localApiUrl : settings.ollamaUrl;
  try {
    return runsOnline(model) || !isThisComputer(new URL(engine).hostname);
  } catch {
    // An address that cannot be read is not on this computer.
    return true;
  }
}

/** The local image-maker identifier does not go through a model transport. */
export function leavesComputer(model: string): boolean {
  return model === 'local' ? false : modelTransportLeavesComputer(model, store.getSettings());
}

/** Refuses a model that would send a chat of a local-only project to another computer. */
export function assertMayUse(conversation: Pick<Conversation, 'projectId'> | undefined, model: string): void {
  if (!isLocalOnly(conversation) || !modelTransportLeavesComputer(model, store.getSettings())) return;
  throw new Error('This project stays on this computer, so this model cannot be used in it. Choose a model on this computer, or change the project.');
}

/** Neither an isolated nor a local-only project contributes to global memories. */
export function isMemoryIsolated(conversation: Pick<Conversation, 'projectId'> | undefined): boolean {
  return projectPrivacy(conversation?.projectId,store.getSettings().projects).isolated;
}

/** Chats that may add to what U1 knows everywhere. Those of a separate or local-only project may not. */
export function sharedChats(): Conversation[] {
  const projects = store.getSettings().projects;
  return store.listConversations().filter((chat) => !projectPrivacy(chat.projectId, projects).isolated);
}

const chatsIn = (folder: string) => store.listConversations().filter((chat) => chat.workspacePath === folder);

/** A folder that a local-only project works in stays on this computer too. */
export const isLocalOnlyFolder = (folder: string): boolean => chatsIn(folder).some(isLocalOnly);

/** Refuses an online model for such a folder. */
export function assertMayUseFolder(folder: string, model: string): void {
  for (const chat of chatsIn(folder)) assertMayUse(chat, model);
}

/** The settings for one chat. In a local-only project, commands run without a network. */
export function settingsFor(conversation: Pick<Conversation, 'projectId'>): AppSettings {
  const settings = store.getSettings();
  return isLocalOnly(conversation) ? { ...settings, blockOutside: true } : settings;
}

// ---------------------------------------------------------------- the limits for cloud models

const FILE = path.join(DATA_DIR, 'spending.json');
interface Spent {
  month: string;
  cost: number;
  day: string;
  today: number;
}
let spent: Spent | undefined;

const dayOf = (time: number) => {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

function current(now: number): Spent {
  const day = dayOf(now);
  const month = day.slice(0, 7);
  if (!spent) {
    try {
      const saved = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Partial<Record<keyof Spent, unknown>>;
      if (typeof saved.month === 'string' && typeof saved.cost === 'number') {
        spent = { month: saved.month, cost: saved.cost, day: String(saved.day ?? ''), today: typeof saved.today === 'number' ? saved.today : 0 };
      }
    } catch {
      // Nothing was spent yet.
    }
  }
  if (spent?.month !== month) spent = { month, cost: 0, day, today: 0 };
  if (spent.day !== day) spent = { ...spent, day, today: 0 };
  return spent;
}

export function spending(now = Date.now()): Spending {
  const { month, cost, today } = current(now);
  const { monthlyLimit, dailyLimit } = store.getSettings();
  return { month, cost, today, limit: monthlyLimit, dailyLimit };
}

/** Counted apart from Analytics, so that the limit also works while Analytics is off. */
export function addSpending(model: string, use: TokenUse, now = Date.now()): void {
  const cost = cloudProviderOf(model) ? costOf(model, use) : 0;
  if (!cost) return;
  const total = current(now);
  total.cost += cost;
  total.today += cost;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(total), { mode: 0o600 });
    fs.renameSync(`${FILE}.tmp`, FILE);
  } catch (error) {
    console.error('Spending could not be saved:', error);
  }
}

/** One answer can still go a little over, because its cost is known only when it is finished. */
export function assertWithinLimit(model: string): void {
  if (!cloudProviderOf(model)) return;
  const { cost, limit, today, dailyLimit } = spending();
  if (!limit && !dailyLimit) return;
  if (!hasPrice(model)) {
    throw new Error('U1 does not know the price of this model, so it cannot keep to your limit. Choose another model, or remove the limit under Models, Cloud.');
  }
  if (dailyLimit && today >= dailyLimit) {
    throw new Error(`You reached your limit for today: ${money(today)} of $${dailyLimit.toFixed(2)} US. Raise it under Models, Cloud, or use a model on this computer.`);
  }
  if (limit && cost >= limit) {
    throw new Error(`You reached your monthly limit for cloud models: ${money(cost)} of $${limit.toFixed(2)} US. Raise it under Models, Cloud, or use a model on this computer.`);
  }
}
