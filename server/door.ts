import crypto from 'node:crypto';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { writePrivate } from './secrets.js';
import { DATA_DIR } from './store.js';

/** Holds the key of this launch. Only this user can read it, and commands that U1 runs never can. */
export const DOOR_FILE = path.join(DATA_DIR, 'door.key');
const HEADER = 'x-u1-key';
const COOKIE = 'u1-key';

// A test gives its own key. Otherwise every start makes a new one.
const key = process.env.U1_DOOR_KEY || crypto.randomBytes(32).toString('hex');
delete process.env.U1_DOOR_KEY;

export const saveDoorKey = () => writePrivate(DOOR_FILE, key);
export const doorKey = () => key;

const same = (given: string) => {
  const digest = (text: string) => crypto.createHash('sha256').update(text).digest();
  return crypto.timingSafeEqual(digest(given), digest(key));
};
const cookieOf = (req: Request) => req.headers.cookie?.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

/** Proves to the app that this server knows the key, without showing it. */
export const answerTo = (challenge: string) => crypto.createHmac('sha256', key).update(challenge).digest('hex');

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return '/api/';
  }
};

/** Requests that carry their own proof, or say nothing about the person. */
const OPEN = new Set(['/api/health', '/api/extensions/mcp/signed-in']);

/**
 * Every request to U1 must show the key of this launch. Without it any program on this computer could
 * run commands through U1 or read every chat. The app adds the key itself. A browser gets it once,
 * from the address that `start.sh` and `u1 open` use.
 */
export function guardDoor(req: Request, res: Response, next: NextFunction): void {
  // Another site, or another program's page on this computer, may not ask on the person's behalf.
  const from = req.headers['sec-fetch-site'];
  // Express finds /API/state as well, so letters are compared without regard to size.
  const isApi = /^\/+api(\/|$)/i.test(decode(req.path));
  if (isApi && !OPEN.has(req.path) && (from === 'cross-site' || from === 'same-site')) {
    res.status(403).json({ error: 'U1 only answers its own window.' });
    return;
  }
  if (req.path === '/' && typeof req.query.key === 'string') {
    if (!same(req.query.key)) {
      res.status(403).type('text').send('This address is from an earlier start of U1 AI. Open U1 AI again to get a new one.');
      return;
    }
    // Sent only to /api, so pages that U1 previews on other ports don't get it with their first request.
    res.cookie(COOKIE, key, { httpOnly: true, sameSite: 'strict', path: '/api' });
    res.redirect('/');
    return;
  }
  if (!isApi || OPEN.has(req.path) || same(String(req.headers[HEADER] ?? cookieOf(req) ?? ''))) {
    next();
    return;
  }
  res.status(401).json({ error: 'Open U1 AI from its app. This window has no key.', needsKey: true });
}
