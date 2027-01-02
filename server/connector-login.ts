import { guardedOutboundFetch } from './outboundFetch.js';
import crypto from 'node:crypto';
import path from 'node:path';
import {
  auth,
  extractWWWAuthenticateParams,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from '@modelcontextprotocol/client';
import type { McpServerConfig } from '../shared/types.js';
import { isThisComputer } from './connections.js';
import { isSafeMcpUrl } from './security.js';
import { SecretFile } from './secrets.js';
import { DATA_DIR } from './store.js';

/**
 * Signs in to a connector in the person's own browser, the way its maker offers it (OAuth).
 * U1 never sees the password. It keeps the pass that comes back in a file only this user can read.
 */

interface Login {
  client?: StoredOAuthClientInformation;
  tokens?: StoredOAuthTokens;
}

const loginFile = new SecretFile<Record<string, Login>>(path.join(DATA_DIR, 'connector-logins.json'));
const WAIT_MS = 10 * 60_000;
const readLogins = () => loginFile.read();

function saveLogin(id: string, change: Login | undefined): void {
  const all = { ...readLogins() };
  if (change) all[id] = { ...all[id], ...change };
  else delete all[id];
  loginFile.write(all);
}

export const isSignedIn = (id: string) => Boolean(readLogins()[id]?.tokens);
export const signOut = (id: string) => saveLogin(id, undefined);

/** The page the browser returns to. It is this app, on this computer. */
const returnUrl = () => `http://127.0.0.1:${Number(process.env.PORT || 4321)}/api/extensions/mcp/signed-in`;

/** What a sign-in service says about itself comes from outside, so every address in it is checked. */
function checked(raw: string | URL, server: string): URL {
  const url = new URL(raw);
  const local = isThisComputer(url.hostname) && isThisComputer(new URL(server).hostname);
  if (!local && (url.protocol !== 'https:' || isThisComputer(url.hostname) || !isSafeMcpUrl(url.href))) {
    throw new Error('This connector asked to sign in at an address that is not safe.');
  }
  return url;
}

export const loginFetch =
  (server: string): typeof fetch =>
  async (input, init) => {
    const url = checked(input instanceof Request ? input.url : input, server);
    const local = isThisComputer(url.hostname) && isThisComputer(new URL(server).hostname);
    const response = await guardedOutboundFetch(input, { ...init, redirect: 'manual' }, local);
    // Sign-in details can move. A key or code must not follow to another place.
    const next = response.status >= 300 && response.status < 400 && response.headers.get('location');
    if (!next) return response;
    void response.body?.cancel().catch(() => {});
    if ((init?.method ?? 'GET') !== 'GET') throw new Error('The sign-in service sent U1 to another address, so U1 stopped.');
    const target=checked(new URL(next, url), server);
    return guardedOutboundFetch(target, { headers: { Accept: 'application/json' }, signal: init?.signal, redirect: 'error' }, isThisComputer(target.hostname)&&isThisComputer(new URL(server).hostname));
  };

interface Attempt {
  server: McpServerConfig;
  state: string;
  startedAt: number;
  provider: OAuthClientProvider;
  resource?: URL;
  page?: URL;
}
const attempts = new Map<string, Attempt>();

/** Remembers the parts of one sign-in. Without an attempt it only uses and renews a pass that is there. */
export function loginProvider(id: string, attempt?: { state: string; show: (page: URL) => void }): OAuthClientProvider {
  let verifier = '';
  let discovery: OAuthDiscoveryState | undefined;
  return {
    redirectUrl: returnUrl(),
    clientMetadata: {
      client_name: 'U1 AI',
      redirect_uris: [returnUrl()],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    ...(attempt && { state: () => attempt.state }),
    clientInformation: () => readLogins()[id]?.client,
    // Only a person who presses Sign in makes U1 known to a service.
    ...(attempt && { saveClientInformation: (client: StoredOAuthClientInformation) => saveLogin(id, { client }) }),
    tokens: () => readLogins()[id]?.tokens,
    saveTokens: (tokens) => saveLogin(id, { tokens }),
    redirectToAuthorization: (page) => {
      if (!attempt) throw new Error('Sign in to this connector again.');
      attempt.show(page);
    },
    saveCodeVerifier: (value) => {
      verifier = value;
    },
    codeVerifier: () => verifier,
    saveDiscoveryState: (value) => {
      discovery = value;
    },
    discoveryState: () => discovery,
    invalidateCredentials: (scope) => {
      if (scope === 'all') signOut(id);
      else if (scope === 'client') saveLogin(id, { client: undefined });
      else if (scope === 'tokens') saveLogin(id, { tokens: undefined });
      else if (scope === 'discovery') discovery = undefined;
    },
  };
}

/** Asks the connector where to sign in, and returns the page to open. */
export async function startSignIn(server: McpServerConfig): Promise<string> {
  const { id, url } = server;
  if (!url) throw new Error('Only a connector with a web address has a sign-in page.');
  for (const [state, other] of attempts) if (other.server.id === id || Date.now() - other.startedAt > WAIT_MS) attempts.delete(state);
  const state = crypto.randomBytes(24).toString('base64url');
  const attempt: Attempt = {
    server,
    state,
    startedAt: Date.now(),
    provider: loginProvider(id, { state, show: (page) => (attempt.page = checked(page, url)) }),
  };
  signOut(id);
  const fetchFn = loginFetch(url);
  // The refusal says where the sign-in details are, which is not always the usual place.
  const refusal = await globalThis.fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  await refusal.body?.cancel();
  const { resourceMetadataUrl, scope } = extractWWWAuthenticateParams(refusal);
  attempt.resource = resourceMetadataUrl;
  try {
    await auth(attempt.provider, { serverUrl: url, resourceMetadataUrl, scope, fetchFn });
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    throw new Error(
      /regist/i.test(text)
        ? `${server.name} only lets apps it has approved sign in. If it offers keys, remove this connector and add it again with one.`
        : `Signing in to ${server.name} could not start: ${text.slice(0, 200)}`,
    );
  }
  if (!attempt.page) throw new Error(`${server.name} did not give a page to sign in on.`);
  attempts.set(state, attempt);
  return attempt.page.href;
}

/** The browser came back. Trades its one-time code for a pass, and returns the id of the connector. */
export async function finishSignIn(params: URLSearchParams): Promise<string> {
  const state = params.get('state') ?? '';
  const attempt = attempts.get(state);
  attempts.delete(state);
  if (!attempt || Date.now() - attempt.startedAt > WAIT_MS) throw new Error('This sign-in is no longer waiting. Start it again in U1.');
  const code = params.get('code');
  if (!code) throw new Error(params.get('error') === 'access_denied' ? 'You did not allow it, so nothing was connected.' : 'The service did not finish the sign-in.');
  const { id, url } = attempt.server;
  await auth(attempt.provider, {
    serverUrl: url!,
    authorizationCode: code,
    iss: params.get('iss') ?? undefined,
    resourceMetadataUrl: attempt.resource,
    fetchFn: loginFetch(url!),
  });
  if (!isSignedIn(id)) throw new Error('The service did not finish the sign-in.');
  return id;
}
