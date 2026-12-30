import { execFile, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Where the key that locks the files is kept. */
export interface KeyHolder {
  read(): Buffer | undefined;
  /** Makes and keeps a new key. Undefined when it could not be kept. */
  create(): Buffer | undefined;
}

const SECURITY = '/usr/bin/security';

function keychainRead(item: string[]): Buffer | undefined {
  try {
    const text = execFileSync(SECURITY, ['find-generic-password', ...item, '-w'], { encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] });
    const key = Buffer.from(text.trim(), 'hex');
    return key.length === 32 ? key : undefined;
  } catch {
    return undefined;
  }
}

/** The Mac's own Keychain. The key goes in on standard input, so it is never visible in the list of running programs. */
function macKeychain(service: 'U1 AI keys' | 'U1 AI chats'): KeyHolder {
  const item = ['-s', service, '-a', 'master'];
  return {
    read: () => keychainRead(item),
    create() {
      const key = crypto.randomBytes(32).toString('hex');
      try {
        execFileSync(SECURITY, ['-i'], { input: `add-generic-password -s "${service}" -a master -w ${key}\n`, timeout: 10_000, stdio: ['pipe', 'ignore', 'ignore'] });
      } catch {
        return undefined;
      }
      const kept = keychainRead(item);
      return kept?.toString('hex') === key ? kept : undefined;
    },
  };
}

/** Only the installed app uses the Keychain. Tests, previews and other data folders never touch it. */
function defaultHolder(file: string): KeyHolder | undefined {
  const installed = path.join(os.homedir(), 'Library', 'Application Support');
  return process.platform === 'darwin' && file.startsWith(installed + path.sep) && fs.existsSync(SECURITY) ? macKeychain('U1 AI keys') : undefined;
}

interface Locked {
  locked: 1;
  iv: string;
  tag: string;
  data: string;
}

function lock(text: string, key: Buffer): Locked {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return { locked: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function unlock(box: Locked, key: Buffer): string {
  const cipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'));
  cipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return Buffer.concat([cipher.update(Buffer.from(box.data, 'base64')), cipher.final()]).toString('utf8');
}

/** Replaces a file in one step, readable only by this user. */
export function writePrivate(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, text, { mode: 0o600 });
  fs.renameSync(temporary, file);
}

/**
 * A small file of passwords and keys. On the installed Mac app its contents are locked with a key
 * from the Keychain, so a copied or backed-up file is useless by itself. Without a Keychain it stays
 * a private file, as before.
 */
export class SecretFile<T extends object> {
  private known?: T;
  private key?: Buffer;
  private readonly file: string;
  private readonly holder: KeyHolder | undefined;

  constructor(file: string, holder: KeyHolder | undefined = defaultHolder(file)) {
    this.file = file;
    this.holder = holder;
  }

  get isLocked(): boolean {
    try {
      return Boolean((JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<Locked>).locked);
    } catch {
      return false;
    }
  }

  read(): T {
    if (this.known) return this.known;
    let saved: T | Locked;
    try {
      saved = JSON.parse(fs.readFileSync(this.file, 'utf8')) as T | Locked;
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Invalid credential file.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error(`${path.basename(this.file)} could not be read.`);
      return {} as T;
    }
    if (!('locked' in saved)) {
      // Retry migration on a later read if the Keychain is temporarily unavailable.
      if (this.holder && Object.keys(saved).length) {
        try {
          this.write(saved);
        } catch {
          console.error('U1 could not move older credentials into encrypted storage.');
        }
      } else {
        this.known = saved;
      }
      return saved;
    }
    this.key ??= this.holder?.read();
    if (!this.key) {
      // Not remembered, because the Keychain can be locked now and open later.
      console.error('The Keychain did not give U1 its key, so saved keys cannot be used.');
      return {} as T;
    }
    try {
      return (this.known = JSON.parse(unlock(saved as Locked, this.key)) as T);
    } catch {
      this.key = undefined;
      console.error(`${path.basename(this.file)} could not be unlocked; its contents were preserved.`);
      return {} as T;
    }
  }

  write(next: T): void {
    const text = JSON.stringify(next);
    // Never replace an unreadable credential file with an empty or newly keyed one. The
    // user may have restored an encrypted file into a preview, another Mac or a locked session.
    let existing: T | Locked | undefined;
    try {
      existing = JSON.parse(fs.readFileSync(this.file, 'utf8')) as T | Locked;
      if (!existing || typeof existing !== 'object' || Array.isArray(existing)) throw new Error('Invalid credential file.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new Error('The existing credential file could not be read. It has been preserved; recover it before saving keys.');
      }
    }
    this.key ??= this.holder?.read();
    if (existing && 'locked' in existing) {
      if (!this.key) {
        throw new Error(this.holder
          ? 'The Mac’s Keychain is locked, so U1 can’t save keys. Unlock it and try again.'
          : 'The original encryption key is unavailable. The encrypted credential file has been preserved.');
      }
      try {
        JSON.parse(unlock(existing as Locked, this.key));
      } catch {
        this.key = undefined;
        throw new Error('The existing encrypted credential file could not be unlocked. It has been preserved; restore the original key before saving.');
      }
    }
    this.key ??= this.holder?.create();
    if (this.holder && !this.key) throw new Error('The Mac’s Keychain is unavailable. Unlock it before saving credentials.');
    let content = text;
    if (this.key) {
      const box = lock(text, this.key);
      // The readable file is replaced only when the locked one opens again.
      if (unlock(box, this.key) !== text) throw new Error('U1 could not verify encrypted credential storage.');
      content = JSON.stringify(box);
    }
    writePrivate(this.file, content);
    this.known = next;
  }
}

/** Whether the disk of this Mac is encrypted. Undefined when that can't be told. */
export function diskEncrypted(): Promise<boolean | undefined> {
  if (process.platform !== 'darwin') return Promise.resolve(undefined);
  return new Promise((resolve) => {
    execFile('/usr/bin/fdesetup', ['status'], { timeout: 5000 }, (error, out) => resolve(error ? undefined : /FileVault is On/i.test(out)));
  });
}

/** A separate Keychain entry for installed chat profiles. */
export function chatKeyHolder(file: string): KeyHolder | undefined {
  const installed = path.join(os.homedir(), 'Library', 'Application Support', 'Aether', 'data');
  return process.platform === 'darwin' && path.resolve(path.dirname(file)) === installed
    ? macKeychain('U1 AI chats') : undefined;
}
