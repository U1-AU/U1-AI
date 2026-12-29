import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings, Conversation, ToolCallRecord } from '../shared/types.js';
import { commandAccess } from './connections.js';
import { sandboxAvailable } from './sandbox.js';
import { activeHooks, dataOf, folderOf, hooksUnchanged, type Hook } from './plugins.js';
import { store } from './store.js';
import { executeCommand } from './workspace.js';

/**
 * Runs the programs that plugins for Claude Code and Codex attach to moments of a chat. They run
 * only after the person switched them on, inside the sandbox and without a network. A hook can
 * stop or question what U1 does, and add to what the model reads. It can never approve anything.
 */

export interface HookOutcome {
  /** Why it must not go on */
  stop?: string;
  /** Why the person should decide */
  ask?: string;
  /** What the model should know */
  notes: string[];
}

const MAX_NOTE = 12_000;

/** The names that plugins know for the tools of U1. */
const NAMES: Partial<Record<string, string>> = {
  run_command: 'Bash',
  write_file: 'Write',
  edit_file: 'Edit',
  read_file: 'Read',
  search_files: 'Grep',
  list_files: 'Glob',
  fetch_url: 'WebFetch',
  web_search: 'WebSearch',
  use_skill: 'Skill',
  update_plan: 'TodoWrite',
};

