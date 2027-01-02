import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {catalogPublisher} from '../shared/catalogPublisher.js';
import {COMMUNITY_RADAR_KINDS} from '../shared/skillRadar.js';
import {recentCommunityPacks} from '../server/skillRadar.js';

const now=Date.parse('2027-01-02T12:00:00Z');
const row=(repo:string,stars:number,pushed='2027-01-01T12:00:00Z')=>({full_name:repo,private:false,archived:false,stargazers_count:stars,pushed_at:pushed,description:'Test fixture'});

test('community radar uses four bounded public searches, deterministic star ranking, separate caches, safe source links and measured growth',async()=>{
  const expected=['ai-agents','claude-skills','claude-code-plugins','mcp-server'];
  const calls: Array<{url:URL,options?:RequestInit}>=[];
  const fetcher=(async (input: string|URL|Request,options?:RequestInit)=>{
    const url=new URL(String(input));calls.push({url,options});
    return new Response(JSON.stringify({items:[
      row('vendor/smaller',7), row('vendor/larger',42),
      {...row('private/secrets',100),private:true},
      {...row('archive/old',100),archived:true},
      row('vendor/../redirect',100), row('../redirect',100),
      row('vendor/old',100,'2026-10-01T00:00:00Z'),
      row('VENDOR/LARGER',101),
    ]}));
  }) as typeof fetch;
  for(const kind of COMMUNITY_RADAR_KINDS){
    await assert.rejects(recentCommunityPacks(kind,{blocked:true,fetcher,now}),/blocked/);
    const result=await recentCommunityPacks(kind,{blocked:false,fetcher,now});
    assert.deepEqual(result.items.map(x=>x.repo),['vendor/larger','vendor/smaller']);
    assert.equal(result.items[0].delta,undefined);
    assert.equal(result.items[0].url,'https://github.com/vendor/larger');
    assert.match(result.note,/not downloads, active users/);
    const cached=await recentCommunityPacks(kind,{blocked:false,fetcher,now:now+1_000});
    assert.equal(cached.cached,true);
  }
  assert.equal(calls.length,4);
  calls.forEach(({url,options},i)=>{
    assert.equal(url.origin,'https://api.github.com');
    assert.equal(url.pathname,'/search/repositories');
    assert.match(url.searchParams.get('q')!,new RegExp('^topic:'+expected[i]+' pushed:>=2026-12-03 is:public archived:false$'));
    assert.equal(url.searchParams.get('sort'),'stars');
    assert.equal(options?.redirect,'error');
    assert.equal(new Headers(options?.headers).has('Authorization'),false);
  });
  const fetchChanged=(async()=>new Response(JSON.stringify({items:[row('vendor/larger',49)]}))) as typeof fetch;
  const growth=await recentCommunityPacks('bots',{blocked:false,fetcher:fetchChanged,now:now+16*60_000});
  assert.equal(growth.items[0].delta,7);
  const failure=(async()=>{throw new Error('offline')}) as typeof fetch;
  const stale=await recentCommunityPacks('bots',{blocked:false,fetcher:failure,now:now+32*60_000});
  assert.equal(stale.cached,true);assert.match(stale.note,/previous observation/);
  assert.equal(stale.observedAt,growth.observedAt);
  await assert.rejects(recentCommunityPacks('bots',{blocked:true,fetcher:failure,now:now+33*60_000}),/blocked/);
  await assert.rejects(recentCommunityPacks('../../private' as never,{blocked:false,fetcher,now}),/Unknown/);
});

test('publisher marks are local, exact repository owners, never brand claims based on names or arbitrary URLs',()=>{
  assert.deepEqual(catalogPublisher('anthropics/skills'),{mark:'anthropic',label:'Source publisher · anthropics'});
  assert.equal(catalogPublisher('https://github.com/openai/plugins/tree/main/skills')?.mark,'openai');
  assert.equal(catalogPublisher('https://github.com/supabase/agent-skills')?.mark,'supabase');
  assert.equal(catalogPublisher('unrelated/openai-claude-skill')?.mark,'github');
  for(const invalid of ['https://example.org/openai/skills','https://github.com.evil.test/openai/skills','javascript:alert(1)','http://github.com/openai/skills','openai/..','https://user:password@github.com/openai/skills','https://github.com:444/openai/skills'])assert.equal(catalogPublisher(invalid),undefined,invalid);
  for(const mark of ['anthropic','github','openai','supabase'])assert.ok(fs.existsSync(new URL('../src/assets/brands/'+mark+'.svg',import.meta.url)));
});
