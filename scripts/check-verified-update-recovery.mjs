// Real production UI, synthetic installer API only. No Mac installation or external network.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp,realpath,rm,chmod} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

const reservation=createServer();
await new Promise((resolve,reject)=>reservation.listen(0,'127.0.0.1',resolve).once('error',reject));
const {port}=reservation.address();await new Promise(resolve=>reservation.close(resolve));
const profile=await realpath(await mkdtemp(join(tmpdir(),'u1-update-recovery-')));
await chmod(profile,0o700);
const key=randomBytes(24).toString('hex'),base=`http://127.0.0.1:${port}`;
const app=spawn(process.execPath,['dist-server/server/index.js'],{env:{...process.env,AETHER_DATA_DIR:profile,PORT:String(port),U1_DOOR_KEY:key},stdio:['ignore','inherit','inherit']});
const stopped=new Promise(resolve=>app.once('exit',resolve));
const headers={'x-u1-key':key,'content-type':'application/json'};
let browser;
try{
 let healthy=false;
 for(let i=0;i<80;i++){try{healthy=(await fetch(base+'/api/health',{headers,signal:AbortSignal.timeout(1000)})).ok;}catch{}if(healthy)break;await new Promise(r=>setTimeout(r,250));}
 assert.ok(healthy);
 assert.ok((await fetch(base+'/api/settings',{method:'PATCH',headers,body:JSON.stringify({setupDone:true,dailyChecks:false,autoUpdateFromGithub:false,blockOutside:true,reduceMotion:true,theme:'dark'})})).ok);
 const latest='b'.repeat(40),installed='a'.repeat(40);
 const record={id:randomUUID(),commit:latest,arch:'x64',digest:'sha256:'+'c'.repeat(64),size:1024,name:'U1-Ai-macos-x64.dmg',file:'/synthetic/verified-update/U1-Ai-macos-x64.dmg',health:'sent',state:'verified',at:Date.now()};
 const release={release:{installed,latest,arch:'x64',digest:'sha256:'+'d'.repeat(64)},news:[],packages:[],missed:[],changes:[]};
 let busy=false,records=[],error='',pending,starts=0;
 const snapshot=()=>({prepared:records.find(r=>r.state==='verified')??null,records,busy,error,untracked:0,incomplete:false});
 browser=await chromium.launch({headless:true,...(process.env.U1_BROWSER_EXECUTABLE?{executablePath:process.env.U1_BROWSER_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});
 const page=await browser.newPage({viewport:{width:1420,height:880},userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) U1/3.1 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36', reducedMotion:'reduce'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!==base){await route.abort();return;}
  if(url.pathname==='/api/state'){
   const data=await(await fetch(base+'/api/state',{headers})).json();
   // Only the synthetic renderer sees the permitted online state. The backing real app remains offline.
   data.settings.blockOutside=false;
   await route.fulfill({json:data});return;
  }
  if(url.pathname==='/api/upkeep'){await route.fulfill({json:release});return;}
  if(url.pathname==='/api/upkeep/mac-release/prepared'){await route.fulfill({json:snapshot()});return;}
  if(url.pathname==='/api/upkeep/mac-release/prepare'){starts++;busy=true;pending=route;return;}
  if(url.pathname==='/api/upkeep/mac-release/reveal'){
   records=[{...record,state:'unavailable'}];error='The prepared installer moved. Prepare a new verified download.';
   await route.fulfill({status:409,json:snapshot()});return;
  }
  await route.continue();
 });
 await page.goto(base+'/?key='+key);
 const open=async()=>{
  await page.getByRole('button',{name:/This computer/}).click();
  await page.getByRole('menuitem',{name:/^Settings/}).click();
  await page.getByRole('button',{name:'Updates and improvements',exact:true}).click();
  await page.getByText('Mac updates',{exact:true}).waitFor();
 };
 await open();
 const prepare=page.getByRole('button',{name:'Prepare verified Mac installer',exact:true});
 await prepare.click();
 await page.getByRole('button',{name:'Downloading and verifying…',exact:true}).waitFor();
 assert.equal(starts,1);
 await page.locator('.page[data-page="system"]').getByRole('button',{name:/^Close /}).click();
 await page.locator('.page[data-page="system"]').waitFor({state:'hidden'});
 await open();
 const working=page.getByRole('button',{name:'Downloading and verifying…',exact:true});
 await working.waitFor();
 assert.equal(await working.isDisabled(),true,'remounted panel must honor server busy state');
 busy=false;records=[record];
 await pending.fulfill({json:snapshot()});
 const reveal=page.getByRole('button',{name:'Show verified installer in Finder',exact:true});
 await reveal.waitFor();
 assert.equal(starts,1,'no duplicate download');
 await reveal.click();
 await prepare.waitFor();
 await prepare.waitFor({state:'visible'});
 assert.equal(await prepare.isEnabled(),true,'stale installer must enable fresh prepare without restart');
 assert.equal(await reveal.count(),0);
 assert.deepEqual(errors,[]);
 console.log('Verified Settings remount polling, eventual prepared result, and stale-installer recovery in production UI.');
}finally{
 await browser?.close();app.kill();await stopped;await rm(profile,{recursive:true,force:true});
}
