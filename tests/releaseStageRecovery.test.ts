import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createReleaseDownloadRoutes } from '../server/routes/releaseDownload.js';
import { stageVerifiedDmg, verifyStagedDmg, type MacDmgAsset } from '../server/releaseDownload.js';
import { listStageReceipts, writeStageReceipt } from '../server/releaseStageRecords.js';

const installed='a'.repeat(40),first='b'.repeat(40),second='c'.repeat(40);
const image=Buffer.alloc(1024,9);image.write('koly',512,'ascii');
const digest='sha256:'+crypto.createHash('sha256').update(image).digest('hex');
function asset(commit:string):MacDmgAsset{return {commit,arch:'x64',name:'U1-Ai-macos-x64.dmg',assetId:commit===first?1:2,size:image.length,digest};}

function fixture(t:test.TestContext){
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'u1-stage-recovery-')));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 let downloads=0,health=0;const revealed:string[]=[];
 let beforeStage:()=>Promise<void>=async()=>{};
 const deps={
  root:()=>root,installed:()=>({installed,arch:'x64' as const}),allowed:()=>true,
  locate:async(_local:unknown,commit:string)=>asset(commit),
  stage:async(folder:string,a:MacDmgAsset)=>{downloads++;await beforeStage();return stageVerifiedDmg(folder,a,{allowed:()=>true,quarantine:async()=>{},fetcher:(async()=>new Response(image)) as typeof fetch});},
  verify:verifyStagedDmg,quarantine:async()=>{},reveal:async(file:string)=>{revealed.push(file);},
  health:async()=>{health++;return {state:'sent' as const};},
 };
 return {root,deps,revealed,counts:()=>({downloads,health}),delay:(fn:()=>Promise<void>)=>{beforeStage=fn;}};
}
async function server(t:test.TestContext,deps:any){
 const app=express();app.use(express.json());app.use(createReleaseDownloadRoutes(deps));
 const instance=await new Promise<ReturnType<typeof app.listen>>(resolve=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));});
 t.after(()=>new Promise<void>(resolve=>instance.close(()=>resolve())));
 const api='http://127.0.0.1:'+(instance.address() as AddressInfo).port+'/api/upkeep/mac-release/';
 return async(route:string,body?:unknown)=>{
  const res=await fetch(api+route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:undefined);
  return {code:res.status,data:await res.json() as any};
 };
}
const prepare=(expected:string)=>({expected,confirmed:true});

test('Finder move/delete or tamper invalidates the old stage and can download again without restart',async t=>{
 const f=fixture(t),request=await server(t,f.deps);
 const created=(await request('prepare',prepare(first))).data.prepared;
 assert.equal(created.state,'verified');
 assert.equal(created.health,'sent');
 const moved=path.join(f.root,'user-moved-installer.dmg');
 fs.renameSync(created.file,moved);
 assert.equal((await request('reveal',{id:created.id})).code,409);
 assert.equal((await request('prepared')).data.prepared,null);
 const renewed=(await request('prepare',prepare(first))).data.prepared;
 assert.notEqual(renewed.id,created.id);
 assert.deepEqual(fs.readFileSync(moved),image);
 assert.equal(f.counts().downloads,2);
 // Change bytes without changing the size; explicit prepare always rehashes.
 const changed=Buffer.from(image);changed[30]^=1;fs.writeFileSync(renewed.file,changed);
 const again=(await request('prepare',prepare(first))).data.prepared;
 assert.notEqual(again.id,renewed.id);
 assert.equal(f.counts().downloads,3);
 assert.deepEqual(fs.readFileSync(renewed.file),changed,'a user-changed file is preserved');
 const records=(await request('prepared')).data.records;
 assert.ok(records.some((r:any)=>r.id===renewed.id&&r.state==='unavailable'));
 assert.ok(records.some((r:any)=>r.id===again.id&&r.state==='verified'));
});

test('restart rehydrates stage receipt and health state, allows reuse without download, and exposes earlier releases',async t=>{
 const f=fixture(t);
 let request=await server(t,f.deps);
 const one=(await request('prepare',prepare(first))).data.prepared;
 request=await server(t,f.deps); // New backend router with no module-only state, same private data root.
 const restored=(await request('prepared')).data.prepared;
 assert.equal(restored.id,one.id);
 assert.equal(restored.health,'sent');
 const reused=(await request('prepare',prepare(first))).data.prepared;
 assert.equal(reused.id,one.id);
 assert.deepEqual(f.counts(),{downloads:1,health:1});
 await request('prepare',prepare(second));
 const listing=(await request('prepared')).data.records;
 assert.equal(listing.length,2);
 assert.equal((await request('reveal',{id:one.id})).code,200);
 assert.deepEqual(f.revealed,[one.file]);
 assert.equal(listStageReceipts(f.root).records.length,2);
});

test('busy status survives a client leaving, eventual result is visible, and no concurrent duplicate starts',async t=>{
 const f=fixture(t),request=await server(t,f.deps);
 let release!:()=>void,started!:()=>void;
 const gate=new Promise<void>(resolve=>release=resolve);
 const began=new Promise<void>(resolve=>started=resolve);
 f.delay(()=>{started();return gate;});
 const pending=request('prepare',prepare(first));await began;
 assert.equal((await request('prepared')).data.busy,true);
 assert.equal((await request('prepare',prepare(first))).code,409);
 release();
 assert.equal((await pending).code,200);
 const status=(await request('prepared')).data;
 assert.equal(status.busy,false);assert.equal(status.prepared.state,'verified');
 assert.equal(f.counts().downloads,1);
});

test('pending or failed downloads have discoverable receipts, and unowned staging contents are preserved',async t=>{
 const f=fixture(t),request=await server(t,f.deps);
 const dir=fs.mkdtempSync(path.join(f.root,'verified-update-'));fs.chmodSync(dir,0o700);
 const pending={...asset(first),id:crypto.randomUUID(),file:path.join(dir,asset(first).name)};
 writeStageReceipt(f.root,pending,'pending','pending');
 fs.writeFileSync(pending.file,'interrupted bytes');
 let status=(await request('prepared')).data;
 assert.ok(status.records.some((r:any)=>r.id===pending.id&&r.state==='unavailable'));
 assert.equal(status.prepared,null);
 let kept='';
 await assert.rejects(stageVerifiedDmg(f.root,asset(second),{allowed:()=>true,quarantine:async()=>{},fetcher:(async()=>{
  const receipt=listStageReceipts(f.root).records.find(r=>r.commit===second)!;
  kept=path.join(path.dirname(receipt.file),'user-kept-notes.txt');
  fs.writeFileSync(kept,'preserve');
  return new Response(Buffer.alloc(image.length,3));
 }) as typeof fetch}),/checksum/i);
 assert.equal(fs.readFileSync(kept,'utf8'),'preserve');
 status=(await request('prepared')).data;
 assert.ok(status.records.some((r:any)=>r.commit===second&&r.state==='unavailable'));
 assert.equal(fs.readFileSync(pending.file,'utf8'),'interrupted bytes');
});
