import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AppSettings } from '../shared/types';
import { effectiveWorkload, workloadParallelLimit, workloadProfile } from '../shared/workload';
const saved = { provider: 'ollama', contextLimit: 32768, enableThinking: true, selfCritiqueEnabled: true, maxParallelTurns: 4, fastMode: true, blockOutside: true, dailyLimit: 9 } as AppSettings;
test('quiet caps new Ollama workloads without touching custom or spend and privacy settings', () => {
  const settings = {...saved, workloadProfile: 'quiet'} as AppSettings;
  const result = effectiveWorkload(settings, 'qwen3.5:4b');
  assert.deepEqual([result.contextLimit, result.enableThinking, result.selfCritiqueEnabled, result.maxParallelTurns], [4096, false, false, 1]);
  assert.equal(result.blockOutside, true);
  assert.equal(result.fastMode, true);
  assert.equal(result.dailyLimit, 9);
  assert.equal(settings.contextLimit, 32768);
  assert.equal(effectiveWorkload({...settings, workloadProfile: 'custom'}, 'qwen3.5:4b').contextLimit, 32768);
});
test('cloud and compatible servers do not claim local context or thinking controls', () => {
  for (const model of ['openai:gpt-6', 'qwen3:cloud']) {
    const result = effectiveWorkload({...saved, workloadProfile:'quiet'}, model);
    assert.equal(result.contextLimit, saved.contextLimit);
    assert.equal(result.enableThinking, true);
  }
  assert.equal(effectiveWorkload({...saved, provider:'local_api', workloadProfile:'quiet'}, 'local-model').contextLimit, saved.contextLimit);
});
test('balanced and focused limit concurrent chats without increasing configured concurrency or quality requests', () => {
  assert.equal(workloadParallelLimit({...saved, workloadProfile:'balanced', maxParallelTurns:1}),1);
  assert.equal(workloadParallelLimit({...saved, workloadProfile:'balanced'}),2);
  assert.equal(workloadParallelLimit({...saved, workloadProfile:'focused'}),1);
  assert.equal(effectiveWorkload({...saved, workloadProfile:'focused'}, 'qwen').selfCritiqueEnabled, true);
  assert.equal(workloadProfile('invalid'),'custom');
});

import { parseThermalSnapshot } from '../server/system';
import { TurnManager } from '../server/turns';
test('unsupported or malformed thermal telemetry is unknown, never a fake full-speed reading', () => {
  const unsupported = parseThermalSnapshot('', '');
  assert.equal(unsupported.cpuSpeedLimit, undefined);
  assert.equal(unsupported.cpuSchedulerLimit, undefined);
  assert.equal(unsupported.powerSource, 'Unknown');
  const known = parseThermalSnapshot('CPU_Speed_Limit = 55\nCPU_Scheduler_Limit = 80', "Now drawing from 'Battery Power'\n 45%;");
  assert.equal(known.cpuSpeedLimit, 55); assert.equal(known.cpuSchedulerLimit, 80); assert.equal(known.batteryPercent, 45);
  assert.equal(parseThermalSnapshot('CPU_Speed_Limit = 200', '').cpuSpeedLimit, undefined);
});
test('changing profile does not stop running turns and queues the next chat', async () => {
  let settings = {...saved, workloadProfile: 'quiet'} as AppSettings;
  const manager = new TurnManager(() => workloadParallelLimit(settings));
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  manager.start('a','local',() => gate);
  manager.start('b','local',async () => {});
  assert.deepEqual(manager.list().map(turn => turn.state), ['running','queued']);
  settings = {...settings, workloadProfile:'custom'};
  manager.start('c','local',async () => {});
  assert.deepEqual(manager.list().map(turn => turn.state), ['running','running','running']);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(manager.size, 0);
});

test('automatic optimisation uses measured device load without changing model permissions, limits or chosen quality',()=>{
  const automatic={...saved,workloadProfile:'adaptive' as const};
  const weak={totalMemoryBytes:8*1024**3,freeMemoryBytes:2*1024**3,cores:4,powerSource:'Battery' as const,cpuSpeedLimit:80};
  const strong={totalMemoryBytes:64*1024**3,freeMemoryBytes:32*1024**3,cores:16,powerSource:'AC' as const,cpuSpeedLimit:100};
  assert.equal(workloadParallelLimit(automatic,weak),1);
  assert.equal(workloadParallelLimit(automatic,strong),4);
  assert.equal(workloadParallelLimit({...automatic,maxParallelTurns:1},strong),1);
  assert.equal(workloadProfile('adaptive'),'adaptive');
  const effective=effectiveWorkload(automatic,'qwen3.5:4b',weak);
  assert.deepEqual([effective.contextLimit,effective.enableThinking,effective.selfCritiqueEnabled,effective.blockOutside,effective.dailyLimit], [saved.contextLimit,saved.enableThinking,saved.selfCritiqueEnabled,saved.blockOutside,saved.dailyLimit]);
  assert.equal(effective.maxParallelTurns,1);
  assert.equal(workloadParallelLimit({...automatic,workloadProfile:'custom'},weak),4);
});
