import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { once } from 'node:events';
import fs from 'node:fs';
import express from 'express';
import { STARTER_MODEL, STARTER_RAM_BYTES, STARTER_DISK_BYTES } from '../shared/starterModel.js';
import { DEFAULT_SETTINGS, store } from '../server/store.js';
import { starterStatus, verifyStarterManifest, type StarterInputs } from '../server/starterModel.js';
import { createSetupRoutes } from '../server/routes/setup.js';
import { downloadManager } from '../server/downloads.js';
import { contextFor } from '../server/contextSize.js';
import type { InstalledModel } from '../shared/types.js';

const manifest=fs.readFileSync(new URL('./fixtures/starter-manifest.json',import.meta.url));
const reviewed:InstalledModel={name:STARTER_MODEL.id,capabilities:['completion','tools','vision'],digest:STARTER_MODEL.digest,
  sizeBytes:1_945_781_181,modifiedAt:''};
const example:StarterInputs={settings:{...DEFAULT_SETTINGS},initialModel:DEFAULT_SETTINGS.defaultModel,hasChats:false,
  memoryBytes:STARTER_RAM_BYTES,freeBytes:STARTER_DISK_BYTES,arch:'x64',engineOnline:true,models:[],jobs:[]};

test('the exact low-load starter fits Intel and ARM hosts conservatively; unsafe or unknown inputs do not schedule downloads',async()=>{
  assert.equal(starterStatus(example).state,'available');
  assert.equal(starterStatus({...example,arch:'arm64'}).state,'available');
  for(const patch of [
    {arch:'ia32'},{memoryBytes:STARTER_RAM_BYTES-1},{freeBytes:STARTER_DISK_BYTES-1},{freeBytes:NaN},
    {engineOnline:false},{models:undefined},{hasChats:true},
    {settings:{...example.settings,blockOutside:true}},{settings:{...example.settings,setupDone:true}},
    {settings:{...example.settings,defaultModel:'explicit-choice'}},{settings:{...example.settings,provider:'local_api' as const}},
    {settings:{...example.settings,ollamaUrl:'https://example.org'}},{settings:{...example.settings,ollamaUrl:'http://127.0.0.1:11434/path'}},
    {models:[reviewed]}, {models:[{...reviewed,name:'existing-chat:1b'}]},
    {models:[{...reviewed,digest:'wrong'}]},
  ]) assert.equal(starterStatus({...example,...patch}).state,'blocked',JSON.stringify(patch));
  assert.equal(await contextFor({...DEFAULT_SETTINGS},STARTER_MODEL.id),4096);
  assert.equal(await contextFor({...DEFAULT_SETTINGS,contextLimit:8192},STARTER_MODEL.id),8192,'explicit context is preserved');
});

test('official model manifest pin checks full content, fails changed metadata and never follows redirects',async()=>{
  let calls=0;
  await verifyStarterManifest(new AbortController().signal,async(url,init)=>{
    calls++;assert.equal(url,STARTER_MODEL.manifest);assert.equal(init?.redirect,'error');
    return new Response(manifest);
  });
  assert.equal(calls,1);
  await assert.rejects(verifyStarterManifest(new AbortController().signal,async()=>new Response('{}')), /identity has changed/);
  await assert.rejects(verifyStarterManifest(new AbortController().signal,async()=>new Response('unavailable',{status:503})),/could not be reached/);
});

