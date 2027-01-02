import path from 'node:path';
import { DATA_DIR } from './store.js';
import { SecretFile } from './secrets.js';
const credential = new SecretFile<{token?:string;disabled?:boolean}>(path.join(DATA_DIR,'briefing-github-credential.json'));
export function briefingGitHubToken(): string|undefined {
 const stored=credential.read();
 if(stored.disabled)return undefined;
 return stored.token||process.env.U1_BRIEFING_GITHUB_TOKEN;
}
export const briefingGitHubStatus=()=>({configured:Boolean(briefingGitHubToken())});
export function saveBriefingGitHubCredential(token:string) {
 if(!/^[A-Za-z0-9_]{20,512}$/.test(token)) throw new Error('Enter a valid read-only GitHub token.');
 credential.write({token});return briefingGitHubStatus();
}
export function disconnectBriefingGitHub() {credential.write({disabled:true});return briefingGitHubStatus();}
/** Dedicated explicitly configured token only: never discover CLI credentials or MCP keys. */
export async function githubBriefing(allowed:boolean, token:string|undefined, now=Date.now(), fetcher:typeof fetch=fetch):Promise<string>{
 if(!allowed)return 'GitHub updates not permitted while outside connections are blocked or emergency stop is engaged.';
 if(!token?.trim())return 'GitHub not connected to this briefing. No authorized briefing token configured.';
 const repos=new Map<string,number>();
 try{
  for(let page=1;page<=20;page++){
   const url=new URL('https://api.github.com/user/repos');
   url.search=new URLSearchParams({per_page:'100',page:String(page),affiliation:'owner,collaborator,organization_member',visibility:'all'}).toString();
   const response=await fetcher(url,{method:'GET',headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},redirect:'error',signal:AbortSignal.timeout(8_000)});
   if(!response.ok)return 'GitHub update unavailable. Check the authorized read-only token or API limits.';
   const body:unknown=await response.json();
   if(!Array.isArray(body))return 'GitHub update unavailable: unexpected response.';
   for(const r of body){
    if(typeof r?.full_name==='string'&&typeof r?.pushed_at==='string'&&/^[\w.-]+\/[\w.-]+$/.test(r.full_name))repos.set(r.full_name,Date.parse(r.pushed_at));
   }
   const recent=[...repos].filter(([,pushed])=>pushed>=now-86_400_000&&pushed<=now).sort((a,b)=>b[1]-a[1]);
   if(body.length<100||page===20){
    const cap=page===20&&body.length>=100?' Scan capped at 2,000 entries; coverage may be incomplete.':'';
    const names=recent.slice(0,20).map(([name])=>name).join(', ');
    return `${repos.size} accessible repositories checked; ${recent.length} pushed in the last 24 hours.${names?' Recent: '+names+'.':''}${recent.length>20?' Additional updated repos omitted from summary.':''}${cap} Push dates do not imply tests or deployment succeeded.`;
   }
  }
 }catch{return 'GitHub update unavailable; no repository status inferred.';}
 return 'GitHub update unavailable.';
}
