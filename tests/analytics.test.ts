import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-analytics-'));
process.env.AETHER_DATA_DIR = dir;
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const { store } = await import('../server/store.js');
const analytics = await import('../server/analytics.js');
const { costOf } = await import('../shared/prices.js');

const HOUR = 3_600_000;
const near = (value: number | undefined, wanted: number) => assert.ok(value !== undefined && Math.abs(value - wanted) < 1e-9, `${value} is not ${wanted}`);

test('A cost uses the public price of each kind of token, and is never guessed', () => {
  assert.equal(costOf('qwen3.5:9b', { read: 1e6, written: 1e6 }), 0);
  near(costOf('anthropic:claude-opus-5-6', { read: 1e6, written: 1e6 }), 24);
  near(costOf('anthropic:claude-opus-5-6', { read: 1e6, cached: 6e5, cacheWrite: 1e5, written: 0 }), 0.3 * 4 + 0.6 * 0.2 + 0.5);
  near(costOf('anthropic:claude-opus-5-6', { read: 1e6, written: 1e6, fast: true }), 48);
  near(costOf('openai:gpt-6.2-sol', { read: 272_000, written: 0 }), 0.544);
  near(costOf('openai:gpt-6.2-sol', { read: 300_000, written: 1e6 }), 1.2 + 15);
  near(costOf('anthropic:claude-haiku-5-5', { read: 200_000, written: 1e6 }), 0.1 + 2.5);
  assert.equal(costOf('openai:gpt-9', { read: 1, written: 1 }), undefined);
});

test('Answers from before counting began are taken from the chats, every version of them', () => {
  const at = Date.now() - 2 * HOUR;
  store.saveConversation({
    id: 'old', title: 'Old', pinned: false, model: 'qwen3.5:9b', mode: 'chat', workspacePath: null, createdAt: at, updatedAt: at,
    messages: [
      { id: 'q', role: 'user', content: 'A private question', createdAt: at },
      {
        id: 'a', role: 'assistant', content: 'Two', createdAt: at, metrics: { promptTokens: 10, completionTokens: 20, evalDurationMs: 1000 },
        versions: [
          { content: 'One', metrics: { promptTokens: 10, completionTokens: 30, evalDurationMs: 1000 } },
          { content: 'Two', metrics: { promptTokens: 10, completionTokens: 20, evalDurationMs: 1000 } },
        ],
      },
    ],
  });
  const report = analytics.analyticsReport('7');
  assert.equal(report.total.answers, 2);
  assert.deepEqual([report.total.read, report.total.written], [20, 50]);
  assert.equal(report.models[0].speed, undefined, 'legacy timings have no provenance');
  assert.equal(report.models[0].unverifiedSamples, 2);
  assert.equal(report.models[0].tokens, 70);
  assert.equal(report.hours.flat().reduce((sum, value) => sum + value), 2);
});

test('Requests, answers and work are counted, and models with no known price are named', () => {
  analytics.recordRequest('anthropic:claude-opus-5-6', { read: 1e6, written: 0, ms: 5000, writingMs: 0 });
  analytics.recordRequest('openai:gpt-9', { read: 5, written: 5 });
  analytics.recordAnswer('anthropic:claude-opus-5-6', true);
  analytics.recordAnswer('anthropic:claude-opus-5-6', false);
  analytics.recordWork('edit', true);
  analytics.recordWork('command', false);
  const report = analytics.analyticsReport('30');
  assert.equal(report.steps.length, 30);
  assert.equal(report.total.answers, 4);
  assert.equal(report.total.failed, 1);
  assert.equal(report.total.edits, 1);
  assert.equal(report.total.commands, 1);
  near(report.total.cost, 4);
  near(report.steps.at(-1)!.cloud.cost, 4);
  assert.deepEqual(report.unpriced, ['openai:gpt-9']);
  assert.equal(report.before, undefined, 'there is nothing complete to compare with yet');
  for (const [range, length] of [['7', 7], ['90', 13], ['365', 12]] as const) {
    const other = analytics.analyticsReport(range);
    assert.equal(other.steps.length, length);
    assert.equal(other.steps.reduce((sum, step) => sum + step.local.answers + step.cloud.answers, 0), 4);
  }
});

test('Known engine and observed workloads remain separate; estimated and unknown rates do not rank', () => {
  const model = 'fixture-model';
  analytics.recordRequest(model, { read: 2, written: 100, writingMs: 1000, speedBasis: 'engine', firstOutputMs: 200 });
  analytics.recordRequest(model, { read: 2, written: 100, writingMs: 3000, speedBasis: 'engine', firstOutputMs: 600 });
  analytics.recordRequest(model, { read: 2, written: 20, writingMs: 2000, speedBasis: 'observed', firstOutputMs: 1000 });
  analytics.recordRequest(model, { read: 0, written: 2000, writingMs: 10, speedBasis: 'estimated' });
  analytics.recordRequest(model, { read: 0, written: 500, writingMs: 10 });
  const report = analytics.analyticsReport('7').models.find(item => item.model === model)!;
  assert.equal(report.speed, 50, 'engine rate is duration weighted');
  assert.equal(report.engineSamples, 2);
  assert.equal(report.observedSpeed, 10);
  assert.equal(report.observedSamples, 1);
  assert.equal(report.unverifiedSamples, 2);
  assert.equal(report.firstOutputMs, 600);
  assert.equal(report.firstOutputSamples, 3);
});

test('No text is kept, a spreadsheet can’t be tricked into running a name, and off means off', () => {
  analytics.recordAnswer('=HYPERLINK("x")', true);
  const csv = analytics.analyticsCsv();
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(!csv.includes('private question'));
  assert.equal(fs.statSync(path.join(dir, 'analytics.sqlite')).mode & 0o777, 0o600);
  const before = analytics.analyticsReport('7').total.answers;
  store.updateSettings({ analytics: false });
  analytics.recordAnswer('qwen3.5:9b', true);
  assert.equal(analytics.analyticsReport('7').total.answers, before);
  analytics.clearAnalytics();
  assert.equal(analytics.analyticsReport('365').total.answers, 0);
});
