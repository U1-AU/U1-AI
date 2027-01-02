import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import type { EngineProvider, HardwareProfile, SystemTelemetry } from '../shared/types.js';

let cachedHardware: HardwareProfile | null = null;
let prevCpuTotals: { idle: number; total: number } | null = null;

function safeExec(cmd: string, args: string[], timeoutMs = 4000): string {
  try {
    return execFileSync(cmd, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/** The last answer of a system tool, asked again only when it is too old. The server never waits for one. */
const answers = new Map<string, { at: number; text: string; asking?: Promise<void> }>();

function recent(cmd: string, args: string[], maxAgeMs: number): Promise<void> | undefined {
  const id = [cmd, ...args].join(' ');
  const known = answers.get(id) ?? { at: 0, text: '' };
  answers.set(id, known);
  if (Date.now() - known.at < maxAgeMs) return undefined;
  known.asking ??= new Promise<void>((resolve) => {
    execFile(cmd, args, { encoding: 'utf8', timeout: 4000 }, (error, out) => {
      known.text = error ? '' : out.trim();
      known.at = Date.now();
      known.asking = undefined;
      resolve();
    });
  });
  return known.asking;
}
const lastAnswer = (cmd: string, ...args: string[]) => answers.get([cmd, ...args].join(' '))?.text ?? '';

/** Brings the measurements up to date. Memory moves quickly. Heat, power and storage don't. */
export async function measure(): Promise<void> {
  const mac = process.platform === 'darwin';
  await Promise.all([
    recent('df', ['-k', '/'], 60_000),
    mac && recent('vm_stat', [], 2_000),
    mac && recent('pmset', ['-g', 'therm'], 20_000),
    mac && recent('pmset', ['-g', 'batt'], 20_000),
  ]);
}

function getDiskStats(): { totalBytes: number; freeBytes: number } {
  const out = lastAnswer('df', '-k', '/') || safeExec('df', ['-k', '/']);
  const lines = out.split('\n');
  if (lines.length >= 2) {
    const parts = lines[1].trim().split(/\s+/);
    const totalKb = Number(parts[1]);
    const availKb = Number(parts[3]);
    if (Number.isFinite(totalKb) && Number.isFinite(availKb)) {
      return { totalBytes: totalKb * 1024, freeBytes: availKb * 1024 };
    }
  }
  // fs.statfs also works on Windows, where the Unix df command is unavailable.
  try { const stat=fs.statfsSync(os.homedir());return {totalBytes:Number(stat.blocks)*Number(stat.bsize),freeBytes:Number(stat.bavail)*Number(stat.bsize)}; } catch {}
  return { totalBytes: 0, freeBytes: 0 };
}

/** The model directory can be on another volume. A failed measurement is unknown, not zero. */
export function modelStorageFreeBytes(): number | undefined {
  try {
    const configured=process.env.OLLAMA_MODELS;
    if(configured&&!path.isAbsolute(configured))return undefined;
    const userModels=path.join(os.homedir(),'.ollama','models');
    const linuxModels='/usr/share/ollama/.ollama/models';
    const exists=(p:string)=>{try{return fs.statSync(p).isDirectory()}catch{return false}};
    const candidates=configured?[configured]:process.platform==='linux'
      ? [userModels,linuxModels].filter(exists) : [userModels].filter(exists);
    // Linux installations may use a system service; never assume its volume is the home directory.
    if(!candidates.length&&process.platform==='linux')return undefined;
    const modelPath=candidates[0]??path.join(os.homedir(),'.ollama');
    const location=exists(modelPath)?modelPath:configured?modelPath:os.homedir();
    if(candidates.length>1&&fs.statSync(candidates[0]).dev!==fs.statSync(candidates[1]).dev)return undefined;
    const stat=fs.statfsSync(location);
    const bytes=Number(stat.bavail)*Number(stat.bsize);
    return Number.isFinite(bytes)&&bytes>=0?bytes:undefined;
  } catch { return undefined; }
}

function parseGpus(): HardwareProfile['gpuSummary'] {
  if (process.platform !== 'darwin') {
    return safeExec('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader'])
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [name, vram = ''] = line.split(', ');
        return { name, vram, metal: '' };
      });
  }
  // It takes macOS seconds to list these, so U1 starts without them. See moreAboutMac.
  return [];
}

