import fs from 'node:fs';
import path from 'node:path';
import type {
  AppSettings,
  BuildInfo,
  InstalledModel,
  ModelUpdateInfo,
} from '../shared/types.js';
import { listInstalledModels, pullOllamaModel } from './providers.js';

let lastCheckedAt = 0;
let cachedUpdates: ModelUpdateInfo[] = [];

function normalizeRegistryRef(modelName: string): { repo: string; tag: string } | null {
  if (modelName.startsWith('hf.co/')) {
    return null; // Hugging Face repos are checked separately via HF commits
  }
  const [rawRepo, rawTag] = modelName.split(':');
  const repo = rawRepo.includes('/') ? rawRepo : `library/${rawRepo}`;
  const tag = rawTag || 'latest';
  return { repo, tag };
}

async function fetchLocalOllamaDigest(ollamaUrl: string, modelName: string): Promise<string | undefined> {
  try {
    const base = ollamaUrl.replace(/\/+$/, '');
    const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      models?: Array<{ name: string; digest?: string }>;
    };
    return data.models?.find((m) => m.name === modelName)?.digest;
  } catch {
    return undefined;
  }
}

async function fetchRemoteRegistryDigest(repo: string, tag: string): Promise<string | undefined> {
  const url = `https://registry.ollama.ai/v2/${repo}/manifests/${tag}`;
  const res = await fetch(url, {
    method: 'HEAD',
    headers: {
      Accept:
        'application/vnd.docker.distribution.manifest.v2+json, application/vnd.ollama.manifest.list.v2+json',
    },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return undefined;
  const header = res.headers.get('docker-content-digest');
  return header ? header.replace(/^sha256:/, '') : undefined;
}

export async function checkModelUpdates(
  settings: AppSettings,
  force = false,
): Promise<{ updates: ModelUpdateInfo[]; checkedAt: number }> {
  const now = Date.now();
  if (!force && lastCheckedAt > 0 && now - lastCheckedAt < 10 * 60 * 1000 && cachedUpdates.length > 0) {
    return { updates: cachedUpdates, checkedAt: lastCheckedAt };
  }
  if (settings.provider !== 'ollama') {
    return { updates: [], checkedAt: now };
  }

  let installed: InstalledModel[] = [];
  try {
    installed = await listInstalledModels(settings);
  } catch {
    return { updates: cachedUpdates, checkedAt: lastCheckedAt || now };
  }

  const results: ModelUpdateInfo[] = [];
  for (const m of installed) {
    const ref = normalizeRegistryRef(m.name);
    if (!ref) {
      results.push({
        name: m.name,
        updateAvailable: false,
        checkedAt: now,
        note: 'Hugging Face GGUF (pull manually to refresh)',
      });
      continue;
    }
    try {
      const [localDigestRaw, remoteDigest] = await Promise.all([
        fetchLocalOllamaDigest(settings.ollamaUrl, m.name),
        fetchRemoteRegistryDigest(ref.repo, ref.tag),
      ]);
      const localDigest = localDigestRaw?.replace(/^sha256:/, '');
      const updateAvailable = Boolean(
        localDigest && remoteDigest && localDigest !== remoteDigest,
      );
      results.push({
        name: m.name,
        localDigest: localDigest?.slice(0, 12),
        remoteDigest: remoteDigest?.slice(0, 12),
        updateAvailable,
        checkedAt: now,
        note: updateAvailable
          ? 'Newer weights available in Ollama registry'
          : 'Up to date',
      });
    } catch {
      results.push({
        name: m.name,
        updateAvailable: false,
        checkedAt: now,
        note: 'Could not reach registry',
      });
    }
  }

  cachedUpdates = results;
  lastCheckedAt = now;
  return { updates: results, checkedAt: now };
}

export async function runAutoUpdatePass(settings: AppSettings): Promise<string[]> {
  if (!settings.autoUpdateModels || settings.provider !== 'ollama') return [];
  const { updates } = await checkModelUpdates(settings, true);
  const updatedNames: string[] = [];
  for (const u of updates) {
    if (!u.updateAvailable) continue;
    try {
      const ac = new AbortController();
      await pullOllamaModel(settings, u.name, () => {}, ac.signal);
      updatedNames.push(u.name);
    } catch {
      // Skip quietly if offline or busy
    }
  }
  if (updatedNames.length > 0) {
    await checkModelUpdates(settings, true);
  }
  return updatedNames;
}

export function getBuildInfo(projectRoot: string): BuildInfo {
  const candidates = [
    path.join(projectRoot, 'build-stamp.json'),
    path.join(projectRoot, 'dist', 'build-stamp.json'),
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<BuildInfo>;
        if (parsed.buildId) {
          return {
            buildId: parsed.buildId,
            updatedAt: parsed.updatedAt || new Date().toISOString(),
            kind: parsed.kind || 'build',
            autoSyncActive: true,
          };
        }
      }
    } catch {
      // ignore malformed stamp
    }
  }
  return {
    buildId: 'initial',
    updatedAt: new Date().toISOString(),
    kind: 'initial',
    autoSyncActive: fs.existsSync('/Applications/U1 Ai.app') || fs.existsSync('/Applications/Aether.app'),
  };
}
