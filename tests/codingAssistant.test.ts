import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import { generateCodingPlan, inspectCodingWorkspace } from '../server/codingAssistant.js';
import { codingAssistantRoutes } from '../server/routes/codingAssistant.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

test('inspectCodingWorkspace inspects the real U1-AI repository accurately', () => {
  const info = inspectCodingWorkspace(REPO_ROOT);

  assert.equal(info.exists, true);
  assert.equal(info.projectName, 'u1-ai');
  assert.equal(info.projectStack, 'typescript-react');
  assert.ok(info.sourceFileCount > 20, `expected >20 source files, got ${info.sourceFileCount}`);
  assert.ok(info.testFileCount > 20, `expected >20 test files, got ${info.testFileCount}`);
  assert.ok(info.totalFilesScanned <= 2000);

  assert.ok(info.configFiles.includes('package.json'));
  assert.ok(info.configFiles.includes('tsconfig.json'));
  assert.ok(info.configFiles.some((f) => f.startsWith('vite.config.')));

  const scriptNames = new Set(info.scripts.map((s) => s.name));
  assert.ok(scriptNames.has('typecheck'));
  assert.ok(scriptNames.has('build'));
  assert.ok(scriptNames.has('test'));
  assert.ok(scriptNames.has('verify'));

  assert.equal(info.recommendedCommands.typecheck, 'npm run typecheck');
  assert.equal(info.recommendedCommands.test, 'npm test');
  assert.equal(info.recommendedCommands.build, 'npm run build');
  assert.equal(info.recommendedCommands.verify, 'npm run verify');
});

