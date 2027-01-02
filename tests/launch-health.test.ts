import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildLaunchReport, publishLaunchReport} from '../server/launchHealth.js';

test('launch report only permits bounded numeric diagnostics and never copies identity or text',()=>{
 const input={buildId:'123456789',lagMs:25.13,rendererErrors:2,longTasks:3,rendererSeen:true,hostname:'private-laptop',prompt:'private chat',token:'secret-path'};
 const report=buildLaunchReport(input);
 assert.equal(report.lagMs,25.1);
 assert.equal(report.rendererErrors,2);
 assert.equal(report.longTasks,3);
 assert.doesNotMatch(JSON.stringify(report),/private|secret|hostname|prompt|token/);
 const bad=buildLaunchReport({...input,buildId:'my private path',lagMs:NaN,rendererErrors:-2,rendererSeen:false});
 assert.equal(bad.buildId,'unknown');
 assert.equal(bad.lagMs,null);
 assert.equal(bad.rendererErrors,null);
});

test('public GitHub reporting is disabled without explicit consent and sends only a fixed repository and sanitised fields',async()=>{
 const report=buildLaunchReport({buildId:'123456789',lagMs:50,rendererErrors:1,longTasks:2,rendererSeen:true});
 const calls:{url:string;method?:string;body?:unknown}[]=[];
 const fetcher=(async(input:unknown,init?:RequestInit)=> {
  const url=String(input);calls.push({url,method:init?.method,body:init?.body});
  return init?.method==='GET'?Response.json([{title:'U1 automatic launch diagnostics',number:12,pull_request:undefined}]):Response.json({id:123});
 }) as typeof fetch;
 assert.equal((await publishLaunchReport(report,undefined,false,fetcher)).state,'disabled');
 assert.equal(calls.length,0);
 const result=await publishLaunchReport(report,'github_pat_synthetic123456789',true,fetcher);
 assert.equal(result.state,'sent');
 assert.equal(result.issue,12);
 assert.equal(calls[1].url,'https://api.github.com/repos/U1-AU/U1-AI/issues/12/comments');
 assert.doesNotMatch(String(calls[1].body),/github_pat|private chat|hostname|\/Users\//);
 assert.match(String(calls[1].body),/renderer errors/i);
});

test('update HEALTH delivery stays off without the pre-existing reporting credential',async()=>{
 const {publishUpdateHealth}=await import('../server/launchHealth.js');
 assert.equal((await publishUpdateHealth()).state,'disabled');
});
