import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { z } from 'zod';
import type { StagedMacUpdate } from './releaseDownload.js';

export type ReleaseHealth='pending'|'sent'|'failed'|'disabled';
export type ReleaseStageState='pending'|'verified'|'unavailable';
export interface ReleaseStageRecord extends StagedMacUpdate {
 state:ReleaseStageState; health:ReleaseHealth; at:number;
}
const RECEIPT='u1-update-receipt.json';
const STAGE_DIR=/^verified-update-[A-Za-z0-9]{6}$/;
const MAX_BYTES=8192;
const MAX_ROOT_ENTRIES=4096;
export const MAX_STAGE_RECORDS=64;
const schema=z.object({
 version:z.literal(1),id:z.string().uuid(),commit:z.string().regex(/^[a-f0-9]{40}$/),
 arch:z.enum(['x64','arm64']),assetId:z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
 name:z.string().max(80),size:z.number().int().min(512).max(1_200_000_000),
 digest:z.string().regex(/^sha256:[a-f0-9]{64}$/),
 directory:z.string().regex(STAGE_DIR),dev:z.string().regex(/^\d+$/),ino:z.string().regex(/^\d+$/),
 at:z.number().finite().int().nonnegative(),state:z.enum(['pending','verified','unavailable']),
 health:z.enum(['pending','sent','failed','disabled']),
}).strict().refine(r=>r.name===`U1-Ai-macos-${r.arch}.dmg`);
type Receipt=z.infer<typeof schema>;

function canonicalRoot(root:string):void{
 const st=fs.lstatSync(root);
 if(!st.isDirectory()||st.isSymbolicLink()||fs.realpathSync(root)!==root)throw new Error('The private update staging folder is unavailable.');
}
function directory(root:string,dir:string){
 canonicalRoot(root);
 if(path.dirname(dir)!==root||!STAGE_DIR.test(path.basename(dir))||fs.realpathSync(dir)!==dir)throw new Error('The update staging path changed.');
 const st=fs.lstatSync(dir,{bigint:true});
 if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077n)!==0n)throw new Error('The update staging folder is not private.');
 return st;
}
function safeReceipt(file:string){
 const st=fs.lstatSync(file);
 if(!st.isFile()||st.nlink!==1||st.size>MAX_BYTES||(st.mode&0o077)!==0)throw new Error('The update receipt is not a private regular file.');
 return st;
}
function sameIdentity(a:fs.Stats,b:fs.Stats){return a.dev===b.dev&&a.ino===b.ino&&a.nlink===1&&b.nlink===1&&a.isFile()&&b.isFile();}
function readReceipt(root:string,dir:string):Receipt{
 const identity=directory(root,dir),file=path.join(dir,RECEIPT);
 const before=safeReceipt(file);
 const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0)|(fs.constants.O_NONBLOCK??0));
 try{
  const st=fs.fstatSync(fd);
  if(!sameIdentity(before,st)||st.size>MAX_BYTES)throw new Error('The update receipt changed.');
  const bytes=Buffer.alloc(st.size);const length=fs.readSync(fd,bytes,0,bytes.length,0);
  if(length!==st.size||!sameIdentity(st,safeReceipt(file)))throw new Error('The update receipt changed.');
  const r=schema.parse(JSON.parse(bytes.toString('utf8')));
  if(r.directory!==path.basename(dir)||r.dev!==String(identity.dev)||r.ino!==String(identity.ino))throw new Error('The update receipt no longer belongs to this directory.');
  return r;
 }finally{fs.closeSync(fd);}
}
function toRecord(root:string,r:Receipt):ReleaseStageRecord{
 const {version,directory,dev,ino,...record}=r;
 return {...record,file:path.join(root,directory,r.name)};
}
function sameStage(a:StagedMacUpdate,b:StagedMacUpdate){
 return a.id===b.id&&a.commit===b.commit&&a.arch===b.arch&&a.assetId===b.assetId&&a.name===b.name&&a.size===b.size&&a.digest===b.digest&&a.file===b.file;
}

