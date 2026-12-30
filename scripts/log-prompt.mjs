#!/usr/bin/env node
/**
 * Portable cross-platform prompt logger for U1 AI.
 * Zero external npm dependencies (pure Node 22 ESM).
 *
 * Appends sanitized entries to docs/prompt-log.md with automatic redaction of
 * API keys, tokens, DB URLs, and webhook URLs. Supports --dry-run.
 */

import fs from 'node:fs';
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

const LOG_HEADER = `# Prompt Log

Chronological log of prompts entered or generated for this project.
Log every new prompt with \`scripts/log-prompt.mjs\` (automatically redacts secrets).
`;

export function redactSecrets(input) {
  if (typeof input !== 'string') return '';
  let sanitized = input;
  for (const pattern of SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, '[REDACTED]');
  }
  sanitized = sanitized.replace(BEARER_PATTERN, 'Bearer [REDACTED]');
  return sanitized;
}

export function parseArgs(argv) {
  const opts = {
    project: 'u1-ai',
    title: '',
    prompt: '',
    tool: 'Antigravity',
    result: '',
    tags: [],
    repo: process.cwd(),
    file: '',
    github: false,
    mirror: false,
    dryRun: false,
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
      case '--title':
        opts.title = next();
        break;
      case '--prompt':
        opts.prompt = next();
        break;
      case '--tool':
        opts.tool = next();
        break;
      case '--result':
      case '--outcome':
        opts.result = next();
        break;
      case '--tags':
        opts.tags.push(
          ...next()
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        );
        break;
      case '--repo':
        opts.repo = next();
        break;
      case '--file':
        opts.file = next();
        break;
      case '--github':
        opts.github = true;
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

function formatUtcTimestamp(date = new Date()) {
  const iso = date.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

function chooseFence(text) {
  let fence = '```';
  while (text.includes(fence)) fence += '`';
  return fence;
}

export function formatPromptEntry(rawOpts, now = new Date()) {
  const title = redactSecrets(rawOpts.title || 'Untitled prompt').trim();
  const tool = redactSecrets(rawOpts.tool || 'Antigravity').trim();
  const outcome = redactSecrets(rawOpts.result || '').trim();
  const promptBody = redactSecrets(rawOpts.prompt || '').trim();
  const tags = (rawOpts.tags || []).map((tag) => redactSecrets(tag).trim()).filter(Boolean);

  const lines = [
    `## ${formatUtcTimestamp(now)} — ${title}`,
    `- **Tool:** ${tool}`,
  ];
  if (tags.length > 0) {
    lines.push(`- **Tags:** ${tags.map((tag) => `\`${tag}\``).join(', ')}`);
  }
  if (outcome) {
    lines.push(`- **Outcome:** ${outcome}`);
  }
  const fence = chooseFence(promptBody);
  lines.push('', `${fence}text`, promptBody, fence, '');
  return `${lines.join('\n')}`;
}

export function run(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    process.stdout.write(
      'Usage: node scripts/log-prompt.mjs [--project u1-ai] --title "<short title>" --prompt "<prompt text>" [--tool Antigravity] [--result "<short outcome>"] [--tags a,b] [--file docs/prompt-log.md] [--dry-run]\n',
    );
    return { status: 'help' };
  }

  const entry = formatPromptEntry(opts);

  if (opts.dryRun) {
    process.stdout.write(entry);
    return { status: 'dry-run', entry };
  }

  const targetPath = opts.file
    ? path.resolve(opts.file)
    : path.resolve(opts.repo || process.cwd(), 'docs', 'prompt-log.md');

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  if (!fs.existsSync(targetPath)) {
    fs.writeFileSync(targetPath, `${LOG_HEADER}\n${entry}`, 'utf8');
  } else {
    const existing = fs.readFileSync(targetPath, 'utf8');
    const prefix = existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
    fs.appendFileSync(targetPath, `${prefix}${entry}`, 'utf8');
  }

  process.stdout.write(`[log-prompt] Appended sanitized prompt entry to ${targetPath}\n`);
  return { status: 'written', targetPath, entry };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    run();
  } catch (error) {
    process.stderr.write(`[log-prompt] Error: ${redactSecrets(error instanceof Error ? error.message : String(error))}\n`);
    process.exitCode = 1;
  }
}
