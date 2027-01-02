import fs from 'node:fs';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { DATA_DIR, store } from './store.js';
import { SecretFile, writePrivate } from './secrets.js';
import { getBuildInfo } from './updates.js';
import { emergencyStop } from './trustCenter.js';

const REPORT=path.join(DATA_DIR,'launch-health.json');
const credential=new SecretFile<{token?:string}>(path.join(DATA_DIR,'launch-health-github.json'));
const API='https://api.github.com/repos/U1-AU/U1-AI/issues';
const TITLE='U1 automatic launch diagnostics';
type SnapshotInput={buildId?:unknown;lagMs?:unknown;rendererErrors?:unknown;longTasks?:unknown;rendererSeen?:unknown;longTasksSeen?:unknown;serverErrors?:unknown;startupMs?:unknown};
export interface HealthReport { buildId:string; lagMs:number|null; rendererErrors:number|null; longTasks:number|null; serverErrors:number; startupMs:number|null; }
type PublishResult={state:'disabled'|'sent'|'failed';issue?:number};
type Saved={at:number;report:HealthReport;delivery:PublishResult};
const bounded=(value:unknown,max:number)=>typeof value==='number'&&Number.isFinite(value)&&value>=0?Math.min(max,Math.round(value*10)/10):null;
const count=(value:unknown)=>Math.floor(bounded(value,100000)??0);
export function buildLaunchReport(input:SnapshotInput):HealthReport {
 return {
  buildId:typeof input.buildId==='string'&&/^(?:\d{6,20}|[a-f0-9]{7,64})$/.test(input.buildId)?input.buildId:'unknown',
  lagMs:bounded(input.lagMs,60000),
  rendererErrors:input.rendererSeen===true?count(input.rendererErrors):null,
  longTasks:input.rendererSeen===true&&input.longTasksSeen!==false?count(input.longTasks):null,
  serverErrors:count(input.serverErrors),startupMs:bounded(input.startupMs,600000)
 };
}
const describe=(n:number|null)=>n===null?'not measured':String(n);
export function healthReportText(report:HealthReport):string {
 return ['Automated U1 launch health report (fixed numeric fields only).',
 'Build: '+report.buildId, 'Backend startup (ms): '+describe(report.startupMs), 'Event-loop delay p95 (ms): '+describe(report.lagMs), 'Renderer errors: '+describe(report.rendererErrors), 'Renderer long tasks: '+describe(report.longTasks),'Server uncaught exceptions observed: '+report.serverErrors,
 'Measurements identify symptoms, not confirmed defects. Review and reproduce before changing code.'].join('\n');
}
export async function publishLaunchReport(input:HealthReport, token:string|undefined, allowed:boolean, fetcher:typeof fetch=fetch, stillAllowed=()=>true):Promise<PublishResult>{
 if(!allowed||!token||!stillAllowed())return {state:'disabled'};
 // Rebuild for export from the allowlisted fields; never serialise caller-provided properties.
 const report=buildLaunchReport({...input,rendererSeen:input.rendererErrors!==null,longTasksSeen:input.longTasks!==null});
 const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'};
 const opts={headers,redirect:'error' as const,signal:AbortSignal.timeout(10000)};
 try{
  const response=await fetcher(API+'?state=open&per_page=100',{...opts,method:'GET'});
  if(!response.ok)return {state:'failed'};
  const list:unknown=await response.json();
  if(!Array.isArray(list))return {state:'failed'};
  const found=list.find(x=>x?.title===TITLE&&!x.pull_request&&Number.isSafeInteger(x.number)&&x.number>0);
  if(!stillAllowed())return {state:'disabled'};
  const body=healthReportText(report);
  const result=await fetcher(found?API+'/'+found.number+'/comments':API,{...opts,method:'POST',body:JSON.stringify(found?{body}:{title:TITLE,body})});
  if(!result.ok)return {state:'failed'};
  const json=await result.json() as {number?:unknown};
  const issue=found?.number??json?.number;
  return Number.isSafeInteger(issue)&&issue>0?{state:'sent',issue}:{state:'failed'};
 }catch{return {state:'failed'};}
}

