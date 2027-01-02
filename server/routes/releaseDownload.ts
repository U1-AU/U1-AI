import express from 'express';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import { DATA_DIR, store } from '../store.js';
import { installedRelease } from '../releaseCheck.js';
import { locateMacDmg, stageVerifiedDmg, verifyStagedDmg, type MacDmgAsset, type StagedMacUpdate } from '../releaseDownload.js';
import { listStageReceipts, markStageUnavailable, stageRecordAvailable, writeStageReceipt, type ReleaseHealth, type ReleaseStageRecord } from '../releaseStageRecords.js';
import { ownerReleaseRequest, ownerReleaseSession } from '../ownerReleaseAuth.js';
import { emergencyStop } from '../trustCenter.js';
import { publishUpdateHealth } from '../launchHealth.js';
import { preflightNativeRelease, type NativeEligibility } from '../nativeReleasePreflight.js';

const run=promisify(execFile);
const allowed=()=>!store.getSettings().blockOutside&&!emergencyStop.isEngaged();

function root(){
 const st=fs.lstatSync(DATA_DIR);
 if(!st.isDirectory()||st.isSymbolicLink())throw new Error('U1’s private data directory is unavailable.');
 return fs.realpathSync(DATA_DIR);
}
function installed(){
 if(process.platform!=='darwin')throw new Error('This verified download is only available in the packaged Mac app.');
 const local=installedRelease(store.getProjectRoot());
 if(!local)throw new Error('This Mac app has no verified release build stamp.');
 return local;
}
async function quarantine(file:string){
 const value='0081;'+Math.floor(Date.now()/1000).toString(16)+';U1 AI;'+crypto.randomUUID().toUpperCase();
 // Add quarantine on an API download, never clear it or weaken Gatekeeper.
 await run('/usr/bin/xattr',['-w','com.apple.quarantine',value,file],{timeout:5000});
 const check=await run('/usr/bin/xattr',['-p','com.apple.quarantine',file],{timeout:5000});
 if(check.stdout.trim()!==value)throw new Error('The download could not retain macOS security metadata.');
}
async function checkQuarantine(file:string){
 const {stdout}=await run('/usr/bin/xattr',['-p','com.apple.quarantine',file],{timeout:5000});
 if(!stdout.trim())throw new Error('The verified download no longer has its macOS security metadata.');
}

type Dependencies={
 root:()=>string; installed:()=>{installed:string;arch:'x64'|'arm64'}; allowed:()=>boolean;
 locate:(local:{installed:string;arch:'x64'|'arm64'},expected:string)=>Promise<MacDmgAsset>;
 stage:(folder:string,asset:MacDmgAsset)=>Promise<StagedMacUpdate>;
 verify:(folder:string,stage:StagedMacUpdate)=>Promise<void>;
 quarantine:(file:string)=>Promise<void>;
 reveal:(file:string)=>Promise<void>;
 preflight:(folder:string,stage:StagedMacUpdate,allowed:()=>boolean)=>Promise<NativeEligibility>;
 health:()=>Promise<{state:Exclude<ReleaseHealth,'pending'>}>;
};
const defaults:Dependencies={
 root,installed,allowed,
 locate:(local,expected)=>locateMacDmg(local,expected,ownerReleaseRequest()),
 stage:(folder,asset)=>{
  const session=ownerReleaseSession();
  return stageVerifiedDmg(folder,asset,{allowed:session.allowed,fetcher:session.request,quarantine});
 },
 verify:verifyStagedDmg,
 quarantine:checkQuarantine,
 reveal:async(file)=>{await run('/usr/bin/open',['-R',file],{timeout:5000});},
 preflight:(folder,stage,permitted)=>preflightNativeRelease(folder,stage,undefined,permitted),
 health:publishUpdateHealth,
};

