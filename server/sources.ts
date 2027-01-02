import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const cache = new Map<string, { at: number; data: unknown }>();
const CACHE_TTL_MS = 15 * 60 * 1000;

function getCached<T>(key: string): T | null {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data as T;
  return null;
}

function setCached(key: string, data: unknown): void {
  cache.set(key, { at: Date.now(), data });
}

export interface OllamaLibraryEntry {
  name: string;
  description: string;
  pulls: string;
  tagsCount: string;
  sizes: string[];
  url: string;
  pullRef: string;
  capabilities: string[];
}

const FALLBACK_OLLAMA_LIBRARY: OllamaLibraryEntry[] = [
  {
    name: 'qwen3.5',
    description: 'Balanced multimodal family with vision, tools, and thinking.',
    pulls: 'popular',
    tagsCount: 'multiple',
    sizes: ['4b', '9b', '27b'],
    url: 'https://ollama.com/library/qwen3.5',
    pullRef: 'qwen3.5:9b',
    capabilities: ['vision', 'tools', 'thinking'],
  },
  {
    name: 'qwen3-coder',
    description: 'Coding specialist model strong for multi-file changes.',
    pulls: 'popular',
    tagsCount: 'multiple',
    sizes: ['30b'],
    url: 'https://ollama.com/library/qwen3-coder',
    pullRef: 'qwen3-coder:30b',
    capabilities: ['tools', 'coding'],
  },
  {
    name: 'gemma3',
    description: 'Natural writing and vision-capable models.',
    pulls: 'popular',
    tagsCount: 'multiple',
    sizes: ['4b', '12b', '27b'],
    url: 'https://ollama.com/library/gemma3',
    pullRef: 'gemma3:12b',
    capabilities: ['vision'],
  },
  {
    name: 'deepseek-r1',
    description: 'Reasoning models tuned for step-by-step math and logic.',
    pulls: 'popular',
    tagsCount: 'multiple',
    sizes: ['7b', '8b', '14b', '32b'],
    url: 'https://ollama.com/library/deepseek-r1',
    pullRef: 'deepseek-r1:8b',
    capabilities: ['thinking'],
  },
  {
    name: 'llama3.2',
    description: 'Compact general-purpose chat models built for fast local use.',
    pulls: 'popular',
    tagsCount: 'multiple',
    sizes: ['1b', '3b'],
    url: 'https://ollama.com/library/llama3.2',
    pullRef: 'llama3.2:3b',
    capabilities: ['tools'],
  },
  {
    name: 'nomic-embed-text',
    description: 'Local search model for finding matching text in documents.',
    pulls: 'popular',
    tagsCount: 'latest',
    sizes: ['latest'],
    url: 'https://ollama.com/library/nomic-embed-text',
    pullRef: 'nomic-embed-text:latest',
    capabilities: ['embedding'],
  },
];

