import express from 'express';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import { DATA_DIR, store } from '../store.js';
import { installedRelease } from '../releaseCheck.js';
import { locateMacDmg, stageVerifiedDmg, verifyStagedDmg, type StagedMacUpdate } from '../releaseDownload.js';
import { emergencyStop } from '../trustCenter.js';
import { publishUpdateHealth } from '../launchHealth.js';

const run=promisify(execFile);
export const releaseDownloadRoutes=express.Router();
let prepared:StagedMacUpdate|undefined;
let health:'sent'|'disabled'|'failed'='disabled';
let busy=false;
const allowed=()=>!store.getSettings().blockOutside&&!emergencyStop.isEngaged();
const visible=()=>prepared?{id:prepared.id,commit:prepared.commit,arch:prepared.arch,digest:prepared.digest,size:prepared.size,name:prepared.name,file:prepared.file,health}:null;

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

releaseDownloadRoutes.get('/api/upkeep/mac-release/prepared',(_req,res)=>{
 res.setHeader('Cache-Control','no-store').json({prepared:visible(),busy});
});
releaseDownloadRoutes.post('/api/upkeep/mac-release/prepare',async(req,res)=>{
 const choice=z.object({expected:z.string().regex(/^[a-f0-9]{40}$/),confirmed:z.literal(true)}).strict().safeParse(req.body);
 if(!choice.success){res.status(400).json({error:'Confirm the checked Mac release first.'});return;}
 if(!allowed()){res.status(409).json({error:'Outside connections are blocked.'});return;}
 if(busy){res.status(409).json({error:'Another update download is in progress.'});return;}
 busy=true;
 try{
  const local=installed(), expected=choice.data.expected;
  if(prepared?.commit===expected){
   // Even a reused stage must still match current release metadata and the original bytes.
   const asset=await locateMacDmg(local,expected,async(input,init)=>{
    if(!allowed())throw new Error('Outside connections are blocked.');
    return fetch(input,init);
   });
   if(asset.digest===prepared.digest&&asset.assetId===prepared.assetId&&asset.size===prepared.size){
    await verifyStagedDmg(root(),prepared);res.json({prepared:visible()});return;
   }
   throw new Error('The published release changed. Recheck the latest Mac build.');
  }
  const asset=await locateMacDmg(local,expected,async(input,init)=>{
   if(!allowed())throw new Error('Outside connections are blocked.');
   return fetch(input,init);
  });
  const stage=await stageVerifiedDmg(root(),asset,{allowed,quarantine});
  prepared=stage;
  // Existing consent and fixed numeric fields only. A failed report cannot undo a verified download.
  health='disabled';
  try{health=(await publishUpdateHealth()).state;}catch{health='failed';}
  res.json({prepared:visible()});
 }catch(error){res.status(409).json({error:error instanceof Error?error.message:'Mac release download failed.'});}
 finally{busy=false;}
});

releaseDownloadRoutes.post('/api/upkeep/mac-release/reveal',async(req,res)=>{
 const choice=z.object({id:z.string().uuid()}).strict().safeParse(req.body);
 if(!choice.success||!prepared||prepared.id!==choice.data.id){res.status(404).json({error:'This prepared update is not available.'});return;}
 try{
  installed();
  const stage=prepared;
  await verifyStagedDmg(root(),stage);
  const {stdout}=await run('/usr/bin/xattr',['-p','com.apple.quarantine',stage.file],{timeout:5000});
  if(!stdout.trim())throw new Error('The verified download no longer has its macOS security metadata.');
  await run('/usr/bin/open',['-R',stage.file],{timeout:5000});
  res.json({ok:true});
 }catch(error){res.status(409).json({error:error instanceof Error?error.message:'The verified update cannot be revealed.'});}
});