test('inspectCodingWorkspace detects Python and Rust temp workspaces and skips ignored directories', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-coding-studio-'));
  try {
    // Python workspace
    const pyDir = path.join(tmpRoot, 'py-service');
    fs.mkdirSync(path.join(pyDir, 'app'), { recursive: true });
    fs.mkdirSync(path.join(pyDir, 'tests'), { recursive: true });
    fs.mkdirSync(path.join(pyDir, '.git'), { recursive: true });
    fs.mkdirSync(path.join(pyDir, 'node_modules', 'pkg'), { recursive: true });
    fs.mkdirSync(path.join(pyDir, '.github', 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(pyDir, 'pyproject.toml'), '[project]\nname = "py-service"\n');
    fs.writeFileSync(path.join(pyDir, 'Dockerfile'), 'FROM python:3.12-slim\n');
    fs.writeFileSync(path.join(pyDir, 'app', 'main.py'), 'print("ok")\n');
    fs.writeFileSync(path.join(pyDir, 'app', 'utils.py'), 'def add(a, b): return a + b\n');
    fs.writeFileSync(path.join(pyDir, 'tests', 'test_main.py'), 'def test_ok(): assert True\n');
    fs.writeFileSync(path.join(pyDir, '.git', 'ignored.py'), '# ignored\n');
    fs.writeFileSync(path.join(pyDir, 'node_modules', 'pkg', 'ignored.js'), '// ignored\n');

    const pyInfo = inspectCodingWorkspace(pyDir);
    assert.equal(pyInfo.exists, true);
    assert.equal(pyInfo.projectStack, 'python');
    assert.equal(pyInfo.sourceFileCount, 2);
    assert.equal(pyInfo.testFileCount, 1);
    assert.ok(pyInfo.configFiles.includes('pyproject.toml'));
    assert.ok(pyInfo.configFiles.includes('Dockerfile'));
    assert.ok(pyInfo.configFiles.includes('.github/workflows'));
    assert.equal(pyInfo.recommendedCommands.test, 'pytest');

    // Rust workspace
    const rsDir = path.join(tmpRoot, 'rs-engine');
    fs.mkdirSync(path.join(rsDir, 'src'), { recursive: true });
    fs.mkdirSync(path.join(rsDir, 'tests'), { recursive: true });
    fs.mkdirSync(path.join(rsDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(rsDir, 'Cargo.toml'), '[package]\nname = "rs-engine"\nversion = "0.1.0"\n');
    fs.writeFileSync(path.join(rsDir, 'src', 'lib.rs'), 'pub fn answer() -> i32 { 42 }\n');
    fs.writeFileSync(path.join(rsDir, 'tests', 'integration_test.rs'), '#[test] fn works() {}\n');
    fs.writeFileSync(path.join(rsDir, 'dist', 'ignored.rs'), '// ignored\n');

    const rsInfo = inspectCodingWorkspace(rsDir);
    assert.equal(rsInfo.exists, true);
    assert.equal(rsInfo.projectStack, 'rust');
    assert.equal(rsInfo.sourceFileCount, 1);
    assert.equal(rsInfo.testFileCount, 1);
    assert.ok(rsInfo.configFiles.includes('Cargo.toml'));
    assert.equal(rsInfo.recommendedCommands.test, 'cargo test');
    assert.equal(rsInfo.recommendedCommands.typecheck, 'cargo check');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('generateCodingPlan selects coding model boosted by learned test/edit wins and extracts verify scripts', () => {
  const plan = generateCodingPlan({
    task: 'Add JWT auth guard and secret redaction to the coding API routes',
    workspacePath: REPO_ROOT,
    availableModels: [
      { name: 'gemma3:4b' },
      { name: 'qwen2.5-coder:14b' },
      { name: 'deepseek-r1:14b' },
      { name: 'nomic-embed-text' },
    ],
    modelStats: [
      {
        model: 'deepseek-r1:14b',
        turns: 14,
        avgTokPerSec: 40,
        upVotes: 9,
        downVotes: 0,
        editsKept: 12,
        editsRejected: 0,
        testsPassed: 11,
        testsFailed: 0,
        lastUsedAt: Date.now(),
      },
      {
        model: 'qwen2.5-coder:14b',
        turns: 10,
        avgTokPerSec: 32,
        upVotes: 0,
        downVotes: 4,
        editsKept: 1,
        editsRejected: 6,
        testsPassed: 0,
        testsFailed: 5,
        lastUsedAt: Date.now(),
      },
    ],
  });

  assert.equal(plan.workspace.projectStack, 'typescript-react');
  assert.equal(plan.modelSelection.selectedModel, 'deepseek-r1:14b');
  assert.equal(plan.modelSelection.learnedFromHistory, true);
  assert.ok(plan.modelSelection.learnedBonus > 15);
  assert.equal(plan.modelSelection.statSummary?.testsPassed, 11);
  assert.equal(plan.modelSelection.statSummary?.editsKept, 12);

  assert.deepEqual(
    plan.steps.map((s) => s.phase),
    ['inspect', 'implement', 'verify', 'review'],
  );
  assert.ok(plan.verifyCommands.includes('npm run typecheck'));
  assert.ok(plan.verifyCommands.includes('npm test'));
  assert.ok(plan.verifyCommands.includes('npm run build'));

  const riskCategories = new Set(plan.riskChecklist.map((r) => r.category));
  assert.ok(riskCategories.has('auth'));
  assert.ok(riskCategories.has('secrets'));
  assert.ok(riskCategories.has('breaking-changes'));

  assert.match(plan.codeModePrompt, /Code Mode Engineering Brief/);
  assert.match(plan.codeModePrompt, /deepseek-r1:14b/);
  assert.match(plan.codeModePrompt, /npm run typecheck/);
});

test('codingAssistantRoutes exposes workspace inspection and coding plan HTTP endpoints with Zod validation', async () => {
  const app = express();
  app.use(express.json());
  app.use(
    codingAssistantRoutes({
      defaultRoot: () => REPO_ROOT,
      getAvailableModels: async () => [{ name: 'gemma3:4b' }, { name: 'qwen2.5-coder:14b' }],
      getModelStats: () => [
        {
          model: 'qwen2.5-coder:14b',
          turns: 8,
          avgTokPerSec: 36,
          upVotes: 5,
          downVotes: 0,
          editsKept: 7,
          editsRejected: 0,
          testsPassed: 6,
          testsFailed: 0,
          lastUsedAt: Date.now(),
        },
      ],
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // GET /api/coding-assistant/workspace
    const wsRes = await fetch(`${baseUrl}/api/coding-assistant/workspace`);
    assert.equal(wsRes.status, 200);
    const wsBody = (await wsRes.json()) as {
      projectName: string;
      projectStack: string;
      scripts: Array<{ name: string }>;
    };
    assert.equal(wsBody.projectName, 'u1-ai');
    assert.equal(wsBody.projectStack, 'typescript-react');
    assert.ok(wsBody.scripts.some((s) => s.name === 'typecheck'));

    // POST /api/coding-assistant/plan (valid)
    const planRes = await fetch(`${baseUrl}/api/coding-assistant/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: 'Refactor server/routes/codingAssistant.ts and run tests' }),
    });
    assert.equal(planRes.status, 200);
    const planBody = (await planRes.json()) as {
      modelSelection: { selectedModel: string; learnedFromHistory: boolean; projectStack: string };
      verifyCommands: string[];
      steps: Array<{ phase: string }>;
      codeModePrompt: string;
    };
    assert.equal(planBody.modelSelection.selectedModel, 'qwen2.5-coder:14b');
    assert.equal(planBody.modelSelection.learnedFromHistory, true);
    assert.equal(planBody.modelSelection.projectStack, 'typescript-react');
    assert.ok(planBody.verifyCommands.includes('npm test'));
    assert.equal(planBody.steps.length, 4);
    assert.ok(planBody.codeModePrompt.includes('Refactor server/routes/codingAssistant.ts'));

    // POST /api/coding-assistant/plan (invalid task -> 400)
    const badRes = await fetch(`${baseUrl}/api/coding-assistant/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: 'a' }),
    });
    assert.equal(badRes.status, 400);
    const badBody = (await badRes.json()) as { error: string };
    assert.ok(badBody.error.length > 0);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});
