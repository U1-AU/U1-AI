import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { z } from 'zod';
import { runsOnline } from '../../shared/models.js';
import { supportsChat } from '../../shared/modelTags.js';
import type { AppSettings, InstalledModel, SetupReport } from '../../shared/types.js';
import { pickModels } from '../catalog.js';
import { checkEngineHealth, listInstalledModels } from '../providers.js';
import { DEFAULT_SETTINGS, store } from '../store.js';
import { downloadManager } from '../downloads.js';
import { STARTER_MODEL } from '../../shared/starterModel.js';
import { isReviewedStarter, localChatModels, modelStorageFreeBytes, starterEngine, starterStatus, verifyStarterManifest } from '../starterModel.js';
import { getHardwareProfile } from '../system.js';
import { getVoiceStatus } from '../voice.js';

const GB = 1024 ** 3;
const OLLAMA_APPS = ['/Applications/Ollama.app', path.join(os.homedir(), 'Applications/Ollama.app')];
const OLLAMA_COMMANDS = ['/usr/local/bin/ollama', '/opt/homebrew/bin/ollama', '/usr/bin/ollama'];
const ollamaApp = () => (process.platform === 'darwin' ? OLLAMA_APPS.find((app) => fs.existsSync(app)) : undefined);
// Official Windows desktop install location; never launch an arbitrary path automatically.
// https://docs.ollama.com/windows
const windowsOllamaInstalled = () => {
  const local=process.env.LOCALAPPDATA;
  return process.platform==='win32' && !!local && path.isAbsolute(local) &&
    ['ollama.exe','ollama app.exe'].some(name=>fs.existsSync(path.join(local,'Programs','Ollama',name)));
};

