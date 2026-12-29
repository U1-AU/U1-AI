import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import type { HuggingFaceModel } from '../shared/types.js';
import {
  BASELINE_MODEL_CATALOG,
  compareModels,
  computeModelSimilarity,
  discoverModels,
  findSimilarModels,
  getCatalogModel,
  type ModelSource,
} from '../server/modelDiscovery.js';
import { modelDiscoveryRoutes } from '../server/routes/modelDiscovery.js';
import { store } from '../server/store.js';

async function startTestServer(): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const app = express();
  app.use(express.json());
  app.use(modelDiscoveryRoutes());

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind test HTTP server.');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    baseUrl,
    close: () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

test('discoverModels returns curated catalog across all sources and filters by source and query', async () => {
  const all = await discoverModels({ source: 'all', limit: 50 });
  assert.equal(all.source, 'all');
  assert.equal(all.window, '7d');
  assert.equal(all.liveHuggingFace, false);
  assert.equal(all.total, BASELINE_MODEL_CATALOG.length);
  assert.equal(all.items.length, BASELINE_MODEL_CATALOG.length);

  const sources: ModelSource[] = ['ollama', 'huggingface', 'x', 'open'];
  for (const src of sources) {
    const res = await discoverModels({ source: src, limit: 50 });
    assert.equal(res.source, src);
    assert.ok(res.items.length >= 4, `Expected at least 4 models for source ${src}`);
    assert.ok(res.items.every((item) => item.source === src));
  }

  // Query filtering across name, provider, tags, pullRef
  const coderRes = await discoverModels({ query: 'coder', limit: 20 });
  assert.ok(coderRes.items.length >= 2);
  assert.ok(coderRes.items.some((m) => m.id === 'qwen2.5-coder:14b'));
  assert.ok(coderRes.items.some((m) => m.id === 'hf.co/bartowski/Qwen2.5-Coder-7B-Instruct-GGUF'));

  const grokRes = await discoverModels({ query: 'grok', source: 'x' });
  assert.equal(grokRes.items.length, 4);
  assert.ok(grokRes.items.every((m) => m.source === 'x'));
});

test('discoverModels produces distinct trending orderings for 1d vs 7d vs 30d windows', async () => {
  const res1d = await discoverModels({ source: 'all', window: '1d', sort: 'trending', limit: 10 });
  const res7d = await discoverModels({ source: 'all', window: '7d', sort: 'trending', limit: 10 });
  const res30d = await discoverModels({ source: 'all', window: '30d', sort: 'trending', limit: 10 });

  assert.equal(res1d.window, '1d');
  assert.equal(res7d.window, '7d');
  assert.equal(res30d.window, '30d');

  // Verify each window is strictly sorted descending by its own trending score
  for (let i = 1; i < res1d.items.length; i++) {
    assert.ok(res1d.items[i - 1].trending.d1 >= res1d.items[i].trending.d1);
  }
  for (let i = 1; i < res7d.items.length; i++) {
    assert.ok(res7d.items[i - 1].trending.d7 >= res7d.items[i].trending.d7);
  }
  for (let i = 1; i < res30d.items.length; i++) {
    assert.ok(res30d.items[i - 1].trending.d30 >= res30d.items[i].trending.d30);
  }

  const order1d = res1d.items.map((m) => m.id);
  const order7d = res7d.items.map((m) => m.id);
  const order30d = res30d.items.map((m) => m.id);

  assert.notDeepEqual(order1d, order7d, '1d and 7d trending orders should differ');
  assert.notDeepEqual(order7d, order30d, '7d and 30d trending orders should differ');
  assert.notDeepEqual(order1d, order30d, '1d and 30d trending orders should differ');
  assert.notEqual(order1d[0], order30d[0], 'Top 1d breakout model should differ from top 30d leader');
});

