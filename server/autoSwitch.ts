import fs from 'node:fs';
import path from 'node:path';
import { cloudProviderOf, runsOnline } from '../shared/models.js';
import type { AssistantMode, InstalledModel, ModelPerformanceStat } from '../shared/types.js';

export type AutoSwitchIntent = 'chat' | 'code';

export type ProjectStack =
  | 'typescript-react'
  | 'typescript-node'
  | 'javascript'
  | 'python'
  | 'rust'
  | 'go'
  | 'swift'
  | 'flutter-dart'
  | 'java-kotlin'
  | 'c-cpp'
  | 'general';

export interface AutoSwitchDecision {
  intent: AutoSwitchIntent;
  projectStack: ProjectStack;
  fromMode: AssistantMode;
  toMode: AssistantMode;
  modeSwitched: boolean;
  fromModel: string;
  toModel: string;
  modelSwitched: boolean;
  recommendedModel: string;
  confidence: number;
  learnedFromHistory: boolean;
  reason: string;
}

const CODE_STRONG_PATTERNS: RegExp[] = [
  /\b(fix|debug|refactor|implement|scaffold|migrate|compile|build|deploy|lint|typecheck|unit test|integration test|write a script|create an api|add endpoint|add component|patch|pull request|git commit|docker|dockerfile|sql query|regex)\b/i,
  /\b(typescript|javascript|react|nextjs|vite|express|python|pytest|django|fastapi|rust|cargo|golang|swiftui|flutter|kotlin|graphql|postgres|sqlite|webpack|tailwind|css|html|bash|shell script)\b/i,
  /```[a-z0-9_-]*\n/i,
  /\b[\w-]+\.(ts|tsx|js|jsx|mjs|cjs|py|rs|go|swift|dart|java|kt|cpp|c|h|cs|rb|php|sql|json|yaml|yml|toml|sh)\b/i,
  /\b(TypeError|ReferenceError|SyntaxError|Error:|ENOENT|ECONNREFUSED|stack trace|traceback|exit code \d+)\b/i,
  /\b(function|const|class|interface|import|export|async|await|SELECT\s+.+\s+FROM|npm run|pip install|cargo test|go test)\b/i,
];

const CHAT_STRONG_PATTERNS: RegExp[] = [
  /^(hi|hello|hey|good morning|good afternoon|good evening|thanks|thank you|who are you|what can you do)\b/i,
  /\b(explain|summarize|summarise|translate|brainstorm|tell me about|what is|why does|how does|compare|pros and cons|advice|recipe|story|poem|email draft|essay|plan my day|travel)\b/i,
];

const CODING_MODEL_PATTERNS: Array<{ pattern: RegExp; bonus: number }> = [
  // Newer families first (Wave 17), so the strongest connected model wins a coding job.
  { pattern: /claude.*(opus|sonnet).*[45]|claude-(opus|sonnet)-[45]/i, bonus: 40 },
  { pattern: /gpt-5(?!.*(mini|nano))|gpt-5.*codex/i, bonus: 39 },
  { pattern: /gemini-3.*pro/i, bonus: 37 },
  { pattern: /qwen3-?coder/i, bonus: 36 },
  { pattern: /kimi-k2|glm-4\.[5-9]|gpt-oss-120b/i, bonus: 31 },
  { pattern: /qwen[\d.]*-?coder/i, bonus: 35 },
  { pattern: /deepseek-coder/i, bonus: 34 },
  { pattern: /codestral/i, bonus: 33 },
  { pattern: /starcoder|codellama|devstral/i, bonus: 28 },
  { pattern: /claude.*sonnet|claude.*opus/i, bonus: 32 },
  { pattern: /gpt-4\.1|o3|o4|codex/i, bonus: 30 },
  { pattern: /deepseek-r1/i, bonus: 27 },
  { pattern: /qwen3|qwen2\.5/i, bonus: 22 },
  { pattern: /grok-3/i, bonus: 24 },
  { pattern: /gemini-2\.5-pro/i, bonus: 26 },
  { pattern: /phi-?4/i, bonus: 20 },
  { pattern: /llama3\.3/i, bonus: 18 },
];

const CHAT_MODEL_PATTERNS: Array<{ pattern: RegExp; bonus: number }> = [
  { pattern: /claude.*(opus|sonnet).*[45]|claude-(opus|sonnet)-[45]/i, bonus: 38 },
  { pattern: /gpt-5(?!.*(nano|codex))/i, bonus: 37 },
  { pattern: /gemini-3/i, bonus: 36 },
  { pattern: /gemma-?4|llama-?4|qwen3\.5/i, bonus: 33 },
  { pattern: /gpt-oss|kimi-k2|deepseek-v3\.[1-9]/i, bonus: 30 },
  { pattern: /gemma3/i, bonus: 32 },
  { pattern: /llama3\.3|llama3\.2|llama3\.1/i, bonus: 31 },
  { pattern: /grok-3/i, bonus: 30 },
  { pattern: /gpt-4o|gpt-4\.1/i, bonus: 30 },
  { pattern: /claude.*sonnet|claude.*haiku/i, bonus: 29 },
  { pattern: /gemini-2\.5/i, bonus: 29 },
  { pattern: /qwen3(?!.*coder)|qwen2\.5(?!.*coder)/i, bonus: 28 },
  { pattern: /mistral|mixtral/i, bonus: 27 },
  { pattern: /phi-?4/i, bonus: 24 },
  { pattern: /deepseek-v3/i, bonus: 26 },
  { pattern: /coder/i, bonus: -12 },
];

const EMBEDDING_ONLY_RE = /\b(embed|embedding|nomic-embed|mxbai-embed|bge-|rerank)\b/i;

export function detectProjectStack(workspacePath?: string | null): ProjectStack {
  if (!workspacePath) return 'general';
  try {
    if (!fs.existsSync(workspacePath)) return 'general';
    const has = (name: string) => fs.existsSync(path.join(workspacePath, name));
    if (has('Cargo.toml')) return 'rust';
    if (has('go.mod')) return 'go';
    if (has('Package.swift')) return 'swift';
    if (has('pubspec.yaml')) return 'flutter-dart';
    if (has('pyproject.toml') || has('requirements.txt') || has('setup.py')) return 'python';
    if (has('pom.xml') || has('build.gradle') || has('build.gradle.kts')) return 'java-kotlin';
    if (has('CMakeLists.txt') || has('Makefile')) return 'c-cpp';
    if (has('package.json')) {
      const pkgText = fs.readFileSync(path.join(workspacePath, 'package.json'), 'utf8');
      const hasTs = has('tsconfig.json') || /"typescript"\s*:/.test(pkgText);
      const hasReact = /"react"\s*:/.test(pkgText);
      if (hasTs && hasReact) return 'typescript-react';
      if (hasTs) return 'typescript-node';
      return 'javascript';
    }
  } catch {
    return 'general';
  }
  return 'general';
}

export function classifyPromptIntent(content: string): {
  intent: AutoSwitchIntent;
  confidence: number;
  matchedSignals: string[];
} {
  const text = content.trim();
  if (!text) return { intent: 'chat', confidence: 0.5, matchedSignals: [] };

  let codeScore = 0;
  let chatScore = 0;
  const matchedSignals: string[] = [];

  for (const re of CODE_STRONG_PATTERNS) {
    const m = text.match(re);
    if (m) {
      codeScore += 2;
      matchedSignals.push(m[0].slice(0, 32));
    }
  }

  for (const re of CHAT_STRONG_PATTERNS) {
    if (re.test(text)) {
      chatScore += 1.5;
    }
  }

  // Actionable job verbs paired with workspace/file/app targets strongly indicate a coding job.
  if (/\b(build|create|make|add|update|edit|change|remove|fix|run|test|install)\b.+\b(app|feature|button|page|tab|server|route|file|component|bug|error|code|repo|project|test|database|api|website|site|landing page|webpage)\b/i.test(text)) {
    codeScore += 3;
    matchedSignals.push('project-job');
  }

  if (codeScore >= 2 && codeScore > chatScore) {
    const confidence = Math.min(0.98, 0.65 + codeScore * 0.06);
    return { intent: 'code', confidence: Number(confidence.toFixed(2)), matchedSignals };
  }

  const confidence = Math.min(0.96, 0.65 + chatScore * 0.08);
  return { intent: 'chat', confidence: Number(confidence.toFixed(2)), matchedSignals };
}

function scoreModelForIntent(
  modelName: string,
  intent: AutoSwitchIntent,
  projectStack: ProjectStack,
): number {
  if (EMBEDDING_ONLY_RE.test(modelName)) return -1000;
  let score = 50;
  const table = intent === 'code' ? CODING_MODEL_PATTERNS : CHAT_MODEL_PATTERNS;
  for (const { pattern, bonus } of table) {
    if (pattern.test(modelName)) score += bonus;
  }

  // Project-specific boosts when switching to Code mode
  if (intent === 'code') {
    if (
      (projectStack === 'typescript-react' || projectStack === 'typescript-node' || projectStack === 'python') &&
      /qwen[\d.]*-?coder|claude.*sonnet|gpt-4\.1|deepseek-coder/i.test(modelName)
    ) {
      score += 6;
    }
    if ((projectStack === 'rust' || projectStack === 'c-cpp' || projectStack === 'go') && /deepseek-r1|qwen[\d.]*-?coder|claude/i.test(modelName)) {
      score += 5;
    }
  }
  return score;
}

export function recommendedDefaultForIntent(intent: AutoSwitchIntent, projectStack: ProjectStack): string {
  if (intent === 'code') {
    if (projectStack === 'rust' || projectStack === 'c-cpp') return 'deepseek-r1:14b';
    return 'qwen2.5-coder:14b';
  }
  return 'gemma3:12b';
}

export function computeAdaptiveLearningBonus(
  stat: ModelPerformanceStat | undefined,
  intent: AutoSwitchIntent,
): number {
  if (!stat) return 0;
  let bonus = 0;
  const votes = (stat.upVotes ?? 0) + (stat.downVotes ?? 0);
  if (votes > 0) {
    const netVoteRatio = ((stat.upVotes ?? 0) - (stat.downVotes ?? 0)) / (votes + 2);
    bonus += netVoteRatio * 14;
  }
  if (intent === 'code') {
    const edits = (stat.editsKept ?? 0) + (stat.editsRejected ?? 0);
    if (edits > 0) {
      bonus += (((stat.editsKept ?? 0) - (stat.editsRejected ?? 0)) / (edits + 1)) * 12;
    }
    const tests = (stat.testsPassed ?? 0) + (stat.testsFailed ?? 0);
    if (tests > 0) {
      bonus += (((stat.testsPassed ?? 0) - (stat.testsFailed ?? 0)) / (tests + 1)) * 14;
    }
  } else if (stat.avgTokPerSec >= 35) {
    bonus += 3;
  }
  return Math.max(-20, Math.min(24, Number(bonus.toFixed(2))));
}

export function decideAutoSwitch(opts: {
  content: string;
  currentModel: string;
  currentMode: AssistantMode;
  workspacePath?: string | null;
  availableModels: Array<Pick<InstalledModel, 'name' | 'cloud' | 'remote'>>;
  modelStats?: ModelPerformanceStat[];
  enabled?: boolean;
  explicitModelOverride?: boolean;
  explicitModeOverride?: boolean;
}): AutoSwitchDecision {
  const projectStack = detectProjectStack(opts.workspacePath);
  const { intent, confidence, matchedSignals } = classifyPromptIntent(opts.content);
  const recommendedModel = recommendedDefaultForIntent(intent, projectStack);

  if (opts.enabled === false || opts.currentMode === 'plan') {
    return {
      intent,
      projectStack,
      fromMode: opts.currentMode,
      toMode: opts.currentMode,
      modeSwitched: false,
      fromModel: opts.currentModel,
      toModel: opts.currentModel,
      modelSwitched: false,
      recommendedModel,
      confidence,
      learnedFromHistory: false,
      reason: opts.currentMode === 'plan' ? 'Plan mode stays read-only.' : 'Auto-switch disabled.',
    };
  }

  // Switch mode: coding job -> 'agent' (Code mode); pure Q&A -> 'chat' (unless user explicitly locked mode)
  let toMode: AssistantMode = opts.currentMode;
  if (!opts.explicitModeOverride) {
    if (intent === 'code' && opts.currentMode === 'chat') {
      toMode = 'agent';
    } else if (intent === 'chat' && opts.currentMode === 'agent' && confidence >= 0.75) {
      toMode = 'chat';
    }
  }

  const statsByModel = new Map<string, ModelPerformanceStat>();
  for (const s of opts.modelStats ?? []) statsByModel.set(s.model.toLowerCase(), s);

  let toModel = opts.currentModel;
  let learnedFromHistory = false;
  if (!opts.explicitModelOverride && opts.availableModels.length > 0) {
    const scoreOf = (name: string) => {
      const base = scoreModelForIntent(name, intent, projectStack);
      const learn = computeAdaptiveLearningBonus(statsByModel.get(name.toLowerCase()), intent);
      return { base, learn, total: base + learn };
    };
    // Auto can switch models within the same trust boundary, not from local inference to an online provider.
    const scope = (model: Pick<InstalledModel, 'name' | 'cloud' | 'remote'>) => {
      const cloud = model.cloud ?? cloudProviderOf(model.name);
      return cloud ? `cloud:${cloud}` : model.remote || runsOnline(model.name) ? 'ollama-online' : 'local';
    };
    const currentScope = scope(opts.availableModels.find((model) => model.name === opts.currentModel) ?? { name: opts.currentModel });
    const candidates = opts.availableModels
      .filter((model) => scope(model) === currentScope)
      .map((m) => ({ name: m.name, ...scoreOf(m.name) }))
      .filter((c) => c.base > 0)
      .sort((a, b) => b.total - a.total);

    const best = candidates[0];
    const current = scoreOf(opts.currentModel);
    if (best && best.name !== opts.currentModel && best.total >= current.total + 8) {
      toModel = best.name;
      learnedFromHistory = best.learn > 0 || current.learn < 0;
    } else if (best && best.name === opts.currentModel && best.learn > 0) {
      learnedFromHistory = true;
    }
  }

  const modeSwitched = toMode !== opts.currentMode;
  const modelSwitched = toModel !== opts.currentModel;
  const stackLabel = projectStack === 'general' ? 'general project' : projectStack;

  const reason =
    intent === 'code'
      ? modelSwitched
        ? `Coding job detected (${matchedSignals.slice(0, 2).join(', ') || 'code task'}) for ${stackLabel}; switched to Code mode and ${toModel}${learnedFromHistory ? ' (boosted by past wins)' : ''}.`
        : modeSwitched
          ? `Coding job detected for ${stackLabel}; switched to Code mode (recommended coding model: ${recommendedModel}).`
          : `Coding job active on ${toModel} for ${stackLabel}.`
      : modelSwitched
        ? `General chatbot question detected; switched to ${toModel}${learnedFromHistory ? ' (boosted by past feedback)' : ''}.`
        : `Chatbot Q&A active on ${toModel}.`;

  return {
    intent,
    projectStack,
    fromMode: opts.currentMode,
    toMode,
    modeSwitched,
    fromModel: opts.currentModel,
    toModel,
    modelSwitched,
    recommendedModel,
    confidence,
    learnedFromHistory,
    reason,
  };
}

export interface BrainLearningSummary {
  totalRecordedTurns: number;
  modelsTracked: number;
  topChatbotModel: string | null;
  topCodingModel: string | null;
  selfImprovementActive: boolean;
  rankings: Array<{
    model: string;
    turns: number;
    chatBonus: number;
    codeBonus: number;
    upVotes: number;
    downVotes: number;
    testsPassed: number;
    testsFailed: number;
  }>;
}

export function summarizeBrainLearning(
  modelStats: ModelPerformanceStat[],
  selfImprovementActive = true,
): BrainLearningSummary {
  const rankings = modelStats.map((s) => ({
    model: s.model,
    turns: s.turns ?? 0,
    chatBonus: computeAdaptiveLearningBonus(s, 'chat'),
    codeBonus: computeAdaptiveLearningBonus(s, 'code'),
    upVotes: s.upVotes ?? 0,
    downVotes: s.downVotes ?? 0,
    testsPassed: s.testsPassed ?? 0,
    testsFailed: s.testsFailed ?? 0,
  }));

  const byChat = [...rankings].sort((a, b) => b.chatBonus - a.chatBonus || b.turns - a.turns);
  const byCode = [...rankings].sort((a, b) => b.codeBonus - a.codeBonus || b.testsPassed - a.testsPassed);

  return {
    totalRecordedTurns: rankings.reduce((acc, r) => acc + r.turns, 0),
    modelsTracked: rankings.length,
    topChatbotModel: byChat[0]?.model ?? null,
    topCodingModel: byCode[0]?.model ?? null,
    selfImprovementActive,
    rankings,
  };
}
