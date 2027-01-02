// Render the production Home against an isolated local fixture; never access the user's data.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp,realpath,rm,chmod} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

const reservation=createServer();
await new Promise(resolve=>reservation.listen(0,'127.0.0.1',resolve));
const {port}=reservation.address();
await new Promise(resolve=>reservation.close(resolve));
const profile=await realpath(await mkdtemp(join(tmpdir(),'u1-brand-smoke-')));
await chmod(profile,0o700);
const key=randomBytes(24).toString('hex');
const base='http://127.0.0.1:'+port;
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
 assert.ok(healthy,'Isolated server did not start');
 const settings=async(patch)=>{const response=await fetch(base+'/api/settings',{method:'PATCH',headers,body:JSON.stringify(patch)});assert.ok(response.ok)};
 await settings({setupDone:true,dailyChecks:false,morningSummary:false,blockOutside:true,reduceMotion:false,theme:'dark'});
 browser=await chromium.launch({headless:true,...(process.env.U1_BROWSER_EXECUTABLE?{executablePath:process.env.U1_BROWSER_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});
 const page=await browser.newPage({viewport:{width:1420,height:880},reducedMotion:'no-preference',timezoneId:'Australia/Melbourne',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) U1/3.1 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36'});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const load=async(theme)=>{await page.goto(base+'/?key='+key,{waitUntil:'domcontentloaded'});await page.locator('html[data-theme="'+theme+'"]').waitFor();await page.locator('.home-start .greet').waitFor({state:'visible'});await page.getByRole('textbox',{name:'Message U1 AI'}).waitFor({state:'visible'});};
 const mark=page.locator('.greet-mark-frame .u1-logo');
 const composer=page.getByRole('textbox',{name:'Message U1 AI'});
 const bounds=async(label)=>{
  const greeting=page.locator('.greet');const g=await greeting.boundingBox(),m=await mark.boundingBox(),c=await composer.boundingBox(),home=await page.locator('.home').boundingBox();
  assert.ok(g&&m&&c&&home,label+': missing geometry');
  assert.ok(m.width>=32&&m.height>=32,label+': undersized mark');
  assert.ok(await mark.evaluate(el=>el.tagName==='IMG'&&el.complete&&el.naturalWidth===128),label+': approved 128px logo did not decode');
  assert.ok(g.x>=home.x-1&&g.x+g.width<=home.x+home.width+1,label+': greeting overflow');
  assert.ok(c.x>=home.x-1&&c.x+c.width<=home.x+home.width+1,label+': composer overflow');
  assert.ok(g.y+g.height<=c.y+1,label+': greeting overlaps composer');
  assert.equal(await page.locator('.greet-word[data-emphasis]').count(),1);
  assert.equal(await page.locator('.greet-brand-label').innerText(),'U1 AI');
  console.log(label+': '+Math.round(m.width)+'px mark; '+Math.round(c.width)+'px composer; heading has room');
 };
 const animation=()=>mark.evaluate(el=>({name:getComputedStyle(el).animationName,count:getComputedStyle(el).animationIterationCount}));
 // The browser must decode the actual approved assets, not just render an empty box.
 let releaseBoot;
 const bootGate=new Promise(r=>{releaseBoot=r});
 await page.route('**/assets/index-*.js',async route=>{await bootGate;await route.continue();});
 await page.goto(base+'/?key='+key,{waitUntil:'commit'});
 const boot=page.locator('.boot img');
 await boot.waitFor({state:'visible'});
 await page.waitForFunction(()=>document.querySelector('.boot img')?.complete&&document.querySelector('.boot img')?.naturalWidth===128);
 releaseBoot();
 await page.locator('.home-start .greet').waitFor({state:'visible'});
 await page.waitForFunction(()=>document.querySelector('.greet-mark-frame .u1-logo')?.getAttribute('src')==='/brand/u1-welcome-motion.webp');
 await page.unroute('**/assets/index-*.js');
 const sidebarMark=page.getByRole('button',{name:'U1 AI, home'}).locator('img.u1-logo');
 await sidebarMark.waitFor({state:'visible'});
 assert.equal(await sidebarMark.getAttribute('src'),'/brand/u1-mark-64.png');
 assert.ok(await sidebarMark.evaluate(el=>el.complete&&el.naturalWidth===64));
 const sidebarBox=await sidebarMark.boundingBox();
 assert.ok(sidebarBox.width>=28&&sidebarBox.width<=32,'Sidebar mark must retain its small geometry');
 console.log('Approved boot and 30px sidebar artwork decoded');

 await page.evaluate(()=>{document.documentElement.dataset.calm='false';document.documentElement.dataset.documentHidden='false'});
 assert.equal((await animation()).name,'none','No duplicate CSS animation alongside local wave');
 const srcBefore=await mark.getAttribute('src');
 assert.ok(['/brand/u1-welcome-motion.webp','/brand/u1-mark-128.png'].includes(srcBefore));
 await bounds('Dark desktop');
 await page.evaluate(()=>{document.documentElement.dataset.calm='true'});
 await page.waitForFunction(()=>document.querySelector('.greet-mark-frame .u1-logo')?.getAttribute('src')==='/brand/u1-mark-128.png');
 assert.equal((await animation()).name,'none');
 await page.evaluate(()=>{document.documentElement.dataset.calm='false';document.documentElement.dataset.documentHidden='true'});
 assert.equal((await animation()).name,'none');
 await page.evaluate(()=>{document.documentElement.dataset.documentHidden='false'});
 await page.setViewportSize({width:660,height:720});
 await bounds('Narrow desktop');
 if(process.env.U1_BRAND_SCREENSHOTS) await page.screenshot({path:join(process.env.U1_BRAND_SCREENSHOTS,'u1-brand-dark-narrow.png')});
 await settings({theme:'light',reduceMotion:true});
 await page.emulateMedia({reducedMotion:'reduce'});
 await load('light');
 assert.equal((await animation()).name,'none');
 await bounds('Light narrow, reduced motion');
 assert.equal(await mark.getAttribute('src'),'/brand/u1-mark-128.png');
 if(process.env.U1_BRAND_SCREENSHOTS) await page.screenshot({path:join(process.env.U1_BRAND_SCREENSHOTS,'u1-brand-light-narrow.png')});
 assert.deepEqual(errors,[]);
 console.log('Approved brand imagery, static fallback and composer geometry verified.');
}finally{
 if(browser)await browser.close();
 if(app.exitCode===null&&app.signalCode===null)app.kill();
 await stopped;
 await rm(profile,{recursive:true,force:true});
}
