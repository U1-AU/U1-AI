// Render the real production app against an isolated, local test profile. No model or cloud key needed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmod, copyFile, mkdtemp, realpath, rm, stat, utimes } from 'node:fs/promises';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const reservation = createServer();
await new Promise((resolve, reject) => reservation.listen(0, '127.0.0.1', resolve).once('error', reject));
const { port } = reservation.address();
await new Promise(resolve => reservation.close(resolve));
// macOS's temporary-directory spelling can contain an OS-owned alias
// (/var -> /private/var). Pass the real, private directory we just created
// to the backend; never relax the cleaner's production symlink checks.
const createdProfile = await mkdtemp(join(tmpdir(), 'u1-ui-smoke-'));
const profile = await realpath(createdProfile);
await chmod(profile, 0o700);
console.log('Synthetic test profile uses its canonical path' + (createdProfile !== profile ? ' (temporary-directory ancestor alias resolved)' : '') + '.');
const key = randomBytes(24).toString('hex');
const base = `http://127.0.0.1:${port}`;
const app = spawn(process.execPath, ['dist-server/server/index.js'], {
  env: { ...process.env, AETHER_DATA_DIR: profile, PORT: String(port), U1_DOOR_KEY: key },
  stdio: ['ignore', 'inherit', 'inherit'],
});
const stopped = new Promise(resolve => app.once('exit', resolve));
const headers = { 'x-u1-key': key, 'content-type': 'application/json' };
let browser;
let mockEngine;
try {
  let healthy = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    try { healthy = (await fetch(`${base}/api/health`, { headers, signal: AbortSignal.timeout(1000) })).ok; } catch {}
    if (healthy) break;
    if (app.exitCode !== null) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.ok(healthy, 'Local test server did not start');
  const response = await fetch(`${base}/api/settings`, { method: 'PATCH', headers, body: JSON.stringify({ setupDone: true, dailyChecks: false, morningSummary: true, blockOutside: true, reduceMotion: true, theme: 'dark' }) });
  assert.ok(response.ok, 'Could not prepare isolated profile');
  browser = await chromium.launch({ headless: true, ...(process.env.U1_BROWSER_EXECUTABLE ? { executablePath: process.env.U1_BROWSER_EXECUTABLE, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote', '--in-process-gpu', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {}) });
  console.log('Browser launched');
  const errors = [];
  const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) U1/3.1 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36';
  const page = await browser.newPage({ viewport: { width: 1420, height: 880 }, userAgent: ua, reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  const requests=[];
  let transcribes=0;
  const pcm=Buffer.alloc(44+22050/5*2);
  pcm.write('RIFF',0);pcm.writeUInt32LE(pcm.length-8,4);pcm.write('WAVE',8);pcm.write('fmt ',12);pcm.writeUInt32LE(16,16);pcm.writeUInt16LE(1,20);pcm.writeUInt16LE(1,22);pcm.writeUInt32LE(22050,24);pcm.writeUInt32LE(44100,28);pcm.writeUInt16LE(2,32);pcm.writeUInt16LE(16,34);pcm.write('data',36);pcm.writeUInt32LE(pcm.length-44,40);
  await page.route('**/api/voice/status',route=>route.fulfill({json:{available:false,missing:['whisper-cli','ffmpeg','Whisper model'],ttsAvailable:true,ttsEngine:'macos-say',ttsEncoder:'afconvert'}}));
  await page.route('**/api/voice/voices',route=>route.fulfill({json:{voices:[{name:'Karen',locale:'en_AU',localeLabel:'English · Australia',provider:'macos-say'},{name:'Thomas',locale:'fr_FR',localeLabel:'French · France',provider:'macos-say'}]}}));
  await page.route('**/api/voice/speak',route=>{requests.push(route.request().postDataJSON());return route.fulfill({body:pcm,contentType:'audio/wav'});});
  await page.route('**/api/voice/transcribe',route=>{transcribes++;return route.fulfill({status:400,json:{error:'Test should never transcribe'}});});
  await page.addInitScript(()=>{
    if(window.speechSynthesis)Object.defineProperty(window.speechSynthesis,'getVoices',{configurable:true,value:()=>[
      {name:'Synthetic local device',lang:'en_GB',voiceURI:'fixture-local',localService:true},
      {name:'Synthetic remote device',lang:'en_US',voiceURI:'fixture-remote',localService:false}
    ]});
  });
  await page.goto(`${base}/?key=${key}`,{waitUntil:'domcontentloaded'});
  const state=async()=> (await fetch(`${base}/api/state`,{headers})).json();
  const before=(await state()).conversations.length;
  await page.getByRole('button',{name:'Start voice call',exact:true}).click();
  const call=page.getByRole('dialog',{name:'Voice conversation'});
  await call.waitFor({state:'visible'});
  await call.getByText('Microphone transcription unavailable',{exact:true}).waitFor();
  await call.getByRole('option',{name:'Karen — English · Australia'}).waitFor({state:'attached'});
  await call.getByRole('option',{name:'Thomas — French · France'}).waitFor({state:'attached'});
  await call.getByRole('option',{name:'Synthetic local device — English · United Kingdom'}).waitFor({state:'attached'});
  assert.equal(await call.getByRole('option',{name:/Synthetic remote device/}).count(),0,'remote browser voices must never be offered');
  await call.getByText('Free local microphone setup',{exact:true}).click();
  await call.getByText(/Missing: whisper-cli, ffmpeg, Whisper model/).waitFor();
  await call.getByText('Free local microphone setup',{exact:true}).click();
  await call.getByRole('combobox',{name:'Voice',exact:true}).selectOption('mac:Karen');
  const slider=call.getByRole('slider',{name:'Speaking speed'});
  await slider.press('Home');
  for(let step=0;step<18;step++)await slider.press('ArrowRight');
  assert.equal(await slider.inputValue(),'210');
  assert.equal(requests.length,0,'selection must not play anything without explicit preview');
  await call.getByRole('button',{name:'Preview voice',exact:true}).click();
  await page.waitForFunction(()=>localStorage.getItem('u1-voice-rate')==='210');
  for(let i=0;i<40&&!requests.length;i++)await page.waitForTimeout(100);
  assert.deepEqual(requests,[{text:'Hello. This is your local U1 voice preview.',rate:210,voice:'Karen'}]);
  await call.getByRole('button',{name:'End voice conversation'}).click();
  await call.waitFor({state:'hidden'});
  assert.equal(transcribes,0);
  assert.equal((await state()).conversations.length,before,'preview must not send chat');
  await page.getByRole('button',{name:'Start voice call',exact:true}).click();
  await call.getByRole('option',{name:'Karen — English · Australia'}).waitFor({state:'attached'});
  assert.equal(await call.getByRole('combobox',{name:'Voice',exact:true}).inputValue(),'mac:Karen');
  assert.equal(await call.getByRole('slider',{name:'Speaking speed'}).inputValue(),'210');
  await call.getByRole('button',{name:'End voice conversation'}).click();
  assert.deepEqual(errors,[]);
  console.log('PASS: local voice locale/provider selector, explicit preview request, persisted selection/speed, missing STT setup, no microphone or chat send');
} finally {
  if(browser)await browser.close();
  if(app.exitCode===null)app.kill();
  await Promise.race([stopped,new Promise(resolve=>setTimeout(resolve,4000))]);
  await rm(profile,{recursive:true,force:true});
}