test('first-run starter is cancellable, retries explicitly, pins the local identity and does not override an explicit model selection',async()=>{
  let models:Record<string,unknown>[]=[];
  let pulls=0,probes=0,manifestChecks=0,probeMode:'ok'|'fail'|'held'='ok';
  let releaseManifest:()=>void=()=>{};
  let manifestHold:Promise<void>|undefined=new Promise(resolve=>{releaseManifest=resolve;});
  let releaseProbe:()=>void=()=>{};
  let probeHold:Promise<void>|undefined;
  const engine=createServer(async(req,res)=>{
    res.setHeader('content-type','application/json');
    if(req.url==='/api/version'){res.end(JSON.stringify({version:'0.40.0'}));return}
    if(req.url==='/api/tags'){res.end(JSON.stringify({models}));return}
    if(req.url==='/api/ps'){res.end(JSON.stringify({models:[]}));return}
    let data='';for await(const chunk of req)data+=chunk;
    const body=JSON.parse(data||'{}');
    if(req.url==='/api/pull'){
      pulls++;assert.equal(body.model,STARTER_MODEL.id);
      res.setHeader('content-type','application/x-ndjson');
      res.write(JSON.stringify({status:'pulling',total:100,completed:50})+'\n');
      models=[{...reviewed,size:reviewed.sizeBytes,details:{quantization_level:'Q4_K_M'}}];
      res.end(JSON.stringify({status:'success'})+'\n');return;
    }
    if(req.url==='/api/generate'){
      probes++;assert.equal(body.model,STARTER_MODEL.id);assert.equal(body.prompt,'Reply with OK.');
      assert.equal(body.think,false);assert.equal(body.options.num_ctx,2048);
      if(probeMode==='held')await probeHold;
      res.end(JSON.stringify(probeMode==='fail'?{response:'',done:true}:{response:'OK',done:true}));return;
    }
    res.statusCode=404;res.end('{}');
  }).listen(0,'127.0.0.1');
  const routes=createSetupRoutes({resources:()=>({memoryBytes:12*1024**3,freeBytes:10*1024**3,arch:'x64'}),
    reviewManifest:async(signal)=>{
      manifestChecks++;
      if(manifestHold)await manifestHold;
      signal.throwIfAborted();
      await verifyStarterManifest(signal,async()=>new Response(manifest));
    }});
  const app=express().use(express.json()).use(routes).listen(0,'127.0.0.1');
  await Promise.all([once(engine,'listening'),once(app,'listening')]);
  const base='http://127.0.0.1:'+(app.address() as AddressInfo).port;
  const url='http://127.0.0.1:'+(engine.address() as AddressInfo).port;
  const get=async()=>await(await fetch(base+'/api/setup')).json();
  const action=async(action:string)=>await fetch(base+'/api/setup/starter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,dailyChecks:false})});
  const waitFor=async(state:string)=>{
    for(let i=0;i<100;i++){
      const got=downloadManager.list().find(j=>j.id===STARTER_MODEL.id);
      if(got?.state===state)return got;
      await new Promise(resolve=>setTimeout(resolve,30));
    }
    throw Error('Starter never reached '+state);
  };
  try{
    store.updateSettings({...DEFAULT_SETTINGS,ollamaUrl:url,blockOutside:true});
    assert.equal((await get()).starter.state,'blocked');
    assert.equal((await action('start')).status,409);
    assert.equal(manifestChecks,0);assert.equal(pulls,0);
    store.updateSettings({blockOutside:false});
    assert.equal((await get()).starter.state,'available');
    assert.equal((await action('start')).status,202);
    assert.equal((await action('start')).status,200,'duplicate start observes one existing job');
    assert.equal(manifestChecks,1);
    await action('cancel');releaseManifest();manifestHold=undefined;
    await waitFor('cancelled');assert.equal(pulls,0);
    assert.equal((await action('start')).status,409,'cancelled attempt is not automatic again');
    assert.equal(downloadManager.dismiss(STARTER_MODEL.id),false,'durable cancellation cannot be dismissed before setup ends');
    assert.equal((await action('retry')).status,202);await waitFor('completed');
    assert.equal(pulls,1);assert.equal(manifestChecks,2);
    assert.equal(store.getSettings().defaultModel,DEFAULT_SETTINGS.defaultModel,'download is not selection');
    models[0].digest='changed';
    assert.equal((await get()).starter.state,'failed');
    assert.equal((await action('activate')).status,409);assert.equal(probes,0);
    models[0].digest=STARTER_MODEL.digest;
    assert.equal((await get()).starter.state,'downloaded');
    probeMode='fail';
    assert.equal((await action('activate')).status,502);
    assert.equal((await get()).starter.state,'verification-failed');
    assert.equal((await action('activate')).status,409,'probe failure needs explicit retry');
    probeMode='held';probeHold=new Promise(resolve=>{releaseProbe=resolve;});
    const checking=action('retry-check');
    for(let i=0;i<100&&probes<2;i++)await new Promise(resolve=>setTimeout(resolve,20));
    assert.equal(probes,2);
    store.updateSettings({defaultModel:'my-explicit-model'});releaseProbe();
    assert.equal((await checking).status,409);
    assert.equal(store.getSettings().defaultModel,'my-explicit-model','concurrent selection wins');
    store.updateSettings({defaultModel:DEFAULT_SETTINGS.defaultModel});
    probeMode='held';probeHold=new Promise(resolve=>{releaseProbe=resolve;});
    store.updateSettings({dailyChecks:false});
    const finishing=action('retry-check');
    for(let i=0;i<100&&probes<3;i++)await new Promise(resolve=>setTimeout(resolve,20));
    assert.equal(probes,3);
    store.updateSettings({dailyChecks:true});releaseProbe();
    assert.equal((await finishing).status,200);
    const saved=store.getSettings();
    assert.equal(saved.defaultModel,STARTER_MODEL.id);assert.equal(saved.setupDone,true);
    assert.equal(saved.enableThinking,false);assert.equal(saved.maxParallelTurns,1);
    assert.equal(saved.allowPaidModels,false);assert.equal(saved.dailyChecks,true,'a preference updated during inference wins over the captured request');
    assert.equal((await action('start')).status,409,'returning profile never pulls again');
  }finally{
    releaseManifest();releaseProbe();engine.close();app.close();
  }
});
