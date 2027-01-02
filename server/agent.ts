import { selectDomainSkills } from '../shared/domainSkills.js';
import { selectNativePacks } from '../shared/nativeSkillPacks.js';
import { deviceLoad } from './system.js';
import { projectPrivacy } from './projectPrivacy.js';
import { connectorScopeDigest, connectorTarget, connectorScopeMatches } from './approvalScope.js';
import { effectiveWorkload } from '../shared/workload.js';
import { assessCommandRisk } from './risk.js';
import { cloudProviderOf } from '../shared/models.js';
import { leavesComputer } from './limits.js';
import { contextFor, shortenOldResults } from './contextSize.js';
import { guidesForModel, readGuides } from './guides.js';
import { findWrittenCalls, RepeatGuard } from './toolCalls.js';
import {planAllows,projectContext} from './context.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  PluginItem,
  AppSettings,
  ChatMessage,
  Conversation,
  SpeedSample,
  StreamEvent,
  MemoryItem,
  PlanStep,
  ToolCallRecord,
  ToolName,
  WebSource,
} from '../shared/types.js';
import { store } from './store.js';
import { sandboxAvailable } from './sandbox.js';
import { hybridRagSearch, type SemanticRagHit } from './embeddings.js';
import { recordAnswer, recordWork } from './analytics.js';
import { markOutside, OUTSIDE_RULE, outsideReason, resultForModel } from './outside.js';
import { callConnector, connectorTools } from './connectors.js';
import { findJob, newOutput, startJob, waitForJob, type Job } from './jobs.js';
import { helpersFor, readJobs, runHelpers } from './helpers.js';
import { handsFor, handsRecord, isHands, runHands, takePicture } from './hands.js';
import { memoriesFor } from './memory.js';
import { fetchPageText, searchWeb } from './web.js';
import { researchQueryForTurn } from './connectedResearch.js';
import { hasHooks, runHooks, toolForHook } from './hooks.js';
import { PLUGINS_DIR } from './plugins.js';
import { isAllowed, mayAlwaysRun, mayRunAlone } from './rules.js';
import { readSkill, skillTool } from './skills.js';
import {
  buildProviderMessages,
  streamProviderChat,
  type ProviderMessage,
  type ProviderToolSpec,
} from './providers.js';
import {
  applyFileDelete,
  applyFileWrite,
  listWorkspaceTree,
  previewFileDelete,
  previewFileWrite,
  readEditableFile,
  readWorkspaceLines,
  replaceExact,
  resolveSafePath,
  suggestTestCommand,
  isInside,
  READ_CHUNK_CHARS,
  searchWorkspaceFiles,
} from './workspace.js';


