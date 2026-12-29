import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { Conversation, InstalledModel, LocalTask } from '../shared/types.js';
import {
  buildDurableAlerts,
  cleanTextForSpeech,
  estimateContextTokens,
  exportFilenameForTitle,
  formatConversationMarkdown,
  isModelOnline,
  rankSecondOpinionModels,
  viewOf,
} from '../src/lib/appHelpers.js';

const ROOT = path.resolve(import.meta.dirname, '..');

function countBraceBalance(css: string): { balanced: boolean; minDepth: number; endDepth: number } {
  let depth = 0;
  let minDepth = 0;
  for (const ch of css) {
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth < minDepth) minDepth = depth;
    }
  }
  return { balanced: depth === 0 && minDepth >= 0, minDepth, endDepth: depth };
}

test('appHelpers: viewOf, cleanTextForSpeech, markdown export, and context token estimation', () => {
  const conv: Conversation = {
    id: 'c1',
    title: 'My Test Chat!!',
    pinned: false,
    model: 'qwen3.5:4b',
    mode: 'chat',
    workspacePath: null,
    createdAt: 1,
    updatedAt: 2,
    messages: [
      { id: 'm1', role: 'user', content: 'Hello **world**', createdAt: 1 },
      { id: 'm2', role: 'assistant', content: 'Hi! ```ts\nconst x = 1;\n``` [link](https://example.com)', createdAt: 2 },
    ],
  };

  assert.equal(viewOf(conv), 'chat');
  assert.equal(viewOf({ ...conv, mode: 'agent' }), 'code');

  assert.equal(cleanTextForSpeech('Check ```js\nalert(1)\n``` and [docs](https://u1.example)!'), 'Check  code block omitted  and docs!');
  assert.equal(exportFilenameForTitle('My Test Chat!!'), 'my-test-chat.md');
  assert.equal(exportFilenameForTitle('   '), 'chat.md');
  assert.match(formatConversationMarkdown(conv), /### You\n\nHello \*\*world\*\*\n\n---\n\n### U1 AI/);

  // Fallback character heuristic when metrics absent
  assert.ok(estimateContextTokens(conv) > 0);
  // Uses authoritative contextTokens when present
  const withMetrics: Conversation = {
    ...conv,
    messages: [...conv.messages, { id: 'm3', role: 'assistant', content: 'ok', createdAt: 3, metrics: { contextTokens: 1234 } }],
  };
  assert.equal(estimateContextTokens(withMetrics), 1234);
});

test('appHelpers: rankSecondOpinionModels prioritizes local models and respects localOnly boundary', () => {
  const models: InstalledModel[] = [
    { name: 'qwen3.5:4b', label: 'Qwen Local', sizeBytes: 100, modifiedAt: '2026-12-29T00:00:00Z' },
    { name: 'claude-sonnet-4-6', label: 'Claude', cloud: 'anthropic', sizeBytes: 0, modifiedAt: '2026-12-29T00:00:00Z' },
    { name: 'llama3.3:latest', label: 'Llama Local', sizeBytes: 200, modifiedAt: '2026-12-29T00:00:00Z' },
    { name: 'nomic-embed-text', label: 'Embed', sizeBytes: 50, modifiedAt: '2026-12-29T00:00:00Z', capabilities: ['embedding'] },
  ];

  assert.equal(isModelOnline('qwen3.5:4b', models), false);
  assert.equal(isModelOnline('claude-sonnet-4-6', models), true);

  const ranked = rankSecondOpinionModels(models, 'qwen3.5:4b', false);
  assert.deepEqual(
    ranked.map((m) => m.name),
    ['llama3.3:latest', 'claude-sonnet-4-6'],
  );

  const localOnly = rankSecondOpinionModels(models, 'qwen3.5:4b', true);
  assert.deepEqual(
    localOnly.map((m) => m.name),
    ['llama3.3:latest'],
  );
});

test('appHelpers: buildDurableAlerts maps chat and task records to exact handlers', () => {
  const opened: string[] = [];
  const conv: Conversation = {
    id: 'chat-1',
    title: 'Build Review',
    pinned: false,
    model: 'qwen3.5:4b',
    mode: 'chat',
    workspacePath: null,
    createdAt: 1,
    updatedAt: 10,
    messages: [],
  };
  const task: LocalTask = {
    id: 'task-1',
    name: 'Nightly Check',
    prompt: 'check',
    model: 'qwen3.5:4b',
    every: 'daily',
    enabled: true,
    running: false,
    finishedAt: 20,
    createdAt: 1,
  };

  const alerts = buildDurableAlerts(
    [
      { id: 'a1', target: 'chat', targetId: 'chat-1', outcome: 'approval', at: 10, seen: false },
      { id: 'a2', target: 'task', targetId: 'task-1', outcome: 'finished', at: 20, seen: true },
    ],
    [conv],
    [task],
    {
      openChat: (id) => opened.push(`chat:${id}`),
      openTask: (t) => opened.push(`task:${t.id}`),
      reviewTask: (id) => opened.push(`review:${id}`),
      snooze: (id) => opened.push(`snooze:${id}`),
    },
  );

  assert.equal(alerts.length, 2);
  assert.equal(alerts[0].pending, true);
  assert.match(alerts[0].message, /Build Review needs your approval/);
  alerts[0].open?.();
  alerts[1].open?.();
  alerts[0].snooze?.();
  assert.deepEqual(opened, ['chat:chat-1', 'task:task-1', 'snooze:a1']);
});

test('AUD-16 modularised CSS stylesheets preserve brace balance and exact cascade order in src/main.tsx', () => {
  const cssFiles = [
    'src/live.css',
    'src/styles/panels.css',
    'src/styles/workspace.css',
    'src/styles/activities.css',
  ];
  for (const rel of cssFiles) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing CSS module: ${rel}`);
    const content = fs.readFileSync(abs, 'utf8');
    assert.ok(content.trim().length > 100, `CSS module unexpectedly empty: ${rel}`);
    const balance = countBraceBalance(content);
    assert.equal(balance.balanced, true, `${rel} has unbalanced braces: ${JSON.stringify(balance)}`);
  }

  const mainTsx = fs.readFileSync(path.join(ROOT, 'src', 'main.tsx'), 'utf8');
  const idxLive = mainTsx.indexOf("import './live.css';");
  const idxPanels = mainTsx.indexOf("import './styles/panels.css';");
  const idxWorkspace = mainTsx.indexOf("import './styles/workspace.css';");
  const idxActivities = mainTsx.indexOf("import './styles/activities.css';");
  const idxShell = mainTsx.indexOf("import './shell.css';");
  assert.ok(idxLive > 0 && idxLive < idxPanels && idxPanels < idxWorkspace && idxWorkspace < idxActivities && idxActivities < idxShell);

  const discordDoc = fs.readFileSync(path.join(ROOT, 'docs', 'discord-sync.md'), 'utf8');
  assert.match(discordDoc, /discord-sync\.yml/);
  assert.match(discordDoc, /Rollback/i);
});