test('discoverModels respects blockOutside: true and merges live HF results safely when allowed', async () => {
  let hubCalls = 0;
  const mockLiveModels: HuggingFaceModel[] = [
    {
      id: 'bartowski/Live-Test-Coder-14B-GGUF',
      author: 'bartowski',
      name: 'Live-Test-Coder-14B-GGUF',
      downloads: 420_000,
      likes: 1_250,
      trendingScore: 68,
      updatedAt: '2026-03-10T00:00:00Z',
      tags: ['code', 'reasoning'],
      gated: false,
      capabilities: ['tools', 'thinking'],
      sizeB: 14,
      maxContext: 131072,
      licence: 'apache-2.0',
      languages: ['en'],
      pullRef: 'hf.co/bartowski/Live-Test-Coder-14B-GGUF:Q4_K_M',
    },
  ];

  const mockSearchHub = async () => {
    hubCalls += 1;
    return mockLiveModels;
  };

  // Offline privacy mode: blockOutside = true MUST prevent live HF calls
  const blocked = await discoverModels({
    source: 'huggingface',
    liveSearch: true,
    blockOutside: true,
    searchHubFn: mockSearchHub,
  });
  assert.equal(hubCalls, 0);
  assert.equal(blocked.liveHuggingFace, false);
  assert.ok(blocked.items.every((m) => m.live === false));

  // Online mode: liveSearch = true and blockOutside = false merges live HF models deterministically
  const online = await discoverModels({
    source: 'huggingface',
    liveSearch: true,
    blockOutside: false,
    searchHubFn: mockSearchHub,
  });
  assert.equal(hubCalls, 1);
  assert.equal(online.liveHuggingFace, true);
  const liveEntry = online.items.find((m) => m.id === 'hf.co/bartowski/Live-Test-Coder-14B-GGUF');
  assert.ok(liveEntry, 'Live Hugging Face model should be merged');
  assert.equal(liveEntry.live, true);
  assert.equal(liveEntry.source, 'huggingface');
  assert.ok(liveEntry.trending.d1 >= 10 && liveEntry.trending.d1 <= 99);
  assert.ok(liveEntry.trending.d7 >= 10 && liveEntry.trending.d7 <= 99);
  assert.ok(liveEntry.trending.d30 >= 10 && liveEntry.trending.d30 <= 99);

  // Offline/network error resilience: never crashes when searchHub rejects
  const failing = await discoverModels({
    source: 'all',
    liveSearch: true,
    blockOutside: false,
    searchHubFn: async () => {
      throw new Error('ENETUNREACH');
    },
  });
  assert.equal(failing.liveHuggingFace, false);
  assert.ok(failing.items.length > 0);
});

test('computeModelSimilarity satisfies self-similarity = 100%, symmetry, bounds, and explains tradeoffs', () => {
  const qwenCoder = getCatalogModel('qwen2.5-coder:14b')!;
  const deepseek14b = getCatalogModel('deepseek-r1:14b')!;
  const llava = getCatalogModel('llava:13b')!;
  const llama3b = getCatalogModel('llama3.2:3b')!;

  assert.ok(qwenCoder && deepseek14b && llava && llama3b);

  // Self-similarity must equal 100%
  const selfSim = computeModelSimilarity(qwenCoder, qwenCoder);
  assert.equal(selfSim.similarityPct, 100);
  assert.equal(selfSim.tradeoffs.length, 0);

  // Exact symmetry
  const ab = computeModelSimilarity(qwenCoder, deepseek14b);
  const ba = computeModelSimilarity(deepseek14b, qwenCoder);
  assert.equal(ab.similarityPct, ba.similarityPct);
  assert.ok(ab.similarityPct > 0 && ab.similarityPct <= 100);

  // Similar 14B text/code models should be more similar than a 14B coder vs 13B vision-only-focused LLaVA
  const coderVsLlava = computeModelSimilarity(qwenCoder, llava);
  assert.ok(
    ab.similarityPct > coderVsLlava.similarityPct,
    `Expected qwen2.5-coder:14b <-> deepseek-r1:14b (${ab.similarityPct}%) > qwen2.5-coder:14b <-> llava:13b (${coderVsLlava.similarityPct}%)`,
  );

  // Tradeoffs should highlight RAM/coding/vision differences
  const coderVsSmall = computeModelSimilarity(qwenCoder, llama3b);
  assert.ok(coderVsSmall.tradeoffs.some((t) => /RAM/i.test(t)));
  assert.ok(coderVsSmall.tradeoffs.some((t) => /coding/i.test(t)));
  assert.ok(coderVsLlava.tradeoffs.some((t) => /vision/i.test(t)));
});

test('compareModels computes RAM fit, category winners, pairwise similarity, and top 5 similar recommendations', () => {
  const result = compareModels({
    modelIds: ['qwen2.5-coder:14b', 'llama3.3:70b', 'llama3.2:3b', 'gemini-2.5-pro'],
    ramGb: 16,
  });

  assert.equal(result.ramGb, 16);
  assert.equal(result.models.length, 4);
  assert.equal(result.missingIds.length, 0);

  const byId = new Map(result.models.map((entry) => [entry.model.id, entry]));
  assert.equal(byId.get('qwen2.5-coder:14b')?.fitsRam, true);
  assert.equal(byId.get('llama3.2:3b')?.fitsRam, true);
  assert.equal(byId.get('llama3.3:70b')?.fitsRam, false);
  assert.match(byId.get('llama3.3:70b')?.ramNote ?? '', /Exceeds 16 GB RAM/i);
  assert.equal(byId.get('gemini-2.5-pro')?.fitsRam, true);

  // Category winners
  assert.equal(result.winners.bestOverall, 'gemini-2.5-pro');
  assert.equal(result.winners.bestCoding, 'gemini-2.5-pro');
  assert.equal(result.winners.bestReasoning, 'gemini-2.5-pro');
  assert.equal(result.winners.fastest, 'llama3.2:3b');
  assert.equal(result.winners.longestContext, 'gemini-2.5-pro');
  assert.equal(result.winners.lightestRam, 'llama3.2:3b');

  // Pairwise matrix checks
  assert.equal(result.similarityMatrix['qwen2.5-coder:14b']['qwen2.5-coder:14b'], 100);
  assert.equal(
    result.similarityMatrix['qwen2.5-coder:14b']['llama3.3:70b'],
    result.similarityMatrix['llama3.3:70b']['qwen2.5-coder:14b'],
  );
  assert.equal(result.pairwise.length, 6); // C(4, 2) = 6

  // Top 5 similar recommendations to first selected model (excluding itself)
  assert.equal(result.similarRecommendations.length, 5);
  assert.ok(result.similarRecommendations.every((r) => r.model.id !== 'qwen2.5-coder:14b'));
  for (let i = 1; i < result.similarRecommendations.length; i++) {
    assert.ok(result.similarRecommendations[i - 1].similarityPct >= result.similarRecommendations[i].similarityPct);
  }

  // Standalone findSimilarModels helper
  const sim = findSimilarModels('deepseek-r1:14b', 3);
  assert.ok(sim);
  assert.equal(sim.recommendations.length, 3);
  assert.equal(sim.recommendations[0].model.id, 'hf.co/bartowski/DeepSeek-R1-Distill-Qwen-14B-GGUF');
});

