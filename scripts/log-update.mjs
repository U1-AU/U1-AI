#!/usr/bin/env node
/**
 * Portable cross-platform Discord update logger for U1 AI.
 * Zero external npm dependencies (pure Node 22 ESM).
 *
 * Automatically redacts secrets/tokens/webhooks/DB URLs before output or delivery,
 * and gracefully no-ops when DISCORD_WEBHOOK_PROJECT is unset.
 */

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z0-9 ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]+PRIVATE KEY-----/g,
  /https?:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/[^\s"'<>)]+/gi,
  /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^\s"'<>)]+/gi,
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{8,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{12,}\b/g,
  /\bAIza[0-9A-Za-z_-]{16,}\b/g,
  /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
];

const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;

const BLOCKED_ATTACHMENT_PATTERNS = [
  /(?:^|[\\/])\.env(?:\.|$)/i,
  /\.(?:sqlite|sqlite3|db|pem|key|p12|pfx|crt|cer|kdbx)$/i,
  /(?:secret|credential|token|password|apikey|api_key|webhook)/i,
];

export function redactSecrets(input) {
  if (typeof input !== 'string') return '';
  let sanitized = input;
  for (const pattern of SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, '[REDACTED]');
  }
  sanitized = sanitized.replace(BEARER_PATTERN, 'Bearer [REDACTED]');
  return sanitized;
}

export function isBlockedAttachmentPath(filePath) {
  const normalized = String(filePath || '');
  return BLOCKED_ATTACHMENT_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function parseArgs(argv) {
  const opts = {
    project: 'u1-ai',
    version: '',
    title: '',
    added: [],
    changed: [],
    fixed: [],
    source: 'Antigravity',
    fromGit: false,
    repo: process.cwd(),
    mirror: false,
    dryRun: false,
    attach: [],
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      i += 1;
      return argv[i];
    };

    switch (arg) {
      case '--project':
        opts.project = next();
        break;
      case '--version':
        opts.version = next();
        break;
      case '--title':
        opts.title = next();
        break;
      case '--added':
        opts.added.push(next());
        break;
      case '--changed':
        opts.changed.push(next());
        break;
      case '--fixed':
        opts.fixed.push(next());
        break;
      case '--source':
        opts.source = next();
        break;
      case '--repo':
        opts.repo = next();
        break;
      case '--attach':
        opts.attach.push(next());
        break;
      case '--from-git':
        opts.fromGit = true;
        break;
      case '--mirror':
        opts.mirror = true;
        break;
      case '--dry-run':
        opts.dryRun = true;
        break;
      case '--help':
      case '-h':
        opts.help = true;
        break;
      default:
        break;
    }
  }
  return opts;
}

function readGitMetadata(repoPath) {
  const cwd = path.resolve(repoPath || process.cwd());
  try {
    const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
    const subject = execFileSync('git', ['log', '-1', '--pretty=%s'], { cwd, encoding: 'utf8' }).trim();
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
    return { sha, subject, branch };
  } catch {
    return null;
  }
}

function formatUtcDate(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function buildUpdatePayload(rawOpts, now = new Date()) {
  const git = rawOpts.fromGit ? readGitMetadata(rawOpts.repo) : null;
  const project = redactSecrets(rawOpts.project || 'u1-ai').trim();
  const version = redactSecrets(rawOpts.version || git?.sha || formatUtcDate(now)).trim();
  const title = redactSecrets(rawOpts.title || git?.subject || `${project} update`).trim();
  const source = redactSecrets(rawOpts.source || 'Antigravity').trim();

  const added = rawOpts.added.map((entry) => redactSecrets(entry).trim()).filter(Boolean);
  const changed = rawOpts.changed.map((entry) => redactSecrets(entry).trim()).filter(Boolean);
  const fixed = rawOpts.fixed.map((entry) => redactSecrets(entry).trim()).filter(Boolean);

  if (git && added.length === 0 && changed.length === 0 && fixed.length === 0) {
    changed.push(redactSecrets(`Commit ${git.sha} on ${git.branch}: ${git.subject}`));
  }

  for (const attachment of rawOpts.attach || []) {
    if (isBlockedAttachmentPath(attachment)) {
      throw new Error(`Refusing sensitive attachment path: ${path.basename(attachment)}`);
    }
  }

  const fields = [];
  if (added.length > 0) {
    fields.push({ name: 'Added', value: added.map((item) => `• ${item}`).join('\n').slice(0, 1024), inline: false });
  }
  if (changed.length > 0) {
    fields.push({ name: 'Changed', value: changed.map((item) => `• ${item}`).join('\n').slice(0, 1024), inline: false });
  }
  if (fixed.length > 0) {
    fields.push({ name: 'Fixed', value: fixed.map((item) => `• ${item}`).join('\n').slice(0, 1024), inline: false });
  }

  const embed = {
    title: `[${project}] ${title}`.slice(0, 256),
    color: 0x3b82f6,
    fields,
    footer: { text: `${project} • ${version} • via ${source}`.slice(0, 2048) },
    timestamp: now.toISOString(),
  };

  return {
    project,
    version,
    source,
    payload: {
      username: 'U1 AI Updates',
      embeds: [embed],
    },
  };
}

async function postWebhook(webhookUrl, payload) {
  const parsed = new URL(webhookUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Webhook URL must use HTTPS.');
  }
  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(`Discord webhook returned HTTP ${response.status}`);
  }
}

export async function run(argv = process.argv.slice(2), env = process.env) {
  const opts = parseArgs(argv);
  if (opts.help) {
    process.stdout.write(
      'Usage: node scripts/log-update.mjs [--project u1-ai] [--version <ver>] [--title <headline>] [--added <text>] [--changed <text>] [--fixed <text>] [--source <name>] [--from-git] [--repo <path>] [--mirror] [--dry-run]\n',
    );
    return { status: 'help' };
  }

  const built = buildUpdatePayload(opts);

  if (opts.dryRun) {
    const out = { dryRun: true, ...built };
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
    return out;
  }

  const webhook = (env.DISCORD_WEBHOOK_PROJECT || '').trim();
  if (!webhook) {
    process.stdout.write('[log-update] DISCORD_WEBHOOK_PROJECT is unset; skipping Discord delivery (no-op).\n');
    return { status: 'noop', ...built };
  }

  await postWebhook(webhook, built.payload);

  const mirrorWebhook = opts.mirror ? (env.DISCORD_WEBHOOK_MIRROR || '').trim() : '';
  if (mirrorWebhook) {
    await postWebhook(mirrorWebhook, built.payload);
  }

  process.stdout.write(`[log-update] Delivered update "${built.payload.embeds[0].title}" (${built.version}).\n`);
  return { status: 'sent', ...built };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  run().catch((error) => {
    process.stderr.write(`[log-update] Error: ${redactSecrets(error instanceof Error ? error.message : String(error))}\n`);
    process.exitCode = 1;
  });
}
