// Render actual local model selectors with synthetic hardware and model metadata. No outside connection or weights.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmod,mkdtemp,realpath,rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
const listen=server=>new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));
const reservation=createServer();await listen(reservation);
const port=reservation.address().port;await new Promise(r=>reservation.close(r));
const profile=await realpath(await mkdtemp(join(tmpdir(),'u1-device-fit-')));await chmod(profile,0o700);
const key=randomBytes(24).toString('hex'),base='http://127.0.0.1:'+port;
const headers={'x-u1-key':key,'content-type':'application/json'};
const GiB=1024**3;
const fixture=[{name:'fixture-tiny:1b',size:GiB,capabilities:['completion']},{name:'fixture-huge:12b',size:20*GiB,capabilities:['completion']},{name:'fixture-unknown:1b',size:0,capabilities:['completion']},{name:'fixture-alias:latest',size:20*GiB,capabilities:['completion']}];
const engine=createHttpServer((req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(req.url==='/api/tags'?{models:fixture}:req.url==='/api/version'?{version:'fixture'}:{models:[]}));});
await listen(engine);
const app=spawn(process.execPath,['dist-server/server/index.js'],{env:{...process.env,AETHER_DATA_DIR:profile,PORT:String(port),U1_DOOR_KEY:key},stdio:['ignore','inherit','inherit']});
const stopped=new Promise(resolve=>app.once('exit',resolve));
let browser;
try{
 let healthy=false;for(let i=0;i<80;i++){try{healthy=(await fetch(base+'/api/health',{headers,signal:AbortSignal.timeout(1000)})).ok}catch{}if(healthy)break;await new Promise(r=>setTimeout(r,250))}
 assert.ok(healthy);
 const patch=await fetch(base+'/api/settings',{method:'PATCH',headers,body:JSON.stringify({setupDone:true,provider:'ollama',ollamaUrl:'http://127.0.0.1:'+engine.address().port,defaultModel:fixture[0].name,blockOutside:true,dailyChecks:false,morningSummary:false,reduceMotion:true})});assert.ok(patch.ok);
 browser=await chromium.launch({headless:true,...(process.env.U1_BROWSER_EXECUTABLE?{executablePath:process.env.U1_BROWSER_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});
 for(const width of [1420,660]){
  const page=await browser.newPage({viewport:{width,height:820},reducedMotion:'reduce',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) U1/3.1 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(20000);
  let free=20*GiB,downloadState=null,polls=0;
  const job=()=>({id:'fixture-job:1b',model:'fixture-job:1b',state:downloadState,status:'Synthetic '+downloadState,completed:10,total:20,percent:50,bytesPerSec:1,startedAt:42,updatedAt:42});
  await page.route('**/api/models/downloads',async route=>{
    const response=await route.fetch();const body=await response.json();
    assert.ok(Object.hasOwn(body,'modelStorageFreeBytes'),'real download poll supplies fresh volume measurement or null');
    polls++;await route.fulfill({response,json:{downloads:downloadState?[job()]:[],modelStorageFreeBytes:free}});
  });
  await page.route('**/api/state',async route=>{const response=await route.fetch();const data=await response.json();data.hardware={...data.hardware,arch:'x64',platform:'linux',cpuCores:4,totalRamBytes:8*GiB,modelStorageFreeBytes:free,computer:{memoryGb:8,fast:false}};await route.fulfill({response,json:data})});
  await page.route('**/api/models/discover?**',route=>route.fulfill({json:{models:[{id:'fixture-download:1b',name:'Fixture Download',source:'ollama',provider:'Fixture',pullable:true,pullRef:'fixture-download:1b',sizeBytes:GiB},{id:'fixture-unmeasured:1b',name:'Fixture Unmeasured',source:'ollama',provider:'Fixture',pullable:true,pullRef:'fixture-unmeasured:1b'},{id:'fixture-online',name:'Fixture Online',source:'x',provider:'Fixture',pullable:false},{id:'fixture-alias',name:'Fixture Alias Default',source:'ollama',provider:'Fixture',pullable:true,pullRef:'fixture-alias',sizeBytes:GiB},{id:'fixture-alias:other',name:'Fixture Alias Other',source:'ollama',provider:'Fixture',pullable:true,pullRef:'fixture-alias:other',sizeBytes:GiB}]}}));
  await page.goto(base+'/?key='+key,{waitUntil:'domcontentloaded'});
  const selector=page.getByRole('button',{name:'Select model',exact:true});
  await selector.waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('.model-picker button')?.textContent?.includes('fixture-tiny'));
  await selector.click();const menu=page.getByRole('dialog',{name:'Choose model'});await menu.waitFor({state:'visible'});
  const tiny=menu.getByRole('button').filter({hasText:'fixture-tiny'}),huge=menu.getByRole('button').filter({hasText:'fixture-huge'}),unknown=menu.getByRole('button').filter({hasText:'fixture-unknown'});
  assert.equal(await tiny.locator('[data-score]').getAttribute('data-score'),'100');
  assert.ok(Number(await huge.locator('[data-score]').getAttribute('data-score'))<=25);
  assert.equal(await unknown.locator('[data-device-fit]').getAttribute('data-device-fit'),'unknown');
  assert.match(await tiny.locator('[data-score]').getAttribute('title'),/Memory 60\/60.*Storage 25\/25.*Compute\/runtime 15\/15/);
  const box=await menu.boundingBox();assert.ok(box&&box.x>=0&&box.x+box.width<=width+.5&&box.y>=44&&box.y+box.height<=820.5);
  await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('.model-picker button')?.textContent?.includes('fixture-tiny'));
  await selector.click();await menu.getByRole('button',{name:/Manage models/i}).click();
  const panel=page.locator('.page[data-page="models"]');await panel.waitFor({state:'visible'});
  await panel.locator('[data-score="100"]').first().waitFor({state:'visible'});
  await panel.getByRole('tab',{name:'Get models',exact:true}).click();
  const downloads=panel.locator('.cat-pull-models .cat-pull');
  const small=downloads.filter({hasText:'Fixture Download'}),unknownDownload=downloads.filter({hasText:'Fixture Unmeasured'}),online=downloads.filter({hasText:'Fixture Online'});
  await small.waitFor({state:'visible'});
  assert.equal(await small.locator('[data-score]').getAttribute('data-score'),'100');
  assert.equal(await unknownDownload.locator('[data-device-fit]').getAttribute('data-device-fit'),'unknown');
  assert.equal(await online.locator('[data-device-fit]').getAttribute('data-device-fit'),'online');
  const aliasDefault=downloads.filter({hasText:'Fixture Alias Default'}),aliasOther=downloads.filter({hasText:'Fixture Alias Other'});
  assert.ok(Number(await aliasDefault.locator('[data-score]').getAttribute('data-score'))<=25);
  assert.match(await aliasDefault.locator('[data-score]').getAttribute('title'),/already installed/);
  assert.equal(await aliasOther.locator('[data-score]').getAttribute('data-score'),'100');
  // An initial free measurement must update from periodic polling, including actual completion.
  const priorPolls=polls;downloadState='downloading';
  for(let i=0;i<100&&polls===priorPolls;i++)await new Promise(r=>setTimeout(r,150));
  assert.ok(polls>priorPolls,'active download poll started');
  await page.waitForTimeout(300);
  free=0;downloadState='completed';
  await page.waitForFunction(()=>[...document.querySelectorAll('.cat-pull')].some(el=>el.textContent.includes('Fixture Download')&&Number(el.querySelector('[data-score]')?.dataset.score)<=25));
  free=null;
  await page.waitForFunction(()=>[...document.querySelectorAll('.cat-pull')].some(el=>el.textContent.includes('Fixture Download')&&el.querySelector('[data-device-fit]')?.getAttribute('data-device-fit')==='unknown'));
  assert.deepEqual(errors,[]);
  console.log(width+'px: compatibility scores on actual picker/installed/download catalogs, unknown size and online model unrated, exact omitted tag and fresh download-volume capacity verified; selection unchanged.');
  await page.close();
 }
}finally{if(browser)await browser.close();if(app.exitCode===null&&app.signalCode===null)app.kill();await Promise.race([stopped,new Promise(r=>setTimeout(r,4000))]);engine.close();await rm(profile,{recursive:true,force:true})}
