import crypto from 'node:crypto';
import type { Bot, Skill, WebSource } from '../shared/types.js';
import { inspectCodingWorkspace } from './codingAssistant.js';
import { searchWeb } from './web.js';

export interface BotCreationIntent {
  isBotRequest: boolean;
  goal: string;
}

export interface BuiltCustomBotResult {
  bot: Bot;
  researched: boolean;
  sources: WebSource[];
  searchQuery: string;
  summary: string;
}

const BOT_INTENT_PATTERNS: RegExp[] = [
  /\b(?:build|create|make|design|spin up|set up|generate)\s+(?:me\s+)?(?:a|an|new|custom|autonomous)?\s*(?:ai\s+)?bot\s+(?:to|that|for|which)\s+(.+)/i,
  /\b(?:build|create|make)\s+(?:a|an)\s+(.+?)\s+bot\b/i,
  /\bnew\s+bot\s*:\s*(.+)/i,
];

export function detectBotCreationIntent(prompt: string): BotCreationIntent {
  const clean = prompt.trim();
  if (!clean) return { isBotRequest: false, goal: '' };
  for (const re of BOT_INTENT_PATTERNS) {
    const m = clean.match(re);
    if (m?.[1] && m[1].trim().length >= 3) {
      return { isBotRequest: true, goal: m[1].trim().replace(/[.!?]+$/, '') };
    }
  }
  return { isBotRequest: false, goal: '' };
}