test('Express HTTP routes serve discover, compare-specs, and similar/:id with Zod validation and blockOutside', async () => {
  const { baseUrl, close } = await startTestServer();
  const originalBlockOutside = store.getSettings().blockOutside;

  try {
    // 1. GET /api/models/discover with window & source
    const discResp = await fetch(`${baseUrl}/api/models/discover?source=ollama&window=1d&limit=5`);
    assert.equal(discResp.status, 200);
    const discData = (await discResp.json()) as {
      window: string;
      source: string;
      liveHuggingFace: boolean;
      items: Array<{ id: string; source: string }>;
    };
    assert.equal(discData.window, '1d');
    assert.equal(discData.source, 'ollama');
    assert.equal(discData.liveHuggingFace, false);
    assert.equal(discData.items.length, 5);
    assert.ok(discData.items.every((m) => m.source === 'ollama'));

    // 2. GET /api/models/discover respects store.getSettings().blockOutside
    store.updateSettings({ blockOutside: true });
    const blockedResp = await fetch(`${baseUrl}/api/models/discover?source=huggingface&liveSearch=true`);
    assert.equal(blockedResp.status, 200);
    const blockedData = (await blockedResp.json()) as { liveHuggingFace: boolean; items: unknown[] };
    assert.equal(blockedData.liveHuggingFace, false);
    assert.ok(blockedData.items.length >= 4);

    // 3. Invalid query param returns 400
    const badDiscResp = await fetch(`${baseUrl}/api/models/discover?window=90d`);
    assert.equal(badDiscResp.status, 400);

    // 4. POST /api/models/compare-specs
    const cmpResp = await fetch(`${baseUrl}/api/models/compare-specs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modelIds: ['deepseek-r1:14b', 'deepseek-r1:32b', 'phi4:14b'],
        ramGb: 16,
      }),
    });
    assert.equal(cmpResp.status, 200);
    const cmpData = (await cmpResp.json()) as {
      ramGb: number;
      models: Array<{ model: { id: string }; fitsRam: boolean }>;
      winners: { bestReasoning: string };
      similarRecommendations: unknown[];
    };
    assert.equal(cmpData.ramGb, 16);
    assert.equal(cmpData.models.length, 3);
    assert.equal(cmpData.winners.bestReasoning, 'deepseek-r1:32b');
    assert.equal(cmpData.similarRecommendations.length, 5);

    // 5. Invalid body returns 400; unknown models return 404
    const badCmpResp = await fetch(`${baseUrl}/api/models/compare-specs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelIds: [] }),
    });
    assert.equal(badCmpResp.status, 400);

    const missingCmpResp = await fetch(`${baseUrl}/api/models/compare-specs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelIds: ['nonexistent:999b'] }),
    });
    assert.equal(missingCmpResp.status, 404);

    // 6. GET /api/models/similar/:id (including URL-encoded ID with slashes)
    const encodedId = encodeURIComponent('hf.co/unsloth/gemma-3-12b-it-GGUF');
    const simResp = await fetch(`${baseUrl}/api/models/similar/${encodedId}?limit=4`);
    assert.equal(simResp.status, 200);
    const simData = (await simResp.json()) as {
      model: { id: string };
      recommendations: Array<{ model: { id: string }; similarityPct: number }>;
    };
    assert.equal(simData.model.id, 'hf.co/unsloth/gemma-3-12b-it-GGUF');
    assert.equal(simData.recommendations.length, 4);
    assert.equal(simData.recommendations[0].model.id, 'gemma3:12b');

    const notFoundSimResp = await fetch(`${baseUrl}/api/models/similar/does-not-exist`);
    assert.equal(notFoundSimResp.status, 404);
  } finally {
    store.updateSettings({ blockOutside: originalBlockOutside });
    await close();
  }
});
