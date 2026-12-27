import crypto from 'node:crypto';
import type { AppSettings, Conversation, MemoryItem } from '../shared/types.js';
import { runsOnline } from '../shared/models.js';
import { isThisComputer } from './connections.js';
import { listInstalledModels, streamProviderChat } from './providers.js';
import { store } from './store.js';

const SECRET = /password|passwd|passcode|api[_ -]?key|secret|token|bearer|\bsk-[a-z0-9]|ghp_[a-z0-9]|ssh-rsa|-----begin|\b\d[\d -]{11,}\d\b/i;
/** Without one of these a message is hardly ever about the person, and asking a model would only cost time. */
const ABOUT_ME = /\b(?:i|i'm|i’m|my|me|mine|we|our|us|always|never|remember|from now on|prefer|instead|stop|don't|don’t)\b/i;

const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? []);

/** The memories that fit what is being talked about, and those about how the person wants every answer. */
export function memoriesFor(said: string, all: MemoryItem[], most = 14): MemoryItem[] {
  if (all.length <= most) return all;
  const topic = words(said);
  return all
    .map((item, index) => {
      const own = [...words(item.text)];
      const shared = own.filter((word) => topic.has(word)).length / Math.max(3, own.length);
      const general = item.category === 'style' || item.category === 'preference' ? 0.25 : 0;
      return { item, points: shared * 2 + general + (item.source === 'manual' ? 0.15 : 0) - index / all.length / 10 };
    })
    .sort((a, b) => b.points - a.points)
    .slice(0, most)
    .map(({ item }) => item);
}

/** Reads the lines that the model wrote: "NEW style: …" or "CHANGE 2: …" */
export function readLearned(text: string, known: MemoryItem[], said: string): Array<{ text: string; category: MemoryItem['category']; replaces?: MemoryItem }> {
  const source = words(said);
  return text.split('\n').flatMap((line) => {
    const match = line.trim().match(/^[-*\s]*(?:NEW(?:\s+(preference|hardware|project|style))?|CHANGE\s+(\d+))\s*:\s*(.{6,160})$/i);
    if (!match) return [];
    const fact = match[3].trim().replace(/\*\*|`/g, '');
    const replaces = match[2] ? known[Number(match[2]) - 1] : undefined;
    // A fact must use the person's own words. Small models like to repeat the examples, or to make things up.
    const shared = [...words(fact)].filter((word) => source.has(word)).length;
    if (SECRET.test(fact) || shared < 1 || (match[2] && replaces?.source !== 'auto')) return [];
    return [{ text: fact, category: (match[1]?.toLowerCase() as MemoryItem['category']) ?? replaces?.category ?? 'preference', replaces }];
  }).slice(0, 2);
}

/** Learned facts enter the shared memory bank. Unknown project scopes fail closed. */
export function mayLearn(settings: AppSettings, projectId: Conversation['projectId']): boolean {
  if (settings.autoLearnMemory !== true) return false;
  if (projectId != null) {
    const project = settings.projects?.find((item) => item.id === projectId);
    if (!project || project.isolated || project.localOnly) return false;
  }
  try {
    const engine = new URL(settings.provider === 'local_api' ? settings.localApiUrl : settings.ollamaUrl);
    return ['http:', 'https:'].includes(engine.protocol) && isThisComputer(engine.hostname);
  } catch {
    return false;
  }
}

/** Asks a model on this computer whether the last message says something lasting about the person. */
export async function learnFrom(conversation: Conversation): Promise<MemoryItem[]> {
  const said = conversation.messages.findLast((message) => message.role === 'user')?.content.trim() ?? '';
  if (said.length < 12 || said.length > 3000 || !ABOUT_ME.test(said) || SECRET.test(said)) return [];
  const settings = store.getSettings();
  const projectId = conversation.projectId;
  if (!mayLearn(settings, projectId)) return [];
  // The user can revoke learning, delete a chat or change its scope while inference runs.
  const stillAllowed = () => {
    const current = store.getConversation(conversation.id);
    return current && current.projectId === projectId && mayLearn(store.getSettings(), projectId)
      && current.messages.findLast((message) => message.role === 'user')?.content.trim() === said;
  };
  const local = (await listInstalledModels(settings).catch(() => [])).filter((model) =>
    !model.cloud && !model.remote && !runsOnline(model.name) && !model.capabilities?.includes('embedding'));
  // What the person says about themselves is never sent to another company just to be remembered.
  const model = local.find((item) => item.name === conversation.model) ?? local.find((item) => item.loaded) ?? local.find((item) => item.name === settings.defaultModel);
  if (!model || !stillAllowed()) return [];
  const known = memoriesFor(said, store.getMemories(), 8).map((item) => ({ ...item }));
  let text = '';
  try {
    await streamProviderChat({
      settings: { ...settings, effort: 'low', fastMode: false },
      model: model.name,
      messages: [
        {
          role: 'system',
          content: `You keep a short list of lasting facts about one person, for their assistant.
Read their message. Most messages hold nothing to keep: a question, a task, a story, text they pasted, or something about somebody else. Then reply only NONE.
Keep only what the person says about themselves and will still be true next month: how they want answers, what they use, what they are building, or a correction of the assistant that should always apply.
Reply with at most 2 lines, each in one of these forms, in plain words and at most 20 words long:
NEW style: <how they want answers or work done>
NEW preference: <what they like or use>
NEW project: <what they are working on>
NEW hardware: <their computer>
CHANGE <number>: <the new fact>, when it replaces one from the list
Never keep passwords, keys, addresses, health or money details.`,
        },
        {
          role: 'user',
          content: `Known facts:\n${known.map((item, index) => `${index + 1}. ${item.text}`).join('\n') || 'none'}\n\nTheir message:\n"""${said}"""`,
        },
      ],
      enableThinking: false,
      signal: AbortSignal.timeout(60_000),
      onToken: (delta) => {
        text += delta;
      },
      onThinking: () => {},
      onThinkingDone: () => {},
    });
  } catch {
    return [];
  }
  if (!stillAllowed()) return [];
  const from = { id: conversation.id, title: conversation.title };
  return readLearned(text, known, said).flatMap(({ text: fact, category, replaces }) => {
    if (replaces) {
      if (replaces.text === fact || store.getMemories().find((item) => item.id === replaces.id)?.text !== replaces.text) return [];
      const changed = store.changeMemory(replaces.id, fact, from);
      return changed ? [changed] : [];
    }
    const item: MemoryItem = { id: crypto.randomUUID(), text: fact, category, source: 'auto', createdAt: Date.now(), from };
    return store.addMemory(item) === item ? [item] : [];
  });
}
