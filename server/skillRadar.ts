import type { CommunityRadarKind, SkillRadar, SkillRadarEntry } from '../shared/skillRadar.js';
import { isCommunityRadarKind } from '../shared/skillRadar.js';
import { store } from './store.js';
const TTL = 15 * 60_000;
const TOPICS: Record<CommunityRadarKind, string> = {
  bots: 'ai-agents', skills: 'claude-skills', plugins: 'claude-code-plugins', connectors: 'mcp-server',
};
const previous = new Map<CommunityRadarKind, SkillRadar>();
type Options = { blocked?: boolean; fetcher?: typeof fetch; now?: number };
type SearchItem = { full_name?:unknown; stargazers_count?:unknown; description?:unknown; pushed_at?:unknown; private?:unknown; archived?:unknown };
const validRepo = (repo: string) => /^[-\w.]{1,100}\/[-\w.]{1,100}$/.test(repo) && repo.split('/').every(part => part !== '.' && part !== '..');
/** Only fixed public GitHub queries. No conversation, project, profile, arbitrary query or token. */
export async function recentCommunityPacks(kind: CommunityRadarKind, { blocked = store.getSettings().blockOutside, fetcher = fetch, now = Date.now() }: Options = {}): Promise<SkillRadar> {
  if (!isCommunityRadarKind(kind)) throw new Error('Unknown community category.');
  if (blocked) throw new Error('Outside connections are blocked. U1’s built-in catalog still works offline.');
  const prior = previous.get(kind);
  if (prior && now >= Date.parse(prior.observedAt) && now - Date.parse(prior.observedAt) < TTL) return {...prior,cached:true};
  const since = new Date(now - 30 * 86400000).toISOString().slice(0,10);
  const q = 'topic:' + TOPICS[kind] + ' pushed:>=' + since + ' is:public archived:false';
  const url = 'https://api.github.com/search/repositories?' + new URLSearchParams({q,sort:'stars',order:'desc',per_page:'30'});
  try {
    const response = await fetcher(url,{headers:{Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error('GitHub unavailable');
    const data = await response.json() as {items?: SearchItem[]; incomplete_results?:boolean};
    if (!Array.isArray(data.items)) throw new Error('GitHub returned no usable results');
    const seen = new Set<string>();
    const items = data.items.flatMap((i): SkillRadarEntry[] => {
      if (!i || i.private !== false || i.archived === true || typeof i.full_name !== 'string' || !validRepo(i.full_name)
          || !Number.isSafeInteger(i.stargazers_count) || Number(i.stargazers_count) < 0 || typeof i.pushed_at !== 'string'
          || !Number.isFinite(Date.parse(i.pushed_at)) || Date.parse(i.pushed_at) < Date.parse(since)
          || Date.parse(i.pushed_at) > now || seen.has(i.full_name.toLowerCase())) return [];
      seen.add(i.full_name.toLowerCase());
      const last = prior?.items.find(x=>x.repo.toLowerCase() === i.full_name!.toString().toLowerCase());
      return [{repo:i.full_name, url:'https://github.com/'+i.full_name, stars:Number(i.stargazers_count), pushedAt:i.pushed_at,
        description:typeof i.description==='string'?i.description.slice(0,180):'', ...(last && prior && now > Date.parse(prior.observedAt) ? {delta:Number(i.stargazers_count)-last.stars}: {})}];
    }).sort((a,b)=>b.stars-a.stars||Date.parse(b.pushedAt)-Date.parse(a.pushedAt)||a.repo.localeCompare(b.repo)).slice(0,30);
    const result: SkillRadar = {observedAt:new Date(now).toISOString(), since, items,
      note:'Public repositories tagged '+TOPICS[kind]+' pushed since '+since+', ranked by total repository stars. Stars signal interest, not downloads, active users, individual bot rankings, safety or compatibility. Star changes appear only after two real observations.'+(data.incomplete_results?' GitHub reported partial results.':'')};
    previous.set(kind,result);
    return result;
  } catch {
    if (prior) return {...prior,cached:true,note:prior.note+' Refresh unavailable; showing the previous observation.'};
    throw new Error('GitHub trends unavailable or rate limited. Use the offline catalog; no popularity data was invented.');
  }
}
/** Retains the original skill radar endpoint and cache behavior. */
export const recentSkillPacks = (options?:Options) => recentCommunityPacks('skills',options);