/** Dependencies permit tests with synthetic archives, never installing or contacting real services. */
export function createReleaseDownloadRoutes(overrides:Partial<Dependencies>={}){
 const d={...defaults,...overrides};
 const router=express.Router();
 let busy=false;
 let lastError='';
 const records=()=>listStageReceipts(d.root());
 const status=()=>{
  const {records:all,untracked,incomplete}=records();
  const visible=all.map(r=>({...r,state:r.state==='verified'&&!stageRecordAvailable(d.root(),r)?'unavailable':r.state==='pending'&&!busy?'unavailable':r.state} as ReleaseStageRecord));
  return {prepared:visible.find(r=>r.state==='verified')??null,records:visible,busy,error:lastError,untracked,incomplete};
 };
 const sendStatus=(res:express.Response,code=200)=>{
  try{res.status(code).setHeader('Cache-Control','no-store').json(status());}
  catch{res.status(409).json({error:'The private prepared-update records are unavailable.',busy});}
 };
 router.get('/api/upkeep/mac-release/prepared',(_req,res)=>sendStatus(res));
 router.post('/api/upkeep/mac-release/prepare',async(req,res)=>{
  const choice=z.object({expected:z.string().regex(/^[a-f0-9]{40}$/),confirmed:z.literal(true)}).strict().safeParse(req.body);
  if(!choice.success){res.status(400).json({error:'Confirm the checked Mac release first.'});return;}
  if(!d.allowed()){res.status(409).json({error:'Outside connections are blocked.'});return;}
  if(busy){res.status(409).json({error:'Another update download is in progress.'});return;}
  busy=true;lastError='';
  try{
   const local=d.installed(),expected=choice.data.expected,folder=d.root();
   const asset=await d.locate(local,expected);
   let reused=false;
   for(const r of records().records){
    if(r.state!=='verified'||r.commit!==expected||r.digest!==asset.digest||r.assetId!==asset.assetId||r.size!==asset.size||r.arch!==asset.arch)continue;
    // Persistent receipts are not a substitute for current file integrity and quarantine.
    try{await d.verify(folder,r);await d.quarantine(r.file);reused=true;break;}
    catch{markStageUnavailable(folder,r);}
   }
   if(!reused){
    const stage=await d.stage(folder,asset);
    let health:ReleaseHealth='disabled';
    try{health=(await d.health()).state;}catch{health='failed';}
    try{writeStageReceipt(folder,stage,'verified',health);}catch{/* verified bytes remain recorded; a failed health status never undoes the download */}
   }
  }catch(error){lastError=error instanceof Error?error.message:'Mac release download failed.';}
  finally{busy=false;}
  sendStatus(res,lastError?409:200);
 });
 router.post('/api/upkeep/mac-release/reveal',async(req,res)=>{
  const choice=z.object({id:z.string().uuid()}).strict().safeParse(req.body);
  if(!choice.success){res.status(400).json({error:'This prepared update is not available.'});return;}
  if(busy){res.status(409).json({error:'Another update operation is in progress.'});return;}
  busy=true;lastError='';
  try{
   d.installed();
   const folder=d.root(),stage=records().records.find(r=>r.id===choice.data.id&&r.state==='verified');
   if(!stage)throw new Error('This prepared update is not available. Prepare a new verified download.');
   try{await d.verify(folder,stage);await d.quarantine(stage.file);}
   catch{markStageUnavailable(folder,stage);throw new Error('The prepared installer moved, changed or lost its security metadata. Prepare a new verified download.');}
   // A Finder failure is distinct from invalid bytes; keep a still-verified stage reachable.
   await d.reveal(stage.file);
  }catch(error){lastError=error instanceof Error?error.message:'The verified update cannot be revealed.';}
  finally{busy=false;}
  sendStatus(res,lastError?409:200);
 });
 // Explicit read-only inspection, never installation or app replacement.
 router.post('/api/upkeep/mac-release/preflight',async(req,res)=>{
  const choice=z.object({id:z.string().uuid(),confirmed:z.literal(true)}).strict().safeParse(req.body);
  if(!choice.success){res.status(400).json({error:'Confirm the prepared Mac update first.'});return;}
  if(!d.allowed()){res.status(409).json({error:'Outside connections are blocked. macOS signature assessment may contact Apple.'});return;}
  if(busy){res.status(409).json({error:'Another update operation is running.'});return;}
  busy=true;lastError='';
  let eligible:NativeEligibility|undefined;
  try{
   d.installed();
   const folder=d.root(),stage=records().records.find(r=>r.id===choice.data.id&&r.state==='verified');
   if(!stage)throw new Error('This prepared update is not available.');
   try{await d.verify(folder,stage);await d.quarantine(stage.file);}
   catch{markStageUnavailable(folder,stage);throw new Error('The prepared installer moved, changed or lost its security metadata. Prepare a new verified download.');}
   // Ad-hoc signature failure is not byte corruption. Keep the verified download.
   eligible=await d.preflight(folder,stage,d.allowed);
  }catch(error){lastError=error instanceof Error?error.message:'Native inspection failed.';}
  finally{busy=false;}
  if(eligible){res.setHeader('Cache-Control','no-store').json({eligible,...status()});}
  else sendStatus(res,409);
 });
 return router;
}

export const releaseDownloadRoutes=createReleaseDownloadRoutes();
