import {useState} from 'react';
import {ExternalLink,Flame,Star,Wand2} from 'lucide-react';
import {Badge} from '../../../ui';
import {COMMUNITY_RADAR_KINDS,COMMUNITY_RADAR_LABELS,COMMUNITY_PERIODS,COMMUNITY_SCOPES,type CommunityRadarKind,type CommunityPeriod,type CommunityScope,type SkillRadar} from '../../../../shared/skillRadar';
import {Card,Grid,Note,Pills,Section,SearchField,SourceLogoTile} from '../parts';

const formatDate=(value:string)=>new Date(value).toLocaleDateString();
const PERIOD_LABELS={day:'Day',week:'Week',month:'Month',year:'Year'} as const;
/** Fixed public repository searches, manually requested, never an external-code installer. */
export function CommunityRadar({initialKind='bots',chooseCategory=false,query='',conversationId,onDraft,onPullSource}:{initialKind?:CommunityRadarKind;chooseCategory?:boolean;query?:string;conversationId?:string;onDraft?:(repo:string)=>void;onPullSource?:(url:string)=>void}){
  const [selected,setSelected]=useState(initialKind);
  const [period,setPeriod]=useState<CommunityPeriod>('month');
  const [scope,setScope]=useState<CommunityScope>('created');
  const [filter,setFilter]=useState('');
  const [observations,setObservations]=useState<Record<string,SkillRadar>>({});
  const [errors,setErrors]=useState<Record<string,string|undefined>>({});
  const [busy,setBusy]=useState<string>();
  const kind=chooseCategory?selected:initialKind;
  const key=kind+':'+period+':'+scope;
  const radar=observations[key];
  const search=(query+' '+filter).trim().toLowerCase();
  const shown=radar?.items.filter(s=>search.split(/\s+/).every(word=>[s.repo,s.description,s.language,s.license].join(' ').toLowerCase().includes(word)))??[];
  const refresh=async()=>{
    setBusy(key);setErrors(old=>({...old,[key]:undefined}));
    try{
      const params=new URLSearchParams({period,scope,...(conversationId&&{conversationId})});
      const response=await fetch('/api/community/trends/'+kind+'?'+params);
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||'GitHub unavailable');
      setObservations(old=>({...old,[key]:data as SkillRadar}));
    }catch(error){setErrors(old=>({...old,[key]:error instanceof Error?error.message:'Unable to refresh'}));}
    finally{setBusy(undefined);}
  };
  return <Section title="GitHub Community · top starred" note="Explore public repositories ranked by total stars, with a selected creation or activity window. This is not a ranking of stars gained in that window, downloads, safety, or compatibility."
    action={<button type="button" className="btn" disabled={Boolean(busy)} onClick={()=>void refresh()}><Flame size={15}/>{busy===key?'Refreshing…':'Refresh trends'}</button>}>
    <div className="community-filters">
      {chooseCategory&&<Pills label="Community category" items={COMMUNITY_RADAR_KINDS.map(id=>({id,label:COMMUNITY_RADAR_LABELS[id]}))} value={kind} onChange={setSelected}/>}
      <Pills label="Time period" items={COMMUNITY_PERIODS.map(id=>({id,label:PERIOD_LABELS[id]}))} value={period} onChange={setPeriod}/>
      <Pills label="Repository date scope" items={COMMUNITY_SCOPES.map(id=>({id,label:id==='created'?'Created during period':'Updated during period'}))} value={scope} onChange={setScope}/>
      <SearchField label="Filter observed GitHub repositories" placeholder="Filter repository, language or license" value={filter} onChange={setFilter}/>
    </div>
    <Note>Refresh searches only the fixed public GitHub topic and date scope. No private chat, project details or account tokens are sent. No code is installed.</Note>
    {errors[key]&&<Note alert>{errors[key]}{radar?' Showing the last observation below, not live results.':''}</Note>}
    {!radar&&!errors[key]&&<Note>No public observation for this category and time window yet. Refresh trends when you want to go online.</Note>}
    {radar&&<><Note>{radar.note} Observed {new Date(radar.observedAt).toLocaleString()}{radar.cached?' · cached':''}.{radar.deltaSince&&' Observed star changes are since '+new Date(radar.deltaSince).toLocaleString()+', not the selected time window.'}</Note>
      <Grid label={COMMUNITY_RADAR_LABELS[kind]+' public repository trends'}>
        {shown.map((s,index)=><Card key={s.repo} index={index} logo={<SourceLogoTile source={s.repo} fallback={<Flame/>}/>} title={s.repo}
          by={<span className="community-stars"><Star size={14}/>{s.stars.toLocaleString()} total stars{s.delta!==undefined?' · observed change '+(s.delta>0?'+':'')+s.delta:''}</span>}
          badges={<><Badge>{scope==='created'&&s.createdAt?'Created '+formatDate(s.createdAt):'Updated '+formatDate(s.pushedAt)}</Badge>{s.language&&<Badge>{s.language}</Badge>}{s.license&&<Badge>{s.license}</Badge>}</>}
          actions={<><a className="btn" href={s.url} target="_blank" rel="noreferrer">Review source <ExternalLink size={14}/></a>{onPullSource&&<button type="button" className="btn" onClick={()=>onPullSource(s.url)}>Inspect plugin source</button>}{kind==='bots'&&onDraft&&<button type="button" className="btn" onClick={()=>onDraft(s.repo)}><Wand2 size={14}/> Draft U1 research bot</button>}</>}>
          <p className="cat-clamp">{s.description||'See the source for details.'}</p>
        </Card>)}
      </Grid>{!shown.length&&<Note>{search?'No observed repository matches this filter.':'No repositories matched this observation.'}</Note>}</>}
  </Section>;
}
