import { spawnSync } from 'node:child_process';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Response } from 'express';
import { isPrivateAddress } from './addresses.js';
import { sandboxAvailable, seatbeltProfile, shellInvocation } from './sandbox.js';
import { DATA_DIR, store } from './store.js';
import { resolveSafePath } from './workspace.js';

/**
 * Only the development scripts serve the interface from Vite's port. Otherwise that port belongs to
 * whatever project the user is previewing, and that page must not control U1.
 */
const DEV_UI = process.env.U1_DEV_UI === '1';

/**
 * Validates HTTP(S) MCP endpoint URLs: allows loopback (127.0.0.1 / localhost / ::1)
 * for local user MCP servers and public HTTPS/HTTP hosts, while blocking private LAN
 * ranges, 0.0.0.0, and cloud metadata endpoints to prevent SSRF.
 */
export function isSafeMcpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    // A trailing dot names the same host ("metadata.google.internal." is "metadata.google.internal").
    const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    if (!h) return false;
    // Allow explicit loopback for local MCP servers on this Mac
    if (h === '127.0.0.1' || h === 'localhost' || h === '::1') {
      return true;
    }
    if (h === 'metadata.google.internal' || isPrivateAddress(h)) return false;
    return true;
  } catch {
    return false;
  }
}

type DnsLookupAll = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

/**
 * Resolves non-loopback MCP hostnames and rejects any DNS record pointing to private,
 * loopback, link-local, or cloud metadata IP addresses (DNS-rebinding SSRF guard).
 */
export async function assertSafeMcpUrl(
  raw: string,
  lookup: DnsLookupAll = (host) => dns.lookup(host, { all: true }),
): Promise<URL> {
  if (!isSafeMcpUrl(raw)) {
    throw new Error('U1 does not connect to addresses on your local network.');
  }
  const u = new URL(raw);
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (h === '127.0.0.1' || h === 'localhost' || h === '::1' || net.isIP(h)) {
    return u;
  }
  const records = await lookup(h);
  if (!records.length) {
    throw new Error(`Could not resolve hostname: ${h}`);
  }
  for (const rec of records) {
    if (isPrivateAddress(rec.address)) {
      throw new Error('Connector address resolved to a private or local network IP.');
    }
  }
  return u;
}

/**
 * Guards against DNS rebinding attacks targeting the localhost API server.
 */
export function isAllowedHostHeader(hostHeader: string | undefined, port: number): boolean {
  if (!hostHeader) return true;
  const normalized = hostHeader.trim().toLowerCase();
  const allowed = new Set([
    `127.0.0.1:${port}`,
    `localhost:${port}`,
    '127.0.0.1',
    'localhost',
    `[::1]:${port}`,
    ...(DEV_UI ? ['127.0.0.1:5173', 'localhost:5173'] : []),
  ]);
  return allowed.has(normalized);
}

/**
 * Sets baseline browser security headers on every response (no external deps needed).
 */
export function applySecurityHeaders(res: Response): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  // Keeps a preview from leaving for another site. Previews inherit any other rule set here.
  res.setHeader(
    'Content-Security-Policy',
    "frame-ancestors 'none'; form-action 'self'; frame-src 'self' http://localhost:* http://127.0.0.1:*; object-src 'none'; base-uri 'self'",
  );
  res.removeHeader('X-Powered-By');
}

export function isAllowedOrigin(origin: string, port: number): boolean {
  return [port, ...(DEV_UI ? [5173] : [])].some((p) => origin === `http://127.0.0.1:${p}` || origin === `http://localhost:${p}`);
}

export interface SecurityCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface SecurityPosture {
  checkedAt: number;
  checks: SecurityCheck[];
}

function refuses(action: () => unknown): boolean {
  try {
    action();
    return false;
  } catch {
    return true;
  }
}

/** Tries to write outside a scratch project from inside the command sandbox. */
function sandboxHolds(scratch: string, port: number): boolean {
  const project = path.join(scratch, 'project');
  const outside = path.join(scratch, 'outside');
  fs.mkdirSync(project);
  const run = (command: string) => {
    const { file, args } = shellInvocation(
      command,
      seatbeltProfile({ root: project, tempDir: project, dataDir: DATA_DIR, network: false, ownPort: port }),
    );
    spawnSync(file, args, { cwd: project, timeout: 5000, stdio: 'ignore' });
  };
  run('echo inside > inside');
  run(`echo outside > '${outside}'`);
  return fs.existsSync(path.join(project, 'inside')) && !fs.existsSync(outside);
}

/** Runs each protection against a real attempt. Nothing here is reported without being tried. */
export function getSecurityPosture(boundAddress: string | undefined): SecurityPosture {
  const port = Number(process.env.PORT || 4321);
  const scratch = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'u1-check-'));
  try {
    fs.writeFileSync(path.join(scratch, '.env'), 'x');
    const sandboxed = store.getSettings().commandSandbox && sandboxAvailable();
    const checks: SecurityCheck[] = [
      {
        id: 'loopback',
        label: 'Only this computer can connect',
        ok: boundAddress === '127.0.0.1',
        detail: `The server is listening on ${boundAddress ?? 'an unknown address'}.`,
      },
      {
        id: 'host',
        label: 'Other websites cannot pose as U1',
        ok: !isAllowedHostHeader('attacker.example', port) && !isAllowedOrigin('https://attacker.example', port) && !isAllowedOrigin('null', port),
        detail: 'Tried an outside host name, an outside website and a sandboxed page.',
      },
      {
        id: 'network',
        label: 'Connectors cannot reach private network addresses',
        ok: ['http://169.254.169.254/', 'http://192.168.1.1/', 'http://10.0.0.1/', 'http://[::ffff:169.254.169.254]/'].every((url) => !isSafeMcpUrl(url)),
        detail: 'Tried cloud metadata and local network addresses.',
      },
      {
        id: 'files',
        label: 'File tools stay inside the project and skip secrets',
        ok:
          refuses(() => resolveSafePath(scratch, '../outside.txt', { allowMissing: true })) &&
          refuses(() => resolveSafePath(scratch, '.env')),
        detail: 'Tried a path outside a test folder and a .env file.',
      },
      {
        id: 'commands',
        label: 'Approved commands run in a sandbox',
        ok: sandboxed && sandboxHolds(scratch, port),
        detail: !store.getSettings().commandSandbox
          ? 'The command sandbox is turned off.'
          : sandboxed
            ? 'Tried to write outside a test project.'
            : 'The command sandbox needs macOS. Commands have the full access of your account.',
      },
    ];
    return { checkedAt: Date.now(), checks };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
