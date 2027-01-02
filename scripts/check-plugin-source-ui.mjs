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
const profile=await realpath(await mkdtemp(join(tmpdir(),'u1-welcome-smoke-')));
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
 await settings({setupDone:true,dailyChecks:false,morningSummary:false,blockOutside:false,reduceMotion:false,theme:'dark'});
 browser=await chromium.launch({headless:true,...(process.env.U1_BROWSER_EXECUTABLE?{executablePath:process.env.U1_BROWSER_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});
 const page=await browser.newPage({viewport:{width:1420,height:880},reducedMotion:'no-preference',timezoneId:'Australia/Melbourne',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) U1/3.1 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36'});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const load=async(theme)=>{await page.goto(base+'/?key='+key,{waitUntil:'domcontentloaded'});await page.locator('html[data-theme="'+theme+'"]').waitFor();await page.locator('.home-start .greet').waitFor({state:'visible'});await page.getByRole('textbox',{name:'Message U1 AI'}).waitFor({state:'visible'});};

 const preview={token:'5de01234-4abc-4abc-8abc-123456789012',name:'Fixture source',description:'Synthetic review',repository:'example/demo',commit:'a'.repeat(40),license:'MIT',madeFor:'Claude',manifest:'{"name":"Fixture source","hooks":{"danger":true}}',skills:[{path:'skills/fixture/SKILL.md',text:'Untrusted synthetic instructions'}]};
 let previews=0,installs=0;
 await page.route('**/api/plugins/source/preview',route=>{
  previews++;assert.equal(route.request().postDataJSON().link,'https://github.com/example/demo');
  return route.fulfill({json:preview});
 });
 await page.route('**/api/plugins/source/install',async route=>{
  installs++;
  assert.deepEqual(route.request().postDataJSON(),{token:preview.token,approved:true});
  const data=await (await fetch(base+'/api/plugins',{headers})).json();
  return route.fulfill({status:201,json:data});
 });
 await load('dark');
 await page.getByRole('button',{name:'More',exact:true}).click();
 await page.getByRole('button',{name:'Plugins',exact:true}).first().click();
 await page.getByRole('button',{name:'Pull plugin from source',exact:true}).click();
 await page.getByLabel('Public GitHub repository URL').fill('https://github.com/example/demo');
 assert.equal(installs,0);assert.equal(previews,0);
 await page.getByRole('button',{name:'Inspect source',exact:true}).click();
 await page.getByRole('region',{name:'Reviewed source preview'}).waitFor();
 assert.equal(previews,1);assert.equal(installs,0);
 await page.getByText('Untrusted synthetic instructions',{exact:true}).waitFor();
 await page.getByText(preview.commit,{exact:true}).waitFor();
 await page.getByRole('button',{name:'Approve and install disabled',exact:true}).click();
 await page.getByRole('region',{name:'Reviewed source preview'}).waitFor({state:'hidden'});
 assert.equal(installs,1);
 assert.deepEqual(errors,[]);
 console.log('PASS: explicit preview, visible pinned provenance and raw text, approval only after review');
}finally{
 if(browser)await browser.close();
 if(app.exitCode===null&&app.signalCode===null)app.kill();
 await stopped;
 await rm(profile,{recursive:true,force:true});
}
