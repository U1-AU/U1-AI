// Verify production UI and attachment boundaries using an isolated synthetic profile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const reservation = createServer();
await new Promise((resolve, reject) => reservation.listen(0, '127.0.0.1', resolve).once('error', reject));
const { port } = reservation.address();
await new Promise(resolve => reservation.close(resolve));
const profile = await realpath(await mkdtemp(join(tmpdir(), 'u1-palette-profile-')));
const workspace = await realpath(await mkdtemp(join(process.cwd(), 'u1-palette-workspace-')));
const other = await realpath(await mkdtemp(join(process.cwd(), 'u1-palette-outside-')));
const key = randomBytes(24).toString('hex');
const base = `http://127.0.0.1:${port}`;
const app = spawn(process.execPath, ['dist-server/server/index.js'], {
  env: { ...process.env, AETHER_DATA_DIR: profile, PORT: String(port), U1_DOOR_KEY: key },
  stdio: ['ignore', 'inherit', 'inherit'],
});
const stopped = new Promise(resolve => app.once('exit', resolve));
const headers = { 'x-u1-key': key, 'content-type': 'application/json' };
const request = (route, method = 'GET', body) => fetch(base + '/api/' + route, { method, headers, ...(body && {body: JSON.stringify(body)}) });
let browser;
try {
  let healthy = false;
  for (let attempt = 0; attempt < 80; attempt++) {
    try { healthy = (await request('health')).ok; } catch {}
    if (healthy || app.exitCode !== null) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.ok(healthy, 'Local test server did not start');
  const projectId = randomUUID();
  assert.ok((await request('settings', 'PATCH', {
    setupDone:true, dailyChecks:false, blockOutside:true, reduceMotion:true, theme:'dark',
    projects:[{id:projectId, name:'Finch Studio', instructions:'', isolated:true, localOnly:true, sources:[{name:'Finch brief.txt',text:'Synthetic project reference preview'}]}],
  })).ok);
  assert.ok((await request('workspace/attach', 'POST', {path:workspace})).ok);
  assert.ok((await request('knowledge','POST',{title:'Synthetic encyclopedia',content:'Synthetic local knowledge document preview.'})).ok);
  await writeFile(join(workspace,'fixture-notes.txt'),'Synthetic attached file preview');
  await writeFile(join(workspace,'.env'),'SYNTHETIC_SECRET');
  await writeFile(join(other,'fixture-notes.txt'),'SYNTHETIC_OUTSIDE');
  const suffix = (root,path) => new URLSearchParams({root,path});
  assert.equal((await request('workspace/palette-preview?' + suffix(other,'fixture-notes.txt'))).status,400);
  assert.equal((await request('workspace/palette-preview?' + suffix(workspace,'.env'))).status,400);
  browser = await chromium.launch({headless:true, ...(process.env.U1_BROWSER_EXECUTABLE ? {executablePath:process.env.U1_BROWSER_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--in-process-gpu','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']} : {})});
  const page = await browser.newPage({viewport:{width:1420,height:880},reducedMotion:'reduce'});
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  await page.goto(`${base}/?key=${key}`,{waitUntil:'domcontentloaded',timeout:15000});
  await page.getByRole('button',{name:/^Search/}).click();
  const input = page.getByRole('combobox',{name:'Search chats, projects, files, models and connections'});
  await input.fill('encyclopedia');
  await page.getByRole('option',{name:/Synthetic encyclopedia/}).click();
  let preview = page.getByLabel('Local search preview');
  await preview.getByText('Synthetic local knowledge document preview.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Back to search'}).click();
  await input.fill('finch brief');
  await page.getByRole('option',{name:/Finch brief.txt/}).click();
  await preview.getByText('Synthetic project reference preview',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Back to search'}).click();
  await input.fill('finch');
  await page.getByRole('option',{name:/^Finch Studio Local-only project$/}).click();
  await preview.getByRole('button',{name:'Start a chat in this project'}).waitFor();
  await page.getByRole('button',{name:'Back to search'}).click();
  await input.fill('fixture-notes');
  await page.getByRole('option',{name:/fixture-notes.txt/}).click();
  await preview.getByText('Synthetic attached file preview',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Back to search'}).click();
  await input.fill('no-such-synthetic-result');
  assert.equal(await page.getByRole('option',{name:/fixture-notes.txt/}).count(),0);
  await input.fill('finch');
  await page.getByRole('option',{name:/^Finch Studio Local-only project$/}).click();
  await preview.getByRole('button',{name:'Start a chat in this project'}).click();
  await page.getByRole('dialog',{name:'Search and commands'}).waitFor({state:'hidden'});
  let created;
  for (let i=0;i<40;i++) {
    const chats=await (await request('conversations')).json();
    created=chats.find(c=>c.projectId===projectId);
    if (created) break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(created,'Project navigation did not create its chat');
  assert.equal(created.workspacePath,null,'A different project inherited the previous attached folder');
  const detached = suffix(workspace,'fixture-notes.txt');
  detached.set('conversationId',created.id);
  assert.equal((await request('workspace/palette-preview?' + detached)).status,400);
  assert.ok((await request('workspace/detach','POST',{})).ok);
  assert.equal((await request('workspace/palette-preview?' + suffix(workspace,'fixture-notes.txt'))).status,400);
  assert.deepEqual(errors,[]);
  console.log('Verified local document, private project/reference, attached filename previews, stale results, and detached/hidden/outside denial.');
} finally {
  await browser?.close();
  app.kill();
  await stopped;
  for (const dir of [profile, workspace, other]) await rm(dir,{recursive:true,force:true});
}
