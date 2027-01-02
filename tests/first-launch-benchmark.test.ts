import assert from 'node:assert/strict';
import {test} from 'node:test';
import express from 'express';
import {systemRoutes} from '../server/routes/system.js';

test('first launch benchmark generates a local redacted report with actual measurements, and does not repeat on read', async t => {
  const app=express();
  app.use(express.json(),systemRoutes);
  const server=app.listen(0,'127.0.0.1');
  await new Promise<void>(r=>server.on('listening',r));
  t.after(()=>{server.closeAllConnections();server.close()});
  const base='http://127.0.0.1:'+(server.address() as {port:number}).port;
  const measured=await fetch(base+'/api/system/first-benchmark',{method:'POST'});
  assert.equal(measured.status,200);
  const report=await measured.json();
  assert.ok(report.cpuHashMiBPerSecond>0);
  assert.ok(report.memoryGiB>0);
  assert.equal(report.modelInference,'not-measured');
  assert.ok(report.recommendation);
  assert.doesNotMatch(JSON.stringify(report),/hostname|serialNumber|workspacePath|apiKey|accessToken|\/Users\//i);
  const next=await fetch(base+'/api/system/first-benchmark');
  assert.equal(next.status,200);
  assert.deepEqual(await next.json(),report);
  const saved=await fetch(base+'/api/system/first-benchmark',{method:'POST'});
  assert.deepEqual(await saved.json(),report);
  const download=await fetch(base+'/api/system/first-benchmark?download=1');
  assert.match(download.headers.get('content-disposition')??'',/u1-first-launch-benchmark\.json/);
  assert.deepEqual(await download.json(),report);
});
