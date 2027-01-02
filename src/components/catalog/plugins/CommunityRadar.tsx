import {useState} from 'react';
import {ExternalLink,Flame,Wand2} from 'lucide-react';
import {Badge} from '../../../ui';
import {COMMUNITY_RADAR_KINDS,COMMUNITY_RADAR_LABELS,type CommunityRadarKind,type SkillRadar} from '../../../../shared/skillRadar';
import {Card,Grid,Note,Pills,Section,SourceLogoTile} from '../parts';

const formatDate=(value:string)=>new Date(value).toLocaleDateString();
/** Popular public source projects, never an external-code installer. No network request occurs until Refresh. */
export function CommunityRadar({initialKind='bots',chooseCategory=false,query='',onDraft}:{initialKind?:CommunityRadarKind;chooseCategory?:boolean;query?:string;onDraft?:(repo:string)=>void}){
  const [selected,setSelected]=useState(initialKind);
  const [observations,setObservations]=useState<Partial<Record<CommunityRadarKind,SkillRadar>>>({});
  const [errors,setErrors]=useState<Partial<Record<CommunityRadarKind,string>>>({});
  const [busy,setBusy]=useState<CommunityRadarKind>();
  const kind=chooseCategory?selected:initialKind;
  const radar=observations[kind];
  const shown=radar?.items.filter(s=>[s.repo,s.description].join(' ').toLowerCase().includes(query.toLowerCase().trim()))??[];
  const refresh=async()=>{
    setBusy(kind);setErrors(old=>({...old,[kind]:undefined}));
    try{
      const response=await fetch('/api/community/trends/'+kind);
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||'GitHub unavailable');
      setObservations(old=>({...old,[kind]:data as SkillRadar}));
    }catch(error){setErrors(old=>({...old,[kind]:error instanceof Error?error.message:'Unable to refresh'}));}
    finally{setBusy(undefined);}
  };
  return <Section title="Trend Radar · public community" note="GitHub repositories with recent activity, ranked by total stars. Public interest is not usage or downloads. No private Grok, Claude or Codex bot rankings are available."
    action={<button type="button" className="btn" disabled={Boolean(busy)} onClick={()=>void refresh()}><Flame size={15}/>{busy===kind?'Refreshing…':'Refresh trends'}</button>}>
    {chooseCategory&&<Pills label="Trending category" items={COMMUNITY_RADAR_KINDS.map(id=>({id,label:COMMUNITY_RADAR_LABELS[id]}))} value={kind} onChange={setSelected}/>}
    <Note>Refresh checks only a fixed public GitHub topic. No chats, project details or account tokens are sent, and no external code, subscriptions, or paid models are enabled.</Note>
    {errors[kind]&&<Note alert>{errors[kind]}{radar?' Showing the last observation below, not live results.':''}</Note>}
    {!radar&&!errors[kind]&&<Note>No public observation yet. Refresh {COMMUNITY_RADAR_LABELS[kind].toLowerCase()} trends when you want to go online. Built-in tools below are available offline and are not ranked as trending.</Note>}
    {radar&&<><Note>{radar.note} Observed {new Date(radar.observedAt).toLocaleString()}{radar.cached?' · cached':''}.</Note>
      <Grid label={COMMUNITY_RADAR_LABELS[kind]+' public repository trends'}>
        {shown.map((s,index)=><Card key={s.repo} index={index} logo={<SourceLogoTile source={s.repo} fallback={<Flame/>}/>} title={s.repo}
          by={s.stars.toLocaleString()+' stars'+(s.delta!==undefined?' · change '+(s.delta>0?'+':'')+s.delta:'')}
          badges={<><Badge>Public GitHub repository</Badge><Badge>Pushed {formatDate(s.pushedAt)}</Badge></>}
          actions={<><a className="btn" href={s.url} target="_blank" rel="noreferrer">Review source <ExternalLink size={14}/></a>{kind==='bots'&&onDraft&&<button type="button" className="btn" onClick={()=>onDraft(s.repo)}><Wand2 size={14}/> Draft U1 research bot</button>}</>}>
          <p className="cat-clamp">{s.description||'See the source for details.'}</p>
        </Card>)}
      </Grid>{!shown.length&&<Note>{query?'No observed repository matches this filter.':'No repositories matched this observation.'}</Note>}</>}
  </Section>;
}