function stripHtml(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|’/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export async function searchOllamaLibrary(
  query: string,
  category = '',
): Promise<{ models: OllamaLibraryEntry[]; live: boolean; error?: string }> {
  const q = query.trim().slice(0, 80);
  const c = category.trim().toLowerCase().replace(/[^a-z]/g, '');
  const cacheKey = `ollama-lib:${c}:${q.toLowerCase()}`;
  const cached = getCached<{ models: OllamaLibraryEntry[]; live: boolean }>(cacheKey);
  if (cached) return cached;

  try {
    const qs = new URLSearchParams();
    if (q) qs.set('q', q);
    if (c && c !== 'all') qs.set('c', c);
    const url = `https://ollama.com/search${qs.toString() ? `?${qs.toString()}` : ''}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'U1AiLocalStudio/3.0' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new Error(`ollama.com HTTP ${res.status}`);
    const html = await res.text();
    const blocks = html.split(/href="\/library\//i).slice(1);
    const seen = new Set<string>();
    const models: OllamaLibraryEntry[] = [];

    for (const block of blocks) {
      const nameMatch = block.match(/^([a-z0-9][a-z0-9._-]{0,60})"/i);
      if (!nameMatch) continue;
      const name = nameMatch[1].toLowerCase();
      if (seen.has(name)) continue;
      seen.add(name);

      const chunk = block.slice(0, 2200);
      const descMatch = chunk.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      const description = descMatch ? stripHtml(descMatch[1]).slice(0, 180) : '';
      const pullsMatch = chunk.match(/title="([^"]*downloads)"/i);
      const pullsShortMatch = chunk.match(/downloads"[^>]*>[\s\S]*?<span[^>]*>([^<]+)<\/span>/i);
      const tagsMatch = chunk.match(/>(\d+\s+tags?)<\/span>/i);
      const badgeMatches = Array.from(chunk.matchAll(/bg-\[#ddf4ff\][^>]*>([^<]+)<\/span>/gi)).map((m) =>
        stripHtml(m[1]),
      );
      const capMatches = Array.from(chunk.matchAll(/bg-indigo-50[^>]*>([^<]+)<\/span>/gi)).map((m) =>
        stripHtml(m[1]).toLowerCase(),
      );
      const lower = `${name} ${description}`.toLowerCase();
      const caps = new Set(capMatches);
      if (/vision|vl|multimodal|llava|gemma3/.test(lower)) caps.add('vision');
      if (/coder|code|codestral|devstral/.test(lower)) caps.add('coding');
      if (/embed|bge|nomic/.test(lower)) caps.add('embedding');
      if (/think|r1|qwq|reason/.test(lower)) caps.add('thinking');
      if (/tool/.test(lower)) caps.add('tools');

      const preferredSize = badgeMatches.find((s) => /^(3b|4b|7b|8b|9b|12b|14b)$/i.test(s));
      models.push({
        name,
        description: description || 'Official Ollama library model.',
        pulls: pullsShortMatch ? stripHtml(pullsShortMatch[1]) : pullsMatch ? pullsMatch[1].replace(' downloads', '') : '',
        tagsCount: tagsMatch ? stripHtml(tagsMatch[1]) : '',
        sizes: badgeMatches.slice(0, 6),
        url: `https://ollama.com/library/${name}`,
        pullRef: preferredSize ? `${name}:${preferredSize}` : `${name}:latest`,
        capabilities: Array.from(caps).slice(0, 4),
      });
      if (models.length >= 16) break;
    }

    if (models.length === 0) throw new Error('No models parsed from Ollama library search.');
    const payload = { models, live: true };
    setCached(cacheKey, payload);
    return payload;
  } catch (err) {
    const ql = q.toLowerCase();
    const filtered = FALLBACK_OLLAMA_LIBRARY.filter(
      (m) =>
        (!ql || `${m.name} ${m.description} ${m.capabilities.join(' ')}`.toLowerCase().includes(ql)) &&
        (!c || c === 'all' || m.capabilities.includes(c)),
    );
    return {
      models: filtered.length ? filtered : FALLBACK_OLLAMA_LIBRARY,
      live: false,
      error: err instanceof Error ? err.message : 'Ollama library unreachable right now.',
    };
  }
}

export interface HfDatasetEntry {
  id: string;
  author: string;
  description: string;
  downloads: number;
  likes: number;
  url: string;
  tags: string[];
}

