import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterGithubProjects, githubPickerAction, githubProjectQuery } from '../shared/githubProjects.js';
import { listGithubProjects, githubProjectAccess } from '../server/githubProjects.js';
import { store } from '../server/store.js';
test('GitHub picker is explicit, local filtering and keyboard selection are deterministic',()=>{
  assert.equal(githubProjectQuery('GitHub'),'');
  assert.equal(githubProjectQuery('work on GitHub project U1-AU/U1-AI'),'u1-au/u1-ai');
  assert.equal(githubProjectQuery('What is GitHub?'),undefined);
  assert.equal(githubProjectQuery('GitHub should explain this concept'),undefined);
  assert.deepEqual(filterGithubProjects([{fullName:'Owner/Project',private:true,defaultBranch:'main'},{fullName:'Other/Project',private:false,defaultBranch:''}],'owner').map(r=>r.fullName),['Owner/Project']);
  assert.equal(githubPickerAction('ArrowDown',false,2),'next');
  assert.equal(githubPickerAction('ArrowUp',false,2),'previous');
  assert.equal(githubPickerAction('Enter',false,2),'select');
  assert.equal(githubPickerAction('Enter',true,2),undefined);
  assert.equal(githubPickerAction('Escape',false,0),'dismiss');
});
test('authorized listing never sends draft/query, dedupes full names and strips unneeded metadata',async()=>{
  const calls:string[]=[];
  const result = await listGithubProjects(true,'synthetic-token',async (url,init)=>{
    calls.push(String(url));
    assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer synthetic-token');
    assert.equal(init?.redirect,'error');
    return Response.json([{full_name:'Owner/Project',private:true,default_branch:'main',description:'secret fixture',clone_url:'https://example.com/secret'}, {full_name:'owner/project',private:true,default_branch:'main'}, {full_name:'Other/Project',private:false,default_branch:'main'}, {full_name:'bad/../malicious',private:false}]);
  });
  assert.equal(result.state,'connected');
  assert.equal(calls.length,1);
  assert.ok(calls[0].startsWith('https://api.github.com/user/repos?'));
  assert.doesNotMatch(calls[0],/token|secret|query/);
  assert.equal(result.repositories.length,2);
  assert.doesNotMatch(JSON.stringify(result),/secret|clone_url/);
});
test('blocked, disconnected, missing scope and failed credentials do not disclose repositories',async()=>{
  let calls=0;
  const mock:typeof fetch=async()=>{calls++;return new Response('',{status:401})};
  assert.equal((await listGithubProjects(false,'synthetic',mock)).state,'blocked');
  assert.equal((await listGithubProjects(true,undefined,mock)).state,'disconnected');
  assert.equal(calls,0);
  assert.equal(githubProjectAccess('unknown-fixture-id'),false);
  const settings=store.getSettings();
  try {store.updateSettings({blockOutside:true});assert.equal(githubProjectAccess(),false)} finally {store.updateSettings({blockOutside:settings.blockOutside})}
  assert.deepEqual(await listGithubProjects(true,'synthetic',mock),{state:'unavailable',repositories:[]});
});

test('public clone target is owner-qualified and inherited Git credentials are never passed',async(t)=>{
  const fs=await import('node:fs');const os=await import('node:os');const path=await import('node:path');
  const {clonePublicGithubRepo}=await import('../server/sources.js');
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'u1-github-picker-'));
  const oldHome=process.env.HOME, oldPath=process.env.PATH, oldToken=process.env.GITHUB_TOKEN;
  t.after(()=>{if(oldHome===undefined)delete process.env.HOME;else process.env.HOME=oldHome;if(oldPath===undefined)delete process.env.PATH;else process.env.PATH=oldPath;if(oldToken===undefined)delete process.env.GITHUB_TOKEN;else process.env.GITHUB_TOKEN=oldToken; fs.rmSync(home,{recursive:true,force:true})});
  process.env.HOME=home;
  process.env.PATH=home+':'+(oldPath??'');
  process.env.GITHUB_TOKEN='synthetic-never-forward';
  const log=path.join(home,'git-log');
  fs.writeFileSync(path.join(home,'git'),`#!/bin/sh
printf '%s\\n' "\$*" "\$GITHUB_TOKEN" "\$GIT_CONFIG_GLOBAL" "\$GIT_TERMINAL_PROMPT" >> '${log}'
case "\$*" in
 *clone*) for arg in "\$@"; do last="\$arg"; done; mkdir -p "\$last/.git";;
 *remote.origin.url*) echo 'https://github.com/Owner/Project.git';;
esac
`,{mode:0o700});
  const first=await clonePublicGithubRepo('Owner/Project');
  const second=await clonePublicGithubRepo('Other/Project');
  assert.notEqual(first.path,second.path);
  assert.match(first.path,/owner\/project$/);
  assert.match(second.path,/other\/project$/);
  assert.equal((await clonePublicGithubRepo('Owner/Project')).alreadyExists,true);
  await assert.rejects(()=>clonePublicGithubRepo('Other/Project'),/different repository/);
  const content=fs.readFileSync(log,'utf8');
  assert.doesNotMatch(content,/synthetic-never-forward/);
  assert.match(content,/credential.helper=/);
  assert.match(content,/\/dev\/null/);
});

test('isolated, local-only and orphan saved projects are excluded from GitHub lookup',()=>{
  const before=store.getSettings();
  const ids=['picker-local','picker-isolated','picker-general','picker-orphan'];
  try {
    store.updateSettings({blockOutside:false,projects:[{id:ids[0],name:'Local',instructions:'',localOnly:true},{id:ids[1],name:'Isolated',instructions:'',isolated:true},{id:ids[2],name:'General',instructions:''}]});
    ids.forEach(id=>store.saveConversation({id:'test-'+id,projectId:id,title:'fixture',pinned:false,model:'synthetic',mode:'chat',workspacePath:null,createdAt:0,updatedAt:0,messages:[]}));
    assert.equal(githubProjectAccess('test-'+ids[0]),false);
    assert.equal(githubProjectAccess('test-'+ids[1]),false);
    assert.equal(githubProjectAccess('test-'+ids[2]),true);
    assert.equal(githubProjectAccess('test-'+ids[3]),false);
  } finally {ids.forEach(id=>store.deleteConversation('test-'+id)); store.updateSettings({projects:before.projects,blockOutside:before.blockOutside});}
});

test('picker renders private repository as metadata only and never offers private download',async()=>{
  const { createElement }=await import('react');
  const { renderToStaticMarkup }=await import('react-dom/server');
  const { GithubProjectPicker }=await import('../src/components/chat/GithubProjectPicker');
  const repo={fullName:'Private/Fixture',private:true,defaultBranch:'main'};
  const html=renderToStaticMarkup(createElement(GithubProjectPicker,{
    picker:{open:true,selected:repo,items:[],index:0,result:{state:'connected',repositories:[repo]},pick:()=>{},dismiss:()=>{},key:()=>false},
    onAttach:async()=>{},onOpenLocal:()=>{},
  }));
  assert.match(html,/metadata only/);
  assert.match(html,/Choose local checkout/);
  assert.doesNotMatch(html,/Download public repository/);
});