/** A durable pending receipt precedes bytes; only the checksum verifier may promote it. No external paths are serialized. */
export function writeStageReceipt(root:string,stage:StagedMacUpdate,state:ReleaseStageState,health:ReleaseHealth):ReleaseStageRecord{
 const dir=path.dirname(stage.file),identity=directory(root,dir);
 if(path.basename(stage.file)!==stage.name)throw new Error('Invalid staged installer filename.');
 const file=path.join(dir,RECEIPT);
 let existing:Receipt|undefined;
 try{safeReceipt(file);existing=readReceipt(root,dir);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
 if(existing&&!sameStage(toRecord(root,existing),stage))throw new Error('The update receipt belongs to a different installer.');
 if(!existing&&state!=='pending')throw new Error('A new update must first have a pending receipt.');
 const receipt=schema.parse({version:1,id:stage.id,commit:stage.commit,arch:stage.arch,assetId:stage.assetId,name:stage.name,size:stage.size,digest:stage.digest,directory:path.basename(dir),dev:String(identity.dev),ino:String(identity.ino),at:existing?.at??Date.now(),state,health});
 const temp=path.join(dir,'.receipt-'+crypto.randomUUID()+'.tmp');
 const fd=fs.openSync(temp,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|(fs.constants.O_NOFOLLOW??0),0o600);
 try{fs.writeFileSync(fd,JSON.stringify(receipt));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
 try{
  const current=directory(root,dir);
  if(current.dev!==identity.dev||current.ino!==identity.ino)throw new Error('The staging directory changed.');
  if(existing){const latest=readReceipt(root,dir);if(JSON.stringify(latest)!==JSON.stringify(existing))throw new Error('The update receipt changed.');}
  else{try{fs.lstatSync(file);throw new Error('An update receipt appeared unexpectedly.');}catch(err){if((err as NodeJS.ErrnoException).code!=='ENOENT')throw err;}}
  fs.renameSync(temp,file);
 }finally{try{fs.unlinkSync(temp);}catch{/* only the temporary receipt name this operation created */}}
 return toRecord(root,receipt);
}

export function stageRecordAvailable(root:string,r:ReleaseStageRecord):boolean{
 if(r.state!=='verified')return false;
 try{
  const dir=path.dirname(r.file);directory(root,dir);
  const st=fs.lstatSync(r.file);
  return fs.realpathSync(r.file)===r.file&&st.isFile()&&st.nlink===1&&st.size===r.size;
 }catch{return false;}
}

/** Bounded enumeration of only U1 staging receipts; no unrelated files, aliases or arbitrary receipts are loaded. */
export function listStageReceipts(root:string):{records:ReleaseStageRecord[];untracked:number;incomplete:boolean}{
 canonicalRoot(root);
 const records:ReleaseStageRecord[]=[];let untracked=0,visited=0,incomplete=false,stages=0;
 const listing=fs.opendirSync(root);
 try{
  for(;;){
   if(visited>=MAX_ROOT_ENTRIES){incomplete=true;break;}
   const entry=listing.readSync();if(!entry)break;visited++;
   if(!STAGE_DIR.test(entry.name))continue;
   stages++;
   if(stages>MAX_STAGE_RECORDS){incomplete=true;break;}
   if(!entry.isDirectory()||entry.isSymbolicLink()){untracked++;continue;}
   try{const receipt=readReceipt(root,path.join(root,entry.name));records.push(toRecord(root,receipt));}
   catch{untracked++;}
  }
 }finally{listing.closeSync();}
 return {records:records.sort((a,b)=>b.at-a.at||b.id.localeCompare(a.id)),untracked,incomplete};
}

/** Only an index record with the exact matching identity may be marked invalid. Never unlink a moved or edited installer. */
export function markStageUnavailable(root:string,r:ReleaseStageRecord):void{
 try{writeStageReceipt(root,r,'unavailable',r.health);}catch{/* preserve a replaced or inaccessible staging directory */}
}

/** Failure cleanup touches only our new receipt, own file inode and an empty own directory. */
export function discardFailedStage(root:string,stage:StagedMacUpdate,identity:fs.BigIntStats,fileIdentity:fs.Stats|undefined):void{
 try{
  const dir=path.dirname(stage.file),current=directory(root,dir);
  if(current.dev!==identity.dev||current.ino!==identity.ino)return;
  let receipt:Receipt|undefined;
  try{receipt=readReceipt(root,dir);}catch(err){if((err as NodeJS.ErrnoException).code!=='ENOENT')return;}
  if(receipt&&!sameStage(toRecord(root,receipt),stage))return;
  if(fileIdentity){
   try{const final=fs.lstatSync(stage.file);if(sameIdentity(fileIdentity,final))fs.unlinkSync(stage.file);}catch{/* never touch a replaced file */}
  }
  const listing=fs.opendirSync(dir);
  let onlyReceipt=false;try{onlyReceipt=listing.readSync()?.name===RECEIPT&&listing.readSync()===null;}finally{listing.closeSync();}
  if(receipt&&onlyReceipt){safeReceipt(path.join(dir,RECEIPT));fs.unlinkSync(path.join(dir,RECEIPT));}
  try{fs.rmdirSync(dir);}catch{/* user-created or changed files and their receipt stay reachable */}
 }catch{/* never clean a changed path */}
}

/** Reclaim only missing-installer receipts in otherwise empty app-owned staging directories. */
export function reclaimMissingStageReceipts(root:string,records:ReleaseStageRecord[]):void{
 for(const record of records){
  try{fs.lstatSync(record.file);continue;}catch(err){if((err as NodeJS.ErrnoException).code!=='ENOENT')continue;}
  try{const identity=directory(root,path.dirname(record.file));discardFailedStage(root,record,identity,undefined);}catch{/* moved directories are not touched */}
 }
}
