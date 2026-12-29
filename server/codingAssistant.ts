import fs from 'node:fs';
import path from 'node:path';
import type { ModelPerformanceStat } from '../shared/types.js';
import {
  computeAdaptiveLearningBonus,
  decideAutoSwitch,
  detectProjectStack,
  type ProjectStack,
} from './autoSwitch.js';

export type ScriptCategory = 'verify' | 'test' | 'build' | 'lint' | 'typecheck' | 'dev' | 'other';

export interface CodingWorkspaceScript {
  name: string;
  command: string;
  runCommand: string;
  category: ScriptCategory;
}

export interface CodingWorkspaceInspection {
  workspacePath: string;
  exists: boolean;
  projectName: string;
  projectStack: ProjectStack;
  packageManager: 'npm' | 'pnpm' | 'yarn' | 'cargo' | 'python' | 'go' | 'unknown';
  sourceFileCount: number;
  testFileCount: number;
  totalFilesScanned: number;
  scanCapped: boolean;
  configFiles: string[];
  scripts: CodingWorkspaceScript[];
  recommendedCommands: {
    verify: string | null;
    test: string | null;
    build: string | null;
    lint: string | null;
    typecheck: string | null;
  };
}

export type CodingPlanPhase = 'inspect' | 'implement' | 'verify' | 'review';

export interface CodingPlanStep {
  phase: CodingPlanPhase;
  title: string;
  detail: string;
  commands?: string[];
}

export interface CodingRiskItem {
  id: string;
  category: 'auth' | 'secrets' | 'breaking-changes' | 'data' | 'security';
  severity: 'high' | 'medium' | 'low';
  title: string;
  check: string;
}

export interface CodingModelSelection {
  selectedModel: string;
  recommendedModel: string;
  projectStack: ProjectStack;
  confidence: number;
  learnedFromHistory: boolean;
  learnedBonus: number;
  reason: string;
  statSummary: {
    turns: number;
    testsPassed: number;
    testsFailed: number;
    editsKept: number;
    editsRejected: number;
    upVotes: number;
  } | null;
}

export interface CodingPlanResult {
  task: string;
  generatedAt: string;
  workspace: CodingWorkspaceInspection;
  modelSelection: CodingModelSelection;
  steps: CodingPlanStep[];
  verifyCommands: string[];
  riskChecklist: CodingRiskItem[];
  codeModePrompt: string;
}

const MAX_SCAN_FILES = 2000;

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-server',
  'build',
  'target',
  '.next',
  '.nuxt',
  '.venv',
  'venv',
  '__pycache__',
  '.pytest_cache',
  'coverage',
  '.turbo',
  '.cache',
]);

const SOURCE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.py',
  '.rs',
  '.go',
  '.swift',
  '.dart',
  '.java',
  '.kt',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.cs',
  '.rb',
  '.php',
  '.vue',
  '.svelte',
]);

const TEST_PATH_RE =
  /(?:^|[/\\])(tests?|__tests__|spec|specs)(?:[/\\]|$)|\.(test|spec)\.[a-z0-9]+$|_test\.(go|py|rs)$|^test_.*\.py$/i;

function isTestFile(relPath: string): boolean {
  const base = path.basename(relPath);
  return TEST_PATH_RE.test(relPath) || TEST_PATH_RE.test(base);
}

function classifyScript(name: string, command: string): ScriptCategory {
  const n = name.toLowerCase();
  const c = command.toLowerCase();
  if (n === 'verify' || n === 'check' || n === 'ci') return 'verify';
  if (n.includes('typecheck') || n.includes('tsc') || /\btsc\b.*--noemit/.test(c)) return 'typecheck';
  if (n.includes('lint') || n.includes('format') || /\b(eslint|biome|prettier|ruff|clippy)\b/.test(c)) return 'lint';
  if (n === 'test' || n.startsWith('test:') || n.endsWith(':test') || n.includes('vitest') || n.includes('jest')) {
    return 'test';
  }
  if (n === 'build' || n.startsWith('build:') || n.includes('compile')) return 'build';
  if (n === 'dev' || n.startsWith('dev:') || n === 'start' || n === 'serve') return 'dev';
  return 'other';
}

