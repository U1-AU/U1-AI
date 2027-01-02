import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { connectProvider, guardedFetch, listProviders } from './cloud.js';
import { store } from './store.js';

type Status = 'pending' | 'connecting' | 'connected' | 'failed' | 'cancelled';
type Flow = { id: string; url: string; status: Status; server: http.Server; timer: NodeJS.Timeout };
let active: Flow | undefined;

/** An OS-assigned loopback listener; the one-use callback path and PKCE
 * verifier are kept in memory and never returned together. */
export async function startOpenRouterConnect(): Promise<{id:string; url:string}> {
  if (store.getSettings().blockOutside) throw new Error('Outside connections are blocked in Settings.');
  if (listProviders().some(p => p.id === 'openrouter' && p.keyEnding)) throw new Error('OpenRouter is already connected.');
  cancelOpenRouterConnect();
  const id = crypto.randomBytes(24).toString('base64url');
  const secretPath = '/callback/' + crypto.randomBytes(24).toString('base64url');
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const server = http.createServer(async (req, res) => {
    const send = (status: number, message: string) => {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" });
      res.end(message);
    };
    const address = server.address() as AddressInfo | null;
    if (!address || req.method !== 'GET' || req.headers.host !== '127.0.0.1:' + address.port) return send(404, 'Not found.');
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== secretPath) return send(404, 'Not found.');
    if (active !== flow || flow.status !== 'pending' || store.getSettings().blockOutside) return send(409, 'This authorization is no longer active.');
    const code = url.searchParams.get('code');
    if (!code || code.length > 4096 || url.searchParams.getAll('code').length !== 1) {
      flow.status = 'failed'; clearTimeout(flow.timer); server.close();
      return send(400, 'Authorization was not completed. Return to U1 to try again.');
    }
    flow.status = 'connecting';
    const stillAllowed = () => active === flow && flow.status === 'connecting' && !store.getSettings().blockOutside;
    try {
      const response = await guardedFetch('https://openrouter.ai/api/v1/auth/keys', {
        method: 'POST', headers: { 'Content-Type':'application/json' }, redirect:'error',
        signal: AbortSignal.timeout(15000), body: JSON.stringify({code, code_verifier: verifier, code_challenge_method:'S256'}),
      });
      if (!response.ok) throw new Error('Authorization failed.');
      const data = await response.json() as {key?:unknown};
      if (typeof data.key !== 'string' || !/^[\w.-]{20,400}$/.test(data.key) || !stillAllowed()) throw new Error('Authorization cancelled.');
      await connectProvider('openrouter', data.key, stillAllowed);
      if (!stillAllowed()) throw new Error('Authorization cancelled.');
      flow.status = 'connected';
      send(200, 'OpenRouter connected. You may close this tab and return to U1 AI.');
    } catch {
      if (stillAllowed()) flow.status = 'failed';
      send(400, 'OpenRouter could not be connected. Return to U1 and try again.');
    } finally {
      clearTimeout(flow.timer);
      server.close();
    }
  });
  server.requestTimeout = 20000;
  server.headersTimeout = 10000;
  await new Promise<void>((resolve,reject) => {
    server.once('error', reject);
    server.listen(0,'127.0.0.1',() => { server.removeListener('error',reject); resolve(); });
  });
  const callback = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + secretPath;
  const url = new URL('https://openrouter.ai/auth');
  url.searchParams.set('callback_url',callback);
  url.searchParams.set('code_challenge',challenge);
  url.searchParams.set('code_challenge_method','S256');
  url.searchParams.set('key_label','U1 AI');
  const flow: Flow = { id, url:url.toString(), status:'pending', server, timer:setTimeout(() => { if (active === flow) cancelOpenRouterConnect(); },600000) };
  flow.timer.unref();
  server.unref();
  if (active) cancelOpenRouterConnect();
  active = flow;
  return {id,url:flow.url};
}

export function openRouterConnectStatus(id:string): Status {
  if (!active || active.id !== id) return 'cancelled';
  if (store.getSettings().blockOutside && ['pending','connecting'].includes(active.status)) cancelOpenRouterConnect();
  return active.status;
}

export function cancelOpenRouterConnect(): void {
  if (!active) return;
  clearTimeout(active.timer);
  active.server.close();
  active.status = 'cancelled';
}
