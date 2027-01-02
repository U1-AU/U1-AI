import { emergencyStop } from './trustCenter.js';
import { HALTED_MESSAGE } from './emergencyHalt.js';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import express, { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { PhoneCall, PhoneDevice, PhoneState, PhoneView } from '../shared/phone.js';
import type { Inbox, ToolCallRecord } from '../shared/types.js';
import { doorKey } from './door.js';
import { writePrivate } from './secrets.js';
import { DATA_DIR, store } from './store.js';
import type { TurnManager } from './turns.js';

const FILE = path.join(DATA_DIR, 'phone.json');
const CERT = path.join(DATA_DIR, 'phone.crt');
const KEY = path.join(DATA_DIR, 'phone.pem');
const CERT_PROFILE = path.join(DATA_DIR, 'phone-cert-profile-v1');
export const PHONE_PORT = Number(process.env.U1_PHONE_PORT || 4322);
const COOKIE = 'u1-phone';
const CODE_MINUTES = 5;
const TRIES = 5;

type Saved = { on: boolean; devices: Array<PhoneDevice & { hash: string }>; log: PhoneState['log'] };
const hashOf = (text: string) => crypto.createHash('sha256').update(text).digest('hex');
const same = (a: string, b: string) => crypto.timingSafeEqual(Buffer.from(hashOf(a)), Buffer.from(hashOf(b)));

function read(): Saved {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8')) as Saved;
  } catch {
    return { on: false, devices: [], log: [] };
  }
}

/** Only addresses that exist inside a home or office network. */
export function isNearby(address = ''): boolean {
  const ip = address.replace(/^::ffff:/, '');
  return /^(10|127)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./.test(ip);
}
const localIps = (): string[] => {
  try {
    return Object.values(os.networkInterfaces())
      .flat()
      .filter((item) => item && item.family === 'IPv4' && !item.internal && isNearby(item.address))
      .map((item) => item!.address);
  } catch {
    // An unreadable interface list must not make the companion crash or admit an unknown host.
    return [];
  }
};
const bonjour = () => {
  const name = os.hostname().toLowerCase();
  return /^[a-z0-9-]+\.local$/.test(name) ? name : undefined;
};
const hosts = () => [bonjour(), ...localIps()].filter((item): item is string => Boolean(item));

/** A certificate for this computer, made here. The phone warns once, because no company vouches for it. */
async function certificate(names: string[]) {
  const alt = names.map((name) => (/^[\d.]+$/.test(name) ? `IP:${name}` : `DNS:${name}`)).join(',');
  try {
    const cert = fs.readFileSync(CERT);
    const known = new crypto.X509Certificate(cert);
    const covers = names.every((name) => (/^[\d.]+$/.test(name) ? known.checkIP(name) : known.checkHost(name)));
    // Apple TLS validation requires an explicit server-auth EKU on modern certificates.
    // Upgrade older generated certificates once; native phones must verify the new fingerprint.
    const serverIdentity = known.keyUsage?.includes('1.3.6.1.5.5.7.3.1') && !known.ca
      && fs.readFileSync(CERT_PROFILE, 'utf8').trim() === known.fingerprint256;
    if (covers && serverIdentity && Date.parse(known.validFrom) <= Date.now() &&
        Date.parse(known.validTo) > Date.now() + 7 * 86_400_000) return { cert, key: fs.readFileSync(KEY) };
  } catch {
    // None yet, or it can't be read.
  }
  // The openssl of a Mac can't write the key to its output, so both go through a folder that only this user can open.
  const folder = fs.mkdtempSync(path.join(DATA_DIR, 'certificate-'));
  let key = '';
  let cert = '';
  try {
    const [keyFile, certFile] = [path.join(folder, 'key.pem'), path.join(folder, 'cert.pem')];
    const configFile = path.join(folder, 'tls.cnf');
    // Some platform OpenSSL/LibreSSL defaults add their own x509 extensions.
    // Combining those defaults with -addext can produce duplicate extension IDs.
    // Explicitly select one complete, standards-compliant leaf extension section.
    fs.writeFileSync(configFile, `[req]
distinguished_name = subject
prompt = no
x509_extensions = phone_tls
[subject]
CN = U1 AI
[phone_tls]
subjectAltName = ${alt}
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
`, { mode: 0o600 });
    await promisify(execFile)(
      fs.existsSync('/usr/bin/openssl') ? '/usr/bin/openssl' : 'openssl',
      ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '390',
        '-config', configFile, '-extensions', 'phone_tls', '-keyout', keyFile, '-out', certFile],
      { timeout: 30_000 },
    );
    key = fs.readFileSync(keyFile, 'utf8');
    cert = fs.readFileSync(certFile, 'utf8');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
  if (!key.includes('PRIVATE KEY') || !cert.includes('CERTIFICATE')) throw new Error('The certificate could not be made.');
  writePrivate(KEY, key);
  writePrivate(CERT, cert);
  // Bind the generation profile to these exact certificate bytes. A previous
  // build with duplicate extensions must not be mistaken for this profile.
  writePrivate(CERT_PROFILE, new crypto.X509Certificate(cert).fingerprint256);
  return { key, cert };
}

