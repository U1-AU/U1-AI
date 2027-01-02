import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { preflightNativeRelease, type NativeInspector } from '../server/nativeReleasePreflight.js';
import type { StagedMacUpdate } from '../server/releaseDownload.js';

function fixture(t:test.TestContext, options:{wrongCommit?:boolean;wrongArch?:boolean;unsigned?:boolean;wrongIdentity?:boolean}={}){
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'u1-native-preflight-')));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const dir=fs.mkdtempSync(path.join(root,'verified-update-'));
 const image=Buffer.alloc(1024,1);image.write('koly',512,'ascii');
 const commit='c'.repeat(40);
 const stage:StagedMacUpdate={commit,arch:'x64',assetId:1,name:'U1-Ai-macos-x64.dmg',size:image.length,digest:'sha256:'+crypto.createHash('sha256').update(image).digest('hex'),id:crypto.randomUUID(),file:path.join(dir,'U1-Ai-macos-x64.dmg')};
 fs.writeFileSync(stage.file,image);
 const calls:string[]=[];
 let mount='';
 const run:NativeInspector=async(command,args)=>{
  calls.push(command+' '+args[0]);
  if(command==='/usr/bin/xattr')return {stdout:'0081;123456;U1 AI;fixture',stderr:''};
  if(command==='/usr/bin/hdiutil'&&args[0]==='attach'){
   assert.ok(args.includes('-readonly')&&args.includes('-nobrowse')&&args.includes('-noautoopen'));
   mount=args[args.indexOf('-mountpoint')+1];
   const app=path.join(mount,'U1 Ai.app','Contents');
   fs.mkdirSync(path.join(app,'MacOS'),{recursive:true});
   fs.mkdirSync(path.join(app,'Resources','app'),{recursive:true});
   fs.writeFileSync(path.join(app,'Info.plist'),'fixture');
   const macho=Buffer.alloc(8);macho.writeUInt32LE(0xfeedfacf,0);macho.writeUInt32LE(options.wrongArch?0x0100000c:0x01000007,4);
   fs.writeFileSync(path.join(app,'MacOS','Electron'),macho);
   fs.writeFileSync(path.join(app,'Resources','app','build-stamp.json'),JSON.stringify({kind:'electron-release',sourceCommit:options.wrongCommit?'d'.repeat(40):commit,sourceDirty:false,buildId:'123456789'}));
   return {stdout:'synthetic plist',stderr:''};
  }
  if(command==='/usr/bin/hdiutil'&&args[0]==='detach'){
   assert.equal(args[1],mount);
   fs.rmSync(path.join(mount,'U1 Ai.app'),{recursive:true,force:true});
   return {stdout:'',stderr:''};
  }
  if(command==='/usr/bin/plutil')return {stdout:JSON.stringify({'system-entities':[{'dev-entry':'/dev/disk21'},{'dev-entry':'/dev/disk21s1','mount-point':mount}]}),stderr:''};
  if(command==='/usr/libexec/PlistBuddy')return {stdout:args[1].includes('CFBundleIdentifier')?(options.wrongIdentity?'foreign.app':'local.aether.studio'):'Electron',stderr:''};
  if(command==='/usr/bin/codesign'&&args[0]==='--verify')return {stdout:'',stderr:''};
  if(command==='/usr/bin/codesign'&&args[0]==='-dv')return {stdout:'',stderr:options.unsigned?'TeamIdentifier=not set':'TeamIdentifier=ABCDEF1234\nAuthority=Developer ID Application: Synthetic Fixture'};
  if(command==='/usr/sbin/spctl')return {stdout:'',stderr:'accepted\nsource=Notarized Developer ID'};
  throw new Error('Unexpected OS operation '+command);
 };
 return {root,stage,run,calls};
}

