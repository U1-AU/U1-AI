import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR, store } from './store.js';
import { SecretFile } from './secrets.js';
import { installedRelease } from './releaseCheck.js';
import { emergencyStop } from './trustCenter.js';

const CREDENTIAL_NAME='owner-release-credential.json';
const credentialFile=path.join(DATA_DIR,CREDENTIAL_NAME);
let credential=new SecretFile<{token?:string}>(credentialFile);
const TOKEN = /^github_pat_[A-Za-z0-9_]{20,500}$/;
const API = 'https://api.github.com';
const REPO_PATH = '/repos/U1-AU/U1-AI';
const CDN = new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com']);
const accessError = 'GitHub could not verify this release. Check the owner’s repository-only Contents: Read token and repository access.';
const allowed = () => !store.getSettings().blockOutside && !emergencyStop.isEngaged();

/** Only a regular, uniquely linked credential file in the real private directory may be read or discarded. */
function ownerCredentialEntry(directory:string){
 const file=path.join(directory,CREDENTIAL_NAME);
 let entry:fs.BigIntStats;
 try{entry=fs.lstatSync(file,{bigint:true});}
 catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw new Error('Owner credential file is unavailable.');}
 const root=fs.lstatSync(directory);
 if(!root.isDirectory()||root.isSymbolicLink()||fs.realpathSync(directory)!==directory||
  !entry.isFile()||entry.nlink!==1n||fs.realpathSync(file)!==file||
  (process.getuid&&entry.uid!==BigInt(process.getuid())))throw new Error('Unsafe owner credential file. It has been preserved.');
 return entry;
}

/** Explicit removal is different from replacement: corrupted or locked encrypted data need not be decrypted.
 * No shared Keychain item, unrelated file or directory is touched. */
export function discardOwnerCredentialAt(directory:string):void{
 const before=ownerCredentialEntry(directory);
 if(!before)return;
 const again=ownerCredentialEntry(directory);
 if(!again||again.dev!==before.dev||again.ino!==before.ino||again.nlink!==1n)throw new Error('Owner credential file changed. It has been preserved.');
 try{fs.unlinkSync(path.join(directory,CREDENTIAL_NAME));}
 catch{throw new Error('Could not remove the owner credential file.');}
}

export function ownerReleaseToken():string|undefined {
 if(!ownerCredentialEntry(DATA_DIR))return undefined;
 // Presence of an unreadable credential must NOT silently fall back to anonymous GitHub access.
 if(!secureStorageAvailable()||!credential.isLocked)throw new Error('Saved owner release access is unavailable. Unlock the installed Mac credential store or remove the owner token.');
 const token=credential.read().token;
 if(typeof token!=='string'||!TOKEN.test(token))throw new Error('Saved owner release access could not be unlocked. Remove or replace the token before checking.');
 return token;
}
export function ownerReleaseStatus(){
 try{return {configured:Boolean(ownerReleaseToken()),available:true};}
 catch{return {configured:true,available:false};}
}
function secureStorageAvailable(){
 const appSupport=path.join(os.homedir(),'Library','Application Support');
 try{return process.platform==='darwin' && Boolean(installedRelease(store.getProjectRoot())) && DATA_DIR.startsWith(appSupport+path.sep) && fs.existsSync('/usr/bin/security') && fs.realpathSync(DATA_DIR)===DATA_DIR;}catch{return false;}
}
export function saveOwnerReleaseToken(token:string){
 if(!TOKEN.test(token))throw new Error('Use a dedicated fine-grained GitHub personal access token with Contents: Read for U1-AU/U1-AI only.');
 if(!secureStorageAvailable())throw new Error('The installed Mac’s private Keychain-backed credential store must be available.');
 ownerCredentialEntry(DATA_DIR);
 credential.write({token});
 if(!credential.isLocked)throw new Error('Encrypted owner credential storage could not be verified.');
 return ownerReleaseStatus();
}
export function disconnectOwnerReleaseToken(){
 if(!secureStorageAvailable())throw new Error('The installed Mac’s private credential folder must be available to remove the token.');
 discardOwnerCredentialAt(DATA_DIR);
 // Clear cached decrypted data and encryption key without deleting the shared Keychain item.
 credential=new SecretFile<{token?:string}>(credentialFile);
 return ownerReleaseStatus();
}

/** Only exact GitHub release metadata, forward commit comparison and asset IDs receive the token. CDN gets no auth, ever.
 * Never infer a token from environment, git helpers, briefing or diagnostic credentials. */
export function createOwnerReleaseRequest(deps:{allowed:()=>boolean;token:()=>string|undefined;fetcher?:typeof fetch}):typeof fetch{
 const fetcher=deps.fetcher??fetch;
 const initialToken=deps.token();
 return async(input,init)=>{
  if(!deps.allowed())throw new Error('Outside connections are blocked or the update was cancelled.');
  if(initialToken!==deps.token())throw new Error('Owner release credentials changed. Check for updates again.');
  let url:URL;
  try{url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);}catch{throw new Error('Invalid release request.');}
  const safeArgs=!url.username&&!url.password&&!url.port&&!url.hash&&url.protocol==='https:';
  const suffix=url.pathname.slice(REPO_PATH.length);
  const apiPath=url.origin===API && url.pathname.startsWith(REPO_PATH+'/') && (
    (suffix==='/releases/tags/latest'&&!url.search) ||
    (/^\/releases\/assets\/[1-9][0-9]{0,15}$/.test(suffix)&&!url.search) ||
    (/^\/compare\/[a-f0-9]{40}\.\.\.[a-f0-9]{40}$/.test(suffix)&&url.search==='?per_page=1')
  );
  const cdn=CDN.has(url.hostname);
  if(!safeArgs||(!apiPath&&!cdn)|| (init?.method && init.method!=='GET') || init?.body!==undefined && init.body!==null)throw new Error('Untrusted release request.');
  // Reconstruct headers, never propagate caller cookies, token, referer or unrelated headers.
  const binary=cdn||suffix.startsWith('/releases/assets/');
  const headers:Record<string,string>={Accept:binary?'application/octet-stream':'application/vnd.github+json'};
  if(apiPath){headers['X-GitHub-Api-Version']='2022-11-28';if(initialToken)headers.Authorization='Bearer '+initialToken;}
  let response:Response;
  try{response=await fetcher(url.href,{method:'GET',headers,redirect:binary?'manual':'error',signal:init?.signal??AbortSignal.timeout(12000),credentials:'omit',referrerPolicy:'no-referrer'});}
  catch{throw new Error('GitHub release request failed. Check the connection and try again.');}
  if(!deps.allowed()||initialToken!==deps.token()){await response.body?.cancel().catch(()=>{});throw new Error('Release access changed. Check for updates again.');}
  if(apiPath&&[401,403,404].includes(response.status)){await response.body?.cancel().catch(()=>{});throw new Error(accessError);}
  return response;
 };
}
export function ownerReleaseSession(){
 const initial=ownerReleaseToken();
 const permitted=()=>allowed()&&ownerReleaseToken()===initial;
 return {request:createOwnerReleaseRequest({allowed:permitted,token:ownerReleaseToken}),allowed:permitted};
}
export function ownerReleaseRequest(){return ownerReleaseSession().request;}
