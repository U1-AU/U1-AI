import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { KeyHolder } from './secrets.js';

const PREFIX = 'u1-chat:1:';
export const isSealedChat = (body: string) => body.startsWith('u1-chat:');

export interface ChatCipher {
  seal(id: string, body: string): string;
  open(id: string, body: string): string;
}

export function createChatCipher(holder: KeyHolder): ChatCipher {
  let key: Buffer | undefined;
  function keyFor(writing: boolean): Buffer {
    key ??= holder.read();
    if (writing) key ??= holder.create();
    if (!key || key.length !== 32) {
      throw new Error('U1 AI cannot unlock chats. Unlock the macOS login Keychain and reopen U1 AI.');
    }
    return key;
  }
  return {
    seal(id, body) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', keyFor(true), iv);
      cipher.setAAD(Buffer.from(PREFIX + id));
      const encrypted = Buffer.concat([cipher.update(body, 'utf8'), cipher.final()]);
      return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
    },
    open(id, body) {
      if (!body.startsWith(PREFIX)) throw new Error('Unsupported chat encryption format.');
      const data = Buffer.from(body.slice(PREFIX.length), 'base64');
      const decipher = createDecipheriv('aes-256-gcm', keyFor(false), data.subarray(0, 12));
      decipher.setAAD(Buffer.from(PREFIX + id));
      decipher.setAuthTag(data.subarray(12, 28));
      return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}
