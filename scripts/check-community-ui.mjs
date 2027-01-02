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
 await settings({setupDone:true,dailyChecks:false,morningSummary:false,blockOutside:true,reduceMotion:false,theme:'dark'});
 browser=await chromium.launch({headless:true,...(process.env.U1_BROWSER_EXECUTABLE?{executablePath:process.env.U1_BROWSER_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {})});
 const page=await browser.newPage({viewport:{width:1420,height:880},reducedMotion:'no-preference',timezoneId:'Australia/Melbourne',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) U1/3.1 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36'});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const load=async(theme)=>{await page.goto(base+'/?key='+key,{waitUntil:'domcontentloaded'});await page.locator('html[data-theme="'+theme+'"]').waitFor();await page.locator('.home-start .greet').waitFor({state:'visible'});await page.getByRole('textbox',{name:'Message U1 AI'}).waitFor({state:'visible'});};

 await load('dark');
 await page.getByRole('button',{name:'More',exact:true}).click();
 await page.getByRole('button',{name:'Plugins',exact:true}).first().click();
 await page.getByText('Workspace plugins',{exact:true}).waitFor();
 assert.equal(await page.getByRole('switch',{name:'Use Read answers aloud',exact:true}).isChecked(),false,'Native opt-out stays unchanged');
 await page.getByRole('tab',{name:/^Find/}).click();
 let requests=0;
 page.on('request',req=>{if(req.url().includes('/api/community/trends/'))requests++;});
 await page.getByRole('button',{name:'AI tools',exact:true}).click();
 await page.getByRole('button',{name:'Day',exact:true}).click();
 await page.getByRole('button',{name:'Created during period',exact:true}).click();
 assert.equal(requests,0,'Changing filters must not send a public request');
 await page.getByRole('button',{name:'Refresh trends',exact:true}).click();
 await page.getByText(/Outside connections are blocked/).first().waitFor();
 assert.equal(requests,1);
 await page.route('**/api/community/trends/tools?*',route=>{
  const params=new URL(route.request().url()).searchParams;
  assert.equal(params.get('period'),'week');assert.equal(params.get('scope'),'created');
  return route.fulfill({json:{period:'week',scope:'created',observedAt:'2027-01-02T12:00:00Z',since:'2026-12-26T12:00:00Z',note:'Created during the selected window, ranked by total stars, not stars gained.',items:[{repo:'openai/fixture',stars:42,description:'Synthetic fixture for UI only',createdAt:'2027-01-01T00:00:00Z',pushedAt:'2027-01-02T00:00:00Z',language:'TypeScript',license:'MIT',url:'https://github.com/openai/fixture'}]}});
 });
 await page.getByRole('button',{name:'Week',exact:true}).click();
 assert.equal(requests,1);
 await page.getByRole('button',{name:'Refresh trends',exact:true}).click();
 await page.getByText('42 total stars',{exact:true}).waitFor();
 assert.equal(requests,2);
 await page.getByRole('img',{name:'Source publisher · openai'}).waitFor();
 assert.equal(await page.getByRole('link',{name:'Review source'}).getAttribute('href'),'https://github.com/openai/fixture');
 await page.getByRole('searchbox',{name:'Filter observed GitHub repositories'}).fill('does-not-match');
 await page.getByText('No observed repository matches this filter.').waitFor();
 await page.getByRole('searchbox',{name:'Filter observed GitHub repositories'}).fill('MIT');
 await page.getByText('42 total stars',{exact:true}).waitFor();
 assert.equal(requests,2,'Local search does not contact GitHub');
 await page.setViewportSize({width:660,height:720});
 await page.emulateMedia({reducedMotion:'reduce'});
 const card=page.getByRole('list',{name:/AI tools public repository trends/}).locator('.cat-card');
 const box=await card.boundingBox();
 assert.ok(box&&box.x>=0&&box.x+box.width<=661,'Community card must fit narrow viewport');
 let sourceRequests=0;
 page.on('request',req=>{if(req.url().includes('/api/plugins/source/'))sourceRequests++;});
 await page.getByRole('button',{name:'Inspect plugin source',exact:true}).click();
 assert.equal(await page.getByLabel('Public GitHub repository URL').inputValue(),'https://github.com/openai/fixture');
 assert.equal(sourceRequests,0,'Discovery merely prefills the source review; no network or install until explicit inspection');
 assert.deepEqual(errors,[]);
 console.log('PASS: native defaults, manual time filters, offline guard, total stars, actual publisher mark, exact public source, local search, narrow layout');
}finally{
 if(browser)await browser.close();
 if(app.exitCode===null&&app.signalCode===null)app.kill();
 await stopped;
 await rm(profile,{recursive:true,force:true});
}
