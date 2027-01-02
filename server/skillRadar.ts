import type { SkillRadar, SkillRadarEntry } from '../shared/skillRadar.js';
import { store } from './store.js';
const TTL=15*60_000;
let previous:SkillRadar|undefined;
type Fetcher=typeof fetch;
/** Fixed public GitHub search. No chat, project, profile, tokens or query supplied by the user. */
export async function recentSkillPacks({blocked=store.getSettings().blockOutside,fetcher=fetch,now=Date.now()}:{blocked?:boolean;fetcher?:Fetcher;now?:number}={}):Promise<SkillRadar>{
 if(blocked)throw new Error('Outside connections are blocked. The pinned skills catalog still works offline.');
 if(previous&&now-Date.parse(previous.observedAt)<TTL)return {...previous,cached:true};
 const since=new Date(now-30*86400000).toISOString().slice(0,10);
 const q='topic:claude-skills pushed:>='+since+' is:public';
 const url='https://api.github.com/search/repositories?'+new URLSearchParams({q,sort:'stars',order:'desc',per_page:'30'});
 const response=await fetcher(url,{headers:{Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!response.ok){if(previous)return {...previous,cached:true,note:'GitHub refresh unavailable; these are the previous observed values.'};throw new Error('GitHub trend lookup unavailable or rate limited. Use the dated catalog snapshot.');}
 const data=await response.json() as {items?:Array<{full_name?:unknown;stargazers_count?:unknown;description?:unknown;pushed_at?:unknown;private?:unknown}>};
 const seen=new Set<string>();
 const items=(Array.isArray(data.items)?data.items:[]).flatMap((i):SkillRadarEntry[]=>{
  if(i.private!==false||typeof i.full_name!=='string'||!/^[-\w.]+\/[-\w.]+$/.test(i.full_name)||!Number.isSafeInteger(i.stargazers_count)||Number(i.stargazers_count)<0||typeof i.pushed_at!=='string'||!Number.isFinite(Date.parse(i.pushed_at))||seen.has(i.full_name))return [];
  seen.add(i.full_name);
  const prior=previous?.items.find(x=>x.repo===i.full_name);
  return [{repo:i.full_name,url:'https://github.com/'+i.full_name,stars:Number(i.stargazers_count),pushedAt:i.pushed_at,description:typeof i.description==='string'?i.description.slice(0,180):'',...(prior?{delta:Number(i.stargazers_count)-prior.stars}:{})}];
 }).sort((a,b)=>b.stars-a.stars).slice(0,30);
 previous={observedAt:new Date(now).toISOString(),since,items,note:'Public Claude-skill topic repositories updated in the last 30 days, ranked by repository stars. Growth appears only after two real observations.'};
 return previous;
}
