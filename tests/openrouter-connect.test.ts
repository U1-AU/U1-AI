import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import express from 'express';
import { cloudRoutes } from '../server/routes/cloud.js';
import { store } from '../server/store.js';
import { listProviders, disconnectProvider } from '../server/cloud.js';

test('OpenRouter authorization uses PKCE, a private loopback callback and never returns the key to the app', async (t) => {
  const app = express();
  app.use(express.json(), cloudRoutes);
  const http = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => http.on('listening', resolve));
  const base = 'http://127.0.0.1:' + (http.address() as {port:number}).port;
  const real = globalThis.fetch;
  const key = 'sk-or-v1-example-synthetic-secret-12345';
  let exchanged: Record<string, string> | undefined;
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === 'openrouter.ai') {
      if (url.pathname.endsWith('/auth/keys')) {
        exchanged = JSON.parse(String(init?.body));
        return Response.json({key});
      }
      if (url.pathname.endsWith('/key')) {
        assert.equal((init?.headers as Record<string,string>).Authorization, 'Bearer ' + key);
        return Response.json({data:{}});
      }
      if (url.pathname.endsWith('/models')) return Response.json({data:[]});
    }
    return real(input, init);
  });
  t.after(() => { disconnectProvider('openrouter'); http.closeAllConnections(); http.close(); });
  store.updateSettings({blockOutside:false});
  const started = await real(base + '/api/providers/openrouter/authorize', {method:'POST'});
  assert.equal(started.status, 200);
  const {url, id} = await started.json();
  const auth = new URL(url);
  assert.equal(auth.origin,'https://openrouter.ai');
  assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
  const callback = new URL(auth.searchParams.get('callback_url')!);
  assert.equal(callback.hostname,'127.0.0.1');
  assert.ok(callback.port);
  assert.equal(exchanged, undefined);
  const status = () => real(base + '/api/providers/openrouter/authorize/' + id).then(r=>r.json());
  assert.equal((await status()).status,'pending');
  const wrong = await real(new URL('/wrong?code=spoofed',callback));
  assert.equal(wrong.status,404);
  assert.equal(exchanged,undefined);
  callback.searchParams.set('code','synthetic-code');
  const done = await real(callback);
  assert.equal(done.status,200);
  assert.doesNotMatch(await done.text(),/synthetic-secret/);
  assert.equal(exchanged!.code,'synthetic-code');
  assert.equal(createHash('sha256').update(exchanged!.code_verifier).digest('base64url'),auth.searchParams.get('code_challenge'));
  assert.equal((await status()).status,'connected');
  assert.equal(listProviders().find(p=>p.id==='openrouter')?.keyEnding,key.slice(-4));
  assert.doesNotMatch(JSON.stringify(await status()),/synthetic-secret/);
  assert.equal(store.getSettings().openRouterEnabled,false);
  assert.deepEqual(store.getSettings().openRouterAllowedModels,[]);
  const catalog=await real(base+'/api/providers/openrouter/catalog');
  assert.equal(catalog.status,200);
  assert.doesNotMatch(await catalog.text(),/synthetic-secret/);
  store.updateSettings({blockOutside:true});
  try{
    const hidden=await real(base+'/api/providers/openrouter/catalog',{method:'POST'});
    assert.deepEqual(await hidden.json(),{models:[]});
  }finally{store.updateSettings({blockOutside:false});}
});

test('OpenRouter will not start authorization with outside connections blocked', async () => {
  const {startOpenRouterConnect} = await import('../server/openrouterConnect.js');
  store.updateSettings({blockOutside:true});
  try { await assert.rejects(startOpenRouterConnect(), /blocked/); }
  finally { store.updateSettings({blockOutside:false}); }
});
