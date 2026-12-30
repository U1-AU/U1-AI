import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';
import { emergencyGate, HALTED_MESSAGE, installEmergencyHalt, isHaltedRequest } from '../server/emergencyHalt.ts';
import { EmergencyStopController } from '../server/trustCenter.ts';
import { TurnManager } from '../server/turns.ts';

// U1-0141 Emergency stop: engaging it must end real work, not only record that it was pressed.

test('U1-0141 engaging the emergency stop ends running and queued answers', async () => {
  const controller = new EmergencyStopController({ codeGenerator: () => 'ESTOP-TEST' });
  const turns = new TurnManager(() => 1);
  const ended: string[] = [];
  const work = (id: string) => (_emit: unknown, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
      const end = () => {
        ended.push(id);
        resolve();
      };
      if (signal.aborted) end();
      else signal.addEventListener('abort', end);
    });
  turns.start('a', 'local-model-a', work('a'));
  turns.start('b', 'local-model-b', work('b')); // queued behind a, a different local model
  assert.equal(turns.size, 2);
  await new Promise((resolve) => setTimeout(resolve, 5)); // let the first answer start

  let jobsStopped = 0;
  let commandsStopped = 0;
  installEmergencyHalt(controller, {
    stopTurns: () => turns.stopAll(),
    stopJobs: () => { jobsStopped += 1; },
    stopCommands: () => { commandsStopped += 1; },
  });
  controller.engage('Agent is deleting files', 'tester');
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(turns.size, 0, 'no answer may keep running after the stop');
  assert.deepEqual(ended.sort(), ['a', 'b'], 'the running answer is aborted and the queued one never runs on');
  assert.equal(jobsStopped, 1);
  assert.equal(commandsStopped, 1);
});

test('U1-0141 a failing target does not keep the others from stopping', () => {
  const controller = new EmergencyStopController();
  let commandsStopped = false;
  let report: { failures: string[] } | undefined;
  installEmergencyHalt(
    controller,
    {
      stopTurns: () => { throw new Error('boom'); },
      stopJobs: () => {},
      stopCommands: () => { commandsStopped = true; },
    },
    (r) => { report = r; },
  );
  controller.engage('test', 'tester');
  assert.equal(commandsStopped, true);
  assert.deepEqual(report?.failures, ['turns: boom']);
});

test('U1-0141 the gate knows which requests start work and always lets stops through', () => {
  assert.equal(isHaltedRequest('POST', '/api/chat/stream'), true);
  assert.equal(isHaltedRequest('POST', '/api/approvals/abc'), true);
  assert.equal(isHaltedRequest('POST', '/api/terminal'), true);
  assert.equal(isHaltedRequest('POST', '/api/workspace/publish'), true);
  assert.equal(isHaltedRequest('POST', '/api/studio/tasks/abc/start'), true);
  assert.equal(isHaltedRequest('POST', '/api/studio/tasks/abc/stop'), false);
  assert.equal(isHaltedRequest('POST', '/api/chat/stop'), false);
  assert.equal(isHaltedRequest('POST', '/api/terminal/abc/stop'), false);
  assert.equal(isHaltedRequest('POST', '/api/trust/emergency-stop/release'), false);
  assert.equal(isHaltedRequest('GET', '/api/chat/stream'), false);
});

test('U1-0141 while engaged, new work gets 423 and release opens it again', async () => {
  const controller = new EmergencyStopController({ codeGenerator: () => 'ESTOP-OPEN' });
  const app = express();
  app.use(emergencyGate(controller));
  app.post('/api/chat/stream', (_req, res) => { res.json({ started: true }); });
  app.post('/api/chat/stop', (_req, res) => { res.json({ ok: true }); });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  const post = (p: string) => fetch(`http://127.0.0.1:${port}${p}`, { method: 'POST' });
  try {
    assert.equal((await post('/api/chat/stream')).status, 200);
    controller.engage('pause everything', 'tester');
    const blocked = await post('/api/chat/stream');
    assert.equal(blocked.status, 423);
    assert.equal(((await blocked.json()) as { error: string }).error, HALTED_MESSAGE);
    assert.equal((await post('/api/chat/stop')).status, 200, 'stopping is always allowed');
    controller.release('tester', 'ESTOP-OPEN');
    assert.equal((await post('/api/chat/stream')).status, 200);
  } finally {
    server.close();
  }
});
