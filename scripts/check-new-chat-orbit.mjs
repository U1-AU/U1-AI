// Render the production Home against an isolated local fixture; never access the user's data.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp,realpath,rm,chmod} from 'node:fs/promises';
import {createServer} from 'node:net';
import {createServer as createHttpServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

const reservation=createServer();
await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));
const {port}=reservation.address();
await new Promise(resolve=>reservation.close(resolve));
const profile=await realpath(await mkdtemp(join(tmpdir(),'u1-welcome-smoke-')));
await chmod(profile,0o700);
const key=randomBytes(24).toString('hex');
const base='http://127.0.0.1:'+port;
const headers={'x-u1-key':key,'content-type':'application/json'};
const app=spawn(process.execPath,['dist-server/server/index.js'],{env:{...process.env,AETHER_DATA_DIR:profile,PORT:String(port),U1_DOOR_KEY:key},stdio:['ignore','ignore','inherit']});
const stopped=new Promise(resolve=>app.once('exit',resolve));
let browser;
let mockEngine;
try{
 let healthy=false;
 for(let i=0;i<80;i++){
  try{healthy=(await fetch(base+'/api/health',{headers,signal:AbortSignal.timeout(1000)})).ok}catch{}
  if(healthy||app.exitCode!==null)break;
  await new Promise(resolve=>setTimeout(resolve,250));
 }
 assert.ok(healthy,'Isolated server did not start');
 const settings=async(patch)=>{const response=await fetch(base+'/api/settings',{method:'PATCH',headers,body:JSON.stringify(patch)});assert.ok(response.ok)};
 mockEngine=createHttpServer((req,res)=>{
  res.setHeader('Content-Type','application/json');
  if(req.url==='/api/tags')return res.end(JSON.stringify({models:['fixture-chat:1b','fixture-code:2b'].map(name=>({name,size:1024,capabilities:['completion']}))}));
  if(req.url==='/api/ps')return res.end(JSON.stringify({models:[]}));
  if(req.url==='/api/version')return res.end(JSON.stringify({version:'fixture'}));
  return res.end('{}');
 }).listen(0,'127.0.0.1');
 await new Promise(resolve=>mockEngine.once('listening',resolve));
 await settings({setupDone:true,dailyChecks:false,morningSummary:false,blockOutside:true,reduceMotion:false,theme:'dark',provider:'ollama',ollamaUrl:'http://127.0.0.1:'+mockEngine.address().port,defaultModel:'fixture-chat:1b'});
 browser=await chromium.launch({headless:true,...(process.env.U1_BROWSER_EXECUTABLE?{executablePath:process.env.U1_BROWSER_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});
 const page=await browser.newPage({viewport:{width:1420,height:880},reducedMotion:'no-preference',timezoneId:'Australia/Melbourne',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) U1/3.1 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36'});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const load=async(theme)=>{await page.goto(base+'/?key='+key,{waitUntil:'domcontentloaded'});await page.locator('html[data-theme="'+theme+'"]').waitFor();await page.locator('.home-start .greet').waitFor({state:'visible'});await page.getByRole('textbox',{name:'Message U1 AI'}).waitFor({state:'visible'});};

 await load('dark');
 console.log('Home loaded');
 await page.locator('.sb-new').click();
 const universe=page.getByRole('region',{name:'Model universe'});
 await universe.waitFor({state:'visible'});
 console.log('New Chat universe visible');
 const orbit=universe.locator('.orbit');
 const composer=page.getByRole('textbox',{name:'Message U1 AI'});
 await orbit.getByRole('button',{name:/fixture/i}).first().waitFor({state:'visible'});
 assert.equal(await orbit.getByRole('button').count(),2,'Only real installed fixture models are shown');
 const geometry=async()=>{
  const sky=await universe.locator('.universe-sky').boundingBox(),c=await composer.boundingBox();
  assert.ok(sky&&c&&sky.y+sky.height<=c.y+1,'Orbit must not cover the composer');
  assert.ok(sky.width>100&&sky.height>=120);
 };
 await geometry();
 await page.evaluate(()=>{document.documentElement.dataset.calm='false'});
 await universe.getByRole('button',{name:'Replay model orbit'}).click();
 await orbit.locator('canvas').waitFor({state:'visible'});
 await page.waitForFunction(()=>document.querySelector('.new-chat-universe .orbit')?.dataset.orbitState==='animated');
 await page.waitForFunction(()=>document.querySelector('.new-chat-universe .orbit')?.dataset.orbitState==='resting',{},{timeout:15000});
 const stoppedAt=await orbit.locator('canvas').evaluate(el=>el.toDataURL());
 await page.waitForTimeout(300);
 assert.equal(await orbit.locator('canvas').evaluate(el=>el.toDataURL()),stoppedAt,'No continuing canvas motion after finite entrance');
 await page.setViewportSize({width:660,height:720});await geometry();
 await page.evaluate(()=>{document.documentElement.dataset.calm='true'});
 await universe.getByRole('button',{name:'Replay model orbit'}).click();
 await page.waitForFunction(()=>document.querySelector('.new-chat-universe .orbit')?.dataset.orbitState==='resting');
 await page.emulateMedia({reducedMotion:'reduce'});
 await universe.getByRole('button',{name:'Replay model orbit'}).click();
 await page.waitForFunction(()=>document.querySelector('.new-chat-universe .orbit')?.dataset.orbitState==='static');
 assert.equal(await universe.locator('.universe-globe').evaluate(el=>getComputedStyle(el).animationName),'none');
 await geometry();
 const modelButton=orbit.getByRole('button',{name:/fixture-code/i});
 await modelButton.focus();
 await modelButton.press('Enter');
 assert.ok(await page.getByRole('textbox',{name:'Message U1 AI'}).isVisible(),'Choosing a planet preserves the composer');
 let selected=false;for(let i=0;i<25;i++){const result=await (await fetch(base+'/api/state',{headers})).json();if(result.settings.defaultModel==='fixture-code:2b'){selected=true;break;}await page.waitForTimeout(100);}
 assert.ok(selected,'Keyboard planet selection must persist through the existing model selection path');
 assert.deepEqual(errors,[]);
 console.log('PASS: installed planets, finite idle rest, narrow layout, reduced motion and keyboard model selection');
}finally{
 if(browser)await browser.close();
 if(mockEngine)mockEngine.close();
 if(app.exitCode===null&&app.signalCode===null)app.kill();
 await stopped;
 await rm(profile,{recursive:true,force:true});
}