const forPhone = (call: ToolCallRecord): PhoneCall => ({
  id: call.id,
  name: call.name,
  summary: call.summary,
  status: call.status,
  command: call.command,
  diff: call.diff?.replace(/^(Index: .*\n)?=+\n/, '').slice(0, 60_000),
  network: call.network,
  riskReasons: call.riskReasons,
  error: call.error?.slice(0, 2000),
  // What a connector receives must be readable before it is approved.
  input: call.name === 'mcp_call' ? JSON.stringify(call.args.arguments ?? {}, null, 2).slice(0, 60_000) : undefined,
});

/**
 * A second, much smaller door for a paired phone. It never shows U1's own key or its other routes:
 * a phone can read chats, ask, stop, and answer what waits for approval.
 */
export function createPhone({ turns, inbox, port, dist }: { turns: TurnManager; inbox: () => Inbox; port: number; dist: string }) {
  let saved = read();
  let server: https.Server | undefined;
  let activeFingerprint: string | undefined;
  let code: { text: string; until: number; tries: number } | undefined;
  let problem: string | undefined;
  const save = () => writePrivate(FILE, JSON.stringify(saved));
  const note = (device: string, what: string) => {
    saved.log = [{ at: Date.now(), device, what: what.slice(0, 300) }, ...saved.log].slice(0, 100);
    save();
  };
  const state = (): PhoneState => ({
    on: saved.on,
    addresses: hosts().map((host) => `https://${host}:${PHONE_PORT}`),
    certificateFingerprint: activeFingerprint,
    code: code && code.until > Date.now() ? { text: code.text, until: code.until } : undefined,
    devices: saved.devices.map(({ hash: _hash, ...device }) => device),
    log: saved.log,
    problem,
  });

  /** Asks U1 itself, on this computer. Only the fixed paths below use it. */
  const u1 = (route: string, body: object) =>
    fetch(`http://127.0.0.1:${port}${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-U1-Key': doorKey() }, body: JSON.stringify(body) });
  /** Starts an answer. It goes on by itself, so nobody has to listen. */
  const begin = async (res: Response, answer: globalThis.Response) => {
    if (!answer.ok) {
      res.status(answer.status).json(await answer.json().catch(() => ({ error: 'U1 could not do that.' })));
      return false;
    }
    void answer.body?.cancel();
    res.json({ ok: true });
    return true;
  };

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    });
    // Another name in the address means that a website points at this computer.
    const host = (req.headers.host ?? '').toLowerCase();
    const known = [...hosts(), '127.0.0.1'].some((name) => host === `${name}:${PHONE_PORT}`);
    const origin = req.headers.origin;
    if (!isNearby(req.socket.remoteAddress) || !known || (origin && origin !== `https://${host}`) || (req.method !== 'GET' && !origin)) {
      res.status(403).json({ error: 'U1 only answers phones on the same network.' });
      return;
    }
    next();
  });
  app.use(express.json({ limit: '200kb' }));
  app.use('/assets', express.static(path.join(dist, 'assets')));
  // Keep the desktop shell and its other public files off the LAN listener.
  app.get(['/', '/phone.html'], (_req, res) => res.sendFile(path.join(dist, 'phone.html')));
  for (const asset of ['phone-manifest.webmanifest', 'u1-mark.svg', 'u1-monochrome.svg', 'phone-sw.js']) {
    app.get('/' + asset, (_req, res) => res.sendFile(path.join(dist, asset)));
  }

  app.post('/phone/pair', (req, res) => {
    const given = z.object({ code: z.string().max(20) }).safeParse(req.body);
    const digits = given.success ? given.data.code.replace(/\D/g, '') : '';
    if (!code || code.until < Date.now()) {
      res.status(400).json({ error: 'There is no open code. On your computer, open Settings, Phone, and choose Add a phone.' });
      return;
    }
    if (!same(digits, code.text)) {
      code.tries += 1;
      // Guessing ends the code, so a new one has to be asked for on the computer.
      if (code.tries >= TRIES) code = undefined;
      res.status(400).json({ error: code ? 'That is not the code. Check it on your computer.' : 'Too many wrong codes. Make a new one on your computer.' });
      return;
    }
    code = undefined;
    const token = crypto.randomBytes(32).toString('base64url');
    const agent = String(req.headers['user-agent'] ?? '');
    const kind = agent.match(/iPhone|iPad|Android/)?.[0] ?? (/Macintosh/.test(agent) ? 'Mac or iPad' : 'Browser');
    const count = saved.devices.filter((item) => item.name.startsWith(kind)).length;
    const device = { id: crypto.randomUUID(), name: count ? `${kind} ${count + 1}` : kind, addedAt: Date.now(), seenAt: Date.now(), hash: hashOf(token) };
    saved.devices.push(device);
    note(device.name, 'Was added');
    res.cookie(COOKIE, token, { httpOnly: true, secure: true, sameSite: 'strict', path: '/phone', maxAge: 180 * 86_400_000 });
    res.json({ ok: true });
  });

  app.use('/phone', (req, res, next) => {
    const token = req.headers.cookie?.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    const hash = token && hashOf(token);
    const device = hash && saved.devices.find((item) => item.hash === hash);
    if (!device) {
      res.status(401).json({ error: 'This phone is not added.', needsCode: true });
      return;
    }
    device.seenAt = Date.now();
    res.locals.device = device;
    next();
  });
  const nameOf = (res: Response) => (res.locals.device as PhoneDevice).name;

  app.get('/phone/view', (req: Request, res) => {
    const { needs, results, running } = inbox();
    const chat = typeof req.query.chat === 'string' ? store.getConversation(req.query.chat) : undefined;
    const view: PhoneView = {
      pairingId: (res.locals.device as PhoneDevice).id,
      device: nameOf(res),
      computer: os.hostname().replace(/\.local$/, ''),
      inbox: { needs, results, running },
      chats: store
        .listConversations()
        .map((item) => ({ id: item.id, title: item.title, at: item.updatedAt }))
        .sort((a, b) => b.at - a.at)
        .slice(0, 40),
      chat: chat && {
        id: chat.id,
        title: chat.title,
        working: turns.has(chat.id),
        messages: chat.messages.slice(-30).flatMap((message) =>
          message.role === 'user' || message.role === 'assistant'
            ? [{ id: message.id, role: message.role, text: message.content, calls: (message.toolCalls ?? []).map(forPhone), error: message.error }]
            : [],
        ),
      },
    };
    res.json(view);
  });

  app.post('/phone/decide', async (req, res) => {
    const body = z.object({ ids: z.array(z.string().min(1).max(100)).min(1).max(60), approved: z.boolean() }).safeParse(req.body);
    const calls = body.success ? body.data.ids.map((id) => store.getPendingApproval(id)) : [];
    if (!body.success || calls.some((call) => !call)) {
      res.status(404).json({ error: 'This was already answered.' });
      return;
    }
    const answer = await u1('/api/approvals/batch', { decisions: body.data.ids.map((id) => ({ id, approved: body.data.approved })) });
    if (await begin(res, answer)) for (const call of calls) note(nameOf(res), `${body.data.approved ? 'Approved' : 'Rejected'}: ${call!.command ?? call!.summary}`);
  });
  app.post('/phone/ask', async (req, res) => {
    const body = z.object({ pairingId: z.string().uuid().optional(), chat: z.string().max(100).optional(), text: z.string().trim().min(1).max(20_000) }).safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'Write something first.' });
      return;
    }
    // A different phone session can replace the cookie while a tab is offline.
    if (body.data.pairingId && body.data.pairingId !== (res.locals.device as PhoneDevice).id) {
      res.status(409).json({ error: 'This message belongs to an earlier phone pairing.' });
      return;
    }
    if (emergencyStop.isEngaged()) return void res.status(423).json({ error: HALTED_MESSAGE });
    let id = body.data.chat;
    if (id && turns.has(id)) return void res.status(409).json({ error: 'Wait for this reply to finish, then retry.' });
    if (id && !store.getConversation(id)) {
      res.status(404).json({ error: 'This chat no longer exists.' });
      return;
    }
    if (!id) {
      const made = await u1('/api/conversations', { title: body.data.text.slice(0, 60), mode: 'chat' });
      if (!made.ok) return void res.status(500).json({ error: 'A new chat could not be made.' });
      id = ((await made.json()) as { id: string }).id;
    }
    const answer = await u1('/api/chat/stream', { conversationId: id, content: body.data.text });
    if (!answer.ok) return void (await begin(res, answer));
    void answer.body?.cancel();
    note(nameOf(res), `Asked: ${body.data.text}`);
    res.json({ chat: id });
  });
  app.post('/phone/stop', async (req, res) => {
    const id = z.string().max(100).safeParse(req.body?.chat);
    if (id.success) await turns.stop(id.data);
    note(nameOf(res), 'Stopped an answer');
    res.json({ ok: true });
  });
  app.post('/phone/leave', (_req, res) => {
    remove((res.locals.device as PhoneDevice).id);
    res.clearCookie(COOKIE, { path: '/phone' });
    res.json({ ok: true });
  });
  app.use((_req, res) => void res.status(404).json({ error: 'Not found' }));

  function remove(id: string) {
    const gone = saved.devices.find((item) => item.id === id);
    saved.devices = saved.devices.filter((item) => item.id !== id);
    if (gone) note(gone.name, 'Was removed');
  }

  async function open(): Promise<void> {
    if (server) return;
    problem = undefined;
    try {
      let names = [...hosts(), '127.0.0.1'];
      const identity = await certificate(names);
      const made = https.createServer(identity, app);
      made.maxConnections = 60;
      made.requestTimeout = 20_000;
      await new Promise<void>((resolve, reject) => {
        made.once('error', reject);
        made.listen(PHONE_PORT, '0.0.0.0', resolve);
      });
      server = made;
      activeFingerprint = new crypto.X509Certificate(identity.cert).fingerprint256;
      // The address changes when this computer joins another network, and the certificate must name it.
      const follow = setInterval(async () => {
        const now = [...hosts(), '127.0.0.1'];
        if (now.join() === names.join()) return;
        await certificate(now).then((next) => {
          if (server !== made) return;
          made.setSecureContext(next);
          activeFingerprint = new crypto.X509Certificate(next.cert).fingerprint256;
          names = now;
        }).catch((error) => console.error('The certificate for phones:', error));
      }, 30_000).unref();
      made.once('close', () => clearInterval(follow));
    } catch (error) {
      problem = (error as NodeJS.ErrnoException).code === 'EADDRINUSE' ? `Another program uses port ${PHONE_PORT}.` : error instanceof Error ? error.message : String(error);
    }
  }
  function close() {
    server?.close();
    server?.closeAllConnections();
    server = undefined;
    activeFingerprint = undefined;
    code = undefined;
  }

  const router = Router();
  router.get('/', (_req, res) => void res.json(state()));
  router.post('/', async (req, res) => {
    const body = z.object({ on: z.boolean() }).parse(req.body);
    saved.on = body.on;
    if (body.on) await open();
    else close();
    if (problem) saved.on = false;
    save();
    res.json(state());
  });
  router.post('/code', (_req, res) => {
    if (!server) return void res.status(400).json({ error: 'Switch this on first.' });
    code = { text: String(crypto.randomInt(0, 100_000_000)).padStart(8, '0'), until: Date.now() + CODE_MINUTES * 60_000, tries: 0 };
    res.json(state());
  });
  router.delete('/:id', (req, res) => {
    remove(req.params.id);
    res.json(state());
  });
  return { router, start: () => (saved.on ? open() : Promise.resolve()), close };
}