export const AGENT_TOOL_SPECS: ProviderToolSpec[] = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List files and directories inside the attached project workspace (safe read-only).',
      parameters: {
        type: 'object',
        properties: {
          subPath: {
            type: 'string',
            description: 'Optional relative subdirectory inside the workspace. Omit for workspace root.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description:
        'Read lines of a UTF-8 text file inside the attached workspace (safe read-only). The result states which lines it contains. For longer files, read the next part with startLine.',
      parameters: {
        type: 'object',
        required: ['path'],
        properties: {
          path: { type: 'string', description: 'Relative path inside the workspace.' },
          startLine: { type: 'integer', description: 'First line to read, counted from 1.' },
          endLine: { type: 'integer', description: 'Last line to read.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_files',
      description: 'Case-insensitive text search across files inside the attached project workspace.',
      parameters: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string', description: 'Search string to find across project files.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Search the live public web for up-to-date docs, libraries, news, and solutions (safe read-only).',
      parameters: {
        type: 'object',
        required: ['query'],
        properties: {
          query: { type: 'string', description: 'Concise web search query.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fetch_url',
      description: 'Fetch readable text from a public http/https URL (blocks local/private network addresses).',
      parameters: {
        type: 'object',
        required: ['url'],
        properties: {
          url: { type: 'string', description: 'Public http or https URL to inspect.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_plan',
      description:
        'Show the user your list of steps for a task with several parts. Send the whole list each time a step starts or ends.',
      parameters: {
        type: 'object',
        required: ['steps'],
        properties: {
          steps: {
            type: 'array',
            items: {
              type: 'object',
              required: ['title', 'state'],
              properties: {
                title: { type: 'string', description: 'A few plain words.' },
                state: { type: 'string', enum: ['todo', 'doing', 'done'] },
              },
            },
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description:
        'Propose replacing an exact passage in an existing file. Prefer this for every change to an existing file. The user reviews the diff.',
      parameters: {
        type: 'object',
        required: ['path', 'oldText', 'newText'],
        properties: {
          path: { type: 'string', description: 'Relative path inside the workspace.' },
          oldText: {
            type: 'string',
            description: 'Exact current text, including indentation. It must appear once unless replaceAll is true.',
          },
          newText: { type: 'string', description: 'Text to put in its place.' },
          replaceAll: { type: 'boolean', description: 'Replace every occurrence.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description:
        'Propose creating a file, or replacing a short file completely. The user reviews the diff.',
      parameters: {
        type: 'object',
        required: ['path', 'content'],
        properties: {
          path: { type: 'string', description: 'Relative path inside the workspace.' },
          content: { type: 'string', description: 'Full new file content.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_file',
      description:
        'Propose deleting a single file inside the attached workspace. Always pauses for user approval.',
      parameters: {
        type: 'object',
        required: ['path'],
        properties: {
          path: { type: 'string', description: 'Relative path inside the workspace.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description:
        'Propose running a shell command in the attached workspace root. Always pauses for user approval before executing.',
      parameters: {
        type: 'object',
        required: ['command'],
        properties: {
          command: { type: 'string', description: 'Exact zsh command to run in the workspace directory.' },
          reason: { type: 'string', description: 'Short explanation of why this command is needed.' },
          network: {
            type: 'boolean',
            description: 'Set true only when the command must reach the internet, such as installing packages.',
          },
          background: {
            type: 'boolean',
            description: 'Set true for something that keeps running, such as a server. You get its first output and an id.',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'check_command',
      description: 'See the new output of a command that still runs, and whether it has ended. Waits up to wait_seconds for it to end.',
      parameters: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'The id that run_command gave.' },
          wait_seconds: { type: 'number', description: 'How long to wait, from 0 to 300. Use a long wait for a long job instead of many short ones.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'stop_command',
      description: 'Stop a command that still runs. Stop servers that you started when you no longer need them.',
      parameters: { type: 'object', required: ['id'], properties: { id: { type: 'string', description: 'The id that run_command gave.' } } },
    },
  },
];

/** What a chat has to be about before the instructions of a built-in plugin are sent. The person's own are always sent. */
const PLUGIN_TOPICS: Record<string, RegExp> = {
  'plugin-canvas-designer': /website|web ?page|landing|dashboard|html|prototype|visuali[sz]|animation|\bui\b|\bapp\b/i,
  'plugin-data-analyst': /\bcsv\b|json|\bdata\b|spreadsheet|chart|graph|statistic|trend|table/i,
  'plugin-security-guard': /\bcode\b|security|login|password|\bapi\b|server|database|function|script/i,
  'plugin-fullstack-web': /web ?app|react|typescript|frontend|backend|full.?stack|website/i,
  'plugin-game-dev': /\bgame|animation|canvas|sprite/i,
  'plugin-deep-research': /research|report|sources|evidence|compare|market/i,
  'plugin-code-reviewer': /review|audit|\bbugs?\b|refactor/i,
  'plugin-writing-polish': /write|essay|email|letter|article|blog|story|rewrite|caption|draft|proofread/i,
  'plugin-sql-schema': /\bsql\b|database|schema|postgres|sqlite|\bquery\b|migration/i,
};
const pluginFits = (plugin: PluginItem, said: string) => !plugin.builtin || (PLUGIN_TOPICS[plugin.id]?.test(said) ?? true);

function buildSystemPrompt(
  settings: AppSettings,
  conv: Conversation,
  superpowerPrompt?: string,
  webSources?: WebSource[],
  userQuery = '',
  ragHitsOverride?: SemanticRagHit[],
  connectors = false,
  memories: MemoryItem[] = [],
  said = userQuery,
  handsRules = '',
): string {
  const project = settings.projects?.find(item => item.id === conv.projectId);
  const bot = store.getExtras().bots.find((item) => item.id === conv.botId);
  const base = [settings.systemPrompt.trim(), bot && `You are now “${bot.name}”. These instructions come before the ones above:\n${bot.instructions}`, projectContext(project,userQuery??'',Math.min(6000,settings.contextLimit)), project && 'Project: ' + project.name + '\n' + project.instructions]
    .filter(Boolean).join('\n\n');
  const memoryBlock =
    memories.length > 0
      ? [
          '',
          '=== LEARNED USER MEMORY (PRIVATE LOCAL CONTEXT) ===',
          ...memories.map((m) => `- [${m.category}] ${m.text}`),
          'Use these preferences naturally without repeating them back verbatim.',
        ].join('\n')
      : '';
  const ragHits = ragHitsOverride ?? (userQuery ? store.searchKnowledgeChunks(userQuery, 3).map((h) => ({ ...h, mode: 'keyword' as const })) : []);
  const ragBlock =
    ragHits.length > 0
      ? [
          '',
          '=== LOCAL KNOWLEDGE BASE (HYBRID SEMANTIC + KEYWORD RAG) ===',
          ...ragHits.map((h) => `[Doc: ${h.title} · ${h.mode}]\n${h.snippet}`),
          'Reference matching facts using [Doc: title]. Do not invent details outside these excerpts.',
        ].join('\n')
      : '';
  const activePluginInstructions = store
    .getPlugins()
    .filter((p) => p.enabled && p.instruction?.trim() && pluginFits(p, said))
    .map((p) => `- [${p.name}] ${p.instruction!.trim()}`);
  const pluginsBlock =
    activePluginInstructions.length > 0
      ? `\n\n=== ACTIVE LOCAL PLUGINS & SKILLS ===\n${activePluginInstructions.join('\n')}`
      : '';
  const sourcesBlock =
    webSources && webSources.length > 0
      ? [
          '',
          '=== LIVE WEB RESEARCH SOURCES ===',
          markOutside(webSources.map((s, i) => `[${i + 1}] ${s.title} (${s.domain})\nURL: ${s.url}\nSnippet: ${s.snippet}`).join('\n')),
          'Cite sources inline like [1], [2] when using facts from these snippets. Never invent URLs or claim details not present in the snippet.',
        ].join('\n')
      : '';
  // A long skill may take two fifths of what the model can see.
  const disciplines=superpowerPrompt?.trim()?[]:[...selectNativePacks(userQuery),...selectDomainSkills(userQuery)].slice(0,2);
  const disciplineInstructions=disciplines.length?disciplines.map(s=>`[U1 built-in • ${s.label}] ${s.instruction}`).join('\n'):'';
  const skillText=superpowerPrompt?.trim()||disciplineInstructions;
  const superpowerBlock = skillText ? `\n\n${clipForModel(skillText, (settings.contextLimit || 8192) * 1.6)}` : '';
  const pluginNotes = conv.pluginNotes ? `\n\n=== FROM PLUGINS ===\n${clipForModel(conv.pluginNotes, (settings.contextLimit || 8192) * 0.8)}` : '';
  // A fifth of the context at most, at about four characters a token.
  const guides = conv.workspacePath
    ? guidesForModel(readGuides(conv.workspacePath), Math.min(32_000, (settings.contextLimit || 8192) * 0.8))
    : '';
  if(conv.mode==='plan'){
    return [base,memoryBlock,ragBlock,superpowerBlock,pluginNotes,guides,
      'Read-only planning. Inspect relevant files if available. Return a concrete proposed sequence, affected files, tradeoffs and verification steps. Wait for the user to switch to Agent for implementation. Never claim to have made changes.',
      conv.workspacePath?'Folder: '+conv.workspacePath:'No project folder is attached.'].join('\n');
  }
  if (conv.mode !== 'agent' || !conv.workspacePath) {
    const access = connectors
      ? 'You have no access to files on this computer, except through the connector tools you are given. Use those tools when they help. The user may be asked before each one runs.'
      : 'Workspace folder access is currently OFF. Do not claim to have read or modified local files.';
    return `${base}\n${OUTSIDE_RULE}${memoryBlock}${ragBlock}${pluginsBlock}${sourcesBlock}${superpowerBlock}${pluginNotes}\n\n${access}${handsRules && `\n\n${handsRules}`}`;
  }
  return [
    base,
    OUTSIDE_RULE,
    memoryBlock,
    ragBlock,
    pluginsBlock,
    sourcesBlock,
    superpowerBlock,
    pluginNotes,
    guides,
    '',
    '=== LOCAL WORKSPACE AGENT MODE ===',
    `Attached workspace root: ${conv.workspacePath}`,
    'Your file tools work only inside this workspace:',
    '- list_files, read_file, search_files (read-only inspection)',
    '- edit_file, write_file, delete_file, run_command (the user reviews changes and commands)',
    `A command that takes over ${settings.commandTimeoutSec} seconds goes on in the background. Wait for it with check_command, and never start it twice.`,
    `Commands run ${(settings.commandSandbox || settings.blockOutside) && sandboxAvailable() ? 'in a sandbox that can write only to this workspace and has no network unless you set network' : 'with the full access of the user account'}.`,
    '- update_plan (shows the user your steps; use it for tasks with three or more steps)',
    'Rules:',
    '1. Always inspect existing files with list_files/read_file/search_files before proposing edits.',
    '2. Change existing files with edit_file. Use write_file for new files, with complete content and no placeholders.',
    'Results marked PARTIAL do not show the whole file.',
    'When the user writes @ before a path, such as @src/app.ts, it is a file or folder in this workspace. Read it first.',
    '3. Keep edits minimal and clearly explain what you are proposing.',
    '4. Never invent tool outputs or claim a write/command succeeded before seeing its result.',
    '5. After your last change, run the tests or another check. End by saying what changed, what passed and what you did not check.',
    ...(handsRules ? ['', handsRules] : []),
  ].join('\n');
}

/** Skills of plugins point to their own files, which a model may read but never change. */
function readRoot(root: string, file: unknown): string {
  const wanted = String(file ?? '');
  return path.isAbsolute(wanted) && fs.existsSync(PLUGINS_DIR) && isInside(PLUGINS_DIR, path.resolve(wanted)) && !isInside(path.join(PLUGINS_DIR, 'data'), path.resolve(wanted)) ? PLUGINS_DIR : root;
}

function summarizeTree(nodes: ReturnType<typeof listWorkspaceTree>, indent = 0): string {
  const lines: string[] = [];
  for (const n of nodes) {
    lines.push(`${'  '.repeat(indent)}${n.type === 'directory' ? '📁' : '📄'} ${n.path}`);
    if (n.children?.length && lines.length < 180) {
      lines.push(summarizeTree(n.children, indent + 1));
    }
    if (lines.length >= 180) break;
  }
  return lines.join('\n');
}

/** Applies one proposal to a file's text. Both edit tools share this path for review and saving. */
function proposedContent(name: ToolName, args: Record<string, unknown>, current: string | undefined): string {
  if (name === 'edit_file') {
    if (current === undefined) throw new Error('The file does not exist. Create it with write_file.');
    return replaceExact(current, String(args.oldText ?? ''), String(args.newText ?? ''), args.replaceAll === true);
  }
  if (typeof args.content !== 'string') throw new Error('write_file needs the complete file content.');
  if (current && current.length > READ_CHUNK_CHARS) {
    throw new Error('This file is too long to replace in one step. Use edit_file to change the parts you need.');
  }
  return args.content;
}

/**
 * The file as it will be once earlier proposals in the same answer are approved. Later edits to
 * the same file are then reviewed, and applied, on top of them.
 */
function contentAfterPending(root: string, file: string, messageId: string): string | undefined {
  const { relPath } = resolveSafePath(root, file, { allowMissing: true });
  let content = readEditableFile(root, file);
  const earlier = store
    .getPendingApprovals()
    .filter((item) => item.messageId === messageId && item.targetPath === relPath)
    .reverse();
  for (const item of earlier) {
    content = item.name === 'delete_file' ? undefined : proposedContent(item.name, item.args, content);
  }
  return content;
}

/**
 * Whether "accept edits" covers a file. Hidden files often run code by themselves (Git hooks,
 * editor tasks), so they always ask. An edit also waits when an earlier action is still waiting.
 */
function canAutoEdit(relPath: string, messageId: string): boolean {
  if (relPath.split(/[\\/]/).some((part) => part.startsWith('.'))) return false;
  return !store.getPendingApprovals().some((item) => item.messageId === messageId);
}

/** Shortens tool output for the model and always says when something is missing. */
export function clipForModel(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n[Output cut: ${text.length - limit} more characters are not shown.]`;
}

export function createToolRecord(
  conv: Conversation,
  messageId: string,
  name: ToolName,
  args: Record<string, unknown>,
  settings: AppSettings,
): ToolCallRecord {
  const workspaceRoot = conv.workspacePath;
  const id = crypto.randomUUID();
  const base: ToolCallRecord = {
    id,
    conversationId: conv.id,
    messageId,
    name,
    args,
    status: 'running',
    requiresApproval: false,
    cwd:workspaceRoot??undefined,
    riskLevel: 'safe',
    summary: name,
    createdAt: Date.now(),
  };

  if (name === 'ask_helpers') {
    const jobs = readJobs(args.jobs);
    return { ...base, summary: jobs.length ? `${jobs.length} ${jobs.length === 1 ? 'helper' : 'helpers'}: ${jobs.map((job) => job.title).join(', ')}` : 'Helpers' };
  }
  if (name === 'web_search') {
    const query = String(args.query ?? '').trim();
    return {
      ...base,
      summary: `Web search "${query.slice(0, 60)}"`,
      requiresApproval: true,
      status: 'pending_approval',
      riskReasons: ['Review the exact query before it is sent to a search provider.'],
      riskLevel: 'safe',
    };
  }
  if (name === 'mcp_call') {
    const server = store.getMcpServers().find((item) => item.id === args.serverId);
    const toolName = String(args.toolName);
    const wary = outsideReason(conv, name, args);
    const allowed = (server?.allowed?.includes(toolName) ?? false) && !wary;
    return {
      ...base,
      riskReasons: wary ? [wary] : undefined,
      connectorScopeDigest: server ? connectorScopeDigest(server) : undefined,
      connectorTarget: server ? connectorTarget(server) : undefined,
      summary: `${server?.name ?? 'Connector'}: ${toolName}`,
      requiresApproval: !allowed,
      status: allowed ? 'running' : 'pending_approval',
      riskLevel: 'modify',
    };
  }

  if (name === 'fetch_url') {
    const url = String(args.url ?? '').trim();
    const wary = outsideReason(conv, name, args);
    const ask = settings.askBeforeRead || Boolean(wary);
    return {
      ...base,
      // The whole address, because the end of it is what matters.
      summary: wary ? `Read URL ${url.slice(0, 500)}` : `Read URL ${url.slice(0, 64)}`,
      riskReasons: wary ? [wary] : undefined,
      requiresApproval: ask,
      status: ask ? 'pending_approval' : 'running',
      riskLevel: 'safe',
    };
  }

  if (isHands(name)) return handsRecord(base, settings);

  if (name === 'use_skill') {
    return { ...base, summary: `Skill: ${String(args.name ?? '').slice(0, 80)}` };
  }

  if (!workspaceRoot) {
    return {
      ...base,
      status: 'failed',
      error: 'No workspace folder is attached.',
      summary: `${name} (blocked — no workspace attached)`,
    };
  }

  try {
    if (name === 'list_files') {
      const subPath = typeof args.subPath === 'string' ? args.subPath : '';
      return {
        ...base,
        targetPath: subPath || '.',
        summary: `List ${subPath || 'workspace root'}`,
        requiresApproval: settings.askBeforeRead,
        status: settings.askBeforeRead ? 'pending_approval' : 'running',
        riskLevel: 'safe',
      };
    }
    if (name === 'read_file') {
      const rel = String(args.path ?? '');
      return {
        ...base,
        targetPath: rel,
        summary: `Read ${rel}`,
        requiresApproval: settings.askBeforeRead,
        status: settings.askBeforeRead ? 'pending_approval' : 'running',
        riskLevel: 'safe',
      };
    }
    if (name === 'search_files') {
      const query = String(args.query ?? '');
      return {
        ...base,
        summary: `Search "${query}"`,
        requiresApproval: settings.askBeforeRead,
        status: settings.askBeforeRead ? 'pending_approval' : 'running',
        riskLevel: 'safe',
      };
    }
    if (name === 'write_file' || name === 'edit_file') {
      const rel = String(args.path ?? '');
      const current = contentAfterPending(workspaceRoot, rel, messageId);
      const preview = previewFileWrite(workspaceRoot, rel, proposedContent(name, args, current), current);
      const auto = conv.autoEdits === true && canAutoEdit(preview.relPath, messageId);
      return {
        ...base,
        targetPath: preview.relPath,
        isNewFile: preview.isNewFile,
        diff: preview.diff,
        summary: `${preview.isNewFile ? 'Create' : 'Edit'} ${preview.relPath}`,
        requiresApproval: !auto,
        status: auto ? 'running' : 'pending_approval',
        riskLevel: 'modify',
      };
    }
    if (name === 'delete_file') {
      const rel = String(args.path ?? '');
      const preview = previewFileDelete(workspaceRoot, rel);
      return {
        ...base,
        targetPath: preview.relPath,
        diff: preview.diff,
        summary: `Delete ${preview.relPath}`,
        requiresApproval: true,
        status: 'pending_approval',
        riskLevel: 'danger',
        riskReasons: ['Permanently deletes a file from disk'],
      };
    }
    if (name === 'check_command' || name === 'stop_command') {
      const job = findJob(String(args.id ?? ''));
      // A chat only reaches the commands that it started.
      if (!job || job.conversationId !== conv.id) throw new Error('No command with this id. Use the id that run_command gave.');
      return { ...base, command: job.command, summary: `${name === 'check_command' ? 'Check' : 'Stop'}: ${job.command.slice(0, 60)}`, requiresApproval: false, status: 'running' };
    }
    if (name === 'run_command') {
      const command = String(args.command ?? '').trim();
      if (!command) throw new Error('The command is empty.');
      const risk = assessCommandRisk(command);
      const canAlways = mayAlwaysRun(command, args.network === true, settings);
      // An edit of the same step that still waits could change what the command does.
      const allowed = canAlways && (isAllowed(workspaceRoot, command) || (conv.autoRun === true && mayRunAlone(command))) && !store.getPendingApprovals().some((item) => item.messageId === messageId);
      return {
        ...base,
        command,
        cwd: workspaceRoot,
        summary: args.reason ? String(args.reason) : `Run: ${command.slice(0, 60)}`,
        requiresApproval: !allowed,
        status: allowed ? 'running' : 'pending_approval',
        canAlways: (canAlways && !allowed) || undefined,
        network: args.network === true,
        riskLevel: risk.riskLevel,
        riskReasons:
          (settings.commandSandbox || settings.blockOutside) && sandboxAvailable()
            ? risk.riskReasons
            : [...risk.riskReasons, 'Runs with the full access of your account, outside a sandbox'],
      };
    }
    return {
      ...base,
      status: 'failed',
      error: `Unknown tool: ${name}`,
      summary: `Unknown tool ${name}`,
    };
  } catch (err) {
    return {
      ...base,
      status: 'failed',
      error: err instanceof Error ? err.message : String(err),
      summary: `${name} failed validation`,
    };
  }
}

/** What the model and the person see of a command: its new output, and how it ended or that it goes on. */
function jobResult(job: Job): Pick<ToolCallRecord, 'status' | 'result' | 'exitCode' | 'error'> {
  const output = newOutput(job);
  if (job.exitCode === undefined) {
    return {
      status: 'completed',
      result: `${output || '(no output yet)'}\n\n[Still running after ${Math.round((Date.now() - job.startedAt) / 1000)} seconds. Its id is ${job.id}. Use check_command to see more, or stop_command to end it.]`,
    };
  }
  return {
    status: job.exitCode === 0 ? 'completed' : 'failed',
    result: `${output || '(no output)'}${job.stopped ? '\n\n[Stopped]' : ''}`,
    exitCode: job.exitCode,
    error: job.exitCode !== 0 ? (job.stopped ? 'It was stopped.' : `Exited with code ${job.exitCode}`) : undefined,
  };
}

/** Runs one step, then the hooks of plugins that look at finished steps. */
export async function executeToolRecord(
  record: ToolCallRecord,
  workspaceRoot: string,
  settings: AppSettings,
  signal?: AbortSignal,
): Promise<ToolCallRecord> {
  const done = await executeStep(record, workspaceRoot, settings, signal);
  if (done.status !== 'completed' || signal?.aborted || !hasHooks('PostToolUse')) return done;
  const root = workspaceRoot || null;
  const tool = toolForHook(done, root);
  const said = await runHooks('PostToolUse', {
    conversation: { id: record.conversationId, workspacePath: root },
    settings,
    value: tool.tool_name,
    input: { ...tool, tool_response: { output: (done.result ?? '').slice(0, 50_000) } },
    signal,
  });
  const notes = [...said.notes, ...(said.stop ? [said.stop] : [])];
  return notes.length ? { ...done, result: `${done.result ?? ''}\n\n${notes.join('\n\n')}` } : done;
}

async function executeStep(
  record: ToolCallRecord,
  workspaceRoot: string,
  settings: AppSettings,
  signal?: AbortSignal,
): Promise<ToolCallRecord> {
  const start = Date.now();
  try {
    if(record.cwd && record.cwd!==workspaceRoot)throw new Error('Workspace changed. Request a new proposal.');
    if(record.name==='write_file'||record.name==='edit_file'||record.name==='delete_file'){
      const file=String(record.args.path??'');
      const preview=record.name!=='delete_file'?previewFileWrite(workspaceRoot,file,proposedContent(record.name,record.args,readEditableFile(workspaceRoot,file))):previewFileDelete(workspaceRoot,file);
      if(preview.relPath!==record.targetPath||preview.diff!==record.diff)throw new Error('The file changed after review. Request a fresh diff.');
    }
    if (record.name === 'list_files') {
      const sub = typeof record.args.subPath === 'string' ? record.args.subPath : '';
      const tree = listWorkspaceTree(readRoot(workspaceRoot, sub), sub, 3, 220);
      const result = summarizeTree(tree) || '(empty directory)';
      return { ...record, status: 'completed', result, durationMs: Date.now() - start, resolvedAt: Date.now() };
    }
    if (record.name === 'read_file') {
      const line = (value: unknown) => (value === undefined || value === null ? undefined : Number(value));
      const file = readWorkspaceLines(
        readRoot(workspaceRoot, record.args.path),
        String(record.args.path ?? ''),
        line(record.args.startLine),
        line(record.args.endLine),
      );
      return {
        ...record,
        status: 'completed',
        summary: file.partial ? `Read ${file.path}, lines ${file.start}-${file.end} of ${file.total}` : record.summary,
        result: `File: ${file.path} (${file.note})\n\n${file.text}`,
        durationMs: Date.now() - start,
        resolvedAt: Date.now(),
      };
    }
    if (record.name === 'search_files') {
      const { matches, incomplete } = searchWorkspaceFiles(workspaceRoot, String(record.args.query ?? ''), 50);
      const found = matches.map((m) => `${m.path}:${m.line}: ${m.snippet}`).join('\n') || 'No matches found.';
      const result = incomplete ? `${found}\n\nThis is not the whole answer: ${incomplete}.` : found;
      return { ...record, status: 'completed', result, durationMs: Date.now() - start, resolvedAt: Date.now() };
    }
    if (record.name === 'use_skill') {
      const skill = readSkill({ workspacePath: workspaceRoot || null }, String(record.args.name ?? ''));
      return { ...record, status: 'completed', result: skill.text, durationMs: Date.now() - start, resolvedAt: Date.now() };
    }
    if (record.name === 'web_search') {
      if(settings.blockOutside || !settings.webResearchEnabled)throw new Error('Web research is disabled for this chat.');
      const q = String(record.args.query ?? '').trim();
      const found = await searchWeb(q, 5);
      const result = found.sources.length
        ? found.sources
            .map((s, i) => `[${i + 1}] ${s.title}\n${s.url}\n${s.snippet}`)
            .join('\n\n')
        : 'No web results found.';
      return {
        ...record,
        status: 'completed',
        result: found.warning ? `${found.warning}\n\n${result}` : result,
        durationMs: Date.now() - start,
        resolvedAt: Date.now(),
      };
    }
    if (record.name === 'mcp_call') {
      const server = store.getMcpServers().find(item => item.id === record.args.serverId);
      if (!connectorScopeMatches(record, server)) throw new Error('Connector configuration changed or is disabled. Request a new action.');
      const input = record.args.arguments as Record<string, unknown>;
      const result = await callConnector(String(record.args.serverId), String(record.args.toolName), input, signal);
      return { ...record, status: 'completed', result, durationMs: Date.now() - start, resolvedAt: Date.now() };
    }
    if (isHands(record.name)) {
      const model = store.getConversation(record.conversationId)?.model ?? settings.defaultModel;
      const result = await runHands(record, settings, model, signal);
      return { ...record, status: 'completed', result, durationMs: Date.now() - start, resolvedAt: Date.now() };
    }
    if (record.name === 'fetch_url') {
      if(settings.blockOutside || !settings.webResearchEnabled)throw new Error('Web research is disabled for this chat.');
      const page = await fetchPageText(String(record.args.url ?? ''), 6500);
      return {
        ...record,
        status: 'completed',
        result: `Title: ${page.title}\nURL: ${page.url}${page.truncated ? ' (truncated)' : ''}\n\n${page.text}`,
        durationMs: Date.now() - start,
        resolvedAt: Date.now(),
      };
    }
    if (record.name === 'write_file' || record.name === 'edit_file') {
      const res = applyFileWrite(
        workspaceRoot,
        String(record.args.path ?? ''),
        proposedContent(
          record.name,
          record.args,
          readEditableFile(workspaceRoot, String(record.args.path ?? '')),
        ),
      );
      recordWork('edit', true);
      return {
        ...record,
        status: 'completed',
        targetPath: res.relPath,
        result: `Saved ${res.relPath} (${res.bytesWritten} bytes).`,
        durationMs: Date.now() - start,
        resolvedAt: Date.now(),
      };
    }
    if (record.name === 'delete_file') {
      const res = applyFileDelete(workspaceRoot, String(record.args.path ?? ''));
      recordWork('edit', true);
      return {
        ...record,
        status: 'completed',
        targetPath: res.relPath,
        result: `Deleted ${res.relPath}.`,
        durationMs: Date.now() - start,
        resolvedAt: Date.now(),
      };
    }
    if (record.name === 'run_command') {
      const cmd = String(record.args.command ?? '');
      const job = startJob(settings, {
        root: fs.realpathSync(workspaceRoot),
        command: cmd,
        network: record.network === true,
        by: 'Agent',
        conversationId: record.conversationId,
      });
      // A slow command isn't cut off. It goes on in the background, and the model can look at it again.
      await waitForJob(job, (record.args.background === true ? 3 : settings.commandTimeoutSec) * 1000, signal);
      if (signal?.aborted && job.exitCode === undefined) {
        job.controller.abort();
        await job.finished;
      }
      if (job.exitCode !== undefined) recordWork('command', job.exitCode === 0);
      return { ...record, ...jobResult(job), jobId: job.id, durationMs: Date.now() - start, resolvedAt: Date.now() };
    }
    if (record.name === 'check_command' || record.name === 'stop_command') {
      const job = findJob(String(record.args.id));
      if (!job) throw new Error('That command is no longer listed.');
      if (record.name === 'stop_command') {
        job.controller.abort();
        await waitForJob(job, 5000);
        return { ...record, status: 'completed', result: `Stopped.\n${newOutput(job)}`.trim(), durationMs: Date.now() - start, resolvedAt: Date.now() };
      }
      const seconds = Math.max(0, Math.min(300, Number(record.args.wait_seconds) || 0));
      await waitForJob(job, seconds * 1000, signal);
      return { ...record, ...jobResult(job), durationMs: Date.now() - start, resolvedAt: Date.now() };
    }
    return {
      ...record,
      status: 'failed',
      error: `Unsupported tool: ${record.name}`,
      durationMs: Date.now() - start,
      resolvedAt: Date.now(),
    };
  } catch (err) {
    return {
      ...record,
      status: 'failed',
      error: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - start,
      resolvedAt: Date.now(),
    };
  }
}

const UNATTENDED_TOOLS = new Set<ToolName>(['list_files', 'read_file', 'search_files', 'edit_file', 'write_file', 'delete_file']);

/** Checks the list that a model sent. Models sometimes send it as text. */
export function readPlan(value: unknown): PlanStep[] | undefined {
  let list = value;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(list)) return undefined;
  const steps = list.slice(0, 20).flatMap((item): PlanStep[] => {
    const title = typeof item?.title === 'string' ? item.title.trim().slice(0, 120) : '';
    return title ? [{ title, state: item.state === 'done' || item.state === 'doing' ? item.state : 'todo' }] : [];
  });
  return steps.length ? steps : undefined;
}

const CHECKS =
  /\b(?:test|tests|spec|check|typecheck|type-check|lint|build|compile|verify|validate)\b|\b(?:tsc|jest|vitest|pytest|mypy|ruff|eslint|playwright|rspec|phpunit|xcodebuild|py_compile)\b|--check\b|(?:^|[\s;&])(?:node|python3?|ruby|php|bash|zsh|sh)\s+(?:-\w+\s+)?[\w./-]+\.\w+/;

/** Only a test, a build or a run of the program shows that a change works. Listing a folder doesn't. */
export const isCheck = (command: string) =>
  command.split(/&&|\|\||[;|\n]/).some((part) => !/^\s*(?:ls|cat|echo|printf|cd|pwd|grep|rg|find|head|tail|wc|git|mkdir|touch|rm|cp|mv)\b/.test(part) && CHECKS.test(part));

/** The project's test command, if nothing tested the last change. */
function missingCheck(conversation: Conversation): string | false {
  const start = conversation.messages.findLastIndex((message) => message.role === 'user');
  const calls = conversation.messages.slice(start + 1).flatMap((message) => message.toolCalls ?? []);
  const lastChange = calls.findLastIndex((call) => ['write_file', 'edit_file', 'delete_file'].includes(call.name) && call.status === 'completed');
  if (lastChange < 0 || calls.slice(lastChange + 1).some((call) => call.name === 'run_command' && isCheck(call.command ?? ''))) return false;
  return suggestTestCommand(conversation.workspacePath!) || false;
}

/** Runs a command until it ends, for a check whose result decides what happens next. */
async function runToEnd(record: ToolCallRecord, root: string, settings: AppSettings, signal: AbortSignal): Promise<ToolCallRecord> {
  const first = await executeToolRecord(record, root, settings, signal);
  const job = first.jobId ? findJob(first.jobId) : undefined;
  if (!job || first.exitCode !== undefined) return first;
  await waitForJob(job, 15 * 60_000, signal);
  if (job.exitCode === undefined) {
    job.controller.abort();
    await job.finished;
  }
  return { ...first, ...jobResult(job), durationMs: Date.now() - job.startedAt, resolvedAt: Date.now() };
}

export async function runAssistantTurn(params: {
  conversation: Conversation;
  assistantMessage: ChatMessage;
  settings: AppSettings;
  signal: AbortSignal;
  emit: (event: StreamEvent) => void;
  titleUpdated?: string;
  superpowerPrompt?: string;
  webResearch?: boolean;
  /** Resuming a reviewed tool step must not repeat the automatic initial search. */
  continuation?: boolean;
  selfCritique?: boolean;
  /** Works alone in a separate copy: file changes need no approval, and nothing else is available */
  unattended?: boolean;
  /** The project may not reach another computer, so it has no connectors and nothing is remembered elsewhere */
  localOnly?: boolean;
  /** How many times the model may act before it pauses */
  maxSteps?: number;
}): Promise<void> {
  const {
    conversation,
    assistantMessage,
    signal,
    emit,
    superpowerPrompt,
    webResearch = false,
    selfCritique = false,
    unattended = false,
    localOnly = false,
  } = params;
  const assertCurrent = () => {
    signal.throwIfAborted();
    if (!unattended && store.getConversation(conversation.id) !== conversation) throw new Error('This chat was removed or replaced.');
  };
  assertCurrent();
  const effective = effectiveWorkload(params.settings, conversation.model,deviceLoad());
  const settings: AppSettings = {
    ...effective,
    contextLimit: (await contextFor(effective, conversation.model)) as AppSettings['contextLimit'],
  };
  assertCurrent();
  const planning=conversation.mode==='plan';
  const currentPrivacy=projectPrivacy(conversation.projectId,settings.projects);
  const isolated=localOnly || currentPrivacy.isolated;
  const inFolder = (planning||conversation.mode==='agent') && Boolean(conversation.workspacePath);

  emit({
    type: 'meta',
    messageId: assistantMessage.id,
    model: conversation.model,
    conversationTitle: params.titleUpdated,
  });

  // Live web research grounding before generation
  let webSources: WebSource[] = [];
  const lastUserMsg = [...conversation.messages]
    .reverse()
    .find((m) => m.role === 'user');
  const query = !params.continuation && lastUserMsg && researchQueryForTurn({content:lastUserMsg.content,enabled:webResearch,globalEnabled:settings.webResearchEnabled,blocked:settings.blockOutside,localOnly:localOnly||currentPrivacy.localOnly,askBeforeRead:settings.askBeforeRead,planning,unattended,workspace:Boolean(conversation.workspacePath||conversation.projectId),attached:Boolean(lastUserMsg.attachments?.length)});
  let webUnavailable = false;
  if (query) {
    emit({ type: 'status', label: 'Searching the web for live sources…' });
    try {
      const res = await searchWeb(query, 5);
      assertCurrent();
      webUnavailable = res.sources.length===0;
      webSources = res.sources;
      if (webSources.length > 0) {
        assistantMessage.sources = webSources;
        emit({ type: 'sources', sources: webSources });
      }
      if(webUnavailable) emit({type:'status',label:'No live sources found — current facts remain unverified.'});
      if (res.warning) {
        emit({ type: 'status', label: res.warning });
      }
    } catch {
      webUnavailable = true;
      emit({ type: 'status', label: 'Web search unavailable — current facts remain unverified.' });
    }
  }

  assertCurrent();
  // Hybrid Semantic Vector (nomic-embed-text) + Keyword RAG retrieval
  let hybridRagHits: SemanticRagHit[] = [];
  if (!isolated && lastUserMsg?.content && store.getKnowledgeDocs().length > 0) {
    const kwHits = store.searchKnowledgeChunks(lastUserMsg.content, 8);
    hybridRagHits = await hybridRagSearch({
      ollamaUrl: settings.ollamaUrl,
      query: lastUserMsg.content,
      keywordHits: kwHits,
      maxResults: 4,
    });
    if (hybridRagHits.some((h) => h.mode !== 'keyword')) {
      emit({ type: 'status', label: `Retrieved ${hybridRagHits.length} semantic RAG excerpt(s)…` });
    }
  }

  assertCurrent();
  // Connectors work in chats too, not only with a folder. A fifth of the context is theirs.
  const connectors =
    planning || unattended || localOnly ? { specs: [], notes: [] } : await connectorTools((settings.contextLimit || 8192) * 0.8);
  assertCurrent();
  for (const label of connectors.notes) emit({ type: 'status', label });
  const hands = planning || unattended ? undefined : handsFor(settings, conversation.model, { localOnly:localOnly||currentPrivacy.localOnly, isolated });
  for (const label of hands?.notes ?? []) emit({ type: 'status', label });
  const toolsEnabled = inFolder || connectors.specs.length > 0 || Boolean(hands?.specs.length);

  // The whole chat counts, not only the last message. What the model is told then stays the same from one
  // message to the next, and it doesn't have to read the chat again.
  const said = conversation.messages.flatMap((item) => (item.role === 'user' ? [item.content] : [])).join('\n').slice(-20_000);
  const memories = !isolated && settings.autoLearnMemory ? memoriesFor(said, store.getMemories()) : [];
  assistantMessage.memories = memories.length ? memories.map(({ id, text }) => ({ id, text })) : undefined;
  const own = conversation.messages.filter((message) => message.id !== assistantMessage.id);
  // Only a new message of the person counts. After an approval the same work goes on.
  const fresh = !unattended && own.at(-1)?.role === 'user';
  const tellPlugin = (plugin: string) => emit({ type: 'status', label: `The plugin ${plugin} is looking…` });
  let promptNotes = '';
  if (fresh) {
    if (own.length === 1 && hasHooks('SessionStart')) {
      const said = await runHooks('SessionStart', { conversation, settings, value: 'startup', input: { source: 'startup', model: conversation.model }, signal, onStart: tellPlugin });
      assertCurrent();
      conversation.pluginNotes = said.notes.join('\n\n') || undefined;
    }
    const said = await runHooks('UserPromptSubmit', { conversation, settings, input: { prompt: lastUserMsg?.content ?? '' }, signal, onStart: tellPlugin });
    assertCurrent();
    if (said.stop) throw new Error(said.stop);
    promptNotes = said.notes.join('\n\n');
  }
  const systemPrompt = buildSystemPrompt(
    settings,
    conversation,
    superpowerPrompt,
    webSources,
    lastUserMsg?.content || '',
    hybridRagHits,
    connectors.specs.length > 0,
    memories,
    said,
    hands?.rules,
  ) + (webUnavailable ? '\nLive research was attempted but no sources are available. Clearly state that current information could not be verified; do not invent recent facts or citations.' : '');
  const baseMessages: ProviderMessage[] = buildProviderMessages(
    systemPrompt,
    conversation.messages.filter((m) => m.id !== assistantMessage.id),
    conversation.compacted,
    !settings.screenToCloud && leavesComputer(conversation.model),
  );

  if (promptNotes) baseMessages.push({ role: 'user', content: promptNotes });

  const maxSteps = toolsEnabled ? (params.maxSteps ?? 200) : 1;
  const repeats = new RepeatGuard();
  let askedForCheck = false;
  let lastSpeedSample: SpeedSample | undefined;
  let totalPromptTokens = 0;
  let contextTokens: number | undefined;
  let totalCompletionTokens = 0;
  let totalEvalMs = 0;
  const speedBases = new Set<string>();
  let totalCost: number | undefined;
  let totalDurationMs = 0;
  const ownTools = !inFolder
    ? []
    : AGENT_TOOL_SPECS.filter(({ function: { name } }) => {
        if (unattended) return UNATTENDED_TOOLS.has(name as ToolName);
        if (planning) return planAllows(name as ToolName);
        return (webResearch && settings.webResearchEnabled && !localOnly && !currentPrivacy.localOnly && !settings.blockOutside) || (name !== 'web_search' && name !== 'fetch_url');
      });
  const skills = toolsEnabled && !unattended ? skillTool(conversation, (settings.contextLimit || 8192) * 0.4) : undefined;
  const helpers = inFolder && !unattended ? helpersFor(settings, conversation.model) : [];
  let activeTools = toolsEnabled ? [...ownTools, ...helpers, ...(skills ? [skills] : []), ...(hands?.specs ?? []), ...connectors.specs.map((item) => item.spec)] : undefined;
  let stopsHeld = 0;

  /** The model says that it is finished. The goal of the chat, or a plugin, may see that differently. */
  async function reasonToGoOn(): Promise<string | undefined> {
    assertCurrent();
    const goal = conversation.goal;
    if (goal?.state === 'open' && inFolder && !planning && activeTools) {
      goal.tries += 1;
      const record: ToolCallRecord = {
        ...createToolRecord(conversation, assistantMessage.id, 'run_command', { command: goal.command, reason: `Goal, check ${goal.tries} of ${goal.limit}` }, settings),
        status: 'running',
        requiresApproval: false,
        canAlways: undefined,
      };
      assistantMessage.toolCalls = [...(assistantMessage.toolCalls ?? []), record];
      emit({ type: 'tool_call', toolCall: record });
      const done = await runToEnd(record, conversation.workspacePath!, settings, signal);
      assistantMessage.toolCalls = assistantMessage.toolCalls.map((call) => (call.id === done.id ? done : call));
      emit({ type: 'tool_update', toolCall: done });
      if (signal.aborted) return undefined;
      if (done.exitCode !== 0 && goal.tries < goal.limit) {
        return `The goal is not reached: \`${goal.command}\` still fails. Its output:\n\n${clipForModel(done.result || done.error || '', 12_000)}\n\nFind the cause and fix it. Do not change the check itself to make it pass.`;
      }
      goal.state = done.exitCode === 0 ? 'met' : 'gave_up';
      const notice = goal.state === 'met' ? `\n\n> Goal reached: \`${goal.command}\` succeeds.` : `\n\n> The goal is not reached after ${goal.tries} tries: \`${goal.command}\` still fails. Send a message to try again.`;
      assistantMessage.content += notice;
      emit({ type: 'token', delta: notice });
    }
    if (stopsHeld < 3 && hasHooks('Stop')) {
      const said = await runHooks('Stop', { conversation, settings, input: { stop_hook_active: stopsHeld > 0, last_assistant_message: assistantMessage.content.slice(-20_000) }, signal, onStart: tellPlugin });
      if (said.stop) {
        stopsHeld += 1;
        return said.stop;
      }
    }
    return undefined;
  }

  // Optional Self-Critique / Refine pass for chat turns (draft -> critique -> refined stream)
  if (selfCritique && !toolsEnabled && !signal.aborted) {
    emit({ type: 'status', label: 'Self-critique Pass 1/2: drafting answer…' });
    let draft = '';
    const first = await streamProviderChat({
      settings,
      model: conversation.model,
      messages: baseMessages,
      enableThinking: settings.enableThinking,
      signal,
      onToken: (d) => {
        draft += d;
      },
      onThinking: (delta) => {
        assistantMessage.thinking = (assistantMessage.thinking ?? '') + delta;
        emit({ type: 'thinking', delta });
      },
      onThinkingDone: (durationMs) => {
        assistantMessage.thinkingDurationMs = (assistantMessage.thinkingDurationMs ?? 0) + durationMs;
        emit({ type: 'thinking_done', durationMs: assistantMessage.thinkingDurationMs });
      },
    });
    assertCurrent();
    if (first.cost !== undefined) totalCost = (totalCost ?? 0) + first.cost;
    if (first.promptTokens) totalPromptTokens += first.promptTokens;
    if (first.completionTokens) { totalCompletionTokens += first.completionTokens; speedBases.add(first.evalDurationMs ? first.speedBasis ?? 'unknown' : 'unknown'); }
    if (first.evalDurationMs) { totalEvalMs += first.evalDurationMs; if (!first.completionTokens) speedBases.add('unknown'); }
    if (first.totalDurationMs) totalDurationMs += first.totalDurationMs;

    if (!signal.aborted && draft.trim()) {
      emit({ type: 'status', label: 'Self-critique Pass 2/2: verifying & polishing…' });
      const refineMessages: ProviderMessage[] = [
        {
          role: 'system',
          content: `${systemPrompt}\n\n=== SELF-CRITIQUE VERIFICATION CHECKLIST ===\nInspect the draft answer strictly before rewriting:\n1. Factual accuracy: remove unsupported claims or guesses; verify every [1]/[Doc:] citation matches the provided snippet.\n2. Code correctness: check imports, types, off-by-one bugs, error handling, and edge cases.\n3. Math & logic: recompute any numeric steps.\n4. Clarity & brevity: cut fluff, keep concrete steps/code sharp.\nOutput ONLY the verified, upgraded final answer — never mention the draft or checklist.`,
        },
        {
          role: 'user',
          content: `Original request:\n${lastUserMsg?.content || ''}\n\nDraft answer to critique and upgrade:\n${draft.slice(0, 12000)}`,
        },
      ];
      const second = await streamProviderChat({
        settings,
        model: conversation.model,
        messages: refineMessages,
        enableThinking: false,
        signal,
        onToken: (delta) => {
          assistantMessage.content += delta;
          emit({ type: 'token', delta });
        },
        onThinking: () => {},
        onThinkingDone: () => {},
      });
      assertCurrent();
      if (second.cost !== undefined) totalCost = (totalCost ?? 0) + second.cost;
      if (second.promptTokens) totalPromptTokens += second.promptTokens;
      if (second.completionTokens) { totalCompletionTokens += second.completionTokens; speedBases.add(second.evalDurationMs ? second.speedBasis ?? 'unknown' : 'unknown'); }
      if (second.evalDurationMs) { totalEvalMs += second.evalDurationMs; if (!second.completionTokens) speedBases.add('unknown'); }
      if (second.totalDurationMs) totalDurationMs += second.totalDurationMs;
    }
    emit({ type: 'status', label: '' });
  } else for (let step = 0; step < maxSteps; step += 1) {
    assertCurrent();
    if (step === 0 && webSources.length > 0) {
      emit({ type: 'status', label: `Synthesizing from ${webSources.length} live sources…` });
    }

    if (!cloudProviderOf(conversation.model)) shortenOldResults(baseMessages, settings.contextLimit);
    const before = assistantMessage.content;
    const result = await streamProviderChat({
      settings,
      model: conversation.model,
      messages: baseMessages,
      tools: activeTools,
      enableThinking: settings.enableThinking,
      signal,
      onToken: (delta) => {
        assistantMessage.content += delta;
        emit({ type: 'token', delta });
      },
      onThinking: (delta) => {
        assistantMessage.thinking = (assistantMessage.thinking ?? '') + delta;
        emit({ type: 'thinking', delta });
      },
      onThinkingDone: (durationMs) => {
        assistantMessage.thinkingDurationMs = (assistantMessage.thinkingDurationMs ?? 0) + durationMs;
        emit({ type: 'thinking_done', durationMs: assistantMessage.thinkingDurationMs });
      },
    });

    assertCurrent();
    if (result.toolsUnsupported) {
      activeTools = undefined;
      if (inFolder) {
        const notice =
          '\n\n> This model can’t use tools, so it can’t read or change files. Pick another model, such as `qwen3.5:9b`.';
        assistantMessage.content += notice;
        emit({ type: 'token', delta: notice });
      }
    }

    if (result.cost !== undefined) totalCost = (totalCost ?? 0) + result.cost;
    if (result.promptTokens) {
      totalPromptTokens += result.promptTokens;
      contextTokens = result.promptTokens + (result.completionTokens ?? 0);
    }
    if (result.completionTokens) { totalCompletionTokens += result.completionTokens; speedBases.add(result.evalDurationMs ? result.speedBasis ?? 'unknown' : 'unknown'); }
    if (result.evalDurationMs) { totalEvalMs += result.evalDurationMs; if (!result.completionTokens) speedBases.add('unknown'); }
    if (result.totalDurationMs) totalDurationMs += result.totalDurationMs;

    if (!result.toolCalls.length && activeTools && !cloudProviderOf(conversation.model)) {
      const found = findWrittenCalls(result.content, new Set(activeTools.map((tool) => tool.function.name)));
      if (found.calls.length) {
        result.toolCalls = found.calls as typeof result.toolCalls;
        result.content = found.text;
        assistantMessage.content = before + found.text;
        emit({ type: 'snapshot', conversation });
      }
    }

    if (!result.toolCalls.length && !askedForCheck && !signal.aborted && conversation.workspacePath) {
      const command = activeTools?.some((tool) => tool.function.name === 'run_command') && missingCheck(conversation);
      if (command) {
        askedForCheck = true;
        assistantMessage.content += '\n\n';
        emit({ type: 'token', delta: '\n\n' });
        baseMessages.push(
          { role: 'assistant', cloud: result.cloud, content: result.content || 'Done.' },
          {
            role: 'user',
            content: `You changed files but tested nothing after the last change. Check the work with run_command, for example \`${command}\`. Then say in one or two sentences what passed, what failed and what you did not check.`,
          },
        );
        continue;
      }
    }

    if (!result.toolCalls.length && toolsEnabled && !unattended && !signal.aborted) {
      const next = await reasonToGoOn();
      if (next) {
        assistantMessage.content += '\n\n';
        emit({ type: 'token', delta: '\n\n' });
        baseMessages.push({ role: 'assistant', cloud: result.cloud, content: result.content || 'Done.' }, { role: 'user', content: next });
        continue;
      }
    }

    if (!result.toolCalls.length || !toolsEnabled) {
      break;
    }

    const stepResultsForModel: string[] = [];
    let picture: string | undefined;
    let pausedForApproval = false;
    let mostRepeats = 0;
    assistantMessage.toolCalls = assistantMessage.toolCalls ?? [];

    for (const call of result.toolCalls) {
      assertCurrent();
      if(!activeTools?.some(spec=>spec.function.name===call.name)){
        stepResultsForModel.push(`Tool unavailable in this mode. Use one of: ${activeTools?.map((tool) => tool.function.name).join(', ')}.`);
        continue;
      }
      if (call.name === 'update_plan') {
        const plan = readPlan(call.args.steps);
        if (plan) {
          assistantMessage.plan = plan;
          emit({ type: 'plan', plan });
        }
        stepResultsForModel.push(plan ? 'The user sees the new list.' : '[update_plan FAILED]: send steps as a list of {title, state}.');
        mostRepeats = Math.max(mostRepeats, repeats.count(call.name, call.args, ''));
        continue;
      }
      const connector = connectors.specs.find((item) => item.spec.function.name === call.name);
      const record = createToolRecord(
        conversation,
        assistantMessage.id,
        connector ? 'mcp_call' : (call.name as ToolName),
        connector ? { serverId: connector.serverId, toolName: connector.toolName, arguments: call.args } : call.args,
        settings,
      );
      if (unattended && record.status === 'pending_approval') record.status = 'running';
      if (!unattended && record.status !== 'failed' && hasHooks('PreToolUse')) {
        const tool = toolForHook(record, conversation.workspacePath);
        const said = await runHooks('PreToolUse', { conversation, settings, value: tool.tool_name, input: tool, signal, onStart: tellPlugin });
        assertCurrent();
        if (said.stop) Object.assign(record, { status: 'failed', requiresApproval: false, error: said.stop });
        else if (said.ask) Object.assign(record, { status: 'pending_approval', requiresApproval: true, canAlways: undefined, riskReasons: [...(record.riskReasons ?? []), said.ask] });
        if (said.notes.length) baseMessages.push({ role: 'user', content: said.notes.join('\n\n') });
      }
      assistantMessage.toolCalls.push(record);
      emit({ type: 'tool_call', toolCall: record });

      if (record.status === 'pending_approval') {
        store.addPendingApproval(record);
        pausedForApproval = true;
        continue;
      }

      if (record.status === 'failed') {
        if (!unattended) store.addAuditEntry({
          id: crypto.randomUUID(),
          timestamp: Date.now(),
          conversationId: conversation.id,
          toolName: record.name,
          summary: record.summary,
          targetPath: record.targetPath,
          command: record.command,
          status: 'failed',
        });
        mostRepeats = Math.max(mostRepeats, repeats.count(record.name, call.args, record.error ?? ''));
        stepResultsForModel.push(`[${record.name} FAILED]: ${record.error}`);
        continue;
      }

      if (record.status === 'running') {
        let executed: ToolCallRecord;
        if (record.name === 'ask_helpers') {
          // Helpers cannot present the user with the exact query or URL for review.
          const web = false;
          const helped = await runHelpers({ record, conversation, settings, web, signal, onUpdate: (toolCall) => emit({ type: 'tool_update', toolCall }) });
          executed = helped.record;
          if (helped.cost !== undefined) totalCost = (totalCost ?? 0) + helped.cost;
        } else executed = await executeToolRecord(record, conversation.workspacePath ?? '', settings, signal);
        const idx = assistantMessage.toolCalls.findIndex((t) => t.id === record.id);
        if (idx >= 0) assistantMessage.toolCalls[idx] = executed;
        emit({ type: 'tool_update', toolCall: executed });
        mostRepeats = Math.max(mostRepeats, repeats.count(executed.name, call.args, executed.result || executed.error || ''));
        if (!unattended) store.addAuditEntry({
          id: crypto.randomUUID(),
          timestamp: Date.now(),
          conversationId: conversation.id,
          toolName: executed.name,
          summary: executed.summary,
          targetPath: executed.targetPath,
          command: executed.command,
          status: executed.status === 'completed' ? 'completed' : 'failed',
          durationMs: executed.durationMs,
        });
        stepResultsForModel.push(
          `[Tool ${executed.name} (${executed.summary}) -> ${executed.status}]\n${resultForModel(executed, clipForModel(executed.result || executed.error || '', isHands(executed.name) || executed.name === 'ask_helpers' ? 26_000 : 14_000))}`,
        );
        if (isHands(executed.name)) picture = takePicture(executed.id) ?? picture;
      }
    }

    assertCurrent();
    if (pausedForApproval) {
      // Save partial state so approvals survive refresh/restart
      conversation.updatedAt = Date.now();
      if (store.getConversation(conversation.id) === conversation) store.saveConversation(conversation);
      break;
    }

    if (mostRepeats >= 3 && !signal.aborted) {
      const notice = '\n\n> Stopped, because the model repeated the same action three times with the same result. Try a different instruction or a stronger model.';
      assistantMessage.content += notice;
      emit({ type: 'token', delta: notice });
      break;
    }

    if (step === maxSteps - 1 && !signal.aborted) {
      const notice = `\n\n> Paused after ${maxSteps} steps. Send "continue" to keep going.`;
      assistantMessage.content += notice;
      emit({ type: 'token', delta: notice });
    }

    // A model on this Mac gets the newest picture only, which saves much of its memory. A cloud model keeps what it was sent.
    if (picture && !result.cloud) for (const message of baseMessages) if (message.look) message.images = undefined;
    // Add tool outputs and loop so model continues reasoning
    baseMessages.push({
      role: 'assistant',
      cloud: result.cloud,
      content: result.content || `Calling tools: ${result.toolCalls.map((t) => t.name).join(', ')}`,
    });
    baseMessages.push({
      role: 'user',
      content: `Tool results:\n\n${stepResultsForModel.join('\n\n')}\n\n${mostRepeats === 2 ? 'You already did this and got the same result. Do something different, or finish and say what is in the way.' : 'Continue based on these results.'}`,
      ...(picture && { images: [picture], look: true }),
      // One result was added for each call, in order.
      results: result.cloud && result.toolCalls.map((call, index) => ({
        id: call.id ?? '',
        text: stepResultsForModel[index] ?? '',
        failed: /^\[\S+ FAILED\]|-> failed\]|^Tool unavailable/.test(stepResultsForModel[index] ?? ''),
      })),
    });
  }

  assertCurrent();

  const basis = speedBases.size === 1 ? [...speedBases][0] : 'unknown';
  const tokPerSec =
    (basis === 'engine' || basis === 'observed') && totalCompletionTokens > 0 && totalEvalMs > 0
      ? Number(((totalCompletionTokens / totalEvalMs) * 1000).toFixed(1))
      : undefined;

  assistantMessage.streaming = false;
  assistantMessage.metrics = {
    promptTokens: totalPromptTokens || undefined,
    completionTokens: totalCompletionTokens || undefined,
    totalTokens: totalPromptTokens + totalCompletionTokens || undefined,
    evalDurationMs: totalEvalMs || undefined,
    totalDurationMs: totalDurationMs || undefined,
    tokensPerSecond: tokPerSec,
    speedBasis: basis === 'engine' || basis === 'observed' || basis === 'estimated' ? basis : 'unknown',
    model: conversation.model,
    cost: totalCost,
    contextTokens,
    contextLimit: cloudProviderOf(conversation.model) ? undefined : settings.contextLimit,
  };

  if (basis === 'engine' && tokPerSec && totalCompletionTokens > 0) {
    lastSpeedSample = {
      timestamp: Date.now(),
      tokPerSec,
      model: conversation.model,
      tokens: totalCompletionTokens,
    };
    store.addSpeedSample(lastSpeedSample);
  }
  store.recordModelTurn(conversation.model, basis === 'engine' ? tokPerSec : undefined);
  recordAnswer(conversation.model, true);

  conversation.updatedAt = Date.now();
  if (!unattended && store.getConversation(conversation.id) === conversation) store.saveConversation(conversation);

  emit({
    type: 'done',
    message: assistantMessage,
    conversation,
    speedSample: lastSpeedSample,
  });
}