export async function searchHfDatasets(
  query: string,
  sort: 'downloads' | 'likes' | 'trendingScore' = 'downloads',
): Promise<{ datasets: HfDatasetEntry[]; live: boolean; error?: string }> {
  const q = query.trim().slice(0, 100);
  const cacheKey = `hf-ds:${sort}:${q.toLowerCase()}`;
  const cached = getCached<{ datasets: HfDatasetEntry[]; live: boolean }>(cacheKey);
  if (cached) return cached;

  try {
    const qs = new URLSearchParams({ sort, direction: '-1', limit: '14' });
    if (q) qs.set('search', q);
    const res = await fetch(`https://huggingface.co/api/datasets?${qs.toString()}`, {
      headers: { 'User-Agent': 'U1AiLocalStudio/3.0' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new Error(`Hugging Face HTTP ${res.status}`);
    const raw = (await res.json()) as Array<{
      id: string;
      author?: string;
      description?: string;
      downloads?: number;
      likes?: number;
      tags?: string[];
    }>;
    const datasets = (Array.isArray(raw) ? raw : []).slice(0, 14).map((d) => ({
      id: d.id,
      author: d.author || d.id.split('/')[0] || 'community',
      description: (d.description || '').replace(/\s+/g, ' ').trim().slice(0, 160),
      downloads: d.downloads ?? 0,
      likes: d.likes ?? 0,
      url: `https://huggingface.co/datasets/${d.id}`,
      tags: (d.tags ?? []).filter((t) => !t.includes(':')).slice(0, 3),
    }));
    const payload = { datasets, live: true };
    setCached(cacheKey, payload);
    return payload;
  } catch (err) {
    return {
      datasets: [],
      live: false,
      error: err instanceof Error ? err.message : 'Hugging Face datasets unavailable.',
    };
  }
}

export const HF_MEDIA_TASKS = [
  'text-to-image',
  'image-to-image',
  'text-to-video',
  'text-to-speech',
  'automatic-speech-recognition',
  'text-to-audio',
  'object-detection',
  'image-to-3d',
  'feature-extraction',
] as const;

export type HfMediaTask = (typeof HF_MEDIA_TASKS)[number];

export interface HfMediaModelEntry {
  id: string;
  author: string;
  task: string;
  library: string;
  downloads: number;
  likes: number;
  url: string;
  tags: string[];
}

export async function searchHfMediaModels(
  query: string,
  task: HfMediaTask = 'text-to-image',
): Promise<{ models: HfMediaModelEntry[]; live: boolean; task: HfMediaTask; error?: string }> {
  const q = query.trim().slice(0, 100);
  const safeTask: HfMediaTask = HF_MEDIA_TASKS.includes(task) ? task : 'text-to-image';
  const cacheKey = `hf-media:${safeTask}:${q.toLowerCase()}`;
  const cached = getCached<{ models: HfMediaModelEntry[]; live: boolean; task: HfMediaTask }>(cacheKey);
  if (cached) return cached;

  try {
    const qs = new URLSearchParams({
      pipeline_tag: safeTask,
      sort: 'downloads',
      direction: '-1',
      limit: '14',
    });
    if (q) qs.set('search', q);
    const res = await fetch(`https://huggingface.co/api/models?${qs.toString()}`, {
      headers: { 'User-Agent': 'U1AiLocalStudio/3.0' },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new Error(`Hugging Face HTTP ${res.status}`);
    const raw = (await res.json()) as Array<{
      id: string;
      author?: string;
      pipeline_tag?: string;
      library_name?: string;
      downloads?: number;
      likes?: number;
      tags?: string[];
    }>;
    const models = (Array.isArray(raw) ? raw : []).slice(0, 14).map((m) => ({
      id: m.id,
      author: m.author || m.id.split('/')[0] || 'community',
      task: m.pipeline_tag || safeTask,
      library: m.library_name || 'weights',
      downloads: m.downloads ?? 0,
      likes: m.likes ?? 0,
      url: `https://huggingface.co/${m.id}`,
      tags: (m.tags ?? []).filter((t) => !t.includes(':')).slice(0, 3),
    }));
    const payload = { models, live: true, task: safeTask };
    setCached(cacheKey, payload);
    return payload;
  } catch (err) {
    return {
      models: [],
      live: false,
      task: safeTask,
      error: err instanceof Error ? err.message : 'Hugging Face media search unavailable.',
    };
  }
}

export interface DetectedLocalServer {
  id: string;
  name: string;
  url: string;
  provider: 'ollama' | 'local_api';
  online: boolean;
  modelCount: number;
  sampleModels: string[];
  note: string;
}

const LOCAL_SERVER_CANDIDATES: Array<{
  id: string;
  name: string;
  url: string;
  probe: string;
  provider: 'ollama' | 'local_api';
  note: string;
}> = [
  { id: 'ollama', name: 'Ollama', url: 'http://127.0.0.1:11434', probe: 'http://127.0.0.1:11434/api/tags', provider: 'ollama', note: 'Primary local model engine.' },
  { id: 'omniroute', name: 'OmniRoute Gateway', url: 'http://127.0.0.1:20128', probe: 'http://127.0.0.1:20128/v1/models', provider: 'local_api', note: 'Multi-provider OpenAI-compatible AI gateway with auto model switching & 4-tier fallback.' },
  { id: 'lmstudio', name: 'LM Studio', url: 'http://127.0.0.1:1234', probe: 'http://127.0.0.1:1234/v1/models', provider: 'local_api', note: 'Desktop GGUF runner with /v1 API.' },
  { id: 'llamacpp', name: 'llama.cpp Server', url: 'http://127.0.0.1:8080', probe: 'http://127.0.0.1:8080/v1/models', provider: 'local_api', note: 'Lightweight local llama-server.' },
  { id: 'jan', name: 'Jan', url: 'http://127.0.0.1:1337', probe: 'http://127.0.0.1:1337/v1/models', provider: 'local_api', note: 'Offline desktop assistant API.' },
  { id: 'localai', name: 'LocalAI / vLLM', url: 'http://127.0.0.1:8000', probe: 'http://127.0.0.1:8000/v1/models', provider: 'local_api', note: 'Self-hosted /v1 model server.' },
];

export async function detectLocalInferenceServers(): Promise<DetectedLocalServer[]> {
  return Promise.all(
    LOCAL_SERVER_CANDIDATES.map(async (c) => {
      try {
        const res = await fetch(c.probe, { signal: AbortSignal.timeout(900) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as {
          models?: Array<{ name?: string }>;
          data?: Array<{ id?: string }>;
        };
        const names = c.provider === 'ollama'
          ? (json.models ?? []).map((m) => m.name || '').filter(Boolean)
          : (json.data ?? []).map((m) => m.id || '').filter(Boolean);
        return {
          id: c.id,
          name: c.name,
          url: c.url,
          provider: c.provider,
          online: true,
          modelCount: names.length,
          sampleModels: names.slice(0, 4),
          note: c.note,
        };
      } catch {
        return {
          id: c.id,
          name: c.name,
          url: c.url,
          provider: c.provider,
          online: false,
          modelCount: 0,
          sampleModels: [],
          note: c.note,
        };
      }
    }),
  );
}

export interface CompanionAppInfo {
  id: string;
  name: string;
  category: string;
  description: string;
  installed: boolean;
  appPath?: string;
  downloadUrl: string;
  brewCmd?: string;
  intelNote: string;
}

export const COMPANION_APPS: Array<{
  id: string;
  name: string;
  appBundle: string;
  category: string;
  description: string;
  downloadUrl: string;
  brewCmd?: string;
  intelNote: string;
}> = [
  { id: 'ollama', name: 'Ollama', appBundle: 'Ollama.app', category: 'Model engine', description: 'Local model runner powering U1 AI pulls and chat.', downloadUrl: 'https://ollama.com/download', brewCmd: 'brew install --cask ollama', intelNote: 'Runs on CPU on Intel Macs.' },
  { id: 'lmstudio', name: 'LM Studio', appBundle: 'LM Studio.app', category: 'Model GUI', description: 'Desktop GGUF browser with a local /v1 server.', downloadUrl: 'https://lmstudio.ai/', brewCmd: 'brew install --cask lm-studio', intelNote: 'Intel x64 build available.' },
  { id: 'jan', name: 'Jan', appBundle: 'Jan.app', category: 'Model GUI', description: 'Open-source offline assistant with a local API.', downloadUrl: 'https://jan.ai/', brewCmd: 'brew install --cask jan', intelNote: 'Intel Mac supported.' },
  { id: 'diffusionbee', name: 'DiffusionBee', appBundle: 'DiffusionBee.app', category: 'Pictures', description: 'Offline image generator on your Mac.', downloadUrl: 'https://diffusionbee.com/', intelNote: 'Slower on Intel CPUs.' },
  { id: 'drawthings', name: 'Draw Things', appBundle: 'Draw Things.app', category: 'Pictures', description: 'Offline image generation and editing app.', downloadUrl: 'https://drawthings.ai/', intelNote: 'Limited speed on Intel Macs.' },
  { id: 'blender', name: 'Blender', appBundle: 'Blender.app', category: '3D studio', description: '3D modeling, animation and Python scripting.', downloadUrl: 'https://www.blender.org/download/', brewCmd: 'brew install --cask blender', intelNote: 'Pairs well with Python exports.' },
  { id: 'vscode', name: 'Visual Studio Code', appBundle: 'Visual Studio Code.app', category: 'Code editor', description: 'Full code editor with extensions and terminal.', downloadUrl: 'https://code.visualstudio.com/', brewCmd: 'brew install --cask visual-studio-code', intelNote: 'Works well beside U1 Code.' },
  { id: 'macsfan', name: 'Macs Fan Control', appBundle: 'Macs Fan Control.app', category: 'Cooling', description: 'Sensor-based fan curves for Intel MacBook Pros.', downloadUrl: 'https://crystalidea.com/macs-fan-control', brewCmd: 'brew install --cask macs-fan-control', intelNote: 'Helpful for longer model runs.' },
  { id: 'godot', name: 'Godot Engine', appBundle: 'Godot.app', category: 'Games', description: 'Free open-source 2D and 3D game engine.', downloadUrl: 'https://godotengine.org/download/macos/', brewCmd: 'brew install --cask godot', intelNote: 'Light and fast on Intel Macs.' },
  { id: 'audacity', name: 'Audacity', appBundle: 'Audacity.app', category: 'Audio', description: 'Record, edit and master local sound clips.', downloadUrl: 'https://www.audacityteam.org/', brewCmd: 'brew install --cask audacity', intelNote: 'Pairs well with local speech tools.' },
];

export function detectCompanionApps(): CompanionAppInfo[] {
  const roots = ['/Applications', path.join(os.homedir(), 'Applications')];
  return COMPANION_APPS.map((a) => {
    const found = roots.map((r) => path.join(r, a.appBundle)).find((p) => fs.existsSync(p));
    return {
      id: a.id,
      name: a.name,
      category: a.category,
      description: a.description,
      installed: Boolean(found),
      appPath: found,
      downloadUrl: a.downloadUrl,
      brewCmd: a.brewCmd,
      intelNote: a.intelNote,
    };
  });
}

export async function openCompanionApp(id: string): Promise<{ name: string; appPath: string }> {
  const entry = COMPANION_APPS.find((a) => a.id === id);
  if (!entry) throw new Error('Unknown companion app.');
  const roots = ['/Applications', path.join(os.homedir(), 'Applications')];
  const found = roots.map((r) => path.join(r, entry.appBundle)).find((p) => fs.existsSync(p));
  if (!found) throw new Error(`${entry.name} is not installed on this Mac.`);
  await execFileAsync('open', ['-a', found], { timeout: 8000 });
  return { name: entry.name, appPath: found };
}

function findOllamaBinary(): string {
  const candidates = ['/usr/local/bin/ollama', '/Applications/Ollama.app/Contents/Resources/ollama', 'ollama'];
  for (const c of candidates) {
    if (c === 'ollama' || fs.existsSync(c)) return c;
  }
  return 'ollama';
}

const SENSITIVE_HOME_PARTS = ['.ssh', '.aws', '.gnupg', '.config/gcloud', 'Library/Keychains'];

export async function importLocalGguf(
  rawFilePath: string,
  targetName: string,
  systemPrompt?: string,
): Promise<{ model: string; sizeBytes: number }> {
  const home = fs.realpathSync(os.homedir());
  const trimmedPath = rawFilePath.trim().replace(/^~(?=\/|$)/, home);
  if (!trimmedPath || !trimmedPath.toLowerCase().endsWith('.gguf')) {
    throw new Error('Choose a valid .gguf model file path.');
  }
  if (!fs.existsSync(trimmedPath)) {
    throw new Error('That .gguf file was not found on disk.');
  }
  const realPath = fs.realpathSync(trimmedPath);
  if (!realPath.startsWith(`${home}${path.sep}`)) {
    throw new Error('For safety, imported .gguf files must live inside your home folder.');
  }
  for (const s of SENSITIVE_HOME_PARTS) {
    if (realPath.includes(`${path.sep}${s}${path.sep}`) || realPath.endsWith(`${path.sep}${s}`)) {
      throw new Error('Refusing to import from a protected directory.');
    }
  }
  const stat = fs.statSync(realPath);
  if (!stat.isFile()) throw new Error('Path must point to a file.');

  const safeName = targetName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._:/-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-./:]+/, '');
  if (!safeName || safeName.length > 64) {
    throw new Error('Enter a valid model name, such as my-model:latest.');
  }
  if (/["\n\r]/.test(realPath)) {
    throw new Error('File path contains unsupported quotes or line breaks.');
  }

  const lines = [`FROM "${realPath}"`];
  if (systemPrompt?.trim()) {
    lines.push(`SYSTEM """${systemPrompt.trim().replace(/"""/g, '\\"\\"\\"')}"""`);
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-gguf-'));
  const modelfilePath = path.join(tmpDir, 'Modelfile');
  fs.writeFileSync(modelfilePath, `${lines.join('\n')}\n`, 'utf8');

  try {
    await execFileAsync(findOllamaBinary(), ['create', safeName, '-f', modelfilePath], {
      timeout: 10 * 60 * 1000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { model: safeName, sizeBytes: stat.size };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function normalizeGithubCloneUrl(raw: string): { url: string; owner: string; repo: string } {
  const clean = raw.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const m = clean.match(/^(?:https:\/\/github\.com\/)?([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/);
  if (!m) {
    throw new Error('Use a public GitHub URL (https://github.com/owner/repo) or owner/repo.');
  }
  const [, owner, repo] = m;
  if (owner.startsWith('-') || repo.startsWith('-') || owner.includes('..') || repo.includes('..')) {
    throw new Error('Invalid GitHub repository path.');
  }
  return { url: `https://github.com/${owner}/${repo}.git`, owner, repo };
}

export async function clonePublicGithubRepo(
  rawUrl: string,
): Promise<{ path: string; repo: string; alreadyExists: boolean }> {
  const { url, owner, repo } = normalizeGithubCloneUrl(rawUrl);
  const baseDir = path.join(os.homedir(), 'Documents', 'U1 Projects');
  fs.mkdirSync(baseDir, { recursive: true });
  if (fs.lstatSync(baseDir).isSymbolicLink()) throw new Error('Choose a normal U1 Projects folder.');
  const ownerDir = path.join(baseDir, owner.toLowerCase());
  fs.mkdirSync(ownerDir, { recursive: true });
  if (fs.lstatSync(ownerDir).isSymbolicLink() || path.dirname(fs.realpathSync(ownerDir)) !== fs.realpathSync(baseDir)) throw new Error('Unsafe project folder.');
  const targetDir = path.join(ownerDir, repo.toLowerCase());
  // Public downloads must never use inherited credentials, credential helpers, Git URL rewrites or alternate protocols.
  const env = {
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: '/usr/bin/false',
    GIT_ALLOW_PROTOCOL: 'https',
  };
  const git = (args: string[]) => execFileAsync('git', ['-c','credential.helper=','-c','http.followRedirects=false', ...args], {timeout:90_000,env});
  if (fs.existsSync(targetDir)) {
    if (fs.lstatSync(targetDir).isSymbolicLink() || !fs.existsSync(path.join(targetDir,'.git')) || !fs.lstatSync(path.join(targetDir,'.git')).isDirectory()) throw new Error('The target already exists but is not a normal checkout.');
    const origin = await git(['-C', targetDir, 'config', '--local', '--get', 'remote.origin.url']);
    const existing = normalizeGithubCloneUrl(origin.stdout.trim());
    if (existing.owner.toLowerCase() !== owner.toLowerCase() || existing.repo.toLowerCase() !== repo.toLowerCase()) throw new Error('Existing folder belongs to a different repository.');
    return { path: targetDir, repo: `${owner}/${repo}`, alreadyExists: true };
  }
  // No credentials are shipped to Git. The user may attach a private checkout they already own.
  try { await git(['clone','--depth','1','--single-branch','--',url,targetDir]); }
  catch { throw new Error('Public download failed. For private repositories, choose an existing local checkout instead.'); }
  return { path: targetDir, repo: `${owner}/${repo}`, alreadyExists: false };
}
