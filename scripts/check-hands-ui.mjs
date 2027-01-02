// Render the real production app against an isolated, local test profile. No model or cloud key needed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmod, mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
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
  let stoppedCalls=0;
  await page.route('**/api/hands',route=>route.fulfill({json:{ready:true,supported:false,accessibility:false,screen:false}}));
  await page.route('**/api/hands/stop',route=>{stoppedCalls++;return route.fulfill({json:{ready:true,supported:false,accessibility:false,screen:false}});});
  await page.goto(`${base}/?key=${key}`,{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:/This computer/}).click();
  await page.getByRole('menuitem',{name:/^Settings/}).click();
  await page.getByRole('button',{name:'Permissions',exact:true}).click();
  const access=page.getByRole('combobox',{name:'Browser access',exact:true});
  const native=page.getByRole('combobox',{name:'Computer access',exact:true});
  assert.equal(await access.inputValue(),'off');
  assert.equal(await native.inputValue(),'off');
  await page.getByText('Native desktop control is unavailable on this platform.',{exact:false}).waitFor();
  assert.ok(await native.locator('option[value=ask]').isDisabled());
  assert.ok(await native.locator('option[value=full]').isDisabled());
  assert.equal(await access.locator('option[value=full]').textContent(),'Allow read-only steps');
  await access.selectOption('full');
  await page.getByText(/Browser and computer access are paused/).waitFor();
  await page.getByRole('button',{name:'Stop current browser or computer activity'}).click();
  assert.equal(stoppedCalls,1);
  const prefs=async()=> (await (await fetch(`${base}/api/state`,{headers})).json()).settings;
  assert.equal((await prefs()).browserUse,'full');
  assert.equal((await prefs()).screenToCloud,false);
  await access.selectOption('off');
  for(let i=0;i<20&&(await prefs()).browserUse!=='off';i++)await page.waitForTimeout(100);
  assert.equal((await prefs()).browserUse,'off');
  assert.deepEqual(errors,[]);
  console.log('PASS: permissions defaults, explicit read-only scope, unsupported native platform, Stop, Off persisted, no cloud screen consent');
} finally {
  if(browser)await browser.close();
  if(app.exitCode===null)app.kill();
  await Promise.race([stopped,new Promise(resolve=>setTimeout(resolve,4000))]);
  await rm(profile,{recursive:true,force:true});
}
