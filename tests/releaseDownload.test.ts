import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import test from 'node:test';
import { locateMacDmg, stageVerifiedDmg, verifyStagedDmg } from '../server/releaseDownload.js';

const old = 'a'.repeat(40), next = 'b'.repeat(40);
const image = Buffer.alloc(1024, 7); image.write('koly', image.length - 512, 'ascii');
const digest = 'sha256:' + crypto.createHash('sha256').update(image).digest('hex');
const asset = {id:42, name:'U1-Ai-macos-x64.dmg', state:'uploaded', size:image.length, digest};
const release = {tag_name:'latest',body:'Built from commit `'+next+'`.\n',draft:false,prerelease:false,assets:[asset]};
const compare = {status:'ahead',ahead_by:2,behind_by:0,base_commit:{sha:old},merge_base_commit:{sha:old}};
const info = {commit:next,arch:'x64' as const,assetId:42,name:asset.name,size:image.length,digest};
const response = (body: unknown) => Response.json(body);
function lookup(releaseData:unknown=release,comparison:unknown=compare):typeof fetch {
  return (async (input,init) => {
    assert.equal(init?.redirect,'error');
    if(String(input).includes('/releases/tags/latest')) return response(releaseData);
    assert.equal(String(input),`https://api.github.com/repos/U1-AU/U1-AI/compare/${old}...${next}?per_page=1`);
    return response(comparison);
  }) as typeof fetch;
}

test('exact verified architecture asset and forward-only release provenance are required',async()=>{
  assert.deepEqual(await locateMacDmg({installed:old,arch:'x64'},next,lookup()),info);
  await assert.rejects(locateMacDmg({installed:old,arch:'arm64'},next,lookup()), /complete|asset/i);
  await assert.rejects(locateMacDmg({installed:old,arch:'x64'},next,lookup({...release,assets:[asset,asset]})), /complete|asset/i);
  await assert.rejects(locateMacDmg({installed:old,arch:'x64'},next,lookup({...release,body:release.body+release.body})), /complete|release/i);
  await assert.rejects(locateMacDmg({installed:old,arch:'x64'},next,lookup(release,{...compare,status:'diverged'})), /forward|newer/i);
  await assert.rejects(locateMacDmg({installed:old,arch:'x64'},next,lookup({...release,assets:[{...asset,size:2e9}]})), /complete|asset/i);
});

function fixture(t:test.TestContext){
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'u1-stage-dmg-')));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return root;
}

test('bytes are streamed, digested and checked as a DMG; quarantine is applied before a prepared result is returned',async(t)=>{
 const root=fixture(t); let quarantined=false;
 const fetcher = (async (input,init)=>{
  assert.equal(init?.redirect,'manual');
  if (String(input).includes('api.github.com')) return new Response(null,{status:302,headers:{location:'https://release-assets.githubusercontent.com/a/signed?token=fixture'}});
  assert.equal(new URL(String(input)).hostname,'release-assets.githubusercontent.com');
  return new Response(image,{headers:{'Content-Length':String(image.length)}});
 }) as typeof fetch;
 const result=await stageVerifiedDmg(root,info,{fetcher,allowed:()=>true,quarantine:async p=>{assert.equal(fs.statSync(p).size,image.length);quarantined=true;}});
 assert.equal(quarantined,true);
 assert.equal(result.digest,digest);
 assert.equal(result.commit,next);
 assert.deepEqual(fs.readFileSync(result.file),image);
 await verifyStagedDmg(root,result);
 // A changed local file may not be revealed as a verified installer.
 const mutated=Buffer.from(image);mutated[10]^=1;fs.writeFileSync(result.file,mutated);
 await assert.rejects(verifyStagedDmg(root,result),/changed|checksum/i);
});

test('bad redirects, mismatched digests, size overruns and revoked consent leave no staged files', async t=>{
 const root=fixture(t);
 let calls=0;
 const blocked=(async()=>{calls++;return new Response(null,{status:302,headers:{location:'https://example.invalid/not-github'}});}) as typeof fetch;
 const quarantine=async()=>assert.fail('Unverified archive must not be marked ready');
 await assert.rejects(stageVerifiedDmg(root,info,{fetcher:blocked,allowed:()=>true,quarantine}),/redirect/i);
 assert.equal(calls,1);
 await assert.rejects(stageVerifiedDmg(root,info,{fetcher:(async()=>new Response(Buffer.alloc(image.length))) as typeof fetch,allowed:()=>true,quarantine}),/checksum|image/i);
 await assert.rejects(stageVerifiedDmg(root,info,{fetcher:(async()=>new Response(Buffer.alloc(image.length+1))) as typeof fetch,allowed:()=>true,quarantine}),/size/i);
 await assert.rejects(stageVerifiedDmg(root,info,{fetcher:blocked,allowed:()=>false,quarantine}),/blocked/i);
 assert.equal(calls,1);
 assert.deepEqual(fs.readdirSync(root),[]);
});

test('matching bytes that are not a DMG never become installable, and trusted redirects are bounded',async t=>{
 const root=fixture(t);
 const notImage=Buffer.alloc(1024,2);
 const otherDigest='sha256:'+crypto.createHash('sha256').update(notImage).digest('hex');
 const quarantine=async()=>assert.fail('Non-image archive cannot be marked ready');
 await assert.rejects(stageVerifiedDmg(root,{...info,digest:otherDigest},{fetcher:(async()=>new Response(notImage)) as typeof fetch,allowed:()=>true,quarantine}),/disk image/i);
 let redirects=0;
 const loop=(async()=>{redirects++;return new Response(null,{status:302,headers:{location:'https://release-assets.githubusercontent.com/synthetic-redirect'}});}) as typeof fetch;
 await assert.rejects(stageVerifiedDmg(root,info,{fetcher:loop,allowed:()=>true,quarantine}),/redirect/i);
 assert.equal(redirects,4);
 assert.deepEqual(fs.readdirSync(root),[]);
});
