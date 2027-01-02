import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { verifyStagedDmg, type StagedMacUpdate } from './releaseDownload.js';

export type NativeInspector=(command:string,args:string[])=>Promise<{stdout:string;stderr:string}>;
const invoke=promisify(execFile);
/** Only system tools. No execution of the downloaded candidate, shell interpolation or PATH lookup. */
const nativeInspect:NativeInspector=async(command,args)=>invoke(command,args,{
 timeout:40_000,maxBuffer:1_000_000,encoding:'utf8',
 env:{HOME:os.homedir(),PATH:'/usr/bin:/bin:/usr/sbin:/sbin',LANG:'C',LC_ALL:'C'},
});

function exact(root:string,relative:string,file:boolean):string {
 const parts=relative.split('/');let current=root;
 for(let i=0;i<parts.length;i++){
  const part=parts[i];if(!part||part==='.'||part==='..')throw new Error('The app bundle path is invalid.');
  current=path.join(current,part);
  const stat=fs.lstatSync(current);
  if(stat.isSymbolicLink()||(i===parts.length-1&&file?(!stat.isFile()||stat.nlink!==1):!stat.isDirectory()))throw new Error('The app bundle contains an unexpected metadata alias.');
 }
 if(fs.realpathSync(current)!==current)throw new Error('The app bundle metadata does not resolve to the expected path.');
 return current;
}

function architecture(macho:string):'x64'|'arm64' {
 const fd=fs.openSync(macho,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0));
 try{
  const header=Buffer.alloc(8);
  if(fs.readSync(fd,header,0,8,0)!==8)throw new Error('The Mac executable has no recognized architecture.');
  const magic=header.readUInt32LE(0);
  const cpu=magic===0xfeedfacf?header.readUInt32LE(4):magic===0xcffaedfe?header.readUInt32BE(4):0;
  if(cpu===0x01000007)return 'x64';
  if(cpu===0x0100000c)return 'arm64';
  throw new Error('The Mac executable has no recognized architecture.');
 }finally{fs.closeSync(fd);}
}

export interface NativeEligibility {commit:string;buildId:string;arch:'x64'|'arm64';notarized:true}

/** Inspect the disk image read-only. An eligible result is not an installed app or a permission bypass. */
export async function preflightNativeRelease(root:string,stage:StagedMacUpdate,run:NativeInspector=nativeInspect,allowed=()=>true):Promise<NativeEligibility>{
 if(!allowed())throw new Error('Outside connections are blocked. macOS signature assessment may contact Apple.');
 if(run===nativeInspect&&process.platform!=='darwin')throw new Error('Mac release inspection requires macOS.');
 await verifyStagedDmg(root,stage);
 const quarantine=await run('/usr/bin/xattr',['-p','com.apple.quarantine',stage.file]);
 if(!quarantine.stdout.trim())throw new Error('The staged image has no macOS quarantine metadata.');
 const session=fs.mkdtempSync(path.join(root,'native-update-check-'));
 fs.chmodSync(session,0o700);
 const mount=path.join(session,'mount');fs.mkdirSync(mount,{mode:0o700});
 const attachment=path.join(session,'attachment.plist');
 let attached=false;
 let detached=false;
 try{
  // Unique private mount point; the app remains untouched and the mounted volume cannot be edited.
  const result=await run('/usr/bin/hdiutil',['attach','-readonly','-nobrowse','-noautoopen','-mountpoint',mount,'-plist',stage.file]);
  attached=true;
  fs.writeFileSync(attachment,result.stdout,{mode:0o600,flag:'wx'});
  const {stdout:json}=await run('/usr/bin/plutil',['-convert','json','-o','-',attachment]);
  const info=JSON.parse(json);
  const entities=Array.isArray(info?.['system-entities'])?info['system-entities']:[];
  const mounts=entities.filter((entry:{'mount-point'?:string})=>typeof entry?.['mount-point']==='string');
  if(mounts.length!==1||mounts[0]['mount-point']!==mount||fs.realpathSync(mount)!==mount)throw new Error('The Mac disk image did not mount at exactly the expected verification location.');
  const bundle=exact(mount,'U1 Ai.app',false);
  const plist=exact(bundle,'Contents/Info.plist',true);
  const binary=exact(bundle,'Contents/MacOS/Electron',true);
  const stampFile=exact(bundle,'Contents/Resources/app/build-stamp.json',true);
  const [id,exec]=await Promise.all([
   run('/usr/libexec/PlistBuddy',['-c','Print :CFBundleIdentifier',plist]),
   run('/usr/libexec/PlistBuddy',['-c','Print :CFBundleExecutable',plist]),
  ]);
  if(id.stdout.trim()!=='local.aether.studio'||exec.stdout.trim()!=='Electron')throw new Error('The disk image has a different application bundle identity.');
  if(architecture(binary)!==stage.arch)throw new Error('The Mac executable architecture does not match this release.');
  if(fs.statSync(stampFile).size>16_384)throw new Error('Unexpected embedded release provenance.');
  const stamp=JSON.parse(fs.readFileSync(stampFile,'utf8'));
  if(stamp?.kind!=='electron-release'||stamp.sourceCommit!==stage.commit||stamp.sourceDirty!==false||typeof stamp.buildId!=='string'||!/^[0-9]{6,20}$/.test(stamp.buildId))throw new Error('The embedded release provenance does not match GitHub.');
  await run('/usr/bin/codesign',['--verify','--deep','--strict',bundle]);
  const identity=await run('/usr/bin/codesign',['-dv','--verbose=4',bundle]);
  const detail=identity.stdout+'\n'+identity.stderr;
  if(!/^TeamIdentifier=[A-Z0-9]{10}$/m.test(detail)||!/^Authority=Developer ID Application: /m.test(detail))throw new Error('Automatic application requires a notarized Developer ID release; this download needs manual macOS review.');
  // Explicitly require Apple Gatekeeper to recognize the notarized Developer ID app.
  // A valid ad-hoc integrity signature is not sufficient for automatic execution.
  if(!allowed())throw new Error('Outside connections were blocked before macOS signature assessment.');
  let assessment;try{assessment=await run('/usr/sbin/spctl',['--assess','--type','execute','--verbose=4',bundle]);}
  catch{throw new Error('macOS did not approve the notarized app for automatic installation.');}
  if(!/^source=Notarized Developer ID\s*$/m.test(assessment.stdout+'\n'+assessment.stderr))throw new Error('macOS did not identify this as a notarized Developer ID app.');
  return {commit:stage.commit,buildId:stamp.buildId,arch:stage.arch,notarized:true};
 }finally{
  // Even a partially failed attach may have mounted something. Never force detach or recursively remove a mount.
  try{await run('/usr/bin/hdiutil',['detach',mount]);detached=true;}catch{/* If the volume remains, preserve its directory. */}
  try{fs.unlinkSync(attachment);}catch{}
  try{fs.rmdirSync(mount);fs.rmdirSync(session);}catch{}
  if(attached&&!detached)throw new Error('The verification disk image could not be detached safely. No app was installed.');
 }
}
