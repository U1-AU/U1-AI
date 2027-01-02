import assert from 'node:assert/strict';
import test from 'node:test';
import {createOwnerReleaseRequest} from '../server/ownerReleaseAuth.js';
const base='https://api.github.com/repos/U1-AU/U1-AI';
const fixture='github_pat_SYNTHETIC_ONLY_NO_REAL_CREDENTIAL';
test('owner credential is confined to fixed API metadata, compare and binary asset requests',async()=>{
 const calls:{url:string;headers:Headers;redirect?:RequestRedirect}[]=[];
 const request=createOwnerReleaseRequest({allowed:()=>true,token:()=>fixture,fetcher:async(input,init)=>{
  calls.push({url:String(input),headers:new Headers(init?.headers),redirect:init?.redirect});
  return new Response('fixture',{status:200});
 }});
 await request(base+'/releases/tags/latest');
 await request(base+'/compare/'+'a'.repeat(40)+'...'+'b'.repeat(40)+'?per_page=1');
 await request(base+'/releases/assets/42');
 await request('https://release-assets.githubusercontent.com/fixture?signature=synthetic',{headers:{Authorization:'Bearer must-not-forward',Cookie:'secret'}});
 assert.equal(calls.length,4);
 assert.ok(calls.slice(0,3).every(c=>c.headers.get('Authorization')==='Bearer '+fixture));
 assert.equal(calls[2].headers.get('Accept'),'application/octet-stream');
 assert.equal(calls[2].redirect,'manual');
 assert.equal(calls[3].headers.get('Authorization'),null);
 assert.equal(calls[3].headers.get('Cookie'),null);
 assert.ok(calls.every(c=>!c.url.includes(fixture)));
});
test('wrong origin, repo, endpoint, method and query are blocked before network I/O',async()=>{
 let calls=0;
 const request=createOwnerReleaseRequest({allowed:()=>true,token:()=>fixture,fetcher:async()=>{calls++;return new Response()}});
 for(const url of ['https://example.com/',base+'-fake/releases/tags/latest',base+'/releases/assets/1?token=leak',base+'/contents',base+'/releases/assets/1/','http://release-assets.githubusercontent.com/file','https://release-assets.githubusercontent.com.evil/file'])await assert.rejects(()=>request(url),/Untrusted/);
 await assert.rejects(()=>request(base+'/releases/assets/1',{method:'POST'}),/Untrusted/);
 assert.equal(calls,0);
});
test('missing key permits public requests; revoked or changed key and blocked connection fail closed',async()=>{
 let value:string|undefined=fixture, permitted=true,calls=0;
 const deps={allowed:()=>permitted, token:()=>value,fetcher:async(_input:RequestInfo|URL,init?:RequestInit)=>{calls++;if(!value)assert.equal(new Headers(init?.headers).get('Authorization'),null);return new Response('',{status:value?401:200})}};
 const request=createOwnerReleaseRequest(deps);
 await assert.rejects(()=>request(base+'/releases/tags/latest'),/Contents: Read/);
 value=undefined;
 await assert.rejects(()=>request(base+'/releases/tags/latest'),/credentials changed/);
 assert.equal(calls,1);
 const publicRequest=createOwnerReleaseRequest(deps);
 assert.equal((await publicRequest(base+'/releases/tags/latest')).status,200);
 permitted=false;
 await assert.rejects(()=>publicRequest(base+'/releases/tags/latest'),/blocked/);
 assert.equal(calls,2);
});
test('fetch error messages cannot expose signed URLs or tokens',async()=>{
 const request=createOwnerReleaseRequest({allowed:()=>true,token:()=>fixture,fetcher:async()=>{throw new Error('Leaked '+fixture)}});
 await assert.rejects(()=>request(base+'/releases/tags/latest'),error=>error instanceof Error&&!error.message.includes(fixture));
});

test('private release metadata, forward comparison and signed redirect retain staged checksum and provenance',async(t)=>{
 const {locateMacDmg,stageVerifiedDmg,verifyStagedDmg}=await import('../server/releaseDownload.js');
 const {checkRelease}=await import('../server/releaseCheck.js');
 const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path'),crypto=await import('node:crypto');
 const root=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'u1-private-release-test-')));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const old='a'.repeat(40),next='b'.repeat(40);
 const image=Buffer.alloc(1024,7);image.write('koly',512,'ascii');
 const digest='sha256:'+crypto.createHash('sha256').update(image).digest('hex');
 const asset={id:42,name:'U1-Ai-macos-x64.dmg',state:'uploaded',size:image.length,digest};
 let auth=0,cdn=0;
 const request=createOwnerReleaseRequest({allowed:()=>true,token:()=>fixture,fetcher:async(input,init)=>{
  const url=new URL(String(input)),headers=new Headers(init?.headers);
  if(url.hostname==='release-assets.githubusercontent.com'){
   cdn++;assert.equal(headers.get('Authorization'),null);
   return new Response(image,{headers:{'Content-Length':String(image.length)}});
  }
  auth++;assert.equal(headers.get('Authorization'),'Bearer '+fixture);
  if(url.pathname.endsWith('/releases/tags/latest'))return Response.json({tag_name:'latest',body:'Built from commit `'+next+'`.\n',draft:false,prerelease:false,assets:[asset,{...asset,id:43,name:'U1-Ai-macos-x64.zip'}]});
  if(url.pathname.includes('/compare/'))return Response.json({status:'ahead',ahead_by:1,behind_by:0,base_commit:{sha:old},merge_base_commit:{sha:old}});
  assert.ok(url.pathname.endsWith('/releases/assets/42'));assert.equal(headers.get('Accept'),'application/octet-stream');assert.equal(init?.redirect,'manual');
  return new Response(null,{status:302,headers:{Location:'https://release-assets.githubusercontent.com/fixture?signed=synthetic'}});
 }});
 const local={installed:old,arch:'x64' as const};
 const check=await checkRelease(local,request);assert.equal(check.latest,next);
 const located=await locateMacDmg(local,next,request);
 let quarantined=false;
 const staged=await stageVerifiedDmg(root,located,{fetcher:request,allowed:()=>true,quarantine:async()=>{quarantined=true}});
 assert.equal(staged.digest,digest);assert.equal(staged.commit,next);assert.equal(quarantined,true);
 assert.deepEqual(fs.readFileSync(staged.file),image);await verifyStagedDmg(root,staged);
 assert.equal(auth,4);assert.equal(cdn,1);
});

test('unavailable persisted credential fails closed instead of falling back anonymously',async()=>{
 const {ownerReleaseStatus,ownerReleaseToken}=await import('../server/ownerReleaseAuth.js');
 const {DATA_DIR}=await import('../server/store.js');
 const fs=await import('node:fs'),path=await import('node:path');
 const file=path.join(DATA_DIR,'owner-release-credential.json');
 assert.equal(fs.existsSync(file),false);
 fs.writeFileSync(file,JSON.stringify({locked:1,data:'synthetic-unreadable'}),{mode:0o600});
 try{
  assert.deepEqual(ownerReleaseStatus(),{configured:true,available:false});
  assert.throws(()=>ownerReleaseToken(),/unavailable|unlocked/);
 }finally{fs.unlinkSync(file);}
 assert.deepEqual(ownerReleaseStatus(),{configured:false,available:true});
});