function detectPackageManager(workspacePath: string, stack: ProjectStack): CodingWorkspaceInspection['packageManager'] {
  const has = (file: string) => fs.existsSync(path.join(workspacePath, file));
  if (has('pnpm-lock.yaml')) return 'pnpm';
  if (has('yarn.lock')) return 'yarn';
  if (has('package-lock.json') || has('package.json')) return 'npm';
  if (stack === 'rust' || has('Cargo.toml')) return 'cargo';
  if (stack === 'python' || has('pyproject.toml') || has('requirements.txt')) return 'python';
  if (stack === 'go' || has('go.mod')) return 'go';
  return 'unknown';
}

function formatNpmRun(pm: 'npm' | 'pnpm' | 'yarn', scriptName: string): string {
  if (scriptName === 'test') return pm === 'npm' ? 'npm test' : `${pm} test`;
  return pm === 'npm' ? `npm run ${scriptName}` : `${pm} ${scriptName}`;
}

function detectConfigFiles(workspacePath: string): string[] {
  const found: string[] = [];
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(workspacePath, { withFileTypes: true });
  } catch {
    return found;
  }

  const names = new Set(entries.map((e) => e.name));
  const exactCandidates = [
    'package.json',
    'tsconfig.json',
    'tsconfig.server.json',
    'Cargo.toml',
    'pyproject.toml',
    'requirements.txt',
    'setup.py',
    'go.mod',
    'Dockerfile',
    'docker-compose.yml',
    'docker-compose.yaml',
    'Makefile',
    'CMakeLists.txt',
    'Package.swift',
    'pubspec.yaml',
  ];

  for (const candidate of exactCandidates) {
    if (names.has(candidate)) found.push(candidate);
  }

  for (const entry of entries) {
    if (/^vite\.config\.[a-z0-9]+$/i.test(entry.name)) found.push(entry.name);
    else if (/^(eslint\.config|next\.config|vitest\.config|tailwind\.config)\.[a-z0-9]+$/i.test(entry.name)) {
      found.push(entry.name);
    }
  }

  const workflowsDir = path.join(workspacePath, '.github', 'workflows');
  if (fs.existsSync(workflowsDir)) {
    found.push('.github/workflows');
  }

  return Array.from(new Set(found)).sort();
}

function walkWorkspaceFiles(workspacePath: string): {
  sourceFileCount: number;
  testFileCount: number;
  totalFilesScanned: number;
  scanCapped: boolean;
} {
  let sourceFileCount = 0;
  let testFileCount = 0;
  let totalFilesScanned = 0;
  let scanCapped = false;

  const stack: string[] = [workspacePath];
  while (stack.length > 0 && !scanCapped) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (totalFilesScanned >= MAX_SCAN_FILES) {
        scanCapped = true;
        break;
      }

      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) {
          stack.push(path.join(dir, entry.name));
        }
        continue;
      }

      if (!entry.isFile()) continue;
      totalFilesScanned += 1;

      const ext = path.extname(entry.name).toLowerCase();
      if (!SOURCE_EXTENSIONS.has(ext)) continue;

      const relPath = path.relative(workspacePath, path.join(dir, entry.name));
      if (isTestFile(relPath)) {
        testFileCount += 1;
      } else {
        sourceFileCount += 1;
      }
    }
  }

  return { sourceFileCount, testFileCount, totalFilesScanned, scanCapped };
}

