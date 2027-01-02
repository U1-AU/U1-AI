import type { CommunityRadarKind, CommunityPeriod, CommunityScope, SkillRadar, SkillRadarEntry } from '../shared/skillRadar.js';
import { isCommunityRadarKind, isCommunityPeriod, isCommunityScope } from '../shared/skillRadar.js';
import { store } from './store.js';
const TTL = 15 * 60_000;
const TOPICS: Record<CommunityRadarKind, string> = {
  bots: 'ai-agents', skills: 'claude-skills', plugins: 'claude-code-plugins', connectors: 'mcp-server', tools:'ai-tools',
};
const previous = new Map<string, SkillRadar>();
const cooldowns = new WeakMap<typeof fetch,number>();
const DAYS:Record<CommunityPeriod,number>={day:1,week:7,month:30,year:365};
type Options = { blocked?: boolean; fetcher?: typeof fetch; now?: number; period?:CommunityPeriod; scope?:CommunityScope; allowed?:()=>void };
type SearchItem = { full_name?:unknown; stargazers_count?:unknown; description?:unknown; pushed_at?:unknown; private?:unknown; archived?:unknown; created_at?:unknown; language?:unknown; license?:{spdx_id?:unknown} };
const validRepo = (repo: string) => /^[-\w.]{1,100}\/[-\w.]{1,100}$/.test(repo) && repo.split('/').every(part => part !== '.' && part !== '..');
/** Only fixed public GitHub queries. No conversation, project, profile, arbitrary query or token. */
export async function recentCommunityPacks(kind: CommunityRadarKind, { blocked = store.getSettings().blockOutside, fetcher = fetch, now = Date.now(), period='month', scope='updated', allowed=()=>{} }: Options = {}): Promise<SkillRadar> {
  allowed();
  if(!isCommunityPeriod(period)||!isCommunityScope(scope))throw new Error('Unknown community date scope.');
  if (!isCommunityRadarKind(kind)) throw new Error('Unknown community category.');
  if (blocked) throw new Error('Outside connections are blocked. U1’s built-in catalog still works offline.');
  const key=kind+':'+period+':'+scope;
  const prior = previous.get(key);
  if (prior && now >= Date.parse(prior.observedAt) && now - Date.parse(prior.observedAt) < TTL) return {...prior,cached:true};
  if((cooldowns.get(fetcher)??0)>now){
    if(prior)return {...prior,cached:true,note:prior.note+' GitHub rate limited; showing the previous observation.'};
    throw new Error('GitHub rate limited. Wait before refreshing; no ranking was invented.');
  }
  const since = new Date(now - DAYS[period] * 86400000).toISOString();
  const q = 'topic:' + TOPICS[kind] + ' '+(scope==='created'?'created':'pushed')+':>=' + since + ' is:public archived:false';
  const url = 'https://api.github.com/search/repositories?' + new URLSearchParams({q,sort:'stars',order:'desc',per_page:'30'});
  try {
    const response = await fetcher(url,{headers:{Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(10000)});
    if (!response.ok) {
      if(response.status===429 || (response.status===403 && response.headers.get('x-ratelimit-remaining')==='0')){
        const retry=Number(response.headers.get('retry-after'));
        const reset=Number(response.headers.get('x-ratelimit-reset'))*1000-now;
        cooldowns.set(fetcher,now+Math.min(15*60_000,Math.max(60_000,Number.isFinite(retry)?retry*1000:0,Number.isFinite(reset)?reset:0)));
      }
      await response.body?.cancel();
      throw new Error('GitHub unavailable');
    }
    if(!response.body)throw new Error('GitHub returned no body');
    const reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
    try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>800_000)throw new Error('GitHub response too large');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
    allowed();
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {items?: SearchItem[]; incomplete_results?:boolean};
    if (!Array.isArray(data.items)) throw new Error('GitHub returned no usable results');
    const seen = new Set<string>();
    const items = data.items.flatMap((i): SkillRadarEntry[] => {
      if (!i || i.private !== false || i.archived === true || typeof i.full_name !== 'string' || !validRepo(i.full_name)
          || !Number.isSafeInteger(i.stargazers_count) || Number(i.stargazers_count) < 0 || typeof i.pushed_at !== 'string'
          || !Number.isFinite(Date.parse(i.pushed_at)) || (scope==='updated' ? Date.parse(i.pushed_at) < Date.parse(since) : typeof i.created_at !== 'string' || !Number.isFinite(Date.parse(i.created_at)) || Date.parse(i.created_at)<Date.parse(since) || Date.parse(i.created_at)>now)
          || Date.parse(i.pushed_at) > now || seen.has(i.full_name.toLowerCase())) return [];
      seen.add(i.full_name.toLowerCase());
      const last = prior?.items.find(x=>x.repo.toLowerCase() === i.full_name!.toString().toLowerCase());
      return [{repo:i.full_name, url:'https://github.com/'+i.full_name, stars:Number(i.stargazers_count), pushedAt:i.pushed_at,
        ...(typeof i.created_at==='string'&&Number.isFinite(Date.parse(i.created_at))&&Date.parse(i.created_at)<=now?{createdAt:i.created_at}:{}),
        ...(typeof i.language==='string'?{language:i.language.slice(0,40)}:{}),
        ...(typeof i.license?.spdx_id==='string'&&/^[A-Za-z0-9.+-]{1,60}$/.test(i.license.spdx_id)?{license:i.license.spdx_id}:{}),
        description:typeof i.description==='string'?i.description.slice(0,180):'', ...(last && prior && now > Date.parse(prior.observedAt) ? {delta:Number(i.stargazers_count)-last.stars}: {})}];
    }).sort((a,b)=>b.stars-a.stars||Date.parse(b.pushedAt)-Date.parse(a.pushedAt)||a.repo.localeCompare(b.repo)).slice(0,30);
    const result: SkillRadar = {observedAt:new Date(now).toISOString(), since, items,period,scope,...(prior&&items.some(item=>item.delta!==undefined)?{deltaSince:prior.observedAt}:{}),
      note:'Public repositories tagged '+TOPICS[kind]+' '+(scope==='created'?'created':'updated')+' since '+since+', ranked by total repository stars (not stars gained during this period). Stars signal interest, not downloads, active users, individual bot rankings, safety or compatibility. Star changes appear only after two real observations.'+(data.incomplete_results?' GitHub reported partial results.':'')};
    previous.set(key,result);
    return result;
  } catch {
    allowed();
    if (prior) return {...prior,cached:true,note:prior.note+' Refresh unavailable; showing the previous observation.'};
    throw new Error('GitHub trends unavailable or rate limited. Use the offline catalog; no popularity data was invented.');
  }
}
/** Retains the original skill radar endpoint and cache behavior. */
export const recentSkillPacks = (options?:Options) => recentCommunityPacks('skills',options);
