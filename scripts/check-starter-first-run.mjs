// Render the actual production Setup UI. Starter protocol responses are synthetic;
// server unit/integration tests exercise the true pinned model and local engine gates.
// No weight download, inference provider account or customer data is involved.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp,realpath,rm,chmod } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { STARTER_MODEL } from '../dist-server/shared/starterModel.js';

const reservation=createServer();
await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));
const {port}=reservation.address();await new Promise(resolve=>reservation.close(resolve));
const profile=await realpath(await mkdtemp(join(tmpdir(),'u1-starter-ui-')));
await chmod(profile,0o700);
const key=randomBytes(24).toString('hex'),base='http://127.0.0.1:'+port;
const headers={'x-u1-key':key,'content-type':'application/json'};
const app=spawn(process.execPath,['dist-server/server/index.js'],{env:{...process.env,AETHER_DATA_DIR:profile,PORT:String(port),U1_DOOR_KEY:key},stdio:['ignore','ignore','inherit']});
const stopped=new Promise(resolve=>app.once('exit',resolve));
let browser;
try {
  let healthy=false;
  for(let i=0;i<80;i++){
    try{healthy=(await fetch(base+'/api/health',{headers,signal:AbortSignal.timeout(1000)})).ok}catch{}
    if(healthy||app.exitCode!==null)break;
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  assert.ok(healthy,'Local app did not start');
  const patch=async(body)=>{
    const res=await fetch(base+'/api/settings',{method:'PATCH',headers,body:JSON.stringify(body)});
    assert.ok(res.ok);return res.json();
  };
  const state=async()=>await(await fetch(base+'/api/state',{headers})).json();
  // Actual backend remains offline/free throughout this synthetic renderer test.
  await patch({setupDone:false,defaultModel:'qwen3.5:4b',blockOutside:true,provider:'ollama',ollamaUrl:'http://127.0.0.1:1',dailyChecks:false,autoUpdateFromGithub:false,morningSummary:false,reduceMotion:true,theme:'dark'});
  browser=await chromium.launch({headless:true,...(process.env.U1_BROWSER_EXECUTABLE?{executablePath:process.env.U1_BROWSER_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});
  const errors=[];
  let stage='available', actions=[],checked=false,active=false;
  let releaseCheck;const pendingCheck=new Promise(resolve=>{releaseCheck=resolve;});
  const job=()=>({id:STARTER_MODEL.id,model:STARTER_MODEL.id,state:stage==='cancelled'?'cancelled':['downloaded','verification-failed'].includes(stage)?'completed':'downloading',status:'Synthetic download',completed:45,total:100,percent:45,bytesPerSec:5,startedAt:1,updatedAt:1,purpose:'starter'});
  const report=()=>({computer:{name:'Synthetic Intel device',chip:'CPU',memoryGb:8,freeGb:12,fast:false},ollama:stage==='blocked'?'missing':'running',canOpenOllama:false,voice:false,installed:['downloaded','verification-failed'].includes(stage)?[STARTER_MODEL.id]:[],
    best:{id:'qwen3.5:4b',sizeGb:3.3,capabilities:['tools'],maxContext:262144},parallel:1,
    starter:{model:STARTER_MODEL,state:stage,message:stage==='verification-failed'?'Local check failed. Retry.':'Synthetic starter status',retry:['cancelled','verification-failed','failed'].includes(stage),...(!['available','blocked'].includes(stage)&&{job:job()})}});
  const pageFor=async viewport=>{
    const page=await browser.newPage({viewport,reducedMotion:'reduce',timezoneId:'Australia/Melbourne',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) U1/3.1 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36'});
    page.setDefaultTimeout(20_000);page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/api/setup',r=>r.fulfill({json:report()}));
    await page.route('**/api/setup/starter',async r=>{
      const {action}=r.request().postDataJSON();actions.push(action);
      if(action==='start'||action==='retry'){stage='downloading';return r.fulfill({status:202,json:{job:job()}});}
      if(action==='cancel'){stage='cancelled';return r.fulfill({json:{ok:true}});}
      if(action==='activate'&&!checked){checked=true;stage='verification-failed';return r.fulfill({status:502,json:{error:'The local model check did not finish.'}});}
      if(action==='retry-check'||action==='activate'){
        await pendingCheck;
        const settings=await patch({setupDone:true,defaultModel:STARTER_MODEL.id,enableThinking:false,maxParallelTurns:1});
        active=true;return r.fulfill({json:{ok:true,settings}});
      }
      return r.fulfill({status:400,json:{error:'Unexpected action'}});
    });
    await page.route('**/api/models',r=>active?r.fulfill({json:{online:true,models:[{name:STARTER_MODEL.id,sizeBytes:1_945_781_181,modifiedAt:'',capabilities:['completion','tools']}]}}):r.fulfill({json:{online:false,models:[]}}));
    await page.goto(base+'/?key='+key,{waitUntil:'domcontentloaded'});
    return page;
  };
  const page=await pageFor({width:660,height:720});
  const setup=page.getByRole('dialog',{name:'Set up U1'});
  await setup.getByRole('progressbar',{name:'Downloading everyday starter model'}).waitFor({state:'visible'});
  assert.equal(await setup.getByRole('progressbar',{name:'Downloading everyday starter model'}).getAttribute('aria-valuenow'),'45');
  assert.ok(await setup.getByText(/1.95 GB download/).isVisible());
  assert.deepEqual(actions,['start'],'one automatic request on a fresh profile');
  await setup.getByRole('button',{name:'Cancel automatic setup'}).click();
  await setup.getByRole('button',{name:'Retry starter download'}).waitFor({state:'visible'});
  await setup.getByText('OpenRouter — optional free models',{exact:true}).waitFor({state:'visible'});
  assert.deepEqual(actions,['start','cancel']);
  await setup.getByRole('button',{name:'Retry starter download'}).click();
  await setup.getByRole('progressbar',{name:'Downloading everyday starter model'}).waitFor({state:'visible'});
  stage='downloaded';
  await setup.getByRole('button',{name:'Retry local check'}).waitFor({state:'visible'});
  assert.deepEqual(actions,['start','cancel','retry','activate']);
  assert.equal((await state()).settings.defaultModel,'qwen3.5:4b','failed check did not activate a model');
  await setup.getByRole('button',{name:'Retry local check'}).click();
  const daily=setup.getByRole('switch',{name:/Check for updates and security problems/});
  await daily.waitFor({state:'visible'});
  assert.equal(await daily.isChecked(),true);
  await daily.uncheck();
  releaseCheck();
  await setup.waitFor({state:'hidden'});
  const done=await state();assert.equal(done.settings.defaultModel,STARTER_MODEL.id);
  assert.equal(done.settings.dailyChecks,false,'latest switch value survives asynchronous model inference');
  assert.equal(done.settings.allowPaidModels,false);assert.equal(done.settings.blockOutside,true);
  assert.deepEqual(actions,['start','cancel','retry','activate','retry-check']);
  assert.ok(await page.getByText(/qwen3.5:2b-q4_K_M/i).first().count());
  console.log('Narrow first-run: actual UI auto-download progress, cancel, deliberate retry, local verification failure/retry, activation.');
  await page.close();
  // Missing runtime / offline: never schedule a download, and Skip still works.
  active=false;stage='blocked';actions=[];
  await patch({setupDone:false,defaultModel:'qwen3.5:4b'});
  const offline=await pageFor({width:1420,height:880});
  const blocked=offline.getByRole('dialog',{name:'Set up U1'});
  await blocked.getByText('OpenRouter — optional free models',{exact:true}).waitFor({state:'visible'});
  assert.deepEqual(actions,[],'blocked starter never starts');
  await blocked.getByRole('button',{name:'Skip for now'}).click();await blocked.waitFor({state:'hidden'});
  assert.deepEqual(actions,['cancel']);assert.equal((await state()).settings.setupDone,true);
  assert.deepEqual(errors,[]);
  console.log('Desktop offline first-run can be skipped without provider connection or download.');
}finally{
  if(browser)await browser.close();
  if(app.exitCode===null&&app.signalCode===null)app.kill();
  await Promise.race([stopped,new Promise(resolve=>setTimeout(resolve,4000))]);
  await rm(profile,{recursive:true,force:true});
}