export function readLaunchHealth():Saved|null {
 try{
  const st=fs.lstatSync(REPORT);if(!st.isFile()||st.nlink!==1||st.size>8192)return null;
  const x=JSON.parse(fs.readFileSync(REPORT,'utf8'));
  if(!Number.isFinite(x.at)||!x.report)return null;
  const report=buildLaunchReport({...x.report,rendererSeen:x.report.rendererErrors!==null,longTasksSeen:x.report.longTasks!==null});
  const state=x.delivery?.state;
  const delivery:PublishResult={state:state==='sent'||state==='failed'?state:'disabled',...(Number.isSafeInteger(x.delivery?.issue)&&x.delivery.issue>0?{issue:x.delivery.issue}:{})};
  return {at:x.at,report,delivery};
 }catch{return null;}
}
export const launchHealthConnection=()=>({configured:Boolean(credential.read().token),repository:'U1-AU/U1-AI',public:true});
export function configureLaunchHealth(token:string,consent:boolean){
 if(!consent||!/^github_pat_[A-Za-z0-9_]{20,300}$/.test(token))throw new Error('Confirm public reporting and provide a dedicated fine-grained GitHub token.');
 credential.write({token});return launchHealthConnection();
}
export function disconnectLaunchHealth(){credential.write({});return launchHealthConnection();}
let rendererSeen=false,longTasksSeen=false,rendererErrors=0,longTasks=0,serverErrors=0,started=false;
const lag=monitorEventLoopDelay({resolution:20});
let delivery:PublishResult={state:'disabled'};
let startupMs=0;
export function recordRendererHealth(type:'ready'|'error'|'longtask',amount=1){
 if(type==='ready')rendererSeen=true;
 if(type==='error'){rendererSeen=true;rendererErrors=count(rendererErrors+amount);}
 if(type==='longtask'){rendererSeen=true;longTasksSeen=true;longTasks=count(longTasks+amount);}
}
function sample(){return buildLaunchReport({buildId:getBuildInfo(store.getProjectRoot()).buildId,lagMs:lag.count>0?lag.percentile(95)/1e6:null,rendererSeen,longTasksSeen,rendererErrors,longTasks,serverErrors,startupMs});}
function save(report=sample()){try{writePrivate(REPORT,JSON.stringify({at:Date.now(),report,delivery} satisfies Saved));}catch{/* monitoring never interrupts chat */}}
export function startLaunchHealth(){
 if(started)return;started=true;startupMs=Math.round(process.uptime()*1000);lag.enable();
 process.on('uncaughtExceptionMonitor',()=>{serverErrors=count(serverErrors+1);save();});
 // Keep the previous session's numeric snapshot if available; no prior raw logs.
 const previous=readLaunchHealth()?.report;
 setTimeout(async()=>{
  const report=sample();save(report);
  const token=credential.read().token;
  const allowed=()=>!store.getSettings().blockOutside&&!emergencyStop.isEngaged()&&credential.read().token===token;
  // Initial current sample plus any previous session's residual symptom counts, not prompt content.
  const combine=(a:number|null,b:number|null)=>a===null&&b===null?null:Math.max(a??0,b??0);
  const overview=previous?{...report,rendererErrors:combine(report.rendererErrors,previous.rendererErrors),longTasks:combine(report.longTasks,previous.longTasks),serverErrors:Math.max(report.serverErrors,previous.serverErrors)}:report;
  delivery=await publishLaunchReport(overview,token,allowed(),fetch,allowed);save(report);
 },15000).unref();
 setInterval(()=>{save();lag.reset();},60000).unref();
}
export function healthBriefingSummary():string {
 const saved=readLaunchHealth();if(!saved)return 'Launch diagnostic report is not available yet.';
 return 'Launch health: backend delay p95 '+describe(saved.report.lagMs)+' ms; renderer errors '+describe(saved.report.rendererErrors)+'; long tasks '+describe(saved.report.longTasks)+'. GitHub report '+(saved.delivery.state==='sent'?'sent to issue #'+saved.delivery.issue:saved.delivery.state)+'. Symptoms require review, not automatic code changes.';
}

/** Updates reuse only the user's existing explicitly opted-in reporting connection and allowlisted saved metrics. */
export async function publishUpdateHealth():Promise<PublishResult>{
 const saved=readLaunchHealth();
 const token=credential.read().token;
 const allowed=()=>!store.getSettings().blockOutside&&!emergencyStop.isEngaged()&&credential.read().token===token;
 if(!saved||!token||!allowed())return {state:'disabled'};
 return publishLaunchReport(saved.report,token,allowed(),fetch,allowed);
}
