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
  let benchmark;
  for (let attempt=0;attempt<40;attempt++) {
    const report=await fetch(`${base}/api/system/first-benchmark`,{headers});
    if (report.ok) {benchmark=await report.json();break;}
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  assert.ok(benchmark?.cpuHashMiBPerSecond>0,'First launch did not automatically save a measured benchmark');
  assert.equal(benchmark.modelInference,'not-measured');
  assert.doesNotMatch(JSON.stringify(benchmark),/hostname|serialNumber|workspacePath|apiKey/i);
  console.log('First-launch local benchmark saved automatically');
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
  await page.getByRole('button', {name:'More', exact:true}).click();
  for (const [label, tab] of [['Personal activity','companion'], ['Models','models'], ['Plugins','plugins'], ['Inbox','inbox']]) {
    await page.getByRole('button', { name: label, exact: true }).first().click();
    const panel = page.locator(`.page[data-page="${tab}"]`);
    await panel.waitFor({ state: 'visible' });
    const title = await panel.locator(':scope > header').boundingBox();
    assert.ok(title.y >= 44, `${label}: heading under native window controls`);
    await panel.getByRole('button', {name: /^Close /}).click();
    await panel.waitFor({ state: 'hidden' });
    console.log(`${label}: opened and closed`);
  }
  await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
  await assertBrand('Mac compact');
  await page.getByRole('button', { name: 'Expand sidebar', exact: true }).click();
  await assertBrand('Mac expanded again');
  // Only a verified duplicate of the isolated profile's synthetic benchmark may be cleaned.
  const duplicate = join(profile, `first-launch-benchmark.json.${randomUUID()}.tmp`);
  const retained = join(profile, 'first-launch-benchmark.json');
  await copyFile(retained, duplicate);
  await chmod(duplicate, 0o600);
  const stale = new Date(Date.now() - 2 * 86400000);
  await utimes(duplicate, stale, stale);
  // Report a precise backend failure instead of obscuring it as a locator timeout.
  const cleanupPreflight = await fetch(`${base}/api/upkeep/cleanup/preview`, { headers });
  const cleanupPreview = await cleanupPreflight.json();
  assert.ok(cleanupPreflight.ok, `Synthetic cleanup preview failed: HTTP ${cleanupPreflight.status}: ${cleanupPreview.error ?? 'no error detail'}`);
  assert.equal(cleanupPreview.files, 1, 'Exactly one synthetic stale duplicate must qualify');
  assert.equal(cleanupPreview.bytes, (await stat(retained)).size);
  assert.ok((await stat(duplicate)).isFile(), 'Backend preview must not delete anything');
  await page.getByRole('button', { name: /This computer/ }).click();
  await page.getByRole('menuitem', { name: /^Settings/ }).click();
  await page.getByRole('button', { name: 'Updates and improvements', exact: true }).click();
  await page.getByRole('button', { name: 'Preview cleanup', exact: true }).click();
  await page.getByText(/1 redundant file/).waitFor({ state: 'visible' });
  assert.ok((await stat(duplicate)).isFile(), 'Preview must not delete anything');
  await page.getByRole('button', { name: 'Review and remove', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.ok((await stat(duplicate)).isFile(), 'Cancellation must not delete anything');
  await page.getByRole('button', { name: 'Review and remove', exact: true }).click();
  await page.getByRole('button', { name: 'Remove duplicates', exact: true }).click();
  await page.getByText(/Removed 1 duplicate staging file/).waitFor({ state: 'visible' });
  await assert.rejects(stat(duplicate), {code: 'ENOENT'});
  assert.ok((await stat(retained)).isFile(), 'The completed benchmark must be retained');
  await page.locator('.page[data-page="system"]').getByRole('button', {name: /^Close /}).click();
  console.log('Reviewed safety cleanup preserves the retained benchmark and requires confirmation');
  // The UI must support a deterministic explicit bot request even with no model or network.
  const composer = page.getByRole('textbox', { name: 'Message U1 AI' });
  await composer.fill('Explain the sky');
  assert.ok(await page.getByRole('button', {name:'Send', exact:true}).isDisabled(), 'General chat must not submit without a model');
  await composer.fill('Create a science bot that reviews published research');
  await composer.press('Enter');
  const proposal=page.getByRole('region',{name:'Bot proposal'}).last();
  await proposal.getByText('Proposed · awaiting approval').waitFor();
  await proposal.getByText('Scientific Evidence Specialist',{exact:true}).waitFor();
  assert.equal(await proposal.locator('.bot-proposal-avatar svg').count()>0,true,'Proposed bot has local artwork');
  const proposedName=await proposal.locator('header strong').textContent();
  const beforeBot=await (await fetch(`${base}/api/state`,{headers})).json();
  await proposal.getByRole('button',{name:'Approve & create',exact:true}).click();
  await page.getByText(/Saved to Bots/).first().waitFor({state:'visible', timeout: 20000});
  const afterBot=await (await fetch(`${base}/api/state`,{headers})).json();
  assert.equal(afterBot.extras.bots.length,beforeBot.extras.bots.length+1,'Bot is saved only after explicit approval');
  assert.equal(afterBot.extras.bots.find(b=>!beforeBot.extras.bots.some(old=>old.id===b.id))?.name,proposedName,'approved bot retains its proposed identity');
  console.log('Offline bot saved via chat');
  const addToBriefing=page.getByRole('button',{name:'Add to briefing',exact:true});
  await addToBriefing.first().waitFor({state:'visible'});
  const beforePrefs=await (await fetch(`${base}/api/state`,{headers})).json();
  assert.equal(beforePrefs.settings.briefingSubscriptions?.botIds?.length??0,0,'New bot is not subscribed automatically');
  await addToBriefing.first().click();
  await page.getByText('Added to daily briefing.',{exact:true}).first().waitFor({state:'visible'});
  const afterPrefs=await (await fetch(`${base}/api/state`,{headers})).json();
  assert.equal(afterPrefs.settings.briefingSubscriptions.botIds.length,1,'Briefing consent is persisted');
  console.log('New bot briefing offer requires consent and persists it');
  await composer.fill('Remind me to check the test in 20 minutes');
  await composer.press('Enter');
  await page.getByText(/Reminder scheduled for/).first().waitFor({state:'visible', timeout:10000});
  console.log('Offline reminder scheduled via chat');
  // A call is in this conversation, not a standalone assistant. Simulate a missing
  // local speech recogniser to exercise the typed fallback without microphone access.
  const voiceStatus = route => route.fulfill({json: {available:false}});
  await page.route('**/api/voice/status', voiceStatus);
  const beforeVoice = await (await fetch(`${base}/api/state`,{headers})).json();
  await page.getByRole('button',{name:'Start voice call',exact:true}).click();
  const voice = page.getByRole('dialog',{name:'Voice conversation'});
  await voice.waitFor({state:'visible'});
  await voice.getByText(/Voice call ·/).waitFor();
  const fallback = voice.getByRole('textbox',{name:'Type to U1'});
  await fallback.fill('Remind me to water the plants in 30 minutes');
  await voice.getByRole('button',{name:'Send',exact:true}).click();
  await voice.getByText(/Reminder scheduled for/).waitFor();
  await voice.getByRole('button',{name:'End voice conversation'}).click();
  await voice.waitFor({state:'hidden'});
  const afterVoice = await (await fetch(`${base}/api/state`,{headers})).json();
  assert.equal(afterVoice.conversations.length,beforeVoice.conversations.length,'Voice reminder must not create a separate assistant conversation');
  console.log('Contextual voice call, typed fallback, local reminder and end-call verified');
  await page.unroute('**/api/voice/status',voiceStatus);
  await page.setViewportSize({ width: 660, height: 720 });
  await page.getByRole('button', { name: 'Open sidebar', exact: true }).first().click();
  await assertBrand('Mac narrow');
  const drawer = page.getByRole('dialog', { name: 'Sidebar' });
  await drawer.waitFor({ state: 'visible' });
  assert.equal(await drawer.getAttribute('aria-modal'), 'true', 'Narrow sidebar is a modal drawer');
  assert.ok(await page.evaluate(() => !document.querySelector('.ov-notices') || getComputedStyle(document.querySelector('.ov-notices')).visibility === 'hidden'), 'Transient notices must not overlay the modal drawer');
  assert.ok(await page.locator('.studio > main').evaluate(el => el.inert), 'Obscured workspace is inert');
  assert.ok(await drawer.evaluate(el => el.contains(document.activeElement)), 'Drawer takes keyboard focus');
  // Long keyboard traversal must wrap, rather than entering the obscured workspace.
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let step = 0; step < 16; step++) {
      await page.keyboard.press(key);
      assert.ok(await drawer.evaluate(el => el.contains(document.activeElement)), `Focus escaped drawer on ${key}`);
    }
  }
  await page.keyboard.press('Escape');
  await drawer.waitFor({ state: 'hidden' });
  const opener = page.getByRole('button', { name: 'Open sidebar', exact: true }).first();
  await opener.waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Open sidebar');
  assert.equal(await page.locator('.studio > main').evaluate(el => el.inert), false, 'Workspace is interactive again');
  await opener.click();
  await assertBrand('Mac narrow reopened');
  await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click();
  await page.locator('.rail.sb').waitFor({ state: 'hidden' });
  // Focus restoration in Chromium can programmatically scroll overflow:hidden
  // containers. The workspace frame itself must never scroll; only its transcript
  // and individual content panes should scroll.
  const outerScroll = await page.evaluate(() => {
    const main = document.querySelector('.studio > main');
    const marker = document.createElement('div');
    marker.style.cssText = 'position:absolute; top:calc(100% + 100px); width:1px; height:1px;';
    main.append(marker);
    main.scrollTop = 13;
    const result = main.scrollTop;
    main.scrollTop = 0;
    marker.remove();
    return result;
  });
  assert.equal(outerScroll, 0, 'Closing a drawer must not let the workspace scroll under the Mac title strip');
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
  // Theme can be restored from local storage before app hydration; wait for the actual composer.
  await page.getByRole('textbox',{name:'Message U1 AI'}).waitFor({state:'visible'});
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
  const webComposer=web.getByRole('textbox',{name:'Message U1 AI'});
  await webComposer.fill('Create a trading bot that researches Lucid funded evaluation rules');
  await webComposer.press('Enter');
  const tradingProposal=web.getByRole('region',{name:'Bot proposal'}).last();
  await tradingProposal.getByText(/Research and paper trading only/).waitFor();
  const tradingName=await tradingProposal.locator('header strong').textContent();
  await tradingProposal.getByRole('button',{name:'Approve & create',exact:true}).click();
  await web.getByText(/Saved to Bots/).first().waitFor({state:'visible',timeout:20000});
  await web.getByRole('button',{name:'Plugins',exact:true}).first().click();
  await web.getByRole('tab',{name:/Bots/}).click();
  const risk=web.getByRole('button',{name:'Lucid risk review',exact:true});
  await risk.waitFor({state:'visible'});
  assert.ok(await web.locator('.cat-bot-mark svg').count()>0, 'Locally generated bot profile artwork renders');
  await web.getByText('Market Research & Signals Analyst',{exact:true}).first().waitFor();
  await web.getByRole('button',{name:`Change ${tradingName}`,exact:true}).click();
  const bio=web.getByLabel('Profile bio',{exact:true});
  await bio.waitFor();
  assert.ok((await bio.inputValue()).includes('market data'),'Profile biography is editable and populated');
  await web.getByRole('button',{name:'Cancel',exact:true}).click();
  await risk.waitFor({state:'visible'});
  assert.equal(await web.locator('.lucid-review').count(),0,'Lucid controls should not appear outside the selected trading bot');
  await risk.click();
  const review=web.locator('.lucid-review');
  await review.locator('summary').click();
  await review.getByRole('button',{name:'Review risk (no order)'}).click();
  await review.getByText('Hold — check account',{exact:true}).waitFor({state:'visible'});
  console.log('Trading bot Lucid review stays scoped and holds on missing account data');
  // A real model picker and deletion round trip, using a synthetic loopback engine.
  const names=['fixture-chat:1b','fixture-code:2b','fixture-delete:3b'];
  mockEngine=createHttpServer(async(req,res)=>{
    let raw=''; for await(const chunk of req)raw+=chunk;
    res.setHeader('Content-Type','application/json');
    if(req.url==='/api/tags')return res.end(JSON.stringify({models:names.map(name=>({name,size:1024,capabilities:['completion']}))}));
    if(req.url==='/api/ps')return res.end(JSON.stringify({models:[]}));
    if(req.url==='/api/version')return res.end(JSON.stringify({version:'fixture'}));
    if(req.url==='/api/delete'&&req.method==='DELETE'){const name=JSON.parse(raw).model;const i=names.indexOf(name);if(i!==-1)names.splice(i,1);return res.end('{}');}
    return res.end('{}');
  }).listen(0,'127.0.0.1');
  await new Promise(resolve=>mockEngine.once('listening',resolve));
  assert.ok((await fetch(`${base}/api/settings`,{method:'PATCH',headers,body:JSON.stringify({provider:'ollama',ollamaUrl:`http://127.0.0.1:${mockEngine.address().port}`,defaultModel:'fixture-chat:1b'})})).ok);
  const modelPage=await browser.newPage({viewport:{width:660,height:720},userAgent:ua,reducedMotion:'reduce'});
  modelPage.on('pageerror',e=>errors.push(e.message));
  await modelPage.goto(`${base}/?key=${key}`,{waitUntil:'domcontentloaded'});
  const selector=modelPage.getByRole('button',{name:'Select model',exact:true});
  await selector.waitFor({state:'visible'});
  const pick=async(name)=>{
    await selector.click();
    const menu=modelPage.getByRole('dialog',{name:'Choose model'});
    await menu.waitFor({state:'visible'});
    const box=await menu.boundingBox();
    assert.ok(box&&box.x>=0&&box.x+box.width<=660.5&&box.y>=44&&box.y+box.height<=720.5,'Model picker is clipped or overlaps the title bar');
    const option=menu.getByRole('button').filter({hasText:name}).first();
    await option.click();
    await menu.waitFor({state:'hidden'});
  };
  await modelPage.waitForFunction(()=>document.querySelector('.model-picker button')?.textContent?.includes('fixture-chat'));
  await pick('fixture-code');
  await modelPage.waitForFunction(()=>document.querySelector('.model-picker button')?.textContent?.includes('fixture-code'));
  const side=modelPage.getByRole('button',{name:'Open sidebar',exact:true}).first();
  if(await side.isVisible())await side.click();
  await modelPage.getByRole('button',{name:'Code',exact:true}).click();
  await selector.waitFor({state:'visible'});
  await modelPage.getByRole('button',{name:'Start voice call',exact:true}).waitFor({state:'visible'});
  await pick('fixture-chat');
  await modelPage.waitForFunction(()=>document.querySelector('.model-picker button')?.textContent?.includes('fixture-chat'));
  if(await side.isVisible())await side.click();
  await modelPage.getByRole('button',{name:'Models',exact:true}).first().click();
  const deleteButton=modelPage.getByRole('button',{name:'Delete fixture-delete:3b',exact:true});
  await deleteButton.click();
  await modelPage.getByRole('button',{name:'Delete model',exact:true}).click();
  await deleteButton.waitFor({state:'hidden'});
  assert.equal(names.includes('fixture-delete:3b'),false);
  await modelPage.getByRole('tab',{name:'Compatibility packs',exact:true}).click();
  await modelPage.getByText('Local image studio',{exact:true}).waitFor({state:'visible'});
  await modelPage.getByText('Nano Banana',{exact:true}).waitFor({state:'visible'});
  await modelPage.getByRole('button',{name:'Configure free models',exact:true}).click();
  await modelPage.getByRole('tab',{name:'OpenRouter',exact:true}).waitFor({state:'visible'});
  await modelPage.getByText('OpenRouter · built into U1',{exact:true}).waitFor({state:'visible'});
  assert.ok(await modelPage.getByRole('switch',{name:'Enable OpenRouter inference',exact:true}).isDisabled(),'No connection must not enable inference');
  await modelPage.getByRole('tab',{name:'Cloud',exact:true}).click();
  await modelPage.getByText('Free only',{exact:true}).waitFor({state:'visible'});
  assert.ok(await modelPage.getByRole('button',{name:'Enable optional paid models',exact:true}).isVisible());
  console.log('Compatibility packs, dedicated OpenRouter and separate optional paid access verified');
  // A browser-only synthetic provider shows actual controls while the server stays
  // outside-connections-blocked and has no credentials. Settings writes and readback are real.
  const routerPage=await browser.newPage({viewport:{width:660,height:720},userAgent:ua,reducedMotion:'reduce'});
  routerPage.on('pageerror',e=>errors.push(e.message));
  const fixtureProvider={id:'openrouter',name:'OpenRouter',company:'OpenRouter',keyEnding:'TEST'};
  const fixtureModel=(name,label,usageCost)=>({name,label,usageCost,cloud:'openrouter',modifiedAt:'',sizeBytes:0,capabilities:['chat']});
  await routerPage.route('**/api/providers',route=>route.fulfill({json:{providers:[fixtureProvider]}}));
  await routerPage.route('**/api/providers/openrouter/catalog',route=>route.fulfill({json:{models:[fixtureModel('openrouter:test/one:free','Fixture free one','free'),fixtureModel('openrouter:test/two:free','Fixture free two','free'),fixtureModel('openrouter:test/paid','Fixture paid model','paid')]}}));
  await routerPage.route('**/api/state',async route=>{const response=await route.fetch();const data=await response.json();await route.fulfill({response,json:{...data,settings:{...data.settings,blockOutside:false}}});});
  await routerPage.route('**/api/settings',async route=>{const response=await route.fetch();const data=await response.json();await route.fulfill({response,json:{...data,blockOutside:false}});});
  await routerPage.goto(`${base}/?key=${key}`,{waitUntil:'domcontentloaded'});
  await routerPage.getByRole('textbox',{name:'Message U1 AI'}).waitFor({state:'visible'});
  const routerSidebar=routerPage.getByRole('button',{name:'Open sidebar',exact:true}).first();
  if(await routerSidebar.isVisible())await routerSidebar.click();
  await routerPage.getByRole('button',{name:'Models',exact:true}).first().click();
  await routerPage.getByRole('tab',{name:'OpenRouter',exact:true}).click();
  const enable=routerPage.getByRole('switch',{name:'Enable OpenRouter inference',exact:true});
  await enable.waitFor({state:'visible'});
  const one=routerPage.getByRole('switch',{name:'Fixture free one',exact:true});
  const two=routerPage.getByRole('switch',{name:'Fixture free two',exact:true});
  const paid=routerPage.getByRole('switch',{name:'Fixture paid model',exact:true});
  await one.waitFor({state:'visible'});
  assert.ok(!(await enable.isChecked())&&!(await one.isChecked())&&!(await two.isChecked()));
  assert.ok(await paid.isDisabled(),'Paid models are unavailable until paid opt-in');
  const savedPrefs=async()=>{const data=await (await fetch(`${base}/api/state`,{headers})).json();assert.equal(data.settings.blockOutside,true);return data.settings;};
  await enable.click();await routerPage.waitForFunction(()=>document.querySelector('input[role=switch]')?.checked===true);
  assert.equal((await savedPrefs()).openRouterEnabled,true);
  await one.click();await routerPage.getByText('1 allowed',{exact:true}).waitFor({state:'visible'});
  assert.deepEqual((await savedPrefs()).openRouterAllowedModels,['openrouter:test/one:free']);
  assert.ok(await one.isChecked());assert.ok(!(await two.isChecked()));
  await enable.click();await routerPage.getByText('Inference paused',{exact:true}).waitFor({state:'visible'});
  const paused=await savedPrefs();assert.equal(paused.openRouterEnabled,false);assert.deepEqual(paused.openRouterAllowedModels,['openrouter:test/one:free']);
  await one.click();await routerPage.getByText('0 allowed',{exact:true}).waitFor({state:'visible'});
  assert.deepEqual((await savedPrefs()).openRouterAllowedModels,[]);
  await routerPage.close();
  console.log('Synthetic OpenRouter provider: independent free-model switches, paid block, persistent pause and removal verified; actual network stays blocked');
  if(await side.isVisible())await side.click();
  await modelPage.getByRole('button',{name:'Bots',exact:true}).first().click();
  await modelPage.locator('.page[data-page="bots"]').waitFor({state:'visible'});
  console.log('Chat and Code model picker and confirmed deletion, direct Bots sidebar verified');
  await modelPage.getByRole('button',{name:'Neuroscience analyst',exact:true}).click();
  const agentGoal=modelPage.getByRole('searchbox',{name:'Describe any bot you want U1 AI to build'});
  assert.match(await agentGoal.inputValue(),/neuroscience research assistant/);
  // A specialist is available by default as an editable local draft, not an automatic job.
  await modelPage.getByText(/U1 specialist library · 49 built-in workflows/).waitFor({state:'visible'});
  await modelPage.getByRole('combobox',{name:'Filter specialist presets'}).selectOption('Sports');
  await modelPage.getByRole('button',{name:'Review Sports performance analyst preset'}).click();
  assert.match(await modelPage.getByRole('textbox',{name:'Instructions'}).inputValue(),/official league statistics/i);
  assert.match(await modelPage.getByRole('textbox',{name:'Instructions'}).inputValue(),/no wagering/i);
  assert.equal(await modelPage.getByRole('combobox').inputValue(),'');
  await modelPage.getByLabel('Name',{exact:true}).fill('My sports research preset');
  await modelPage.getByRole('button',{name:'Save',exact:true}).click();
  await modelPage.getByText('My sports research preset',{exact:true}).first().waitFor({state:'visible'});
  const specialistState=await (await fetch(`${base}/api/state`,{headers})).json();
  const savedSpecialist=specialistState.extras.bots.find(bot=>bot.name==='My sports research preset');
  assert.ok(savedSpecialist,'Reviewed native specialist was saved');
  assert.equal(savedSpecialist.model,undefined,'Selecting a preset must not pick a model');
  assert.equal(savedSpecialist.category,'research');
  console.log('Native specialist preset reviewed, edited and saved with no automatic model selection');

  if(await side.isVisible())await side.click();
  await modelPage.getByRole('button',{name:'Plugins',exact:true}).first().click();
  await modelPage.getByRole('tab',{name:/^Skills/}).click();
  await modelPage.getByRole('button',{name:'From GitHub',exact:true}).click();
  await modelPage.getByText('U1 skill library · 250 upstream skill files',{exact:true}).waitFor({state:'visible'});
  await modelPage.getByText(/250 matching skill files/).waitFor({state:'visible'});
  assert.ok(await modelPage.getByRole('button',{name:'Refresh trends'}).isVisible());
  const pinnedSearch=modelPage.getByRole('searchbox',{name:'Search pinned skills'});
  await pinnedSearch.fill('ponytail');
  await modelPage.getByText(/7 matching skill files/).waitFor({state:'visible'});
  assert.ok(await modelPage.getByRole('button',{name:'Review and import',exact:true}).first().isVisible());
  console.log('250 pinned skill entries, searchable Ponytail pack, Trend Radar and specialist agent templates verified');
  // Community discovery is deliberately manual: no GitHub trend request on opening Find.
  let trendRequests=0;
  modelPage.on('request',req=>{if(req.url().includes('/api/community/trends/'))trendRequests++;});
  await modelPage.getByRole('tab',{name:/^Find/}).click();
  assert.equal(await modelPage.getByRole('button',{name:'GitHub Community',exact:true}).getAttribute('aria-pressed'),'true');
  await modelPage.getByText(/No public observation for this category/).waitFor({state:'visible'});
  assert.equal(trendRequests,0);
  await modelPage.getByRole('button',{name:'Connectors',exact:true}).click();
  assert.equal(await modelPage.getByRole('button',{name:'Connectors',exact:true}).getAttribute('aria-pressed'),'true');
  await modelPage.getByRole('button',{name:'Refresh trends',exact:true}).click();
  await modelPage.getByText(/Outside connections are blocked/).first().waitFor({state:'visible'});
  assert.equal(trendRequests,1,'Only the explicitly selected public refresh was requested');
  for(const period of ['Day','Week','Month','Year']){
    await modelPage.getByRole('button',{name:period,exact:true}).click();
    assert.equal(await modelPage.getByRole('button',{name:period,exact:true}).getAttribute('aria-pressed'),'true');
  }
  assert.equal(trendRequests,1,'Time periods must not send a request until explicit refresh');
  console.log('Community discovery defaults to GitHub Community, honors offline, and uses explicit time scopes');


  assert.deepEqual(errors, [], 'Unexpected runtime JavaScript errors');
  console.log('PASS: rendered Mac expanded, compact, narrow, light, browser, Companion, Models, Plugins, Inbox, offline bot and reminder chat');
} finally {
  if (browser) await browser.close();
  if(mockEngine){mockEngine.closeAllConnections();mockEngine.close();}
  if (app.exitCode === null) app.kill();
  await Promise.race([stopped, new Promise(resolve => setTimeout(resolve, 4000))]);
  await rm(profile, {recursive:true, force:true});
}
