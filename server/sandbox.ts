import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

/** Windows currently has no equivalent U1 isolation boundary; fail closed. */
export function assertCommandPlatform(platform:NodeJS.Platform=process.platform):void {
  if(platform==='win32')throw new Error('Windows command execution is disabled until U1 has a verified Windows sandbox.');
}

/** macOS cannot start a sandbox inside another one. This is set for commands that already run in one. */
export const INSIDE_SANDBOX = 'U1_SANDBOXED';

export function sandboxAvailable(): boolean {
  return process.platform === 'darwin' && !process.env[INSIDE_SANDBOX] && fs.existsSync(SANDBOX_EXEC);
}

function quoted(value: string): string {
  return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function real(value: string): string {
  try {
    return fs.realpathSync(value);
  } catch {
    return path.resolve(value);
  }
}

/**
 * Seatbelt profile for one command. Writes are limited to the project and a private temporary
 * folder. Credentials and U1's own data are unreadable. The network is off unless approved, and
 * U1's own port stays closed either way so that a command cannot approve its own requests.
 */
export function seatbeltProfile(options: {
  root: string;
  tempDir: string;
  dataDir: string;
  network: boolean;
  ownPort: number;
  /** More folders that the command may change */
  writable?: string[];
  home?: string;
}): string {
  const home = options.home ?? os.homedir();
  const root = real(options.root);
  const secrets = [
    '.ssh',
    '.gnupg',
    '.aws',
    '.kube',
    '.netrc',
    '.npmrc',
    '.config/gcloud',
    '.config/gh',
    '.config/anthropic',
    '.config/op',
    '.git-credentials',
    '.docker',
    '.claude',
    '.claude.json',
    '.codex',
    '.pypirc',
    '.zsh_history',
    '.bash_history',
    '.zsh_sessions',
    '.node_repl_history',
    'Library/Keychains',
    'Library/Cookies',
    'Library/Containers/com.apple.Safari',
    'Library/Safari',
    'Library/Application Support/Google/Chrome',
    'Library/Application Support/Firefox',
    'Library/Application Support/BraveSoftware',
    'Library/Application Support/Arc',
    'Library/Application Support/Microsoft Edge',
    'Library/Messages',
    'Library/Mail',
    'Library/Group Containers/group.com.apple.notes',
  ]
    .map((item) => path.join(home, item))
    // A project that somebody keeps inside one of these stays readable.
    .filter((item) => root !== item && !root.startsWith(item + path.sep));
  return [
    '(version 1)',
    '(allow default)',
    '(deny file-write*)',
    `(allow file-write* (subpath ${quoted(root)}) ${[real(options.tempDir), ...(options.writable ?? []).map(real)].map((item) => `(subpath ${quoted(item)})`).join(' ')})`,
    '(allow file-write* (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (literal "/dev/dtracehelper") (regex #"^/dev/fd/"))',
    // Hooks and Git settings run later, outside the sandbox.
    `(deny file-write* (subpath ${quoted(path.join(root, '.git', 'hooks'))}) (literal ${quoted(path.join(root, '.git', 'config'))}))`,
    `(deny file-read* file-write* ${[...secrets, real(options.dataDir), path.join(path.dirname(real(options.dataDir)), 'Backups')]
      .map((item) => `(subpath ${quoted(item)})`)
      .join(' ')})`,
    // A process that already runs outside the sandbox could act for the command.
    '(deny appleevent-send)',
    // U1 itself may use the mouse, the keyboard and the screen once the person allows it. A command must not share that.
    '(deny mach-lookup (global-name-regex #"^com\\.apple\\.windowserver") (global-name "com.apple.CoreGraphics") (global-name-regex #"^com\\.apple\\.(tccd|hiservices|axserver|accessibility)"))',
    '(deny iokit-open (iokit-user-client-class "IOHIDParamUserClient" "IOHIDEventServiceUserClient"))',
    // Asks the Keychain for passwords, U1's own key among them.
    '(deny process-exec (literal "/usr/bin/security"))',
    '(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc"))',
    // Every address, because this computer has more than one name for itself, such as ::ffff:127.0.0.1.
    options.network
      ? `(deny network-outbound (remote ip "*:${options.ownPort}"))`
      : '(deny network*)',
  ].join('\n');
}

export function shellInvocation(command: string, profile?: string): { file: string; args: string[] } {
  const shell = fs.existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/sh';
  const args = shell === '/bin/zsh' ? ['-lc', command] : ['-c', command];
  return profile ? { file: SANDBOX_EXEC, args: ['-p', profile, shell, ...args] } : { file: shell, args };
}
