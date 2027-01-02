import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BriefingLedger, melbourneDay, buildDailyBriefing } from '../server/dailyBriefing.js';

const time = (iso:string)=>Date.parse(iso);
test('Melbourne 11 am respects summer and winter offsets',()=>{
 assert.deepEqual(melbourneDay(time('2026-12-26T00:00:00Z')), {day:'2026-12-26',due:true});
 assert.equal(melbourneDay(time('2026-12-25T23:59:00Z')).due,false);
 assert.equal(melbourneDay(time('2026-07-26T00:59:00Z')).due,false);
 assert.deepEqual(melbourneDay(time('2026-07-26T01:00:00Z')),{day:'2026-07-26',due:true});
});
const input = {projects:2,activeProjects:1,projectChats:3,reminders:4,overdueReminders:1,scheduledTasks:2,completed:1,failures:1,approvals:2,running:1,defaultModel:'local-test',provider:'ollama',offline:true,halted:false};
test('digest uses saved activity and honest market/model status',()=>{
 const receipt=buildDailyBriefing('2026-12-26',123,input);
 assert.ok(receipt.sections.some(s=>s.body.includes('2 projects')));
 assert.ok(receipt.sections.some(s=>s.body.includes('4 reminders')));
 assert.ok(receipt.sections.some(s=>s.body.includes('local-test')&&s.body.includes('not checked')));
 assert.ok(receipt.sections.some(s=>s.body.includes('not connected')&&s.body.includes('No market signal')));
});
test('ledger respects opt-out, generates one per local date, persists on restart and catches up same day',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'u1-briefing-')); const file=path.join(dir,'daily.json');
 try{
  let ledger=new BriefingLedger(file); let n=0; const snapshot=()=>{n++;return input};
  assert.equal(ledger.tick(false,snapshot,time('2026-12-26T00:00Z')),undefined);
  assert.equal(ledger.tick(true,snapshot,time('2026-12-25T23:59Z')),undefined);
  assert.equal(ledger.tick(true,snapshot,time('2026-12-26T03:00Z'))?.day,'2026-12-26');
  assert.equal(n,1);
  ledger=new BriefingLedger(file);
  assert.equal(ledger.latest()?.day,'2026-12-26');
  ledger.tick(true,snapshot,time('2026-12-26T04:00Z')); assert.equal(n,1);
  ledger.tick(true,snapshot,time('2026-12-27T01:00Z')); assert.equal(n,2);
  assert.equal(ledger.latest()?.day,'2026-12-27');
 } finally {fs.rmSync(dir,{recursive:true,force:true})}
});

test('configurable briefing includes selected items and omits disabled categories',()=>{
 const receipt=buildDailyBriefing('2026-12-26',123,{...input,subscriptions:{categories:['github'],projectIds:['p'],botIds:['b']},selected:[{title:'Project: U1',body:'1 saved chat updated'},{title:'Bot: Research',body:'No recent run'}],github:'GitHub not connected'});
 assert.deepEqual(receipt.sections.map(s=>s.title),['Project: U1','Bot: Research','GitHub repositories']);
 assert.equal(receipt.sections.at(-1)?.body,'GitHub not connected');
});

import { githubBriefing } from '../server/briefingGithub.js';
test('GitHub briefing never fetches without explicit network permission and dedicated token', async()=>{
 let calls=0;
 const mock=(async()=>{calls++;return new Response('[]')}) as typeof fetch;
 assert.match(await githubBriefing(false,'token',Date.now(),mock),/not permitted/);
 assert.match(await githubBriefing(true,undefined,Date.now(),mock),/not connected/);
 assert.equal(calls,0);
});
test('GitHub briefing reads only authorized repository metadata and labels activity',async()=>{
 const mock=(async(url,init)=>{
  assert.equal(String(url).split('?')[0],'https://api.github.com/user/repos');
  assert.equal(init?.method,'GET');
  assert.equal(init?.redirect,'error');
  return new Response(JSON.stringify([{full_name:'demo/repo',pushed_at:'2026-12-26T00:00:00Z'}]));
 }) as typeof fetch;
 const result=await githubBriefing(true,'synthetic-token',time('2026-12-26T12:00Z'),mock);
 assert.match(result,/1 accessible repositories checked; 1 pushed/);
 assert.match(result,/demo\/repo/);
 assert.match(result,/do not imply tests/);
});

import { defaultBriefingSubscriptions, updateBriefingItem } from '../shared/briefingPreferences.js';
test('explicit item selection is immutable, idempotent and removable',()=>{
 const original=defaultBriefingSubscriptions();
 const enabled=updateBriefingItem(original,'botIds','bot-id',true);
 assert.deepEqual(original.botIds,[]);
 assert.deepEqual(updateBriefingItem(enabled,'botIds','bot-id',true).botIds,['bot-id']);
 assert.deepEqual(updateBriefingItem(enabled,'botIds','bot-id',false).botIds,[]);
 assert.equal(original.categories.includes('github'),false);
});
