import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppSettings, DownloadJob, InstalledModel, StarterSetup } from '../shared/types.js';
import { STARTER_DISK_BYTES, STARTER_MODEL, STARTER_RAM_BYTES } from '../shared/starterModel.js';
import { supportsChat } from '../shared/modelTags.js';
import { runsOnline } from '../shared/models.js';

export function starterEngine(settings: Pick<AppSettings,'provider'|'ollamaUrl'>): string | undefined {
  const url = URL.parse(settings.ollamaUrl);
  if (settings.provider !== 'ollama' || !url || !['http:', 'https:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) return undefined;
  return url.origin;
}

export function modelStorageFreeBytes(): number {
  // Ollama normally uses the home volume. An explicitly configured model directory
  // must be measurable; never guess the free space of an unknown volume.
  try {
    const configured = process.env.OLLAMA_MODELS;
    if (configured && !path.isAbsolute(configured)) return 0;
    const folder = configured || os.homedir();
    const { bavail, bsize } = fs.statfsSync(folder);
    return Number(bavail) * Number(bsize);
  } catch { return 0; }
}

export function localChatModels(models: InstalledModel[]): InstalledModel[] {
  return models.filter(m => !m.cloud && !m.remote && !runsOnline(m.name) && supportsChat(m));
}
export function isReviewedStarter(model: InstalledModel): boolean {
  return model.name === STARTER_MODEL.id && !model.cloud && !model.remote && supportsChat(model) &&
    model.digest?.replace(/^sha256:/i,'').toLowerCase() === STARTER_MODEL.digest;
}

export interface StarterInputs {
  settings: AppSettings;
  initialModel: string;
  hasChats: boolean;
  memoryBytes: number;
  freeBytes: number;
  arch: string;
  engineOnline: boolean;
  models?: InstalledModel[]; // undefined means inventory could not be confirmed, not an empty device.
  jobs: DownloadJob[];
}

export function starterStatus(input: StarterInputs): StarterSetup {
  const { settings, jobs, models } = input;
  const job = jobs.find(j => j.id === STARTER_MODEL.id && j.purpose === 'starter');
  const other = jobs.some(j => j.state === 'downloading' && j !== job);
  const status = (state: StarterSetup['state'], message: string, retry = false): StarterSetup => ({
    model: STARTER_MODEL, state, message, retry, ...(job && { job }),
  });
  const engine = starterEngine(settings);
  if (settings.setupDone || input.hasChats || settings.defaultModel !== input.initialModel)
    return status('blocked','Automatic starter setup is only for a new profile. Existing model choices are preserved.');
  if (!engine) return status('blocked','Automatic setup requires Ollama on this computer, not a remote or cloud engine.');
  if (job && job.starterEngine !== engine)
    return status('blocked','The local engine changed. Review your model choice instead of continuing the previous download.');
  if (job?.state === 'downloading')
    return status('downloading',job.status);
  if (!input.engineOnline || !models)
    return status('blocked','Open or install the free Ollama engine first. If it is already open, refresh the check.');
  if (!['x64','arm64'].includes(input.arch) || input.memoryBytes < STARTER_RAM_BYTES)
    return status('blocked','This device needs at least 6 GiB of measurable RAM on x64 or ARM64 for the automatic starter.');
  const chat = localChatModels(models);
  const candidate = models.find(m => m.name === STARTER_MODEL.id);
  // A completed starter pull can be checked offline; no further registry request is made.
  if (job?.state === 'completed') {
    if (!candidate || !isReviewedStarter(candidate))
      return status('failed','The downloaded model does not match the reviewed local model identity. It was not activated.');
    if (chat.some(m => m.name !== STARTER_MODEL.id))
      return status('blocked','Another local chat model is available. Choose which model you want to use.');
    if (job.error) return status('verification-failed',job.error,true);
    return status('downloaded','Download complete. Checking the local model before using it.');
  }
  // Never replace an existing model, even if the same name has different weights.
  if (chat.length || candidate)
    return status('blocked','You already have a local model. Choose it below; U1 will not replace it.');
  if (!job && jobs.some(j=>j.id===STARTER_MODEL.id))
    return status('blocked','You already requested this model manually. Review the existing download instead.');
  if (settings.blockOutside) return status('blocked','Outside connections are blocked. No model will be downloaded.');
  if (!Number.isFinite(input.freeBytes) || input.freeBytes < STARTER_DISK_BYTES)
    return status('blocked','At least 7 GiB of verified free model storage is required, including space to spare.');
  if (other) return status('blocked','A different model download is running. Finish or stop it first.');
  if (job?.state === 'cancelled') return status('cancelled','Automatic download was cancelled or paused. Retry only when you choose to.',true);
  if (job?.state === 'failed') return job.error?.startsWith('The official model identity has changed')
    ? status('failed','The official model identity has changed. Review the model manually; no automatic download will be retried.')
    : status('failed','The model download did not finish. Check the connection and retry when ready.',true);
  return status('available','U1 will download this one free local model, then run a small local check.');
}

/** Pin the exact published manifest before requesting weights. No model data or personal input is sent. */
export async function verifyStarterManifest(signal: AbortSignal, read = fetch): Promise<void> {
  const response = await read(STARTER_MODEL.manifest,{
    headers:{ Accept:'application/vnd.docker.distribution.manifest.v2+json' },
    redirect:'error', signal:AbortSignal.any([signal,AbortSignal.timeout(12_000)]),
  });
  if (!response.ok || !response.body) throw new Error('The official model manifest could not be reached. Retry when online.');
  const hash = createHash('sha256');
  let total = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      const {value,done}=await reader.read();
      if (done) break;
      total += value.length;
      if (total > 64 * 1024) throw new Error('The model manifest was unexpectedly large.');
      hash.update(value);
    }
    if (hash.digest('hex') !== STARTER_MODEL.digest)
      throw new Error('The official model identity has changed. Review the model manually; it will not be installed automatically.');
  } finally { await reader.cancel().catch(()=>{}); }
}