function readMacGpus(raw: string): HardwareProfile['gpuSummary'] {
  const gpus: HardwareProfile['gpuSummary'] = [];
  const blocks = raw.split(/Chipset Model:\s*/).slice(1);
  for (const block of blocks) {
    const lines = block.split('\n');
    const name = lines[0]?.trim() || 'Unknown GPU';
    const vramMatch = block.match(/VRAM \([^)]+\):\s*(.+)/);
    const metalMatch = block.match(/Metal Support:\s*(.+)/);
    const isDiscreteAmd = /AMD|Radeon/i.test(name);
    gpus.push({
      name,
      vram: vramMatch?.[1]?.trim() || 'Shared',
      metal: metalMatch?.[1]?.trim() || 'Unknown',
      note: isDiscreteAmd
        ? 'Intel macOS Ollama runs CPU-only; discrete AMD GPU is available to custom Vulkan/Metal builds.'
        : undefined,
    });
  }
  return gpus;
}

/** Adds what macOS is slow to tell, without holding up the server. */
function moreAboutMac(profile: HardwareProfile): void {
  const ask = (kind: string, use: (text: string) => void) => execFile('system_profiler', [kind], { encoding: 'utf8', timeout: 20_000 }, (error, out) => !error && use(out));
  ask('SPDisplaysDataType', (text) => (profile.gpuSummary = readMacGpus(text)));
  if (profile.modelName === profile.modelIdentifier) ask('SPHardwareDataType', (text) => (profile.modelName = text.match(/Model Name:\s*(.+)/)?.[1]?.trim() || profile.modelName));
}

export function getHardwareProfile(): HardwareProfile {
  if (cachedHardware) return { ...cachedHardware, modelStorageFreeBytes:modelStorageFreeBytes() };
  const disk = getDiskStats();
  const osName = safeExec('sw_vers', ['-productName']) || os.platform();
  const osVer = safeExec('sw_vers', ['-productVersion']) || os.release();
  const modelIdentifier = safeExec('sysctl', ['-n', 'hw.model']) || os.arch();
  const cpuBrand =
    safeExec('sysctl', ['-n', 'machdep.cpu.brand_string']) || os.cpus()[0]?.model || 'CPU';
  const physicalCoresRaw = Number(safeExec('sysctl', ['-n', 'hw.physicalcpu']));
  const cpuCores = Number.isFinite(physicalCoresRaw) && physicalCoresRaw > 0
    ? physicalCoresRaw
    : os.cpus().length;
  const modelName =
    modelIdentifier === 'MacBookPro16,1'
      ? 'MacBook Pro 16-inch (Intel)'
      : modelIdentifier;

  const gpus = parseGpus();
  const nvidia = process.platform === 'darwin' ? undefined : gpus[0];
  cachedHardware = {
    hostname: os.hostname(),
    modelIdentifier,
    modelName,
    arch: os.arch(),
    platform: os.platform(),
    osVersion: `${osName} ${osVer}`,
    cpuModel: cpuBrand,
    cpuCores,
    totalRamBytes: os.totalmem(),
    gpuSummary: gpus,
    diskTotalBytes: disk.totalBytes,
    diskFreeBytes: disk.freeBytes,
    modelStorageFreeBytes:modelStorageFreeBytes(),
    computer: {
      memoryGb: Math.round(os.totalmem() / 1024 ** 3),
      graphicsGb: nvidia && parseInt(nvidia.vram, 10) / 1024,
      // An Intel Mac has a graphics chip, but Ollama can't use it.
      fast: Boolean(nvidia) || (process.platform === 'darwin' && os.arch() === 'arm64'),
    },
  };
  if (process.platform === 'darwin') moreAboutMac(cachedHardware);
  return cachedHardware;
}

function getCpuPercent(): number {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    const t = cpu.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  if (!prevCpuTotals) {
    prevCpuTotals = { idle, total };
    const loadRatio = os.loadavg()[0] / Math.max(cpus.length, 1);
    return Math.min(100, Math.max(0, Math.round(loadRatio * 100)));
  }
  const diffIdle = idle - prevCpuTotals.idle;
  const diffTotal = total - prevCpuTotals.total;
  prevCpuTotals = { idle, total };
  if (diffTotal <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((1 - diffIdle / diffTotal) * 100)));
}

