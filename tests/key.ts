import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Loaded before the tests: every server that they start gets this key, and every request to it carries it. */
process.env.U1_DOOR_KEY ??= 'test-key';
const plain = globalThis.fetch;
globalThis.fetch = (input, init) => {
  if (typeof input !== 'string' || !/^http:\/\/127\.0\.0\.1:\d+\/api\//.test(input)) return plain(input, init);
  return plain(input, { ...init, headers: { 'X-U1-Key': 'test-key', ...(init?.headers as Record<string, string>) } });
};

// Test files run at the same time. Each one gets its own data folder, so that they never share a
// database, and never open the person's own chats. Only a test file does this, not the runner that starts them.
if (!process.execArgv.includes('--test')) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-test-data-'));
  process.env.AETHER_DATA_DIR = folder;
  process.on('exit', () => fs.rmSync(folder, { recursive: true, force: true }));
}
