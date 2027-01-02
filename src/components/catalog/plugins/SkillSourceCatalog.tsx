import {useMemo,useState} from 'react';
import {Download,ExternalLink,Flame,Search} from 'lucide-react';
import snapshot from '../../../../shared/skillCatalog.json';
import type {SkillRadar} from '../../../../shared/skillRadar';
import type {Skill} from '../../../../shared/types';
import {Badge} from '../../../ui';
import {Card,Grid,LogoTile,Note,Section,SearchField} from '../parts';
const PAGE=24;
type Matches=(...texts:string[])=>boolean;
export function SkillSourceCatalog({matches,getting,onDownload,installed,onUse}:{matches:Matches;getting:string;onDownload:(link:string,known?:{name:string;about:string})=>void;installed:Skill[];onUse:(id:string)=>void}){
 const [filter,setFilter]=useState('');const [publisher,setPublisher]=useState('');const [page,setPage]=useState(0);
 const [radar,setRadar]=useState<SkillRadar>();const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const items=useMemo(()=>snapshot.packs.flatMap(p=>p.skills.map(s=>({...s,pack:p,link:'https://github.com/'+p.repo+'/blob/'+p.ref+'/'+s.path}))),[]);
 const installedByLink=new Map(installed.flatMap(s=>s.from?.link?[[s.from.link,s.id] as const]:[]));
 const found=items.filter(s=>(!publisher||s.pack.repo===publisher)&&matches(s.name,s.pack.label,s.pack.repo,s.path)&&[s.name,s.path,s.pack.label,s.pack.repo].join(' ').toLowerCase().includes(filter.toLowerCase()));
 const max=Math.max(0,Math.ceil(found.length/PAGE)-1);const current=Math.min(page,max);
 const refresh=async()=>{setBusy(true);setError('');try{const r=await fetch('/api/skills/trends');const data=await r.json();if(!r.ok)throw new Error(data.error||'GitHub unavailable');setRadar(data);}catch(e){setError(e instanceof Error?e.message:'Unable to refresh');}finally{setBusy(false);}};
 return <Section title="U1 skill library · 250 upstream skill files" note={'Dated catalog: '+snapshot.asOf+' · '+snapshot.packs.length+' publishers/collections. Source-repository stars are a popularity signal, not a safety or individual skill ranking.'}>
  <Note>U1's native skill workflows are already built in. These upstream files are discoverable and pinned to a real source commit. Review an individual instruction file before importing; executable helpers, tools, paid APIs and hooks are never automatically enabled.</Note>
  <Section title="Trend Radar" note="Live GitHub popularity for recently updated public Claude-skill repositories; refresh sends no chat or private project details." action={<button type="button" className="btn" disabled={busy} onClick={()=>void refresh()}><Flame size={15}/>{busy?'Refreshing…':'Refresh trends'}</button>}>
   {error&&<Note alert>{error}</Note>}
   {radar&&<><Note>{radar.note} Observed {new Date(radar.observedAt).toLocaleString()} {radar.cached?'· cached':''}</Note><Grid label="Live skill repository trends">{radar.items.map(s=><Card key={s.repo} logo={<LogoTile of={[s.repo,'github']} fallback={<Flame/>}/>} title={s.repo} by={s.stars.toLocaleString()+' stars'+(s.delta!==undefined?' · change '+s.delta:'')} badges={<Badge>GitHub repository</Badge>} actions={<a className="btn" href={s.url} target="_blank" rel="noreferrer">Review upstream <ExternalLink size={14}/></a>}>{s.description||'See publisher for details.'}</Card>)}</Grid></>}
  </Section>
  <SearchField label="Search pinned skills" placeholder="Find Ponytail, Supabase, design, testing…" value={filter} onChange={v=>{setFilter(v);setPage(0);}}/>
  <label>Source collection <select className="cat-field" value={publisher} onChange={e=>{setPublisher(e.target.value);setPage(0);}}><option value="">All collections</option>{snapshot.packs.map(p=><option key={p.repo} value={p.repo}>{p.label} ({p.skills.length})</option>)}</select></label>
  <Note>{found.length} matching skill files · page {current+1} of {max+1}</Note>
  <Grid label="Pinned upstream skills">{found.slice(current*PAGE,(current+1)*PAGE).map(s=><Card key={s.link} logo={<LogoTile of={[s.pack.label,'github']} fallback={<Search/>}/>} title={s.name.replace(/[-_]+/g,' ')} by={s.pack.label} badges={<><Badge>GitHub</Badge><Badge>{installedByLink.has(s.link)?'Imported':'Review required'}</Badge></>} actions={<><button type="button" className="btn" disabled={Boolean(getting)} onClick={()=>installedByLink.has(s.link)?onUse(installedByLink.get(s.link)!):onDownload(s.link,{name:s.name.replace(/[-_]+/g,' ').slice(0,60),about:('Upstream '+s.pack.label+' · '+s.path).slice(0,200)})}><Download size={15}/> {installedByLink.has(s.link)?'Use imported skill':'Review and import'}</button><a className="btn quiet" href={s.link} target="_blank" rel="noreferrer">Source <ExternalLink size={14}/></a></>}>{s.pack.repo} · {s.pack.license} (repository, verify file-specific terms)</Card>)}</Grid>
  <div className="cat-form-actions"><button className="btn" type="button" disabled={current===0} onClick={()=>setPage(current-1)}>Previous</button><button className="btn" type="button" disabled={current===max} onClick={()=>setPage(current+1)}>Next</button></div>
 </Section>;
}