export function createSetupRoutes(deps: {
  resources?: () => {memoryBytes:number;freeBytes:number;arch:string};
  reviewManifest?: typeof verifyStarterManifest;
} = {}) {
const setupRoutes=express.Router();
const resources=deps.resources??(()=>({memoryBytes:os.totalmem(),freeBytes:modelStorageFreeBytes(),arch:process.arch}));
const reviewManifest=deps.reviewManifest??verifyStarterManifest;

function snapshot(settings: AppSettings, engineOnline: boolean, models?: InstalledModel[]) {
  return {
    settings, initialModel: DEFAULT_SETTINGS.defaultModel, hasChats: store.listConversations().length > 0,
    ...resources(),
    engineOnline, models, jobs: downloadManager.list(),
  };
}

async function readInventory(settings: AppSettings): Promise<{ online: boolean; models?: InstalledModel[] }> {
  const health = await checkEngineHealth(settings);
  if (!health.online) return {online:false};
  try { return {online:true,models:await listInstalledModels(settings)}; }
  catch { return {online:true}; } // An unconfirmed inventory must never look empty.
}

/** What U1 found on this computer, and what it suggests for it. */
setupRoutes.get('/api/setup', async (_req, res) => {
  const settings = store.getSettings();
  const hardware = getHardwareProfile();
  const inventory = await readInventory(settings);
  const computer = {
    name: hardware.modelName,
    chip: hardware.cpuModel,
    memoryGb: hardware.computer.memoryGb,
    graphics: hardware.gpuSummary.at(-1)?.name,
    freeGb: Math.floor((modelStorageFreeBytes() || hardware.diskFreeBytes) / GB),
    fast: hardware.computer.fast,
  };
  const report: SetupReport = {
    computer,
    ollama: inventory.online ? 'running' : ollamaApp() || windowsOllamaInstalled() || OLLAMA_COMMANDS.some((file) => fs.existsSync(file)) ? 'stopped' : 'missing',
    canOpenOllama: Boolean(ollamaApp()),
    voice: getVoiceStatus().available,
    installed: localChatModels(inventory.models ?? []).map((model) => model.name),
    ...pickModels(hardware.computer),
    parallel: computer.memoryGb >= 32 ? 2 : 1,
    starter: starterStatus(snapshot(settings,inventory.online,inventory.models)),
  };
  res.json(report);
});

let starterCheck: AbortController | undefined;

function stillFirstRun(engine: string): boolean {
  const settings = store.getSettings();
  return !settings.setupDone && settings.defaultModel === DEFAULT_SETTINGS.defaultModel &&
    starterEngine(settings) === engine && !store.listConversations().length;
}

async function probeLocal(settings: AppSettings, model: string, signal?: AbortSignal): Promise<number> {
  const engine = starterEngine(settings);
  if (!engine) throw new Error('The setup check requires Ollama running on this device.');
  const start = Date.now();
  const output = await fetch(new URL('/api/generate', engine), {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({model,prompt:'Reply with OK.',think:false,stream:false,
      options:{num_predict:16,num_ctx:2048,temperature:0},keep_alive:'2m'}),
    signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
    redirect:'error',
  });
  if (!output.ok) throw new Error();
  const result=z.object({response:z.string().max(4096),done:z.literal(true)}).safeParse(await output.json());
  if (!result.success || !result.data.response.trim()) throw new Error();
  return Date.now()-start;
}

/** Start only the reviewed model, through the same persistent download manager.
 * A first-run UI may start once; a failed/cancelled attempt requires a deliberate retry.
 * The local inference check is the final gate before selecting the model. */
setupRoutes.post('/api/setup/starter', async (req,res) => {
  const parsed=z.object({action:z.enum(['start','retry','activate','retry-check','cancel']),dailyChecks:z.boolean().optional()}).strict().safeParse(req.body);
  if(!parsed.success){res.status(400).json({error:'Invalid starter setup action.'});return;}
  const {action,dailyChecks}=parsed.data;
  const settings=store.getSettings(),engine=starterEngine(settings);
  const initialDailyChecks=settings.dailyChecks;
  if(action==='cancel'){
    starterCheck?.abort();
    if(!settings.setupDone) downloadManager.cancelStarter(STARTER_MODEL.id,engine);
    res.json({ok:true});return;
  }
  if(!engine||!stillFirstRun(engine)){res.status(409).json({error:'Your existing model choice is preserved. Automatic setup is only for a new local profile.'});return;}
  const inventory=await readInventory(settings);
  // The inventory request yields; re-read all the guard conditions and queue afterwards.
  const current=store.getSettings();
  const state=starterStatus(snapshot(current,inventory.online,inventory.models));
  if(!stillFirstRun(engine)){res.status(409).json({error:'Settings changed. Your current model was not changed.'});return;}
  if(action==='start'||action==='retry'){
    if(action==='start' && state.state==='downloading'){res.json({job:state.job});return;}
    const permitted=action==='start'?state.state==='available':state.retry&&(state.state==='failed'||state.state==='cancelled');
    if(!permitted){res.status(409).json({error:state.message});return;}
    try{
      const job=downloadManager.start(current,STARTER_MODEL.id,undefined,{engine,preflight:async(signal)=>{
        await reviewManifest(signal);
        const now=store.getSettings();
        if(!stillFirstRun(engine)||now.blockOutside) throw new Error('Automatic model setup was stopped.');
      }});
      res.status(202).json({job});
    }catch(error){res.status(409).json({error:error instanceof Error?error.message:'Model setup could not start.'});}
    return;
  }
  if((action==='activate'?state.state!=='downloaded':state.state!=='verification-failed')||!state.job){
    res.status(409).json({error:state.message});return;
  }
  if(starterCheck){res.status(409).json({error:'A local model check is already running.'});return;}
  const check=new AbortController();starterCheck=check;
  const startedAt=state.job.startedAt;
  try{
    // The downloaded exact-name model must match the review BEFORE any inference.
    if(!inventory.models?.some(isReviewedStarter))throw Error('The downloaded model identity could not be confirmed.');
    const elapsedMs=await probeLocal(current,STARTER_MODEL.id,check.signal);
    const fresh=await readInventory(current);
    const latest=starterStatus(snapshot(store.getSettings(),fresh.online,fresh.models));
    check.signal.throwIfAborted();
    if(!stillFirstRun(engine)||latest.job?.startedAt!==startedAt||latest.job.state!=='completed'||
       !['downloaded','verification-failed'].includes(latest.state)||!fresh.models?.some(isReviewedStarter)){
      res.status(409).json({error:'Setup or the model changed during the check. Your current selection was not changed.'});return;
    }
    // The initial everyday model runs one turn at a time, without thinking by default.
    // A person can enable thinking and change models later; no permissions or costs change.
    const updated=store.updateSettings({setupDone:true,defaultModel:STARTER_MODEL.id,maxParallelTurns:1,
      enableThinking:false,...(dailyChecks!==undefined&&store.getSettings().dailyChecks===initialDailyChecks?{dailyChecks}:{})});
    res.json({ok:true,settings:updated,elapsedMs});
  }catch{
    if(!check.signal.aborted)downloadManager.starterCheckFailed(STARTER_MODEL.id,startedAt,'The model could not complete its small local check. Retry or choose another model.');
    res.status(502).json({error:'The local model check did not finish. Your current model was not changed.'});
  }finally{if(starterCheck===check)starterCheck=undefined;}
});

setupRoutes.post('/api/setup/open-ollama', (_req, res) => {
  const app = ollamaApp();
  if (!app) {
    res.status(404).json({ error: 'The Ollama app was not found on this computer.' });
    return;
  }
  execFile('/usr/bin/open', ['-a', app], (error) => {
    if (error) res.status(500).json({ error: 'Ollama did not open. Open it from your Applications folder.' });
    else res.json({ ok: true });
  });
});

let probing = false;

/** Run a small synthetic prompt before setup activates an installed local Ollama model. */
setupRoutes.post('/api/setup/probe-model', async (req, res) => {
  const input = z.object({ model: z.string().trim().min(1).max(240) }).safeParse(req.body);
  if (!input.success || runsOnline(input.data.model)) {
    res.status(400).json({ error: 'Select an installed local model.' });
    return;
  }
  const settings = store.getSettings();
  const url = URL.parse(settings.ollamaUrl);
  if (settings.provider !== 'ollama' || !url || !['http:', 'https:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password) {
    res.status(400).json({ error: 'The setup check requires Ollama running on this device.' });
    return;
  }
  if (probing) {
    res.status(409).json({ error: 'A model check is already running.' });
    return;
  }
  probing = true;
  try {
    const model = (await listInstalledModels(settings)).find((entry) => entry.name === input.data.model);
    if (!model || model.remote || model.cloud || !supportsChat(model)) {
      res.status(409).json({ error: 'This model must be installed locally and support chat.' });
      return;
    }
    const elapsedMs = await probeLocal(settings, model.name);
    res.json({ ok: true, elapsedMs });
  } catch {
    res.status(502).json({ error: 'The model could not complete the local setup check. Your current model is still selected. Try again or choose a smaller model.' });
  } finally {
    probing = false;
  }
});

return setupRoutes;
}
export const setupRoutes=createSetupRoutes();