test('native preflight mounts only the checksum-verified image read-only, verifies exact signed bundle then detaches, and never executes candidate code',async t=>{
 const f=fixture(t);
 const result=await preflightNativeRelease(f.root,f.stage,f.run);
 assert.equal(result.commit,f.stage.commit);
 await assert.rejects(preflightNativeRelease(f.root,f.stage,f.run,()=>false),/blocked/i);
 assert.equal(result.buildId,'123456789');
 assert.equal(result.notarized,true);
 assert.ok(f.calls.includes('/usr/sbin/spctl --assess'));
 assert.equal(f.calls.at(-1),'/usr/bin/hdiutil detach');
 assert.ok(!f.calls.some(x=>/open|launch|ditto|\bmv\b/.test(x)));
 assert.equal(fs.readdirSync(f.root).length,1);
});

test('wrong identity, arch, source commit and ad-hoc signing refuse native eligibility before any replacement',async t=>{
 for(const options of [{wrongIdentity:true},{wrongArch:true},{wrongCommit:true},{unsigned:true}]){
  const f=fixture(t,options);
  await assert.rejects(preflightNativeRelease(f.root,f.stage,f.run),/bundle|architecture|provenance|notarized/i);
  assert.equal(f.calls.at(-1),'/usr/bin/hdiutil detach');
  assert.equal(fs.readdirSync(f.root).length,1);
 }
});

// Hosted Mac acceptance of real OS inspection, without touching /Applications or launching an executable.
// An ad-hoc signed synthetic fixture must fail before any automatic installation is offered.
test('macOS native read-only inspection rejects an ad-hoc signed DMG', {skip: process.platform !== 'darwin', timeout:120_000},async t=>{
 const {execFileSync}=await import('node:child_process');
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'u1-native-dmg-proof-')));
 t.after(()=>{if(!fs.readdirSync(root).some(x=>x.startsWith('native-update-check-')))fs.rmSync(root,{recursive:true,force:true});});
 const source=path.join(root,'synthetic-source');
 const app=path.join(source,'U1 Ai.app');
 const contents=path.join(app,'Contents');
 fs.mkdirSync(path.join(contents,'MacOS'),{recursive:true});
 fs.mkdirSync(path.join(contents,'Resources','app'),{recursive:true});
 const binary=path.join(contents,'MacOS','Electron');
 const cpu=process.arch==='arm64'?'arm64':'x86_64';
 const archs=String(execFileSync('/usr/bin/lipo',['-archs','/usr/bin/true'])).trim().split(/\s+/);
 if(archs.length===1&&archs[0]===cpu)fs.copyFileSync('/usr/bin/true',binary);
 else execFileSync('/usr/bin/lipo',['-thin',cpu,'/usr/bin/true','-output',binary]);
 fs.chmodSync(binary,0o755);
 fs.writeFileSync(path.join(contents,'Info.plist'),`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>local.aether.studio</string><key>CFBundleName</key><string>U1 Ai</string><key>CFBundleExecutable</key><string>Electron</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>1</string></dict></plist>`);
 const commit='e'.repeat(40);
 fs.writeFileSync(path.join(contents,'Resources','app','build-stamp.json'),JSON.stringify({kind:'electron-release',sourceCommit:commit,sourceDirty:false,buildId:'123456789'}));
 execFileSync('/usr/bin/codesign',['--force','--deep','--sign','-',app],{stdio:'pipe'});
 execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',app],{stdio:'pipe'});
 const dir=fs.mkdtempSync(path.join(root,'verified-update-'));
 const arch=process.arch==='arm64'?'arm64':'x64';
 const name=`U1-Ai-macos-${arch}.dmg`;
 const file=path.join(dir,name);
 execFileSync('/usr/bin/hdiutil',['create','-volname','Synthetic U1 proof','-srcfolder',source,'-format','UDZO','-ov',file],{stdio:'pipe',timeout:60_000});
 execFileSync('/usr/bin/xattr',['-w','com.apple.quarantine','0081;123456;Synthetic U1;fixture',file]);
 const bytes=fs.readFileSync(file);
 const stage:StagedMacUpdate={commit,arch,assetId:1,name,size:bytes.length,digest:'sha256:'+crypto.createHash('sha256').update(bytes).digest('hex'),id:crypto.randomUUID(),file};
 await assert.rejects(preflightNativeRelease(root,stage),/notarized Developer ID/);
 assert.equal(fs.readdirSync(root).some(x=>x.startsWith('native-update-check-')),false,'Native verification failed to detach its temporary mount');
});
