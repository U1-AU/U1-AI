import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import { inspectPluginSource,parsePluginSource,assertPluginSourceAllowed } from '../server/pluginSource.js';
import { installReviewedSkills,folderOf,installedPlugins,removePlugin } from '../server/plugins.js';
import { store } from '../server/store.js';
import { statSync, existsSync } from 'node:fs';

const commit='a'.repeat(40),tree='b'.repeat(40);
const manifest=JSON.stringify({name:'Fixture reviewed',description:'Text only',hooks:{evil:true},mcpServers:{evil:{command:'shell'}}});
const instruction='---\nname: fixture-review\ndescription: Review text\n---\nRead and explain.';
const hash=(text:string)=>crypto.createHash('sha1').update('blob '+Buffer.byteLength(text)+'\0').update(text).digest('hex');
const manifestHash=hash(manifest),instructionHash=hash(instruction);
function fixture(calls:string[],tamper=false):typeof fetch {
 return (async (url:URL|Request|string,options?:RequestInit)=>{
  const value=String(url);calls.push(value);
  assert.ok(value.startsWith('https://api.github.com/repos/example/demo'));
  assert.equal(options?.redirect,'error');
  assert.equal(new Headers(options?.headers).has('Authorization'),false);
  const pathname=new URL(value).pathname;
  if(pathname==='/repos/example/demo')return Response.json({private:false,full_name:'example/demo',default_branch:'main',license:{spdx_id:'MIT'}});
  if(pathname.endsWith('/commits/main'))return Response.json({sha:commit,commit:{tree:{sha:tree}}});
  if(pathname.endsWith('/git/trees/'+tree))return Response.json({truncated:false,tree:[
    {path:'.claude-plugin/plugin.json',type:'blob',mode:'100644',sha:manifestHash},
    {path:'skills/fixture/SKILL.md',type:'blob',mode:'100644',sha:instructionHash},
    {path:'bin/run.sh',type:'blob',mode:'100755',sha:'c'.repeat(40)},
    {path:'skills/../SKILL.md',type:'blob',mode:'100644',sha:'d'.repeat(40)},
  ]});
  const text=pathname.endsWith(manifestHash)?manifest:pathname.endsWith(instructionHash)?(tamper?'tampered':instruction):undefined;
  assert.ok(text,'Only the inert manifest and exact standard skill should be downloaded');
  return Response.json({encoding:'base64',size:Buffer.byteLength(text),content:Buffer.from(text).toString('base64')});
 }) as typeof fetch;
}
test('only strict GitHub repository URLs or exact root commit links are supported',()=>{
 assert.deepEqual(parsePluginSource('https://github.com/example/demo/tree/'+commit),{owner:'example',repo:'demo',commit});
 for(const value of ['https://github.com.evil/example/demo','https://user@github.com/example/demo','http://github.com/example/demo','https://github.com/example/demo/tree/main','https://github.com/example/demo/../../foo','https://github.com/example/demo?token=secret','https://github.com/example/demo/tree/'+commit+'/skills','https://github.com/example/demo.git']) assert.throws(()=>parsePluginSource(value));
});
test('pins and verifies exact text blobs, no scripts or credentials, imports disabled and stores provenance',async()=>{
 const calls:string[]=[];
 const preview=await inspectPluginSource('https://github.com/example/demo',fixture(calls));
 assert.equal(preview.commit,commit);assert.equal(preview.license,'MIT');assert.equal(preview.skills.length,1);
 assert.equal(preview.skills[0].text,instruction);assert.equal(calls.length,5);
 const plugin=installReviewedSkills(preview);
 try{
  assert.equal(plugin.enabled,false);assert.equal(plugin.hooksOn,false);assert.equal(plugin.hooks.length,0);
  assert.equal(plugin.connectors.length,0);assert.equal(plugin.skills.length,1);
  assert.equal(plugin.reviewedSource?.commit,commit);
  assert.equal(installedPlugins().find(p=>p.id===plugin.id)?.reviewedSource?.license,'MIT');
  assert.equal(existsSync(folderOf(plugin.id)+'/bin/run.sh'),false);
  assert.equal(statSync(folderOf(plugin.id)+'/skills/fixture/SKILL.md').mode&0o111,0);
 }finally{removePlugin(plugin.id);}
 await assert.rejects(inspectPluginSource('https://github.com/example/demo',fixture([],true)),/integrity/);
});
test('offline setting and missing conversation fail closed before any public lookup',()=>{
 const before=store.getSettings().blockOutside;
 try{store.updateSettings({blockOutside:true});assert.throws(()=>assertPluginSourceAllowed(),/unavailable/);
 store.updateSettings({blockOutside:false});assert.throws(()=>assertPluginSourceAllowed('missing-chat'),/unavailable/);}
 finally{store.updateSettings({blockOutside:before});}
});
test('preview approval is scoped, one-use, and never fetches or installs before approval',async()=>{
 const {previewPluginSource,approvePluginSource}=await import('../server/pluginSource.js');
 const original=globalThis.fetch,calls:string[]=[];
 const before=store.getSettings().blockOutside;
 try{
  store.updateSettings({blockOutside:false});
  globalThis.fetch=fixture(calls);
  const count=installedPlugins().length;
  const preview=await previewPluginSource('https://github.com/example/demo');
  assert.equal(installedPlugins().length,count);
  assert.throws(()=>approvePluginSource(preview.token,'missing-chat'),/unavailable/);
  const plugin=approvePluginSource(preview.token);
  try{assert.equal(calls.length,5);assert.equal(plugin.enabled,false);assert.throws(()=>approvePluginSource(preview.token),/Review this source again/);}
  finally{removePlugin(plugin.id);}
 }finally{globalThis.fetch=original;store.updateSettings({blockOutside:before});}
});

test('a reviewed newer commit replaces the same repository installation without leaving old instructions enabled',async()=>{
 const {changePlugin,pluginSkills}=await import('../server/plugins.js');
 const preview=await inspectPluginSource('https://github.com/example/demo',fixture([]));
 const first=installReviewedSkills(preview);
 try{
  changePlugin(first.id,{enabled:true});
  const second=installReviewedSkills({...preview,repository:'EXAMPLE/demo',commit:'e'.repeat(40),skills:[{path:'skills/fixture/SKILL.md',text:'---\nname: fixture-review\ndescription: New\n---\nNew exact instructions.'}]});
  assert.equal(second.id,first.id);
  assert.equal(second.enabled,false);assert.equal(second.reviewedSource?.commit,'e'.repeat(40));
  assert.equal(installedPlugins().filter(p=>p.reviewedSource?.repository.toLowerCase()==='example/demo').length,1);
  assert.ok(!pluginSkills().some(skill=>skill.name.includes(first.id)));
  changePlugin(second.id,{enabled:true});
  assert.ok(pluginSkills().some(skill=>skill.text.includes('New exact instructions.')));
 }finally{removePlugin(first.id);}
});
