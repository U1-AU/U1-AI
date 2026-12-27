import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings, CommandRule } from '../shared/types.js';
import { assessCommandRisk } from './risk.js';
import { sandboxAvailable } from './sandbox.js';
import { writePrivate } from './secrets.js';
import { DATA_DIR } from './store.js';

/** Commands that the person lets U1 run without asking, each in one project and only word for word. */
const FILE = path.join(DATA_DIR, 'command-rules.json');
let rules: CommandRule[] | undefined;

export function commandRules(): CommandRule[] {
  if (!rules) {
    try {
      rules = JSON.parse(fs.readFileSync(FILE, 'utf8')) as CommandRule[];
    } catch {
      rules = [];
    }
  }
  return rules;
}
const save = (next: CommandRule[]) => {
  writePrivate(FILE, JSON.stringify(next));
  rules = next;
};

type Limits = Pick<AppSettings, 'commandSandbox' | 'blockOutside'>;

/** Only a command that stays in the project and off the network, and that does not look dangerous. */
export const mayAlwaysRun = (command: string, network: boolean, settings: Limits, sandbox = sandboxAvailable()): boolean =>
  sandbox && (settings.commandSandbox || settings.blockOutside) && !network && command.length <= 2000 && assessCommandRisk(command).riskLevel !== 'danger';

/** What can lose work inside the folder, although it is no danger to the computer. */
const LOSES_WORK = /(^|[\s;&|(`'"/])(rm|rmdir|unlink|mv|cp|ln|tee|srm|kill|pkill)\s|\bsed\s+(?:\S+\s+)*-i|(^|[\s;&|(])git\s+(?!(?:-C\s+\S+\s+)?(?:status|diff|log|show|blame|ls-files|rev-parse|branch\s*$|grep)\b)|(^|[^>])>\s*[^&\s>]/;

/** What a command prints goes to the model, which may run on another computer. */
const SECRETS = /\.env\b|secret|credential|passw|\.pem\b|\.key\b|\bid_(?:rsa|ed25519)|\bprintenv\b|(^|[\s;&|])env\s*($|[|;&])/i;

/** For "work by itself": a command that builds, tests or looks. What deletes, overwrites or shows secrets still asks. */
export const mayRunAlone = (command: string): boolean =>
  !LOSES_WORK.test(command.replace(/\d?>\s*(?:\/dev\/null|&\d)/g, ' ')) && !SECRETS.test(command);

export const isAllowed = (root: string, command: string): boolean => commandRules().some((rule) => rule.root === root && rule.command === command);

export function allowCommand(root: string, command: string): void {
  if (!isAllowed(root, command)) save([{ root, command, at: Date.now() }, ...commandRules()].slice(0, 500));
}

export function forgetCommand(root: string, command: string): void {
  save(commandRules().filter((rule) => rule.root !== root || rule.command !== command));
}
