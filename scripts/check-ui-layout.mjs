// Render the real production app against an isolated, local test profile. No model or cloud key needed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const reservation = createServer();
await new Promise((resolve, reject) => reservation.listen(0, '127.0.0.1', resolve).once('error', reject));
const { port } = reservation.address();
await new Promise(resolve => reservation.close(resolve));
const profile = await mkdtemp(join(tmpdir(), 'u1-ui-smoke-'));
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
  const response = await fetch(`${base}/api/settings`, { method: 'PATCH', headers, body: JSON.stringify({ setupDone: true, dailyChecks: false, blockOutside: true, reduceMotion: true, theme: 'dark' }) });
  assert.ok(response.ok, 'Could not prepare isolated profile');
  console.log('Isolated fixture ready');
  browser = await chromium.launch({ headless: true, ...(process.env.U1_BROWSER_EXECUTABLE ? { executablePath: process.env.U1_BROWSER_EXECUTABLE, args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote', '--in-process-gpu', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {}) });
  console.log('Browser launched');
  const errors = [];
  const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) U1/3.1 Chrome/140.0.0.0 Electron/38.0.0 Safari/537.36';
  const page = await browser.newPage({ viewport: { width: 1420, height: 880 }, userAgent: ua, reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`${base}/?key=${key}`, {waitUntil:'domcontentloaded', timeout:15000});
  console.log('Workspace loaded');
  const brand = page.getByRole('button', { name: 'U1 AI, home' });
  const assertBrand = async (mode, mac = true) => {
    await brand.waitFor({ state: 'visible' });
    await page.waitForTimeout(450); // Allow the sidebar's width transition to settle.
    const bounds = await brand.boundingBox();
    const mark = await brand.locator('.u1-logo').boundingBox();
    assert.ok(bounds && mark, `${mode}: missing brand`);
    assert.ok(mark.width >= 28 && mark.height >= 28, `${mode}: U1 mark is too small: ${JSON.stringify(mark)}`);
    assert.ok(mac ? bounds.y >= 44 : bounds.y < 44, `${mode}: titlebar overlaps or wastes space: ${JSON.stringify(bounds)}`);
    console.log(`${mode}: brand ${Math.round(mark.width)}px, y=${Math.round(bounds.y)}`);
    assert.ok(await brand.evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }), `${mode}: brand is obscured or inaccessible`);
  };
  await assertBrand('Mac expanded');
  for (const [label, tab] of [['Companion','companion'], ['Models','models'], ['Plugins','plugins'], ['Inbox','inbox']]) {
    await page.getByRole('button', { name: label, exact: true }).first().click();
    const panel = page.locator(`.page[data-page="${tab}"]`);
    await panel.waitFor({ state: 'visible' });
    const title = await panel.locator('header').boundingBox();
    assert.ok(title.y >= 44, `${label}: heading under native window controls`);
    await panel.getByRole('button', {name: /^Close /}).click();
    await panel.waitFor({ state: 'hidden' });
    console.log(`${label}: opened and closed`);
  }
  await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
  await assertBrand('Mac compact');
  await page.getByRole('button', { name: 'Expand sidebar', exact: true }).click();
  await assertBrand('Mac expanded again');
  // The UI must support a deterministic explicit bot request even with no model or network.
  const composer = page.getByRole('textbox', { name: 'Message U1 AI' });
  await composer.fill('Explain the sky');
  assert.ok(await page.getByRole('button', {name:'Send', exact:true}).isDisabled(), 'General chat must not submit without a model');
  await composer.fill('Create a science bot that reviews published research');
  await composer.press('Enter');
  await page.getByText(/Saved to Bots/).first().waitFor({state:'visible', timeout: 20000});
  console.log('Offline bot saved via chat');
  await composer.fill('Remind me to check the test in 20 minutes');
  await composer.press('Enter');
  await page.getByText(/Reminder scheduled for/).first().waitFor({state:'visible', timeout:10000});
  console.log('Offline reminder scheduled via chat');
  await page.setViewportSize({ width: 660, height: 720 });
  await page.getByRole('button', { name: 'Open sidebar', exact: true }).first().click();
  await assertBrand('Mac narrow');
  await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
  await page.locator('.rail.sb').waitFor({ state: 'hidden' });
  // A fast browser can detach the motion rail before React has committed the
  // final chat-header layout. Wait for the real controls to settle, never pass
  // an obscured or missing header. Include diagnostics if this still fails.
  const settled = () => {
    const main = document.querySelector('.studio > main');
    const header = document.querySelector('.chat-head');
    const toggle = header?.querySelector('[aria-label="Open sidebar"]');
    if (!main || !header || !toggle || main.getAttribute('data-view') !== 'chat') return false;
    const h = header.getBoundingClientRect();
    const b = toggle.getBoundingClientRect();
    return h.y >= 44 && b.y >= 44 && b.width > 0 && b.height > 0 &&
      toggle.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2));
  };
  try {
    await page.waitForFunction(settled, undefined, {timeout: 10000});
  } catch (error) {
    console.error('Closed narrow layout', await page.evaluate(() => ({
      view: document.querySelector('.studio > main')?.getAttribute('data-view'),
      main: document.querySelector('.studio > main')?.getBoundingClientRect().toJSON(),
      header: document.querySelector('.chat-head')?.getBoundingClientRect().toJSON(),
      toggle: document.querySelector('.chat-head [aria-label="Open sidebar"]')?.getBoundingClientRect().toJSON(),
      titlebar: getComputedStyle(document.querySelector('.studio')).paddingTop,
    })));
    throw error;
  }
  const light = await fetch(`${base}/api/settings`, {method:'PATCH', headers, body:JSON.stringify({theme:'light'})});
  assert.ok(light.ok);
  await page.reload();
  await page.locator('html[data-theme="light"]').waitFor({state:'attached'});
  await page.getByRole('button',{name:'Open sidebar', exact:true}).first().click();
  await assertBrand('Mac light, narrow');
  // Web/phone users shouldn't lose 44px to native-only space.
  const web = await browser.newPage({ viewport: { width: 1420, height: 880 }, reducedMotion: 'reduce' });
  web.on('pageerror', error => errors.push(error.message));
  await web.goto(`${base}/?key=${key}`, {waitUntil:'domcontentloaded', timeout:15000});
  const webBrand = web.getByRole('button',{ name:'U1 AI, home' });
  await webBrand.waitFor({ state:'visible' });
  const w = await webBrand.boundingBox();
  assert.ok(w && w.y < 44, 'Browser unexpectedly reserves native titlebar space');
  assert.deepEqual(errors, [], 'Unexpected runtime JavaScript errors');
  console.log('PASS: rendered Mac expanded, compact, narrow, light, browser, Companion, Models, Plugins, Inbox, offline bot and reminder chat');
} finally {
  if (browser) await browser.close();
  if (app.exitCode === null) app.kill();
  await Promise.race([stopped, new Promise(resolve => setTimeout(resolve, 4000))]);
  await rm(profile, {recursive:true, force:true});
}
