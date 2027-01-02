import {useState} from 'react';
import {Bot as BotIcon,ChartNoAxesCombined,Wallet,HeartPulse,FlaskConical,Code2,Telescope,Palette,CalendarClock,Wand2} from 'lucide-react';
import {BOT_PRESETS,PRESET_GROUPS,presetBotDraft,type BotPreset,type PresetGroup} from '../../../../shared/botPresets';
import {Badge} from '../../../ui';
import {Card,Grid,Note,SearchField,Section} from '../parts';
import {BotProfileArt} from './BotProfileArt';
import {CatalogInstructions} from './CatalogInstructions';
import type {Draft} from './Editor';

const PAGE=12;
const icons={trading:ChartNoAxesCombined,finance:Wallet,health:HeartPulse,science:FlaskConical,coding:Code2,research:Telescope,creative:Palette,productivity:CalendarClock,general:BotIcon};
export function BotPresetLibrary({matches,onReview}:{matches:(...texts:string[])=>boolean;onReview:(draft:Draft)=>void}){
  const [group,setGroup]=useState<PresetGroup|'all'>('all');
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(0);
  const found=BOT_PRESETS.filter(p=>(group==='all'||group===p.group)&&matches(p.title,p.summary,p.group)&&[p.title,p.summary,p.group,p.output].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const max=Math.max(0,Math.ceil(found.length/PAGE)-1);
  const current=Math.min(page,max);
  const review=(p:BotPreset)=>onReview({...presetBotDraft(p),note:'Original U1 built-in preset. Review or edit its name, role, workflow and model before saving. No tools, external accounts, spending or schedules are enabled.'});
  return <Section title={'U1 specialist library · '+BOT_PRESETS.length+' built-in workflows'} note="Ready-to-review native agent presets, available offline. Each has a defined workflow, evidence sources, tool requirements, output, checks and boundaries. These are assistant roles, not professional credentials.">
    <SearchField label="Search specialist presets" placeholder="Find science, architecture, finance, sports, history…" value={query} onChange={value=>{setQuery(value);setPage(0);}}/>
    <label>Specialty <select className="cat-field" aria-label="Filter specialist presets" value={group} onChange={event=>{setGroup(event.target.value as PresetGroup|'all');setPage(0);}}>
      <option value="all">All specialties</option>{PRESET_GROUPS.map(label=><option key={label} value={label}>{label} ({BOT_PRESETS.filter(p=>p.group===label).length})</option>)}
    </select></label>
    <Note>{found.length} matching native presets · page {current+1} of {max+1}</Note>
    <Grid label="U1 native specialist bot presets">{found.slice(current*PAGE,(current+1)*PAGE).map((p,index)=>{
      const draft=presetBotDraft(p);
      return <Card key={p.id} index={index} logo={<span className="cat-logo cat-bot-mark" data-size="l" aria-hidden="true"><BotProfileArt bot={{...draft,id:p.id}} Icon={icons[p.domain]}/></span>}
        title={p.title} by="Built in with U1" badges={<><Badge>{p.group}</Badge><Badge>{p.domain==='trading'?'Paper trading only':'Review first'}</Badge></>}
        more={<CatalogInstructions instructions={draft.instructions}/>} actions={<button type="button" className="btn" aria-label={'Review '+p.title+' preset'} onClick={()=>review(p)}><Wand2 size={16}/> Review and use</button>}>
        <p className="cat-clamp">{p.summary}</p><p className="cat-clamp">Output: {p.output}</p>
      </Card>;
    })}</Grid>
    {!found.length&&<Note>No matching native presets. Try another specialty or describe a custom bot above.</Note>}
    <div className="cat-form-actions"><button type="button" className="btn" disabled={current===0} onClick={()=>setPage(current-1)}>Previous presets</button><button type="button" className="btn" disabled={current===max} onClick={()=>setPage(current+1)}>Next presets</button></div>
  </Section>;
}
