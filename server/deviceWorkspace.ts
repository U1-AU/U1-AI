import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isExcludedSecretFile } from './codeIndex.js';

// ---------------------------------------------------------------------------
// 1. Read-Only Duplicate File Finder, Storage Breakdown & Dry-Run Organizer
//    (U1-0225, U1-0485..0490)
// ---------------------------------------------------------------------------

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'dist-server', '.cache', '.venv']);

export interface StorageScanReport {
  root: string;
  totalFiles: number;
  totalBytes: number;
  byExtension: Record<string, { count: number; bytes: number }>;
  duplicateGroups: Array<{ sha256: string; sizeBytes: number; files: string[] }>;
  reclaimableBytes: number;
  readOnly: true;
}

export function scanWorkspaceStorage(rootDir: string, maxFiles = 2000): StorageScanReport {
  const resolved = path.resolve(rootDir);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Directory not found: ${resolved}`);
  }
  const byExtension: Record<string, { count: number; bytes: number }> = {};
  const byHash = new Map<string, { sizeBytes: number; files: string[] }>();
  let totalFiles = 0;
  let totalBytes = 0;

  const walk = (dir: string, relBase: string) => {
    if (totalFiles >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (totalFiles >= maxFiles) return;
      if (entry.isSymbolicLink()) continue;
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(abs, rel);
        continue;
      }
      if (!entry.isFile() || isExcludedSecretFile(rel)) continue;
      let stat: fs.Stats;
      try {
        stat = fs.statSync(abs);
      } catch {
        continue;
      }
      totalFiles += 1;
      totalBytes += stat.size;
      const ext = path.extname(entry.name).toLowerCase() || '(none)';
      byExtension[ext] ??= { count: 0, bytes: 0 };
      byExtension[ext].count += 1;
      byExtension[ext].bytes += stat.size;

      if (stat.size > 0 && stat.size <= 5 * 1024 * 1024) {
        try {
          const sha256 = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
          const group = byHash.get(sha256);
          if (group) group.files.push(rel);
          else byHash.set(sha256, { sizeBytes: stat.size, files: [rel] });
        } catch {
          // ignore unreadable file
        }
      }
    }
  };

  walk(resolved, '');

  const duplicateGroups: StorageScanReport['duplicateGroups'] = [];
  let reclaimableBytes = 0;
  for (const [sha256, group] of byHash.entries()) {
    if (group.files.length > 1) {
      group.files.sort();
      duplicateGroups.push({ sha256, sizeBytes: group.sizeBytes, files: group.files });
      reclaimableBytes += group.sizeBytes * (group.files.length - 1);
    }
  }
  duplicateGroups.sort((a, b) => b.sizeBytes - a.sizeBytes);

  return {
    root: resolved,
    totalFiles,
    totalBytes,
    byExtension,
    duplicateGroups,
    reclaimableBytes,
    readOnly: true,
  };
}

export function planFileOrganization(filenames: string[]): {
  dryRun: true;
  buckets: Record<string, string[]>;
} {
  const buckets: Record<string, string[]> = {
    documents: [],
    images: [],
    code: [],
    data: [],
    archives: [],
    other: [],
  };
  for (const raw of filenames) {
    const name = raw.trim();
    if (!name) continue;
    const ext = path.extname(name).toLowerCase();
    if (['.md', '.txt', '.pdf', '.docx', '.pptx'].includes(ext)) buckets.documents.push(name);
    else if (['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif'].includes(ext)) buckets.images.push(name);
    else if (['.ts', '.tsx', '.js', '.jsx', '.py', '.go', '.rs', '.css', '.html'].includes(ext)) buckets.code.push(name);
    else if (['.json', '.csv', '.tsv', '.sqlite', '.sql', '.yaml', '.yml'].includes(ext)) buckets.data.push(name);
    else if (['.zip', '.tar', '.gz', '.dmg'].includes(ext)) buckets.archives.push(name);
    else buckets.other.push(name);
  }
  return { dryRun: true, buckets };
}

// ---------------------------------------------------------------------------
// 2. Crash Diagnostics Parser & Read-Only SQLite Schema Inspector
//    (U1-0226, U1-0339, U1-0343, U1-0484)
// ---------------------------------------------------------------------------

export interface CrashDiagnostic {
  category: 'out_of_memory' | 'port_in_use' | 'permission_denied' | 'network_unreachable' | 'unhandled_exception' | 'unknown';
  summary: string;
  stackFrames: string[];
  recommendedActions: string[];
}

export function parseCrashDiagnostics(logText: string): CrashDiagnostic {
  const text = String(logText ?? '');
  const stackFrames = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^at\s+/.test(l))
    .slice(0, 10);

  if (/FATAL ERROR:.*heap out of memory|ERR_OUT_OF_MEMORY|ENOMEM/i.test(text)) {
    return {
      category: 'out_of_memory',
      summary: 'Process exhausted available RAM / JavaScript heap.',
      stackFrames,
      recommendedActions: [
        'Switch U1 AI workload profile to Quiet or Balanced.',
        'Unload unused local models in System Panel before retrying.',
      ],
    };
  }
  if (/EADDRINUSE/i.test(text)) {
    return {
      category: 'port_in_use',
      summary: 'Target loopback port is already bound by another process.',
      stackFrames,
      recommendedActions: [
        'Verify no second U1 AI instance is already running on port 4321/5173.',
        'Use startupGuard findAvailableLoopbackPort() or set PORT=<free-port>.',
      ],
    };
  }
  if (/EACCES|EPERM|Operation not permitted/i.test(text)) {
    return {
      category: 'permission_denied',
      summary: 'Filesystem or OS sandbox denied the requested operation.',
      stackFrames,
      recommendedActions: [
        'Confirm target directory is inside the approved workspace and writable.',
        'Review macOS Privacy & Security permissions if accessing Desktop/Documents.',
      ],
    };
  }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT/i.test(text)) {
    return {
      category: 'network_unreachable',
      summary: 'Remote host or local model engine was unreachable.',
      stackFrames,
      recommendedActions: [
        'Check whether Block Outside Connections is enabled in Settings.',
        'Verify Ollama or configured local engine is running on 127.0.0.1.',
      ],
    };
  }
  if (stackFrames.length > 0 || /TypeError|ReferenceError|RangeError|SyntaxError/i.test(text)) {
    return {
      category: 'unhandled_exception',
      summary: 'Runtime exception captured in log.',
      stackFrames,
      recommendedActions: ['Inspect top stack frame and add a regression test before patching.'],
    };
  }
  return {
    category: 'unknown',
    summary: 'No recognized crash signature found in provided log excerpt.',
    stackFrames,
    recommendedActions: ['Capture full stderr output and system health snapshot.'],
  };
}

export interface SqliteTableSchema {
  name: string;
  columns: Array<{ name: string; type: string; notNull: boolean; pk: boolean }>;
  rowCount: number;
}

export function inspectSqliteSchema(dbPath: string): { dbPath: string; readOnly: true; tables: SqliteTableSchema[] } {
  const resolved = path.resolve(dbPath);
  if (!fs.existsSync(resolved)) throw new Error(`SQLite database not found: ${resolved}`);
  const db = new DatabaseSync(resolved, { readOnly: true });
  try {
    const rawTables = db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
      .all() as Array<{ name: string }>;

    const tables: SqliteTableSchema[] = rawTables.map((t) => {
      const safeIdent = `"${t.name.replace(/"/g, '""')}"`;
      const cols = db.prepare(`PRAGMA table_info(${safeIdent})`).all() as Array<{
        name: string;
        type: string;
        notnull: number;
        pk: number;
      }>;
      const countRow = db.prepare(`SELECT COUNT(*) as c FROM ${safeIdent}`).get() as { c: number };
      return {
        name: t.name,
        columns: cols.map((c) => ({
          name: c.name,
          type: c.type || 'ANY',
          notNull: Boolean(c.notnull),
          pk: Boolean(c.pk),
        })),
        rowCount: Number(countRow?.c ?? 0),
      };
    });
    return { dbPath: resolved, readOnly: true, tables };
  } finally {
    db.close();
  }
}

