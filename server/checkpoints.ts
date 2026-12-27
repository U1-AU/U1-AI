import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './store.js';
import { resolveSafePath } from './workspace.js';

export interface FileCheckpoint {
  id: string;
  createdAt: number;
  workspaceRoot: string;
  relPath: string;
  action: 'write' | 'delete';
  existed: boolean;
  previousContent?: string;
  bytesAfter: number;
  summary: string;
  restored?: boolean;
}

const FILE_PATH = path.join(DATA_DIR, 'checkpoints.json');
const MAX_CHECKPOINTS = 40;
const MAX_SNAPSHOT_BYTES = 512_000;

let cache: FileCheckpoint[] | null = null;

function loadAll(): FileCheckpoint[] {
  if (cache) return cache;
  try {
    if (fs.existsSync(FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(FILE_PATH, 'utf8'));
      if (Array.isArray(parsed)) {
        cache = parsed as FileCheckpoint[];
        return cache;
      }
    }
  } catch {
    // ignore corrupt checkpoint file
  }
  cache = [];
  return cache;
}

function saveAll(items: FileCheckpoint[]): void {
  cache = items.slice(0, MAX_CHECKPOINTS);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${FILE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8');
    fs.renameSync(tmp, FILE_PATH);
  } catch {
    // ignore disk errors
  }
}

export function recordCheckpoint(params: {
  workspaceRoot: string;
  relPath: string;
  action: 'write' | 'delete';
  existed: boolean;
  previousContent?: string;
  bytesAfter: number;
}): FileCheckpoint | null {
  // Copies made for a race are temporary, so they need no history.
  if (params.workspaceRoot.split(path.sep).some((part) => part.startsWith('u1-race-'))) return null;
  if (params.previousContent && Buffer.byteLength(params.previousContent, 'utf8') > MAX_SNAPSHOT_BYTES) {
    return null;
  }
  const items = loadAll();
  const cp: FileCheckpoint = {
    id: `cp-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    createdAt: Date.now(),
    workspaceRoot: params.workspaceRoot,
    relPath: params.relPath,
    action: params.action,
    existed: params.existed,
    previousContent: params.previousContent,
    bytesAfter: params.bytesAfter,
    summary:
      params.action === 'delete'
        ? `Deleted ${params.relPath}`
        : params.existed
          ? `Modified ${params.relPath}`
          : `Created ${params.relPath}`,
  };
  saveAll([cp, ...items]);
  return cp;
}

export function listCheckpoints(limit = 20): Array<Omit<FileCheckpoint, 'previousContent'>> {
  return loadAll()
    .slice(0, limit)
    .map(({ previousContent: _drop, ...meta }) => meta);
}

/** The oldest saved text of every file that U1 changed in a folder. `undefined` means it was new. */
export function originalContents(workspaceRoot: string): Map<string, string | undefined> {
  const originals = new Map<string, string | undefined>();
  // Checkpoints are stored newest first, so the oldest one wins.
  for (const item of loadAll()) {
    if (item.workspaceRoot === workspaceRoot) originals.set(item.relPath, item.previousContent);
  }
  return originals;
}

export function restoreCheckpoint(id: string): { ok: boolean; message: string; relPath: string } {
  const items = loadAll();
  const target = items.find((c) => c.id === id);
  if (!target) {
    throw new Error('Checkpoint not found.');
  }
  const { absPath, relPath } = resolveSafePath(target.workspaceRoot, target.relPath, {
    allowMissing: true,
  });
  const current = fs.existsSync(absPath) ? fs.readFileSync(absPath, 'utf8') : undefined;
  // Save the text being replaced, so that a restore can be undone as well.
  const keepCurrent = () => {
    target.restored = true;
    saveAll(items);
    if (current === undefined && !target.existed) return;
    recordCheckpoint({
      workspaceRoot: target.workspaceRoot,
      relPath,
      action: target.existed ? 'write' : 'delete',
      existed: current !== undefined,
      previousContent: current,
      bytesAfter: Buffer.byteLength(target.previousContent ?? ''),
    });
  };
  if (!target.existed) {
    if (current !== undefined) fs.unlinkSync(absPath);
    keepCurrent();
    return { ok: true, message: `Removed newly created file ${relPath}`, relPath };
  }
  if (typeof target.previousContent !== 'string') {
    throw new Error('Original file snapshot is unavailable for this checkpoint.');
  }
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, target.previousContent, 'utf8');
  keepCurrent();
  return { ok: true, message: `Restored ${relPath}`, relPath };
}