export function toolForHook(record: Pick<ToolCallRecord, 'name' | 'args'>, root: string | null): { tool_name: string; tool_input: Record<string, unknown> } {
  const { args } = record;
  const file = () => path.resolve(root ?? '/', String(args.path ?? ''));
  const name = NAMES[record.name] ?? record.name;
  switch (record.name) {
    case 'run_command':
      return { tool_name: name, tool_input: { command: String(args.command ?? ''), description: args.reason } };
    case 'write_file':
      return { tool_name: name, tool_input: { file_path: file(), content: args.content } };
    case 'edit_file':
      return { tool_name: name, tool_input: { file_path: file(), old_string: args.oldText, new_string: args.newText, replace_all: args.replaceAll === true } };
    case 'read_file':
      return { tool_name: name, tool_input: { file_path: file() } };
    case 'search_files':
      return { tool_name: name, tool_input: { pattern: args.query, path: root } };
    case 'list_files':
      return { tool_name: name, tool_input: { pattern: '*', path: path.resolve(root ?? '/', String(args.subPath ?? '')) } };
    // Plugins often guard deletions by looking at the command.
    case 'delete_file':
      return { tool_name: 'Bash', tool_input: { command: `rm '${file().replace(/'/g, `'\\''`)}'` } };
    case 'mcp_call': {
      const server = store.getMcpServers().find((item) => item.id === args.serverId);
      return { tool_name: `mcp__${(server?.name ?? 'connector').replace(/[^\w-]+/g, '_')}__${String(args.toolName)}`, tool_input: (args.arguments as Record<string, unknown>) ?? {} };
    }
    default:
      return { tool_name: name, tool_input: args };
  }
}

export function matches(matcher: string | undefined, value: string): boolean {
  if (!matcher) return true;
  try {
    return new RegExp(`^(?:${matcher})$`).test(value);
  } catch {
    return matcher === value;
  }
}

const quoted = (part: string) => `'${part.replace(/'/g, `'\\''`)}'`;

/** What a hook said: by its exit code, or as JSON on its output. */
export function readAnswer(event: string, result: { exitCode: number; stdout: string; stderr: string }): HookOutcome {
  const { exitCode, stdout, stderr } = result;
  // Only this code means stop. Any other failure is the hook's own trouble.
  if (exitCode === 2) return { stop: stderr.trim().slice(0, MAX_NOTE) || 'It gave no reason.', notes: [] };
  if (exitCode !== 0) return { notes: [] };
  const text = stdout.trim();
  let data: Record<string, unknown> | undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
  } catch {
    // Plain words, not JSON.
  }
  // Plain words reach the model only at these two moments.
  if (!data) return { notes: text && /^(SessionStart|UserPromptSubmit)$/.test(event) ? [text.slice(0, MAX_NOTE)] : [] };
  const own = (data.hookSpecificOutput ?? {}) as Record<string, unknown>;
  const reason = String(own.permissionDecisionReason ?? data.reason ?? data.stopReason ?? 'It gave no reason.').slice(0, MAX_NOTE);
  const note = own.additionalContext ?? data.additionalContext ?? data.additional_context;
  const notes = typeof note === 'string' && note.trim() ? [note.slice(0, MAX_NOTE)] : [];
  if (own.permissionDecision === 'deny' || data.decision === 'block' || (data.continue === false && event !== 'Stop')) return { stop: reason, notes };
  if (own.permissionDecision === 'ask') return { ask: reason, notes };
  return { notes };
}

async function runOne(hook: Hook & { plugin: string; id: string }, input: object, root: string | null, settings: AppSettings, signal?: AbortSignal): Promise<HookOutcome> {
  if (!sandboxAvailable()) throw new Error('Executable plugin hooks require a supported command sandbox.');
  const event = hook.event;
  const own = dataOf(hook.id);
  fs.mkdirSync(own, { recursive: true });
  const places = { CLAUDE_PLUGIN_ROOT: folderOf(hook.id), PLUGIN_ROOT: folderOf(hook.id), CLAUDE_PLUGIN_DATA: own, PLUGIN_DATA: own, CLAUDE_PROJECT_DIR: root ?? own };
  const fill = (part: string) => part.replace(/\$\{?(CLAUDE_PLUGIN_ROOT|CLAUDE_PLUGIN_DATA|CLAUDE_PROJECT_DIR|PLUGIN_ROOT|PLUGIN_DATA)\b\}?/g, (_all, name: keyof typeof places) => places[name]);
  // With a list of arguments nothing is left to the shell to read.
  const command = hook.args ? [hook.command, ...hook.args].map((part) => quoted(fill(part))).join(' ') : hook.command;
  const access = commandAccess(settings, { command: `${hook.plugin}, ${event}`, network: false, by: 'Plugin', always: true, signal });
  const result = await executeCommand(root ?? own, command, hook.seconds, { ...access, input: JSON.stringify(input), env: places, writable: [own] });
  return readAnswer(event, result);
}

/** Runs every hook for one moment, one after the other. */
export async function runHooks(
  event: string,
  options: { conversation: Pick<Conversation, 'id' | 'workspacePath'>; settings: AppSettings; value?: string; input?: object; signal?: AbortSignal; onStart?: (plugin: string) => void },
): Promise<HookOutcome> {
  const outcome: HookOutcome = { notes: [] };
  const { conversation, settings, value = '', input, signal } = options;
  for (const hook of activeHooks(event)) {
    if (signal?.aborted) break;
    if (!matches(hook.matcher, value)) continue;
    if (!sandboxAvailable()) {
      outcome.notes.push(`[The hooks of ${hook.plugin} did not run because executable hooks require a supported command sandbox.]`);
      continue;
    }
    if (!hooksUnchanged(hook.id)) {
      outcome.notes.push(`[The hooks of ${hook.plugin} did not run, because its files changed. The user can switch them on again under Plugins.]`);
      continue;
    }
    options.onStart?.(hook.plugin);
    let said: HookOutcome;
    try {
      said = await runOne(hook, { session_id: conversation.id, transcript_path: '', cwd: conversation.workspacePath ?? dataOf(hook.id), permission_mode: 'default', hook_event_name: event, ...input }, conversation.workspacePath, settings, signal);
    } catch (error) {
      console.error(`A hook of ${hook.plugin} did not run:`, error);
      continue;
    }
    outcome.notes.push(...said.notes.map((note) => `[From the plugin ${hook.plugin}]\n${note}`));
    outcome.ask ??= said.ask && `The plugin ${hook.plugin} wants you to decide: ${said.ask}`;
    if (said.stop) return { ...outcome, stop: `The plugin ${hook.plugin} stopped this: ${said.stop}` };
  }
  return outcome;
}

export const hasHooks = (event: string) => activeHooks(event).length > 0;
