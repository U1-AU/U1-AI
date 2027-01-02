import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import express from 'express';
import {store} from '../server/store.js';
import {chatRoutes} from '../server/routes/chat.js';
import {turns} from '../server/answers.js';
import type {Conversation} from '../shared/types.js';

test('research approval resumes the exact scoped turn, with each new query independently reviewed',async t=>{
 const root=mkdtempSync(join(tmpdir(),'u1-web-continuation-'));
 const real=globalThis.fetch;
 const models:string[][]=[];
 let queries=0;
 t.mock.method(globalThis,'fetch',async(input:Parameters<typeof fetch>[0],init?:RequestInit)=>{
  const url=new URL(String(input));
  if(url.hostname==='lite.duckduckgo.com'){
   queries++;
   return new Response('<a rel="nofollow" class="result-link" href="https://example.org/">Fixture</a><td class="result-snippet">Example source.</td>');
  }
  if(url.pathname==='/api/ps')return Response.json({models:[]});
  if(url.pathname==='/api/chat'){
   const body=JSON.parse(String(init?.body));
   const names=(body.tools??[]).map((x:any)=>x.function.name);
   models.push(names);
   const message=names.includes('web_search')?{content:'',tool_calls:[{function:{name:'web_search',arguments:{query:'public weather'}}}]}:{content:'No web tools available.'};
   return new Response(JSON.stringify({message,done:true})+'\n');
  }
  throw Error('Unexpected network request: '+url);
 });
 const app=express();app.use(express.json(),chatRoutes);
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.on('listening',r));
 const base='http://127.0.0.1:'+(server.address() as {port:number}).port;
 const id=randomUUID();
 const conv:Conversation={id,title:'Fixture',model:'fixture',mode:'agent',workspacePath:root,pinned:false,messages:[],createdAt:1,updatedAt:1};
 store.saveConversation(conv);
 store.updateSettings({provider:'ollama',ollamaUrl:'http://127.0.0.1:14111',defaultModel:'fixture',contextLimit:8192,autoSwitchModels:false,webResearchEnabled:true,blockOutside:false,askBeforeRead:false});
 t.after(async()=>{await turns.stop(id);store.deleteConversation(id);server.closeAllConnections();server.close();rmSync(root,{recursive:true,force:true})});
 const post=async(path:string,body:object)=>{const res=await real(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(res.status,200);await res.text();};
 const pending=()=>store.getPendingApprovals().filter(p=>p.conversationId===id);
 await post('/api/chat/stream',{conversationId:id,content:'Inspect public weather in code mode',model:'fixture',mode:'agent',webResearch:true});
 assert.equal(pending().length,1);
 assert.equal(queries,0);
 await post('/api/approvals/'+pending()[0].id,{approved:true});
 assert.equal(queries,1);
 assert.ok(models.at(-1)?.includes('web_search'),'follow-up retains web tool');
 assert.equal(pending().length,1,'new query asks separately');
 store.updateSettings({webResearchEnabled:false});
 await post('/api/approvals/'+pending()[0].id,{approved:true});
 assert.equal(queries,1,'revoked consent must prevent an API request');
 assert.equal(models.at(-1)?.includes('web_search'),false);
 assert.equal(pending().length,0);
 store.updateSettings({webResearchEnabled:true});
 await post('/api/chat/stream',{conversationId:id,content:'Keep this turn local',model:'fixture',mode:'agent',webResearch:false});
 assert.equal(models.at(-1)?.includes('web_search'),false);
 assert.equal(pending().length,0);
 const projectId=randomUUID();
 store.updateSettings({projects:[{id:projectId,name:'Private fixture',instructions:'',localOnly:false}]});
 const current=store.getConversation(id)!;
 current.projectId=projectId;store.saveConversation(current);
 await post('/api/chat/stream',{conversationId:id,content:'Review the public weather',model:'fixture',mode:'agent',webResearch:true});
 assert.equal(pending().length,1);
 store.updateSettings({projects:[{id:projectId,name:'Private fixture',instructions:'',localOnly:true}]});
 await post('/api/approvals/'+pending()[0].id,{approved:true});
 assert.equal(queries,1,'new local-only restriction blocks the pending query');
 assert.equal(models.at(-1)?.includes('web_search'),false);
 assert.equal(pending().length,0);
});