function stackDefaultCommands(
  stack: ProjectStack,
  workspacePath: string,
): CodingWorkspaceInspection['recommendedCommands'] {
  if (stack === 'rust') {
    return {
      verify: 'cargo check && cargo test',
      test: 'cargo test',
      build: 'cargo build',
      lint: 'cargo clippy --all-targets',
      typecheck: 'cargo check',
    };
  }
  if (stack === 'python') {
    const hasPyproject = fs.existsSync(path.join(workspacePath, 'pyproject.toml'));
    return {
      verify: 'pytest',
      test: 'pytest',
      build: hasPyproject ? 'python -m build' : null,
      lint: 'ruff check .',
      typecheck: 'mypy .',
    };
  }
  if (stack === 'go') {
    return {
      verify: 'go vet ./... && go test ./...',
      test: 'go test ./...',
      build: 'go build ./...',
      lint: 'go vet ./...',
      typecheck: 'go vet ./...',
    };
  }
  if (stack === 'swift') {
    return {
      verify: 'swift test',
      test: 'swift test',
      build: 'swift build',
      lint: null,
      typecheck: 'swift build',
    };
  }
  if (stack === 'flutter-dart') {
    return {
      verify: 'flutter analyze && flutter test',
      test: 'flutter test',
      build: 'flutter build',
      lint: 'flutter analyze',
      typecheck: 'dart analyze',
    };
  }
  return {
    verify: null,
    test: null,
    build: null,
    lint: null,
    typecheck: null,
  };
}

export function inspectCodingWorkspace(workspacePath: string): CodingWorkspaceInspection {
  const resolved = path.resolve(workspacePath);
  const exists = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory();
  const projectStack = exists ? detectProjectStack(resolved) : 'general';
  const packageManager = exists ? detectPackageManager(resolved, projectStack) : 'unknown';

  let projectName = path.basename(resolved) || 'workspace';
  const scripts: CodingWorkspaceScript[] = [];

  if (exists) {
    const pkgPath = path.join(resolved, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
          name?: unknown;
          scripts?: Record<string, unknown>;
        };
        if (typeof raw.name === 'string' && raw.name.trim()) {
          projectName = raw.name.trim();
        }
        const jsPm = packageManager === 'pnpm' || packageManager === 'yarn' ? packageManager : 'npm';
        if (raw.scripts && typeof raw.scripts === 'object') {
          for (const [name, value] of Object.entries(raw.scripts)) {
            if (typeof value !== 'string') continue;
            scripts.push({
              name,
              command: value,
              runCommand: formatNpmRun(jsPm, name),
              category: classifyScript(name, value),
            });
          }
        }
      } catch {
        // Ignore malformed package.json and continue with file inspection
      }
    }
  }

  const configFiles = exists ? detectConfigFiles(resolved) : [];
  const counts = exists
    ? walkWorkspaceFiles(resolved)
    : { sourceFileCount: 0, testFileCount: 0, totalFilesScanned: 0, scanCapped: false };

  const defaults = exists ? stackDefaultCommands(projectStack, resolved) : {
    verify: null,
    test: null,
    build: null,
    lint: null,
    typecheck: null,
  };

  const pickScript = (category: ScriptCategory, preferredNames: string[]): string | null => {
    for (const name of preferredNames) {
      const exact = scripts.find((s) => s.name === name);
      if (exact) return exact.runCommand;
    }
    const byCategory = scripts.find((s) => s.category === category);
    return byCategory ? byCategory.runCommand : null;
  };

  const recommendedCommands = {
    verify: pickScript('verify', ['verify', 'check', 'ci']) ?? defaults.verify,
    test: pickScript('test', ['test', 'test:unit']) ?? defaults.test,
    build: pickScript('build', ['build']) ?? defaults.build,
    lint: pickScript('lint', ['lint']) ?? defaults.lint,
    typecheck: pickScript('typecheck', ['typecheck', 'tsc', 'check:types']) ?? defaults.typecheck,
  };

  return {
    workspacePath: resolved,
    exists,
    projectName,
    projectStack,
    packageManager,
    sourceFileCount: counts.sourceFileCount,
    testFileCount: counts.testFileCount,
    totalFilesScanned: counts.totalFilesScanned,
    scanCapped: counts.scanCapped,
    configFiles,
    scripts,
    recommendedCommands,
  };
}

