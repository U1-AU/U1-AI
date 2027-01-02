import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { listStageReceipts, reclaimMissingStageReceipts, writeStageReceipt, discardFailedStage, MAX_STAGE_RECORDS } from './releaseStageRecords.js';

export interface MacDmgAsset { commit:string; arch:'x64'|'arm64'; assetId:number; name:string; size:number; digest:string; }
export interface StagedMacUpdate extends MacDmgAsset { id:string; file:string; }
type DownloadDeps = { fetcher?:typeof fetch; allowed:()=>boolean; quarantine:(file:string)=>Promise<void> };
const COMMIT = /^[a-f0-9]{40}$/;
const SHA = /^sha256:[a-f0-9]{64}$/;
const API = 'https://api.github.com/repos/U1-AU/U1-AI';
const CDN = new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com']);
const MAX_BYTES = 1_200_000_000;
const MAX_META = 1_500_000;
const ensureAllowed=(allowed:()=>boolean)=>{if(!allowed())throw new Error('Outside connections are blocked or the update was cancelled.');};

async function jsonBounded(response:Response):Promise<any> {
  if(!response.ok || !response.body) throw new Error('GitHub could not verify the release metadata.');
  const reader=response.body.getReader();
  let bytes=0; const pieces:Buffer[]=[];
  try {
    for(;;){const part=await reader.read();if(part.done)break; bytes+=part.value.length;if(bytes>MAX_META)throw new Error('GitHub release metadata was too large.');pieces.push(Buffer.from(part.value));}
    return JSON.parse(Buffer.concat(pieces).toString('utf8'));
  }finally{await reader.cancel().catch(()=>{});}
}

function validAsset(asset:MacDmgAsset):boolean {
 return COMMIT.test(asset.commit) && (asset.arch==='x64'||asset.arch==='arm64') &&
  asset.name===`U1-Ai-macos-${asset.arch}.dmg` && Number.isSafeInteger(asset.assetId) && asset.assetId>0 &&
  Number.isSafeInteger(asset.size) && asset.size>=512 && asset.size<=MAX_BYTES && SHA.test(asset.digest);
}

/** Resolve the rolling release again, never use a URL, digest, asset ID or size supplied by the UI. */
export async function locateMacDmg(local:{installed:string;arch:'x64'|'arm64'},expected:string,fetcher:typeof fetch=fetch):Promise<MacDmgAsset>{
 if(!COMMIT.test(local.installed)||!COMMIT.test(expected)||expected===local.installed)throw new Error('Choose a newer verified Mac release first.');
 const metadata=()=>({headers:{Accept:'application/vnd.github+json'},redirect:'error' as const,signal:AbortSignal.timeout(12000)});
 const release=await jsonBounded(await fetcher(API+'/releases/tags/latest',metadata()));
 const commits=typeof release.body==='string'?[...release.body.matchAll(/^Built from commit `([a-f0-9]{40})`\.$/gm)]:[];
 const name=`U1-Ai-macos-${local.arch}.dmg`;
 const candidates=Array.isArray(release.assets)?release.assets.filter((asset:any)=>asset?.name===name):[];
 const raw=candidates[0];
 const asset:MacDmgAsset={commit:expected,arch:local.arch,assetId:raw?.id,name,size:raw?.size,digest:raw?.digest};
 if(release.tag_name!=='latest'||release.draft!==false||release.prerelease!==false||commits.length!==1||commits[0][1]!==expected||
  candidates.length!==1||raw?.state!=='uploaded'||!validAsset(asset))throw new Error('GitHub has no complete matching release asset. Check for updates again.');
 const comparison=await jsonBounded(await fetcher(API+'/compare/'+local.installed+'...'+expected+'?per_page=1',metadata()));
 if(comparison.status!=='ahead'||comparison.behind_by!==0||!Number.isSafeInteger(comparison.ahead_by)||comparison.ahead_by<1||
  comparison.base_commit?.sha!==local.installed||comparison.merge_base_commit?.sha!==local.installed)throw new Error('GitHub could not confirm a forward update from this installed build.');
 return asset;
}

function stageRoot(root:string):string{
 const stat=fs.lstatSync(root);
 if(!stat.isDirectory()||stat.isSymbolicLink()||fs.realpathSync(root)!==root)throw new Error('The private update staging folder is unavailable.');
 return root;
}

async function download(asset:MacDmgAsset,deps:DownloadDeps,signal:AbortSignal):Promise<Response>{
 let address=API+'/releases/assets/'+asset.assetId;
 const fetcher=deps.fetcher??fetch;
 for(let i=0;i<=3;i++){
  ensureAllowed(deps.allowed);
  const response=await fetcher(address,{headers:{Accept:'application/octet-stream'},redirect:'manual',signal});
  if(response.status>=300&&response.status<400){
   await response.body?.cancel().catch(()=>{});
   const location=response.headers.get('location');
   let target:URL;
   try{target=new URL(location??'');}catch{throw new Error('Release download redirect was invalid.');}
   if(i===3||target.protocol!=='https:'||!CDN.has(target.hostname)||target.username||target.password||target.port||target.hash)throw new Error('Release download redirect was not a trusted GitHub asset host.');
   address=target.href;continue;
  }
  if(!response.ok||response.status!==200||!response.body)throw new Error('GitHub release download failed.');
  const contentLength=response.headers.get('content-length');
  if(contentLength!==null&&(!/^\d+$/.test(contentLength)||Number(contentLength)!==asset.size)){await response.body.cancel().catch(()=>{});throw new Error('The release size changed; check again.');}
  return response;
 }
 throw new Error('Too many release redirects.');
}

