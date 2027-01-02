import {test} from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';
import {selectNativePacks,NATIVE_SKILL_PACKS} from '../shared/nativeSkillPacks.js';
import {recentSkillPacks} from '../server/skillRadar.js';
const snapshot=JSON.parse(fs.readFileSync(new URL('../shared/skillCatalog.json',import.meta.url),'utf8')) as {asOf:string,packs:Array<{repo:string,ref:string,stars:number,skills:Array<{name:string,path:string}>}>};
test('the catalog includes 250 distinct real commit-pinned source paths and all requested identifiable publishers',()=>{
 const paths=snapshot.packs.flatMap(p=>p.skills.map(s=>p.repo+'/'+p.ref+'/'+s.path));
 assert.equal(paths.length,250);assert.equal(new Set(paths).size,250);
 assert.ok(snapshot.packs.every(p=>/^[a-f0-9]{40}$/.test(p.ref)&&p.skills.every(s=>/(^|\/)SKILL\.md$/.test(s.path)&&!s.path.split('/').includes('..'))));
 for(const repo of ['anthropics/skills','DietrichGebert/ponytail','nextlevelbuilder/ui-ux-pro-max-skill','JuliusBrussee/caveman','career-ops-hq/career-ops','Leonxlnx/taste-skill','mattpocock/skills','obra/superpowers','Panniantong/Agent-Reach','pbakaus/impeccable','supabase/agent-skills','alextnetto/res'])assert.ok(snapshot.packs.some(p=>p.repo===repo),repo);
});
test('native method packs automatically select an applicable bounded instruction, not an installer or permission',()=>{
 assert.equal(NATIVE_SKILL_PACKS.length,13);
 assert.equal(selectNativePacks('Use Ponytail')[0].id,'u1-lean-engineering');
 assert.equal(selectNativePacks('Show me Trend Radar')[0].id,'u1-trend-radar');
 assert.equal(selectNativePacks('Use RES workflow')[0].id,'u1-product-study');
 assert.equal(selectNativePacks('Hello').length,0);
 assert.ok(selectNativePacks('Superpowers github repo and Supabase and career ops').length<=2);
});
test('Trend Radar uses only a fixed public query, rejects private and malformed entries, and honors offline',async()=>{
 const calls:string[]=[];
 const fake=(async(input:any)=>{calls.push(String(input));return new Response(JSON.stringify({items:[
  {full_name:'owner/skills',private:false,stargazers_count:calls.length===1?42:47,pushed_at:'2026-12-29T00:00:00Z',description:'Sample'},
  {full_name:'private/skills',private:true,stargazers_count:100,pushed_at:'2026-12-29T00:00:00Z'},
  {full_name:'evil.example/x/y',private:false,stargazers_count:90,pushed_at:'2026-12-29T00:00:00Z'}]}))}) as typeof fetch;
 await assert.rejects(recentSkillPacks({blocked:true,fetcher:fake}),/blocked/);assert.equal(calls.length,0);
 const d=await recentSkillPacks({blocked:false,fetcher:fake,now:Date.parse('2027-01-02T00:00:00Z')});
 assert.equal(d.items.length,1);assert.equal(d.items[0].repo,'owner/skills');assert.equal(d.items[0].delta,undefined);
 const u=new URL(calls[0]);assert.equal(u.origin,'https://api.github.com');assert.match(u.searchParams.get('q')!,/topic:claude-skills.*is:public/);
 const cached=await recentSkillPacks({blocked:false,fetcher:fake,now:Date.parse('2027-01-02T00:01:00Z')});
 assert.equal(cached.cached,true);assert.equal(calls.length,1);
 const newer=await recentSkillPacks({blocked:false,fetcher:fake,now:Date.parse('2027-01-02T00:16:00Z')});
 assert.equal(newer.items[0].delta,5);assert.equal(calls.length,2);
});