function buildVerifyCommandList(workspace: CodingWorkspaceInspection): string[] {
  const ordered = [
    workspace.recommendedCommands.typecheck,
    workspace.recommendedCommands.lint,
    workspace.recommendedCommands.test,
    workspace.recommendedCommands.build,
    workspace.recommendedCommands.verify,
  ].filter((cmd): cmd is string => Boolean(cmd));

  return Array.from(new Set(ordered));
}

function buildRiskChecklist(task: string, workspace: CodingWorkspaceInspection): CodingRiskItem[] {
  const lower = task.toLowerCase();
  const items: CodingRiskItem[] = [
    {
      id: 'auth',
      category: 'auth',
      severity: /\b(auth|login|session|token|jwt|oauth|permission|rbac|role|route|endpoint|api)\b/i.test(lower)
        ? 'high'
        : 'medium',
      title: 'Authentication & Authorization Boundaries',
      check: 'Verify route guards, workspace path validation, and least-privilege access checks remain intact.',
    },
    {
      id: 'secrets',
      category: 'secrets',
      severity: /\b(env|key|secret|token|credential|password|webhook|config)\b/i.test(lower) ? 'high' : 'medium',
      title: 'Secrets & Sensitive Data Hygiene',
      check: 'Ensure no API keys, tokens, credentials, or `.env` values are hardcoded, logged, or returned in responses.',
    },
    {
      id: 'breaking-changes',
      category: 'breaking-changes',
      severity: /\b(refactor|migrate|rename|remove|delete|schema|api|contract|upgrade)\b/i.test(lower)
        ? 'high'
        : 'medium',
      title: 'Breaking Changes & Backwards Compatibility',
      check: 'Confirm existing API payloads, exported types, and persisted data formats remain compatible with callers.',
    },
  ];

  if (/\b(sql|db|database|sqlite|postgres|migration|store)\b/i.test(lower)) {
    items.push({
      id: 'data-integrity',
      category: 'data',
      severity: 'high',
      title: 'Persistence & Data Integrity',
      check: 'Validate schema migrations, rollback safety, and parameterized queries before modifying stored data.',
    });
  }

  if (workspace.projectStack === 'typescript-react' || workspace.projectStack === 'typescript-node') {
    items.push({
      id: 'esm-types',
      category: 'breaking-changes',
      severity: 'low',
      title: 'Strict TypeScript & ESM Import Hygiene',
      check: 'Verify strict typechecking passes and server relative imports follow NodeNext `.js` specifier rules.',
    });
  }

  return items;
}