function titleCase(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function deriveBotName(goal: string): string {
  const cleaned = goal
    .replace(/^(autonomously|automatically|help me|please|my)\s+/i, '')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = titleCase(cleaned || 'Custom Autonomous');
  const name = /\bbot\b/i.test(base) ? base : `${base} Bot`;
  return name.slice(0, 60);
}

function hashHue(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
  return h;
}

function isFinancialOrTradingGoal(goal: string): boolean {
  return /\b(trade|trading|funded account|prop firm|crypto|bitcoin|btc|eth|solana|forex|stocks|futures|options|broker|wallet|portfolio|arbitrage|scalp)\b/i.test(goal);
}

function isCodingOrOpsGoal(goal: string): boolean {
  return /\b(code|coding|repo|github|deploy|server|api|app|website|bug|test|scrape|automate|workflow|pipeline)\b/i.test(goal);
}

export async function buildCustomBotFromPrompt(opts: {
  prompt: string;
  blockOutside?: boolean;
  searchFn?: typeof searchWeb;
  preferredModel?: string;
}): Promise<BuiltCustomBotResult> {
  const detected = detectBotCreationIntent(opts.prompt);
  const goal = (detected.goal || opts.prompt).trim();
  const name = deriveBotName(goal);
  const hue = hashHue(name);
  const searchQuery = `${goal} best practices architecture automation tools 2026`.slice(0, 180);

  let sources: WebSource[] = [];
  let researched = false;

  if (!opts.blockOutside) {
    const searchFn = opts.searchFn ?? searchWeb;
    try {
      const result = await Promise.race([
        searchFn(searchQuery, 5),
        new Promise<{ sources: WebSource[]; provider: string }>((resolve) =>
          setTimeout(() => resolve({ sources: [], provider: 'timeout' }), 4500),
        ),
      ]);
      if (result.sources.length > 0) {
        sources = result.sources.slice(0, 5);
        researched = true;
      }
    } catch {
      // Offline or rate-limited — continue cleanly without fabricating web results
    }
  }

  const financial = isFinancialOrTradingGoal(goal);
  const coding = isCodingOrOpsGoal(goal);

  const researchBlock =
    sources.length > 0
      ? [
          '## Live Web Research Context',
          ...sources.map(
            (s, idx) =>
              `${idx + 1}. **${s.title}** (${s.url})${s.snippet ? ` — ${s.snippet.slice(0, 220)}` : ''}`,
          ),
        ].join('\n')
      : '## Research Context\nLive web search was unavailable or offline during creation; research live documentation and verify assumptions before executing external actions.';

  const safetyGuardrails = financial
    ? [
        '## Mandatory Trading & Risk Guardrails',
        '- Default to **simulation / paper-trading / backtest mode** first; never execute real-money orders or touch private keys/seed phrases without explicit human live authorization.',
        '- Enforce funded-account and risk rules: daily loss limit, trailing/static drawdown cap, position sizing, news-window filters, and an instant kill-switch.',
        '- Verify all broker/exchange API specs and fees from live documentation before proposing any live integration.',
      ].join('\n')
    : [
        '## Safety & Verification Guardrails',
        '- Verify external facts and tool outputs before taking irreversible actions.',
        '- Require explicit human confirmation before spending money, sending external communications, or deleting data.',
        '- Learn from user feedback, kept edits, and test outcomes to continuously improve future runs.',
      ].join('\n');

  const workflowBlock = [
    '## Autonomous Operating Loop',
    `1. **Objective:** ${goal}`,
    '2. **Research First:** Gather up-to-date docs, benchmarks, and edge cases relevant to the user’s exact goal.',
    coding
      ? '3. **Build & Verify:** Switch into Code mode when editing files or building automation, and run full tests/checks before reporting completion.'
      : '3. **Plan & Execute:** Break the objective into concrete, verifiable steps, auto-switching to Code mode whenever scripts, tools, or integrations need to be built.',
    '4. **Report Truthfully:** Show exact metrics, sources, and any blockers — never fabricate results.',
  ].join('\n');

  const instructions = [
    `You are **${name}**, a custom autonomous U1 AI bot built specifically to: ${goal}.`,
    '',
    workflowBlock,
    '',
    safetyGuardrails,
    '',
    researchBlock,
  ].join('\n');

  const description = `Custom bot built to ${goal}`.slice(0, 200);
  const bot: Bot = {
    id: crypto.randomUUID(),
    name,
    description,
    instructions: instructions.slice(0, 12_000),
    model: opts.preferredModel || undefined,
    hue,
  };

  const summary = researched
    ? `Researched ${sources.length} web sources and built "${bot.name}". Saved to Bots and ready to chat.`
    : `Built custom bot "${bot.name}" (offline mode — ready to research online when connected). Saved to Bots.`;

  return {
    bot,
    researched,
    sources,
    searchQuery,
    summary,
  };
}

export interface ProjectSkillDiscoveryResult {
  workspacePath: string;
  stack: string;
  createdSkills: Skill[];
  discoveredSources: WebSource[];
  researched: boolean;
  summary: string;
}

export async function discoverAndCreateProjectSkills(opts: {
  workspacePath: string;
  focus?: string;
  blockOutside?: boolean;
  searchFn?: typeof searchWeb;
}): Promise<ProjectSkillDiscoveryResult> {
  const inspection = inspectCodingWorkspace(opts.workspacePath);
  const stack = inspection.projectStack;
  const focus = (opts.focus ?? '').trim();
  const verifyCmds = Object.values(inspection.recommendedCommands)
    .filter((cmd): cmd is string => Boolean(cmd))
    .slice(0, 4);
  const configSummary = inspection.configFiles.slice(0, 6).join(', ') || 'standard project files';

  let discoveredSources: WebSource[] = [];
  let researched = false;

  if (!opts.blockOutside) {
    const searchFn = opts.searchFn ?? searchWeb;
    const query = `${stack} ${focus || 'engineering testing'} SKILL.md agent skills best practices github`.trim();
    try {
      const res = await Promise.race([
        searchFn(query, 5),
        new Promise<{ sources: WebSource[]; provider: string }>((resolve) =>
          setTimeout(() => resolve({ sources: [], provider: 'timeout' }), 4000),
        ),
      ]);
      if (res.sources.length > 0) {
        discoveredSources = res.sources.slice(0, 5);
        researched = true;
      }
    } catch {
      // Offline or rate-limited — continue cleanly
    }
  }

  const sourcesSection =
    discoveredSources.length > 0
      ? [
          '',
          '## Discovered Reference Skills & Guides',
          ...discoveredSources.map((s, i) => `${i + 1}. ${s.title} (${s.url})`),
        ].join('\n')
      : '';

  const stackDisplay = stack === 'general' ? 'Project' : stack.replace(/-/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase());
  const verifyBlock =
    verifyCmds.length > 0
      ? verifyCmds.map((c: string) => `- \`${c}\``).join('\n')
      : '- Run the repository test suite and build check before finishing.';

  const primarySkill: Skill = {
    id: crypto.randomUUID(),
    name: `${stackDisplay} Project Specialist`.slice(0, 60),
    description: `Auto-generated skill tailored to ${stack} (${inspection.sourceFileCount} source files, ${inspection.testFileCount} tests).`.slice(0, 200),
    instructions: [
      `You are working inside a **${stack}** project (${configSummary}).`,
      focus ? `Primary focus: ${focus}.` : '',
      '',
      '## Project Conventions & Verification',
      '1. Inspect existing modules and types before proposing edits.',
      '2. Keep changes minimal, strictly typed, and free of hardcoded secrets or unused dependencies.',
      '3. Run the project verification commands before reporting completion:',
      verifyBlock,
      sourcesSection,
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 12_000),
  };

  const createdSkills: Skill[] = [primarySkill];

  if (focus) {
    createdSkills.push({
      id: crypto.randomUUID(),
      name: `${focus.slice(0, 40)} Skill`.trim().slice(0, 60),
      description: `Focused workflow skill created for "${focus}" in this ${stack} project.`.slice(0, 200),
      instructions: [
        `Execute the **${focus}** workflow for this ${stack} project.`,
        '1. Read relevant files and tests first.',
        '2. Plan concrete steps and call out any external/hardware blockers honestly.',
        '3. Verify every change with:',
        verifyBlock,
        sourcesSection,
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 12_000),
    });
  }

  const summary = researched
    ? `Scanned ${stack} project, found ${discoveredSources.length} online references, and created ${createdSkills.length} tailored skill${createdSkills.length === 1 ? '' : 's'}.`
    : `Scanned ${stack} project and created ${createdSkills.length} tailored skill${createdSkills.length === 1 ? '' : 's'} (offline mode).`;

  return {
    workspacePath: opts.workspacePath,
    stack,
    createdSkills,
    discoveredSources,
    researched,
    summary,
  };
}