export function getMemory(): {
  used: number;
  free: number;
  active: number;
  wired: number;
  compressed: number;
} {
  const total = os.totalmem();
  if (process.platform !== 'darwin') {
    const free = os.freemem();
    return { used: total - free, free, active: total - free, wired: 0, compressed: 0 };
  }
  const raw = lastAnswer('vm_stat');
  if (!raw) {
    const free = os.freemem();
    return { used: total - free, free, active: total - free, wired: 0, compressed: 0 };
  }
  const pageSizeMatch = raw.match(/page size of (\d+) bytes/);
  const pageSize = pageSizeMatch ? Number(pageSizeMatch[1]) : 4096;
  const readPages = (label: string): number => {
    const m = raw.match(new RegExp(`${label}:\\s+(\\d+)\\.`));
    return m ? Number(m[1]) * pageSize : 0;
  };
  const active = readPages('Pages active');
  const wired = readPages('Pages wired down');
  const compressed = readPages('Pages occupied by compressor');
  const used = Math.min(total, active + wired + compressed);
  const free = Math.max(0, total - used);
  return { used, free, active, wired, compressed };
}

export function parseThermalSnapshot(thermRaw: string, battRaw: string): NonNullable<SystemTelemetry['thermal']> {
  const speedMatch = thermRaw.match(/CPU_Speed_Limit\s*=\s*(\d+)/);
  const schedMatch = thermRaw.match(/CPU_Scheduler_Limit\s*=\s*(\d+)/);
  const percent = (match: RegExpMatchArray | null) => {
    const value = match ? Number(match[1]) : undefined;
    return value !== undefined && value >= 0 && value <= 100 ? value : undefined;
  };
  const cpuSpeedLimit = percent(speedMatch);
  const cpuSchedulerLimit = percent(schedMatch);

  let thermalWarning: string | null = null;
  if (cpuSpeedLimit !== undefined && cpuSpeedLimit < 60) {
    thermalWarning = `The processor is slowed to ${cpuSpeedLimit}% because of heat or power. A lower workload may help.`;
  } else if (cpuSpeedLimit !== undefined && cpuSpeedLimit < 90) {
    thermalWarning = `The processor runs at ${cpuSpeedLimit}% because of heat or power.`;
  }

  const powerSource: 'AC' | 'Battery' | 'Unknown' = /AC Power/i.test(battRaw)
    ? 'AC'
    : /Battery Power/i.test(battRaw)
      ? 'Battery'
      : 'Unknown';
  const pctMatch = battRaw.match(/(\d+)%/);
  const batteryPercent = percent(pctMatch);

  return {
    cpuSpeedLimit,
    cpuSchedulerLimit,
    powerSource,
    batteryPercent,
    thermalWarning,
  };
}

export function getThermalSnapshot(): NonNullable<SystemTelemetry['thermal']> {
  return process.platform === 'darwin'
    ? parseThermalSnapshot(lastAnswer('pmset', '-g', 'therm'), lastAnswer('pmset', '-g', 'batt'))
    : parseThermalSnapshot('', '');
}

/** Cheap live inputs for the automatic optimiser; no extra shell commands while answering. */
export function deviceLoad(): import('../shared/workload.js').DeviceLoad {
  const thermal=getThermalSnapshot();
  return {totalMemoryBytes:os.totalmem(),freeMemoryBytes:os.freemem(),cores:os.availableParallelism(),powerSource:thermal.powerSource,cpuSpeedLimit:thermal.cpuSpeedLimit};
}

export function buildTelemetrySnapshot(engineInfo: {
  online: boolean;
  provider: EngineProvider;
  version?: string;
  runningModels: SystemTelemetry['runningModels'];
  lastOutside?: SystemTelemetry['lastOutside'];
}): SystemTelemetry {
  const mem = getMemory();
  const disk = getDiskStats();
  const [load1, load5] = os.loadavg();
  return {
    timestamp: Date.now(),
    cpuPercent: getCpuPercent(),
    loadAvg1m: Number(load1.toFixed(2)),
    loadAvg5m: Number(load5.toFixed(2)),
    ramTotalBytes: os.totalmem(),
    ramUsedBytes: mem.used,
    ramFreeBytes: mem.free,
    ramActiveBytes: mem.active,
    ramWiredBytes: mem.wired,
    ramCompressedBytes: mem.compressed,
    diskTotalBytes: disk.totalBytes,
    diskFreeBytes: disk.freeBytes,
    engineOnline: engineInfo.online,
    engineProvider: engineInfo.provider,
    engineVersion: engineInfo.version,
    runningModels: engineInfo.runningModels,
    thermal: getThermalSnapshot(),
    lastOutside: engineInfo.lastOutside,
  };
}