export function generateCodingPlan(opts: {
  task: string;
  workspacePath?: string | null;
  availableModels?: Array<{ name: string }>;
  modelStats?: ModelPerformanceStat[];
  currentModel?: string;
}): CodingPlanResult {
  const task = opts.task.trim();
  const workspace: CodingWorkspaceInspection = opts.workspacePath
    ? inspectCodingWorkspace(opts.workspacePath)
    : {
        workspacePath: '',
        exists: false,
        projectName: 'workspace',
        projectStack: 'general',
        packageManager: 'unknown',
        sourceFileCount: 0,
        testFileCount: 0,
        totalFilesScanned: 0,
        scanCapped: false,
        configFiles: [],
        scripts: [],
        recommendedCommands: {
          verify: null,
          test: null,
          build: null,
          lint: null,
          typecheck: null,
        },
      };

  const availableModels = (opts.availableModels ?? []).map((m) => ({ name: m.name }));
  const modelStats = opts.modelStats ?? [];
  const baselineModel = opts.currentModel?.trim() || '__coding_studio_auto__';

  // Force coding intent so decideAutoSwitch evaluates models strictly in Code mode context.
  const forcedCodingContent = `Implement and fix code in ${workspace.projectStack} project: ${task}`;
  const decision = decideAutoSwitch({
    content: forcedCodingContent,
    currentModel: baselineModel,
    currentMode: 'chat',
    workspacePath: workspace.exists ? workspace.workspacePath : null,
    availableModels,
    modelStats,
    enabled: true,
  });

  const nonEmbeddingModels = availableModels.filter(
    (m) => !/\b(embed|embedding|nomic-embed|mxbai-embed|bge-|rerank)\b/i.test(m.name),
  );

  let selectedModel = decision.toModel;
  if (selectedModel === '__coding_studio_auto__' || !selectedModel) {
    selectedModel = nonEmbeddingModels[0]?.name ?? decision.recommendedModel;
  }

  const stat = modelStats.find((s) => s.model.toLowerCase() === selectedModel.toLowerCase());
  const learnedBonus = computeAdaptiveLearningBonus(stat, 'code');
  const learnedFromHistory =
    decision.learnedFromHistory ||
    (stat !== undefined && ((stat.testsPassed ?? 0) > 0 || (stat.editsKept ?? 0) > 0) && learnedBonus > 0);

  const verifyCommands = buildVerifyCommandList(workspace);
  const riskChecklist = buildRiskChecklist(task, workspace);

  const configHint =
    workspace.configFiles.length > 0
      ? `Inspect key configuration files (${workspace.configFiles.slice(0, 6).join(', ')}) and relevant source modules.`
      : 'Locate the relevant source modules, entrypoints, and existing test suites.';

  const steps: CodingPlanStep[] = [
    {
      phase: 'inspect',
      title: 'Inspect Workspace & Existing Patterns',
      detail: `${configHint} Stack detected: ${workspace.projectStack} (${workspace.sourceFileCount} source files, ${workspace.testFileCount} test files).`,
    },
    {
      phase: 'implement',
      title: 'Implement Scoped Changes',
      detail: `Implement "${task}" with minimal, well-typed edits following existing module boundaries and error-handling conventions.`,
    },
    {
      phase: 'verify',
      title: 'Run Automated Verification',
      detail:
        verifyCommands.length > 0
          ? `Execute the project verification commands and add or update unit tests covering the new behavior.`
          : 'Run the project build/test suite and add focused unit tests covering happy paths and edge cases.',
      commands: verifyCommands,
    },
    {
      phase: 'review',
      title: 'Security & Diff Review',
      detail: 'Audit the git diff against the risk checklist (auth, secrets, breaking changes) and confirm no unintended files were modified.',
    },
  ];

  const promptLines = [
    `# Code Mode Engineering Brief`,
    `Project: ${workspace.projectName} (${workspace.projectStack})`,
    workspace.workspacePath ? `Workspace: ${workspace.workspacePath}` : null,
    `Selected Coding Model: ${selectedModel}${learnedFromHistory ? ' (boosted by past test/edit wins)' : ''}`,
    workspace.configFiles.length > 0 ? `Config Files: ${workspace.configFiles.join(', ')}` : null,
    '',
    `## Task`,
    task,
    '',
    `## Execution Plan`,
    ...steps.map((s, i) => `${i + 1}. [${s.phase.toUpperCase()}] ${s.title}: ${s.detail}`),
    '',
    `## Verification Commands`,
    ...(verifyCommands.length > 0
      ? verifyCommands.map((cmd) => `- \`${cmd}\``)
      : ['- Run project typecheck, build, and unit tests.']),
    '',
    `## Risk Checklist`,
    ...riskChecklist.map((r) => `- [${r.severity.toUpperCase()}] ${r.title}: ${r.check}`),
  ].filter((line): line is string => line !== null);

  return {
    task,
    generatedAt: new Date().toISOString(),
    workspace,
    modelSelection: {
      selectedModel,
      recommendedModel: decision.recommendedModel,
      projectStack: workspace.projectStack,
      confidence: decision.confidence,
      learnedFromHistory,
      learnedBonus,
      reason: decision.reason.replace('__coding_studio_auto__', selectedModel),
      statSummary: stat
        ? {
            turns: stat.turns ?? 0,
            testsPassed: stat.testsPassed ?? 0,
            testsFailed: stat.testsFailed ?? 0,
            editsKept: stat.editsKept ?? 0,
            editsRejected: stat.editsRejected ?? 0,
            upVotes: stat.upVotes ?? 0,
          }
        : null,
    },
    steps,
    verifyCommands,
    riskChecklist,
    codeModePrompt: promptLines.join('\n'),
  };
}
