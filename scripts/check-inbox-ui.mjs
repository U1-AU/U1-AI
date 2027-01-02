// Production-rendered Inbox regression, synthetic data only. No real user profile or network.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {chmod,mkdtemp,realpath,rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

const socket=createServer();
await new Promise((resolve,reject)=>socket.listen(0,'127.0.0.1',resolve).once('error',reject));
const port=socket.address().port;
await new Promise(resolve=>socket.close(resolve));
const profile=await realpath(await mkdtemp(join(tmpdir(),'u1-inbox-ui-')));
await chmod(profile,0o700);
const key=randomBytes(24).toString('hex'), base=`http://127.0.0.1:${port}`;
const headers={'x-u1-key':key,'content-type':'application/json'};
const app=spawn(process.execPath,['dist-server/server/index.js'],{env:{...process.env,AETHER_DATA_DIR:profile,PORT:String(port),U1_DOOR_KEY:key},stdio:['ignore','inherit','inherit']});
const stopped=new Promise(resolve=>app.once('exit',resolve));
let browser;
try {
 let healthy=false;
 for(let i=0;i<80;i++){
   try{healthy=(await fetch(base+'/api/health',{headers,signal:AbortSignal.timeout(1000)})).ok}catch{}
   if(healthy)break;
   await new Promise(resolve=>setTimeout(resolve,250));
 }
 assert.ok(healthy);
 assert.ok((await fetch(base+'/api/settings',{method:'PATCH',headers,body:JSON.stringify({setupDone:true,dailyChecks:false,morningSummary:false,blockOutside:true,reduceMotion:true,theme:'dark'})})).ok);
 browser=await chromium.launch({headless:true,...(process.env.U1_BROWSER_EXECUTABLE?{executablePath:process.env.U1_BROWSER_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}:{})});
 const page=await browser.newPage({viewport:{width:1420,height:880},reducedMotion:'reduce'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const at=Date.now();
 const inbox={briefing:{id:'briefing:fixture',day:'2027-01-02',at,sections:[{title:'GitHub repositories',body:'GitHub not connected to this briefing.'},{title:'Project: Synthetic',body:'2 saved chats; no code verification implied.'}]},needs:[{id:'approval',kind:'approval',title:'Review command',about:'Review the actual test command',at,chatId:'fixture'}],running:[],next:[{id:'next',title:'Scheduled reminder',at:at+3600000}],results:[{id:'report',kind:'research',title:'Science report',about:'Saved research summary',at,chatId:'fixture'}],spending:{month:'2027-01',cost:0,today:0,limit:0,dailyLimit:0}};
 let unavailable=true;
 await page.route('**/api/inbox',route=>route.fulfill(unavailable?{status:503,json:{error:'Synthetic outage'}}:{json:inbox}));
 await page.goto(base+'/?key='+key,{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'Inbox',exact:true}).first().click();
 await page.getByText('Inbox could not load',{exact:true}).waitFor();
 unavailable=false;
 await page.getByRole('button',{name:'Retry',exact:true}).click();
 await page.getByText('Saved research summary',{exact:true}).waitFor();
 assert.ok(await page.locator('.inbox-card .lucide-github').isVisible());
 assert.ok(await page.getByText('Action required',{exact:true}).isVisible());
 assert.ok(await page.getByText('Open report',{exact:true}).isVisible());
 assert.equal(await page.locator('.inbox img').count(),0);
 await page.getByRole('button',{name:'Mark Science report as done'}).click();
 await page.getByText("You're all caught up",{exact:true}).waitFor();
 await page.getByRole('button',{name:'See earlier results',exact:true}).click();
 await page.getByRole('button',{name:'Mark Science report as new'}).click();
 await page.getByRole('button',{name:'Mark Science report as done'}).waitFor();
 await page.setViewportSize({width:530,height:770});
 await page.getByText('Saved research summary',{exact:true}).waitFor();
 const overflow=await page.locator('.inbox-card:visible').evaluateAll(items=>items.some(el=>el.scrollWidth>el.clientWidth+2));
 assert.equal(overflow,false,'Inbox items must not spill horizontal content at narrow widths');
 assert.deepEqual(errors,[]);
 console.log('PASS: Inbox failure/retry, real structured icons, read/done and mark new, narrow layout and no external images');
} finally {
 if(browser)await browser.close();
 if(app.exitCode===null)app.kill();
 await Promise.race([stopped,new Promise(resolve=>setTimeout(resolve,4000))]);
 await rm(profile,{recursive:true,force:true});
}