function sameFile(a:fs.Stats,b:fs.Stats){return a.isFile()&&b.isFile()&&a.nlink===1&&b.nlink===1&&a.dev===b.dev&&a.ino===b.ino;}
function checkedFd(file:string){
 const before=fs.lstatSync(file);if(!before.isFile()||before.nlink!==1)throw new Error('Verified archive was changed.');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0)|(fs.constants.O_NONBLOCK??0));
 const opened=fs.fstatSync(fd);
 if(!sameFile(before,opened)){fs.closeSync(fd);throw new Error('Verified archive was changed.');}
 return {fd,opened};
}

function checkedImage(fd:number,size:number){
 const trailer=Buffer.alloc(4);
 if(size<512||fs.readSync(fd,trailer,0,4,size-512)!==4||trailer.toString('ascii')!=='koly')throw new Error('The verified file is not a recognized Mac disk image.');
}

/** Only our newly created, private directory may be cleaned. Never mount, unzip, execute or replace anything here. */
export async function stageVerifiedDmg(root:string,asset:MacDmgAsset,deps:DownloadDeps):Promise<StagedMacUpdate>{
 ensureAllowed(deps.allowed);
 if(!validAsset(asset))throw new Error('Invalid Mac release asset.');
 root=stageRoot(root);
 const existing=listStageReceipts(root);
 reclaimMissingStageReceipts(root,existing.records);
 const retained=listStageReceipts(root);
 if(retained.incomplete||retained.records.length+retained.untracked>=MAX_STAGE_RECORDS)throw new Error('Too many retained updates. Move or remove old verified downloads yourself before downloading another.');
 const stats=fs.statfsSync(root);
 if(stats.bavail*stats.bsize<asset.size+32*1024*1024)throw new Error('Not enough free space for the verified update.');
 const dir=fs.mkdtempSync(path.join(root,'verified-update-'));fs.chmodSync(dir,0o700);
 const directoryIdentity=fs.lstatSync(dir,{bigint:true});
 const file=path.join(dir,asset.name);
 const id=crypto.randomUUID();
 const result={...asset,id,file};
 let fileIdentity:fs.Stats|undefined;
 let ready=false;
 const controller=new AbortController();
 const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(10*60_000)]);
 const watch=setInterval(()=>{try{ensureAllowed(deps.allowed);}catch{controller.abort(new Error('Outside connections were blocked.'));}},250);watch.unref();
 try{
  writeStageReceipt(root,result,'pending','pending');
  const response=await download(asset,deps,signal);
  const reader=response.body!.getReader();
  let fd:number|undefined;
  const hash=crypto.createHash('sha256'); let total=0;
  try{
   fd=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|(fs.constants.O_NOFOLLOW??0),0o600);
   fileIdentity=fs.fstatSync(fd);
   for(;;){
    ensureAllowed(deps.allowed);
    const block=await reader.read(); if(block.done)break;
    total+=block.value.length;if(total>asset.size||total>MAX_BYTES)throw new Error('The release exceeded its declared size.');
    hash.update(block.value);
    for(let offset=0;offset<block.value.length;){const n=fs.writeSync(fd,block.value,offset,block.value.length-offset);if(!n)throw new Error('The update could not be saved.');offset+=n;}
   }
   if(total!==asset.size)throw new Error('The release download was incomplete or the size changed.');
   if('sha256:'+hash.digest('hex')!==asset.digest)throw new Error('Release checksum mismatch; nothing was prepared.');
   fs.fsyncSync(fd);
  }finally{if(fd!==undefined)fs.closeSync(fd);await reader.cancel().catch(()=>{});}
  await verifyStagedDmg(root,result);
  ensureAllowed(deps.allowed);
  await deps.quarantine(file);
  await verifyStagedDmg(root,result);
  writeStageReceipt(root,result,'verified','pending');
  ready=true;
  return result;
 }finally{
  clearInterval(watch);controller.abort();
  if(!ready)discardFailedStage(root,result,directoryIdentity,fileIdentity);
 }
}

export async function verifyStagedDmg(root:string,result:StagedMacUpdate):Promise<void>{
 root=stageRoot(root);
 if(!validAsset(result)||!/^verified-update-[A-Za-z0-9]+$/.test(path.basename(path.dirname(result.file)))||path.dirname(path.dirname(result.file))!==root||
    path.basename(result.file)!==result.name||fs.realpathSync(path.dirname(result.file))!==path.dirname(result.file))throw new Error('Verified archive path changed.');
 const {fd,opened}=checkedFd(result.file);
 try{
  if(opened.size!==result.size)throw new Error('Verified archive size changed.');
  checkedImage(fd,opened.size);
  const hash=crypto.createHash('sha256');
  let position=0;
  // Asynchronous bounded reads keep the rest of U1 responsive while rechecking large files.
  const stream=fs.createReadStream(result.file,{fd,autoClose:false,start:0,end:opened.size-1,highWaterMark:1024*1024});
  for await(const chunk of stream){position+=chunk.length;hash.update(chunk);}
  const after=fs.fstatSync(fd);
  if(position!==opened.size||after.size!==opened.size||after.mtimeMs!==opened.mtimeMs||'sha256:'+hash.digest('hex')!==result.digest||!sameFile(opened,fs.lstatSync(result.file))||!sameFile(opened,after))throw new Error('Verified archive checksum changed.');
 }finally{fs.closeSync(fd);}
}
