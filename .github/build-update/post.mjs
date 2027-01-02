// U1-AU Business & IT | detailed private project build report.
// Run only on the default branch with the existing dedicated PROJECT_WEBHOOK.
// Never send raw logs, source code, file names, PR bodies, or global-channel copies.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const WEBHOOK=/^https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/;
const SHA=/^[a-f0-9]{40}$/;
const REPO=/^U1-AU\/[A-Za-z0-9._-]+$/i;
const SECRET=/https?:\/\/[^\s]+|\b(?:sk|rk|pk)[-_][\w-]{12,}|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{30,}|\b[A-Za-z0-9_-]{32,}\b|\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b|\b(?:token|password|secret|api[_ -]?key|credential)\s*[:=]\s*[^\s,;]+/gi;
const clean=s=>String(s??'').replace(SECRET,'[redacted]').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/([\\*_\x60~|\[\]<>])/g,'\\$1').replace(/@/g,'@\u200b').trim();
const cut=(s,n)=>s.length>n?s.slice(0,n-1).replace(/\\$/,'')+'…':s;
const count=n=>Number.isSafeInteger(n)&&n>=0?n:0;
const kinds=[[/^(tests?|spec|__tests__|e2e)\//i,'Tests'],[/^\.github\//i,'CI / automation'],[/^(docs|documentation)\/|\.md$/i,'Documentation'],[/^(assets|public|static)\/|\.(css|scss|svg|png|jpg)$/i,'Design / assets'],[/^(server|api|backend)\//i,'Backend'],[/^(app|src|frontend|android|ios|desktop|packages)\//i,'Application code']];
const categorize=filename=>kinds.find(([p])=>p.test(String(filename)))?.[1]??'Project configuration / other';
const status=(run)=>run.status==='completed'?(run.conclusion||'unknown'):run.status==='in_progress'?'running':'pending';
const icons={success:'✅',failure:'❌',cancelled:'⏹️',skipped:'⏭️',running:'⏳',pending:'🕓',neutral:'➖'};
export const targets=(_isPrivate,project,_global)=>WEBHOOK.test(String(project??'').trim())?[String(project).trim()]:[];
export function buildPayload({repo,branch,commits=[],compareUrl,headSha,files=[],images=[],runs=[]}){
 const safeRepo=clean(repo); const link=typeof compareUrl==='string'&&/^https:\/\/github\.com\/U1-AU\/[A-Za-z0-9._-]+(?:\/(?:compare|commit)\/[0-9a-f.]+)?$/i.test(compareUrl)?compareUrl:'https://github.com/U1-AU';
 const subjects=[...new Set(commits.map(c=>String(c.message||'').split('\n')[0].trim()).filter(m=>m&&!/^Merge (?:pull request|branch|remote)/i.test(m)))].reverse();
 const description=subjects.slice(0,12).map(s=>'• '+cut(clean(s),180)).join('\n')||'No non-merge commit subjects returned. Review the linked changes.';
 const groups=new Map();for(const f of files){const k=categorize(f.filename);groups.set(k,(groups.get(k)||0)+1);}
 const grouped=[...groups].sort((a,b)=>b[1]-a[1]).map(([k,n])=>k+': '+n).join(' · ');
 const sum=key=>files.reduce((a,f)=>a+count(f[key]),0);
 const fields=[
  {name:'🧩 Change summary',value:cut(grouped?grouped+'\n+'+sum('additions')+' / −'+sum('deletions')+' reported lines · '+files.length+(files.length>=300?'+':'')+' reported files':'Compare details unavailable; inspect GitHub.',1024)},
  {name:'🧪 Verification at report time',value:cut(runs.length?runs.slice(0,10).map(r=>{const s=status(r);return (icons[s]??'•')+' '+cut(clean(r.name),80)+' — '+clean(s);}).join('\n'):'No matching check status returned; not verified.',1024)},
  {name:'📸 Visual evidence',value:images.length?images.length+' synthetic/demo captures from this build. Not a production or physical-device acceptance test.':'No verified screenshot for this build. No placeholder or private screenshot attached.'},
  {name:'🔎 Next step',value:runs.some(r=>status(r)==='failure')?'Investigate failing checks in GitHub before release.':runs.some(r=>['running','pending'].includes(status(r)))?'Wait for final checks before packaging or release.':'Review GitHub evidence and validate the next release step.'}
 ];
 if(subjects.length>12)fields.push({name:'More changes',value:(subjects.length-12)+' more commit subjects — see comparison.'});
 const first={title:cut('U1-AU | '+safeRepo+' · Build update',250),description:cut(description,2600),url:link,color:0x30d5e8,fields,footer:{text:cut('PRIVATE PROJECT UPDATE · '+clean(branch)+' · '+(SHA.test(headSha)?headSha.slice(0,7):'unknown'),160)},timestamp:new Date().toISOString()};
 const embeds=images.slice(0,4).map((name,i)=>({...(!i?first:{}),url:link,image:{url:'attachment://'+name}}));
 return {embeds:embeds.length?embeds:[first],allowed_mentions:{parse:[],users:[],roles:[],replied_user:false}};
}
export function validatedImages(dir,allowed=[]){
 try{
  const root=fs.realpathSync(dir),st=fs.lstatSync(dir);if(!st.isDirectory()||st.isSymbolicLink())return [];
  return fs.readdirSync(root).filter(n=>{
   if(!allowed.includes(n)||!/^[-\w]+\.jpg$/.test(n))return false;
   const p=path.join(root,n),f=fs.lstatSync(p);
   if(!f.isFile()||f.isSymbolicLink()||f.nlink!==1||f.size<4||f.size>7_500_000)return false;
   const b=fs.readFileSync(p);return b[0]===255&&b[1]===216&&b.at(-2)===255&&b.at(-1)===217;
  }).sort().slice(0,4);
 }catch{return [];}
}
export async function send(url,payload,dir,images,fetchImpl=fetch){
 if(!WEBHOOK.test(url))throw new Error('Invalid project webhook.');
 for(let attempt=0;;attempt++){
  const form=new FormData();form.append('payload_json',JSON.stringify(payload));
  images.forEach((n,i)=>form.append('files['+i+']',new Blob([fs.readFileSync(path.join(dir,n))],{type:'image/jpeg'}),n));
  const res=await fetchImpl(url+'?wait=true',{method:'POST',body:form,signal:AbortSignal.timeout(20000),redirect:'error'});
  if(res.ok)return;
  if(attempt>=2||(res.status!==429&&res.status<500))throw new Error('Discord refused this update (HTTP '+res.status+').');
  await new Promise(r=>setTimeout(r,Math.min(10,2**attempt)*1000));
 }
}
export async function changes(ev,branch,api){
 const base='https://github.com/'+ev.repository.full_name;const after=ev.after;
 if(!SHA.test(after))throw new Error('Missing build SHA.');
 const runs=await api('actions/workflows/build-update.yml/runs?status=success&branch='+encodeURIComponent(branch)+'&per_page=5');
 for(const from of [...(runs?.workflow_runs??[]).map(r=>r.head_sha),ev.before]){
  if(!SHA.test(from)||from===after)continue;
  const d=await api('compare/'+from+'...'+after);
  if(d?.commits?.length)return {commits:d.commits.map(c=>c.commit),files:d.files??[],compareUrl:base+'/compare/'+from+'...'+after};
 }
 return {commits:Array.isArray(ev.commits)?ev.commits:[],files:[],compareUrl:base+'/commit/'+after};
}
// Explicitly approved synthetic recipe outputs, not any artifact found on disk.
const ALLOW={
 'U1-AU/U1-AI':['home.jpg','code.jpg','models.jpg','phone.jpg','voice-camera.jpg'],
 'U1-AU/lifelog-care':['today.jpg','phone.jpg'],
 'U1-AU/Project-Melbourne':['menu.jpg','free-paint-sandbox.jpg','photo-mode.jpg','museum.jpg'],
 'U1-AU/DruBet':['lobby.jpg','phone.jpg'],
 'U1-AU/HV-Swim-School':['public-home.jpg','public-phone.jpg']
};
async function main(){
 const env=process.env,ev=JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
 const full=ev.repository?.full_name,branch=ev.repository?.default_branch;
 if(env.GITHUB_EVENT_NAME!=='push'||!REPO.test(full)||full!==env.GITHUB_REPOSITORY||!branch||ev.ref!=='refs/heads/'+branch||!SHA.test(ev.after))return console.log('Skipped: only default-branch build updates.');
 const to=targets(ev.repository.private,env.PROJECT_WEBHOOK,env.GLOBAL_WEBHOOK);
 if(!to.length){console.log('::warning::Dedicated private project webhook not configured; update NOT delivered.');return;}
 const dir=env.PICTURES||'pictures',images=validatedImages(dir,ALLOW[full]??[]);
 const api=async p=>{
  const r=await fetch('https://api.github.com/repos/'+full+'/'+p,{headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(10000)});
  return r.ok?r.json():null;
 };
 const result=await changes(ev,branch,api),check=await api('actions/runs?head_sha='+ev.after+'&per_page=100');
 const runs=(check?.workflow_runs??[]).filter(r=>r.head_sha===ev.after&&r.event==='push'&&!/Discord|Capture Build Evidence|Build Update/i.test(r.name??'')).slice(0,10);
 const payload=buildPayload({repo:ev.repository.name,branch,...result,headSha:ev.after,images,runs});
 await send(to[0],payload,dir,images);
 console.log('Private report delivered: '+result.commits.length+' commit(s), '+images.length+' verified demo capture(s), '+runs.length+' workflow status(es).');
}
if(import.meta.url===pathToFileURL(process.argv[1]||'').href)main().catch(()=>{console.error('Private report failed; no event content or credentials logged.');process.exitCode=1;});