// ---------------------------------------------------------------------------
// 3. Browser Workspace Manager & Sustainability Energy/Carbon Estimator
//    (U1-0252, U1-0451, U1-0472..0481)
// ---------------------------------------------------------------------------

export interface BrowserBookmark {
  id: string;
  profile: string;
  group: string;
  title: string;
  url: string;
  notes?: string;
  createdAt: string;
}

export class BrowserWorkspaceStore {
  private readonly bookmarks = new Map<string, BrowserBookmark>();

  saveBookmark(input: { profile: string; group: string; title: string; url: string; notes?: string }): BrowserBookmark {
    const parsed = new URL(input.url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Only http/https bookmark URLs are permitted.');
    }
    const item: BrowserBookmark = {
      id: crypto.randomUUID(),
      profile: input.profile.trim() || 'default',
      group: input.group.trim() || 'general',
      title: input.title.trim() || parsed.hostname,
      url: parsed.toString(),
      notes: input.notes?.trim(),
      createdAt: new Date().toISOString(),
    };
    this.bookmarks.set(item.id, item);
    return { ...item };
  }

  listByProfile(profile: string): BrowserBookmark[] {
    return Array.from(this.bookmarks.values())
      .filter((b) => b.profile === profile)
      .map((b) => ({ ...b }));
  }

