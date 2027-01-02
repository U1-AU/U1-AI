// Resource compatibility estimate, not a quality, speed, safety or benchmark score.
import type { AppSettings, HardwareProfile, InstalledModel, ModelPerformanceStat } from './types.js';
import { runsOnline } from './models.js';
import { recommendedFor } from './recommended.js';

const GiB=1024**3;
const positive=(n:unknown): n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const nonnegative=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const gib=(b:number)=>`${(b/GiB).toFixed(1)} GiB`;
export type DeviceFitState='estimated'|'unknown'|'online'|'unsupported';
export interface DeviceFitResult {
  score:number|null;
  state:DeviceFitState;
  label:string;
  explanation:string;
  factors?: { memory:number; storage:number; compute:number };
}
export interface DeviceFitContext {
  hardware?:HardwareProfile|null;
  settings?:Pick<AppSettings,'provider'|'ollamaUrl'|'localApiUrl'>;
  engineOnline?:boolean;
  models?:InstalledModel[];
  observations?:ModelPerformanceStat[];
}
export interface DeviceFitModel {
  name:string;
  sizeBytes?:number;
  installed?:boolean;
  remote?:boolean;
}
function localEndpoint(input:string):boolean {
  try{const u=new URL(input);return ['http:','https:'].includes(u.protocol)&&
    ['localhost','127.0.0.1','[::1]'].includes(u.hostname)&&!u.username&&!u.password;
  }catch{return false;}
}
/** Only an omitted Ollama tag means :latest. Explicit tags, other runtimes and cloud IDs stay distinct. */
function ollamaTag(name:string):string {
  return name.lastIndexOf(':')>name.lastIndexOf('/')?name:name+':latest';
}
function noScore(state:'unknown'|'online',note:string):DeviceFitResult {
  return {score:null,state,label:state==='online'?'Online · no device score':'Compatibility unknown',explanation:note};
}

/** 60 memory points, 25 storage points, 15 compute/runtime points.
 * Weight size is actual installed inventory, exact distribution size, or reviewed
 * catalog size. We never turn parameters or a generic RAM guess into weight bytes.
 * RAM reserves at least 2 GiB plus 25% of total system memory; download leaves 5 GiB.
 * Explicit hard shortfalls cap the score even if other factors fit.
 */
export function deviceFit(context:DeviceFitContext|undefined, model:DeviceFitModel):DeviceFitResult {
  const models=context?.models;
  const inventory=models?.find(m=>m.name===model.name)??(context?.settings?.provider==='ollama'&&!runsOnline(model.name)
    ? models?.find(m=>ollamaTag(m.name)===ollamaTag(model.name)):undefined);
  if(model.remote||inventory?.cloud||inventory?.remote||runsOnline(model.name))return noScore('online','This model runs on another computer. Local RAM and disk cannot rate its compatibility; connection and account availability are separate.');
  const settings=context?.settings;
  if(!settings)return noScore('unknown','Local runtime and device measurements have not been loaded.');
  const endpoint=settings.provider==='ollama'?settings.ollamaUrl:settings.localApiUrl;
  if(endpoint&&!localEndpoint(endpoint))return noScore('online','This engine is configured on another computer. Its hardware is not measured by U1.');
  const installed=Boolean(inventory||model.installed);
  if(!endpoint||(!installed&&settings.provider!=='ollama'))return noScore('unknown','The local download runtime is not confirmed. Choose a compatible local engine first.');
  const hardware=context?.hardware;
  const ram=hardware?.totalRamBytes,cores=hardware?.cpuCores,arch=hardware?.arch;
  if(!positive(ram)||!positive(cores)||!arch)return noScore('unknown','RAM, processor or architecture measurements are missing; no numeric estimate is available.');
  if(!['x64','arm64'].includes(arch))return {score:0,state:'unsupported',label:'Compatibility 0/100',explanation:'The measured CPU architecture is not one of the supported x64/ARM64 local runtime targets.'};
  const curated=recommendedFor(model.name);
  // An installed model's missing reported size stays unknown, not a catalog assumption.
  const actual=inventory ? (positive(inventory.sizeBytes)?inventory.sizeBytes:undefined) : (positive(model.sizeBytes)?model.sizeBytes:undefined);
  const size=actual??(!installed&&curated?curated.sizeGb*1e9:undefined);
  if(!positive(size))return noScore('unknown','The exact model or quantization has no verified weight size. Parameters alone do not establish RAM or storage requirements.');
  const free=hardware?.modelStorageFreeBytes;
  if(!installed&&!nonnegative(free))return noScore('unknown','Free space on the local model storage volume has not been measured.');
  const memoryRequired=size+Math.max(2*GiB,size*.2);
  const ramBudget=ram*.75;
  const memory=Math.min(60,Math.max(0,Math.floor(60*ramBudget/memoryRequired)));
  const storage=installed?25:Math.min(25,Math.max(0,Math.floor(25*(free!-size)/(5*GiB))));
  const graphics=hardware?.computer;
  const gpuRoom=positive(graphics?.graphicsGb)&&graphics.graphicsGb*GiB>=memoryRequired;
  const unifiedAcceleration=graphics?.fast===true&&hardware?.platform==='darwin'&&arch==='arm64'&&memoryRequired<=ramBudget;
  const acceleration=gpuRoom||unifiedAcceleration;
  const corePoints=cores>=4?15:cores>=2?9:4;
  const compute=acceleration?15:Math.min(corePoints,size<=4*GiB?15:size<=10*GiB?8:4);
  const memoryShort=memoryRequired>ram, storageShort=!installed&&free!<size;
  const reserveShort=!installed&&free!<size+5*GiB;
  const score=Math.min(memory+storage+compute,memoryShort||storageShort?25:reserveShort?65:100);
  const observed=context?.observations?.find(x=>x.model===model.name&&positive(x.avgTokPerSec)&&positive(x.turns));
  const details=[
    'Estimated device compatibility only — not intelligence, speed, guaranteed performance, or safety. Actual context, workload and model storage configuration may change requirements.',
    `Memory ${memory}/60: ${gib(memoryRequired)} estimated weights/runtime versus ${gib(ram)} system RAM (25% reserved).`,
    installed?`Storage ${storage}/25: model already installed, no new weight download.`:`Storage ${storage}/25: ${gib(size)} weights plus 5 GiB reserve; ${gib(free!)} free on model volume.`,
    `Compute/runtime ${compute}/15: ${arch}, ${cores} CPU cores, ${acceleration?'reported accelerator memory sufficient':'CPU-first estimate; acceleration not confirmed for this model'}.`,
    actual?'Weight size from model metadata.':'Weight size from the reviewed catalog; exact downloads can vary.',
    `Local engine: ${context?.engineOnline===true?'reported online':context?.engineOnline===false?'offline — start it to use the model':'availability not checked here'}.`,
    ...(memoryShort?['Estimated memory demand exceeds physical RAM.']:[]),...(storageShort?['There is not enough verified storage to download it.']:[]),
    ...(observed?[`Recorded prior responses: ${observed.avgTokPerSec.toFixed(1)} tokens/s across ${observed.turns} turns (not part of this resource score).`]:[]),
  ];
  return {score,state:'estimated',label:`Compatibility ${score}/100`,explanation:details.join(' '),factors:{memory,storage,compute}};
}
