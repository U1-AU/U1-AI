// Closed-beta acceptance, using only an isolated local profile and synthetic health measurements.
// No provider account, download, token submission or external feedback action.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp,realpath,rm,chmod,readFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

const reservation=createServer();
await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));
const {port}=reservation.address();await new Promise(resolve=>reservation.close(resolve));
const profile=await realpath(await mkdtemp(join(tmpdir(),'u1-beta-gate-')));
await chmod(profile,0o700);
const key=randomBytes(24).toString('hex'),base='http://127.0.0.1:'+port;
const headers={'x-u1-key':key,'content-type':'application/json'};
const app=spawn(process.execPath,['dist-server/server/index.js'],{env:{...process.env,AETHER_DATA_DIR:profile,PORT:String(port),U1_DOOR_KEY:key},stdio:['ignore','ignore','inherit']});
const stopped=new Promise(resolve=>app.once('exit',resolve));
let browser;
try{
 let healthy=false;
 for(let i=0;i<80;i++){
  try{healthy=(await fetch(base+'/api/health',{headers,signal:AbortSignal.timeout(1000)})).ok}catch{}
  if(healthy||app.exitCode!==null)break;
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 assert.ok(healthy,'Local app did not start');
 const patch=async(body)=>assert.ok((await fetch(base+'/api/settings',{method:'PATCH',headers,body:JSON.stringify(body)})).ok);
 const state=async()=>await(await fetch(base+'/api/state',{headers})).json();
 await patch({setupDone:false,blockOutside:true,provider:'ollama',ollamaUrl:'http://127.0.0.1:1',dailyChecks:false,autoUpdateFromGithub:false,morningSummary:false,reduceMotion:true,theme:'dark'});
 browser=await chromium.launch({headless:true,...(process.env.U1_BROWSER_EXECUTABLE?{executablePath:process.env.U1_BROWSER_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});
 const errors=[];
 const newPage=async(viewport)=>{const p=await browser.newPage({viewport,reducedMotion:'reduce',timezoneId:'Australia/Melbourne',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) U1/3.1 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36'});p.on('pageerror',error=>errors.push(error.message));p.setDefaultTimeout(30000);return p;};
 // Real first-run view; deliberately fail only the setup endpoint to exercise recovery.
 const narrow=await newPage({width:660,height:720});
 let attempted=0;
 await narrow.route('**/api/setup',async route=>{if(++attempted===1)return route.fulfill({status:503,json:{error:'Synthetic setup unavailable'}});await route.continue();});
 await narrow.goto(base+'/?key='+key,{waitUntil:'domcontentloaded'});
 const setup=narrow.getByRole('dialog',{name:'Set up U1'});
 await setup.getByRole('button',{name:'Try again',exact:true}).waitFor({state:'visible'});
 await setup.getByRole('button',{name:'Try again',exact:true}).click();
 await setup.getByText('OpenRouter — optional free models',{exact:true}).waitFor({state:'visible'});
 assert.ok(attempted>=2,'Setup retry must make another request');
 await setup.getByText('OpenRouter — optional free models',{exact:true}).click();
 await setup.getByRole('button',{name:'Continue to OpenRouter'}).click();
 await narrow.getByRole('tab',{name:'OpenRouter',exact:true}).waitFor({state:'visible'});
 assert.equal(await narrow.getByRole('tab',{name:'OpenRouter',exact:true}).getAttribute('aria-selected'),'true');
 assert.ok(await narrow.getByRole('switch',{name:'Enable OpenRouter inference',exact:true}).isDisabled(),'No authorization/offline means inference disabled');
 const after=await state();
 assert.equal(after.settings.setupDone,true);
 assert.equal(after.settings.blockOutside,true,'Setup must not enable outside connections');
 assert.equal(after.settings.openRouterEnabled,false);
 assert.equal(after.settings.allowPaidModels,false);
 assert.deepEqual(after.settings.openRouterAllowedModels,[]);
 console.log('Narrow first-run retry and optional OpenRouter setup stay offline and free-only.');
 await narrow.close();

 // A computer whose setup checks never work can still enter the ordinary desktop.
 await patch({setupDone:false});
 const desktop=await newPage({width:1420,height:880});
 await desktop.route('**/api/setup',route=>route.fulfill({status:503,json:{error:'Synthetic setup unavailable'}}));
 await desktop.goto(base+'/?key='+key,{waitUntil:'domcontentloaded'});
 const failed=desktop.getByRole('dialog',{name:'Set up U1'});
 await failed.getByRole('button',{name:'Continue without a model'}).click();
 await failed.waitFor({state:'hidden'});
 const composer=desktop.getByRole('textbox',{name:'Message U1 AI'});
 await composer.fill('Synthetic question without a model');
 assert.ok(await desktop.getByRole('button',{name:'Send',exact:true}).isDisabled(),'Ordinary chat cannot send without a working model');
 await composer.fill('');
 assert.equal((await state()).settings.setupDone,true);
 console.log('Desktop setup failure has an offline escape; no phantom model answering.');

 // Benchmark and health reports should be exportable without repo credentials.
 let report;
 for(let i=0;i<80;i++){const r=await fetch(base+'/api/system/launch-health?download=1',{headers});if(r.ok){report=await r.json();assert.equal(r.headers.get('cache-control'),'no-store');break;}await new Promise(resolve=>setTimeout(resolve,250));}
 assert.ok(report,'Local launch report did not arrive');
 assert.deepEqual(Object.keys(report).sort(),['buildId','lagMs','longTasks','rendererErrors','serverErrors','startupMs'].sort());
 assert.doesNotMatch(JSON.stringify(report),/secret|token|hostname|\/Users\//i);
 const benchmark=await(await fetch(base+'/api/system/first-benchmark',{headers})).json();
 assert.equal(benchmark.modelInference,'not-measured');
 assert.ok(benchmark.cpuHashMiBPerSecond>0);
 assert.doesNotMatch(JSON.stringify(benchmark),/hostname|serialNumber|workspacePath|apiKey/i);
 // The settings panel exposes manual feedback while the advanced owner form stays collapsed.
 await desktop.getByRole('button',{name:/This computer/}).click();
 await desktop.getByRole('menuitem',{name:/^Settings/}).click();
 await desktop.getByRole('button',{name:'System',exact:true}).click();
 const exportLink=desktop.getByRole('link',{name:'Export sanitised diagnostics',exact:true});
 await exportLink.waitFor({state:'visible'});
 const [download]=await Promise.all([desktop.waitForEvent('download'),exportLink.click()]);
 const downloaded=JSON.parse(await readFile(await download.path(),'utf8'));
 assert.deepEqual(Object.keys(downloaded).sort(),Object.keys(report).sort());
 assert.doesNotMatch(JSON.stringify(downloaded),/secret|token|hostname|\/Users\//i);
 assert.equal(await desktop.getByLabel('Dedicated GitHub token').isVisible(),false);
 await desktop.getByText('Advanced: developer or repository owner reporting',{exact:true}).click();
 assert.ok(await desktop.getByLabel('Dedicated GitHub token').isVisible());
 assert.ok(await desktop.getByRole('button',{name:'Enable owner GitHub reporting'}).isDisabled());
 assert.equal((await(await fetch(base+'/api/system/launch-health',{headers})).json()).connection.configured,false);
 assert.deepEqual(errors,[]);
 console.log('Measured benchmark and sanitized manual support export verified; owner reporting remains an explicit advanced opt-in.');
}finally{
 if(browser)await browser.close();
 if(app.exitCode===null&&app.signalCode===null)app.kill();
 await Promise.race([stopped,new Promise(resolve=>setTimeout(resolve,4000))]);
 await rm(profile,{recursive:true,force:true});
}