  buildComparisonTable(items: Array<{ name: string; attributes: Record<string, string | number> }>): {
    columns: string[];
    rows: Array<Record<string, string | number>>;
  } {
    const attrKeys = Array.from(
      new Set(items.flatMap((i) => Object.keys(i.attributes))),
    ).sort();
    return {
      columns: ['name', ...attrKeys],
      rows: items.map((i) => {
        const row: Record<string, string | number> = { name: i.name };
        for (const k of attrKeys) row[k] = i.attributes[k] ?? '—';
        return row;
      }),
    };
  }
}

const GRID_INTENSITY_G_CO2_PER_KWH: Record<string, number> = {
  AU: 530,
  US: 380,
  EU: 240,
  UK: 180,
  NZ: 95,
  JP: 460,
  GLOBAL: 435,
};

export function estimateComputeEnergy(input: {
  averageWatts: number;
  durationSeconds: number;
  region?: string;
}): {
  energyKwh: number;
  estimatedCo2Grams: number;
  gridIntensityGPerKwh: number;
  region: string;
  methodologyNote: string;
} {
  if (input.averageWatts < 0 || input.durationSeconds < 0) {
    throw new Error('averageWatts and durationSeconds must be non-negative.');
  }
  const region = (input.region ?? 'AU').toUpperCase();
  const gridIntensityGPerKwh = GRID_INTENSITY_G_CO2_PER_KWH[region] ?? GRID_INTENSITY_G_CO2_PER_KWH.GLOBAL;
  const energyKwh = (input.averageWatts * (input.durationSeconds / 3600)) / 1000;
  const estimatedCo2Grams = energyKwh * gridIntensityGPerKwh;
  return {
    energyKwh: Number(energyKwh.toFixed(6)),
    estimatedCo2Grams: Number(estimatedCo2Grams.toFixed(4)),
    gridIntensityGPerKwh,
    region: GRID_INTENSITY_G_CO2_PER_KWH[region] ? region : 'GLOBAL',
    methodologyNote: 'Computed from provided power draw (W) × duration (h) × regional grid intensity factor.',
  };
}

export const defaultBrowserWorkspace = new BrowserWorkspaceStore();
