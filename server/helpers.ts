import crypto from 'node:crypto';
import { cloudProviderOf } from '../shared/models.js';
import type { AppSettings, ChatMessage, Conversation, ToolCallRecord, ToolName } from '../shared/types.js';
import { AGENT_TOOL_SPECS, clipForModel, createToolRecord, executeToolRecord } from './agent.js';
import { shortenOldResults } from './contextSize.js';
import { OUTSIDE_RULE, resultForModel } from './outside.js';
import { streamProviderChat, type ProviderMessage, type ProviderToolSpec } from './providers.js';
import { getHardwareProfile } from './system.js';

/** Helpers look things up. Only the chat itself changes files and runs commands, where the person sees it. */
const LOOKS = new Set<ToolName>(['list_files', 'read_file', 'search_files', 'web_search', 'fetch_url']);
const MOST = 4;
const STEPS = 12;
const ANSWER_CHARS = 6000;

export interface HelperJob {
  title: string;
  task: string;
}

const SPEC: ProviderToolSpec = {
  type: 'function',
  function: {
    name: 'ask_helpers',
    description:
      'Give 2 to 4 separate questions to helpers who work at the same time and report back. Use it when parts of a job can be looked up independently, such as reading several areas of a large project or comparing several products. Helpers can read files and the web, and cannot change anything. They do not see this chat, so put everything they need into each task.',
    parameters: {
      type: 'object',
      required: ['jobs'],
      properties: {
        jobs: {
          type: 'array',
          items: {
            type: 'object',
            required: ['title', 'task'],
            properties: {
              title: { type: 'string', description: 'Up to six words that the user sees.' },
              task: { type: 'string', description: 'The full question, with file names or addresses, and what the report should contain.' },
            },
          },
        },
      },
    },
  },
};

/** Several models at once only help where they do not share one slow processor. */
export const helpersFor = (settings: AppSettings, model: string): ProviderToolSpec[] =>
  !settings.askBeforeRead && (cloudProviderOf(model) || getHardwareProfile().computer.fast) ? [SPEC] : [];

export function readJobs(value: unknown): HelperJob[] {
  let list = value;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list.slice(0, MOST).flatMap((item): HelperJob[] => {
    const task = typeof item?.task === 'string' ? item.task.trim() : '';
    return task ? [{ task, title: (typeof item.title === 'string' && item.title.trim() ? item.title.trim() : task).slice(0, 70) }] : [];
  });
}

/** One helper: its own short conversation, with tools that only look. */
async function help(params: { job: HelperJob; conversation: Conversation; settings: AppSettings; web: boolean; signal: AbortSignal; onStep: (label: string) => void }): Promise<{ text: string; cost?: number }> {
  const { job, conversation, settings, web, signal, onStep } = params;
  const local = !cloudProviderOf(conversation.model);
  const tools = AGENT_TOOL_SPECS.filter(({ function: { name } }) => LOOKS.has(name as ToolName) && (name === 'web_search' || name === 'fetch_url' ? web : Boolean(conversation.workspacePath)));
  // What a helper reads from outside counts for the rules about outside text, as if the chat had read it.
  const note: ChatMessage = { id: crypto.randomUUID(), role: 'assistant', content: '', createdAt: Date.now(), toolCalls: [] };
  const chat: Conversation = { ...conversation, messages: [...conversation.messages, note] };
  const messages: ProviderMessage[] = [
    {
      role: 'system',
      content: `You are a helper of another assistant. Do the one task you are given with your tools, then report what you found in under 500 words: facts first, with file paths and line numbers or web addresses. Say what you could not find. You cannot change anything.\n${OUTSIDE_RULE}`,
    },
    { role: 'user', content: job.task },
  ];
  let cost: number | undefined;
  for (let step = 0; step < STEPS; step += 1) {
    const last = step === STEPS - 1;
    if (local) shortenOldResults(messages, settings.contextLimit || 8192);
    const result = await streamProviderChat({
      settings,
      model: conversation.model,
      messages,
      tools: last ? undefined : tools,
      enableThinking: settings.enableThinking,
      signal,
      onToken: () => {},
      onThinking: () => {},
      onThinkingDone: () => {},
    });
    if (result.cost !== undefined) cost = (cost ?? 0) + result.cost;
    if (!result.toolCalls.length || last) return { text: result.content.trim() || 'It gave no report.', cost };
    const answers: string[] = [];
    for (const call of result.toolCalls) {
      if (!tools.some((tool) => tool.function.name === call.name)) {
        answers.push(`[${call.name} FAILED]: Helpers cannot use this tool.`);
        continue;
      }
      const record = createToolRecord(chat, note.id, call.name as ToolName, call.args, settings);
      if (record.status !== 'running') {
        answers.push(`[${record.name} FAILED]: ${record.error ?? 'This needs the user, and helpers cannot ask. Go on without it and say so.'}`);
        continue;
      }
      onStep(record.summary);
      const done = await executeToolRecord(record, conversation.workspacePath ?? '', settings, signal);
      note.toolCalls!.push(done);
      answers.push(`[Tool ${done.name} (${done.summary}) -> ${done.status}]\n${resultForModel(done, clipForModel(done.result || done.error || '', 14_000))}`);
    }
    messages.push(
      { role: 'assistant', cloud: result.cloud, content: result.content || `Calling tools: ${result.toolCalls.map((call) => call.name).join(', ')}` },
      { role: 'user', content: `Tool results:\n${answers.join('\n\n')}${step === STEPS - 2 ? '\n\nWrite your report now.' : ''}` },
    );
  }
  return { text: 'It ran out of steps.', cost };
}

/** Runs the helpers side by side and gathers their reports. One that fails does not stop the others. */
export async function runHelpers(params: {
  record: ToolCallRecord;
  conversation: Conversation;
  settings: AppSettings;
  web: boolean;
  signal: AbortSignal;
  onUpdate: (record: ToolCallRecord) => void;
}): Promise<{ record: ToolCallRecord; cost?: number }> {
  const { record, conversation, settings, web, signal, onUpdate } = params;
  const started = Date.now();
  const jobs = readJobs(record.args.jobs);
  if (!jobs.length) return { record: { ...record, status: 'failed', error: 'Send jobs as a list of {title, task}.', resolvedAt: Date.now() } };
  const now = jobs.map(() => 'Starting');
  const show = () => onUpdate({ ...record, result: jobs.map((job, index) => `${job.title}: ${now[index]}`).join('\n') });
  show();
  let cost: number | undefined;
  const reports = await Promise.all(
    jobs.map(async (job, index) => {
      const say = (label: string) => {
        now[index] = label;
        show();
      };
      try {
        const answer = await help({ job, conversation, settings, web, signal, onStep: say });
        if (answer.cost !== undefined) cost = (cost ?? 0) + answer.cost;
        say('Done');
        return clipForModel(answer.text, ANSWER_CHARS);
      } catch (error) {
        if (signal.aborted) throw error;
        say('Failed');
        return `This helper failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    }),
  );
  return {
    record: { ...record, status: 'completed', result: jobs.map((job, index) => `## ${job.title}\n${reports[index]}`).join('\n\n'), durationMs: Date.now() - started, resolvedAt: Date.now() },
    cost,
  };
}
