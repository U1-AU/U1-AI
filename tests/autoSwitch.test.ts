import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  classifyPromptIntent,
  computeAdaptiveLearningBonus,
  decideAutoSwitch,
  detectProjectStack,
  summarizeBrainLearning,
} from '../server/autoSwitch.js';
import { discoverModels } from '../server/modelDiscovery.js';

test('classifyPromptIntent distinguishes general Chatbot Q&A from Coding/Project jobs', () => {
  const qa = classifyPromptIntent('Hey! Can you explain how photosynthesis works in simple terms?');
  assert.equal(qa.intent, 'chat');

  const job = classifyPromptIntent('Fix the TypeScript bug in server/routes/chat.ts and run npm run test');
  assert.equal(job.intent, 'code');
  assert.ok(job.confidence >= 0.75);
});

test('detectProjectStack detects TypeScript/React, Python, and Rust workspaces accurately', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-stack-'));
  try {
    const tsDir = path.join(tmpRoot, 'ts-app');
    fs.mkdirSync(tsDir);
    fs.writeFileSync(path.join(tsDir, 'package.json'), JSON.stringify({ dependencies: { react: '^19.0.0' }, devDependencies: { typescript: '^5.0.0' } }));
    assert.equal(detectProjectStack(tsDir), 'typescript-react');

    const pyDir = path.join(tmpRoot, 'py-app');
    fs.mkdirSync(pyDir);
    fs.writeFileSync(path.join(pyDir, 'pyproject.toml'), '[project]\nname = "demo"\n');
    assert.equal(detectProjectStack(pyDir), 'python');

    const rsDir = path.join(tmpRoot, 'rs-app');
    fs.mkdirSync(rsDir);
    fs.writeFileSync(path.join(rsDir, 'Cargo.toml'), '[package]\nname = "demo"\n');
    assert.equal(detectProjectStack(rsDir), 'rust');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('decideAutoSwitch stays on Chatbot model for general Q&A and auto-switches to Code mode + coding model for jobs', () => {
  const available = [
    { name: 'gemma3:4b' },
    { name: 'llama3.1:8b' },
    { name: 'qwen2.5-coder:14b' },
    { name: 'nomic-embed-text' },
  ];

  // 1. General Q&A from chat mode -> stays chat mode on Chatbot model
  const chatDecision = decideAutoSwitch({
    content: 'What are 5 healthy breakfast ideas?',
    currentModel: 'gemma3:4b',
    currentMode: 'chat',
    availableModels: available,
  });
  assert.equal(chatDecision.intent, 'chat');
  assert.equal(chatDecision.toMode, 'chat');
  assert.equal(chatDecision.toModel, 'gemma3:4b');

  // 2. Coding job from chat mode -> auto-switches to agent (Code) mode and qwen2.5-coder:14b
  const codeDecision = decideAutoSwitch({
    content: 'Build a new React component in src/components/Banner.tsx and fix the CSS error',
    currentModel: 'gemma3:4b',
    currentMode: 'chat',
    availableModels: available,
  });
  assert.equal(codeDecision.intent, 'code');
  assert.equal(codeDecision.toMode, 'agent');
  assert.equal(codeDecision.modeSwitched, true);
  assert.equal(codeDecision.toModel, 'qwen2.5-coder:14b');
  assert.equal(codeDecision.modelSwitched, true);
});

test('Adaptive self-improving brain boosts models with real test/edit wins and down-ranks failing models', () => {
  const stats = [
    {
      model: 'deepseek-r1:14b',
      turns: 12,
      avgTokPerSec: 38,
      upVotes: 8,
      downVotes: 0,
      editsKept: 10,
      editsRejected: 0,
      testsPassed: 9,
      testsFailed: 0,
      lastUsedAt: Date.now(),
    },
    {
      model: 'qwen2.5-coder:14b',
      turns: 10,
      avgTokPerSec: 30,
      upVotes: 0,
      downVotes: 5,
      editsKept: 1,
      editsRejected: 7,
      testsPassed: 0,
      testsFailed: 6,
      lastUsedAt: Date.now(),
    },
  ];

  assert.ok(computeAdaptiveLearningBonus(stats[0], 'code') > 15);
  assert.ok(computeAdaptiveLearningBonus(stats[1], 'code') < -10);

  const decision = decideAutoSwitch({
    content: 'Refactor server/store.ts and make all unit tests pass',
    currentModel: 'qwen2.5-coder:14b',
    currentMode: 'agent',
    availableModels: [{ name: 'qwen2.5-coder:14b' }, { name: 'deepseek-r1:14b' }],
    modelStats: stats,
  });
  assert.equal(decision.toModel, 'deepseek-r1:14b');
  assert.equal(decision.learnedFromHistory, true);

  const summary = summarizeBrainLearning(stats, true);
  assert.equal(summary.topCodingModel, 'deepseek-r1:14b');
  assert.equal(summary.selfImprovementActive, true);
  assert.equal(summary.totalRecordedTurns, 22);
});

test('discoverModels role=chatbot returns dedicated ChatGPT-style conversational Chatbot models', async () => {
  const res = await discoverModels({ role: 'chatbot', window: '7d', blockOutside: true });
  assert.ok(res.items.length >= 6);
  assert.ok(res.items.some((m) => m.id === 'chatgpt-4o-latest'));
  assert.ok(res.items.some((m) => m.id === 'gemma3:4b'));
  assert.ok(res.items.some((m) => m.id === 'llama3.1:8b'));
  assert.ok(res.items.some((m) => m.id === 'mistral:7b'));
});

test('automatic model selection never crosses from a local model to an online model', () => {
  const decision = decideAutoSwitch({
    content: 'Build a React component and fix the bug', currentModel: 'gemma3:4b', currentMode: 'chat',
    availableModels: [{ name: 'gemma3:4b' }, { name: 'claude-opus-5.6-cloud', remote: true }, { name: 'anthropic:claude-opus-5-6', cloud: 'anthropic' }],
  });
  assert.equal(decision.toModel, 'gemma3:4b');
  assert.equal(decision.toMode, 'agent');
});
test('a manually chosen model stays pinned while the coding workspace can still open', () => {
  const decision = decideAutoSwitch({
    content: 'Build a React component and fix the bug', currentModel: 'gemma3:4b', currentMode: 'chat',
    availableModels: [{ name: 'gemma3:4b' }, { name: 'qwen3-coder:14b' }], explicitModelOverride: true,
  });
  assert.equal(decision.toModel, 'gemma3:4b');
  assert.equal(decision.toMode, 'agent');
});
