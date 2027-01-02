import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Bell, BookOpen, CalendarClock, Check, CircleAlert, ClipboardList, Inbox, MessageCircle, Plus, ShieldCheck } from 'lucide-react';
import type { AppSettings, LocalTask } from '../../shared/types';
import { reminderDraft } from '../../shared/reminders';
import type { Library } from '../lib/useLibrary';
import type { useInbox } from '../lib/useInbox';
import { studio } from '../lib/studio';
import { api } from '../lib/api';
import { request } from '../lib/local';
import { notificationsOn, setNotifications } from '../lib/notify';
import { Badge, Panel, Stat, Toggle } from '../ui';
import { U1Logo } from './U1Logo';

interface ActionItem { id:string; scope:'global'; kind:'action'; title:string; owner:string; dueAt:number|null; status:'open'|'done'|'cancelled'; source?:string; notes?:string }
const localDate = (time:number) => { const d=new Date(time); return new Date(time-d.getTimezoneOffset()*60_000).toISOString().slice(0,16); };
const dueLabel = (at:number) => new Date(at).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const endpoint = '/api/ops-suite/personal/items';

/** Brings real saved local records, reminders and approvals into one personal workspace. */
export function CompanionPanel({settings,library,inbox,tasks,onRefreshTasks,onOpenTask,onOpenInbox,onManageTasks,onSettings,onAsk,onToast}: {
 settings:AppSettings; library:Library; inbox:ReturnType<typeof useInbox>; tasks:LocalTask[];
 onRefreshTasks:()=>Promise<void>; onOpenTask:(task:LocalTask)=>void; onOpenInbox:()=>void; onManageTasks:()=>void; onSettings:(patch:Partial<AppSettings>)=>Promise<void>;
 onAsk:(prompt:string)=>void; onToast:(message:string,kind?:'info'|'success'|'error')=>void;
}) {
 const [reminder,setReminder]=useState(''); const [when,setWhen]=useState(()=>localDate(Date.now()+3600000));
 const [repeat,setRepeat]=useState<LocalTask['repeat']>('once'); const [memory,setMemory]=useState(''); const [action,setAction]=useState(''); const [question,setQuestion]=useState('');
 const [actions,setActions]=useState<ActionItem[]|null>(null); const [error,setError]=useState(''); const [busy,setBusy]=useState(false);
 const [notifying,setNotifying]=useState(notificationsOn);
 const refresh = async()=>{ const result=await request<{items:ActionItem[]}>(`${endpoint}?scope=global&kind=action&status=open`); setActions(result.items); setError(''); };
 useEffect(()=>{ let live=true; request<{items:ActionItem[]}>(`${endpoint}?scope=global&kind=action&status=open`).then(res=>{if(live)setActions(res.items)},()=>{if(live)setError('Could not read your action list. Try again.')}); return()=>{live=false} },[]);
 const run=async(fn:()=>Promise<void>)=>{setBusy(true);try{await fn()}catch(err){onToast(err instanceof Error?err.message:'Could not save', 'error')}finally{setBusy(false)}};
 const upcoming=tasks.filter(t=>t.kind==='reminder'&&t.enabled).sort((a,b)=>a.nextRun-b.nextRun);
 const next=upcoming[0]; const data=inbox.inbox; const hour=new Date().getHours();
 return <div className="companion custom-scroll">
  <motion.section className="companion-hero ui-panel" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}}>
   <span className="companion-avatar" data-working={Boolean(data?.running.length)||undefined}><U1Logo size={46} /></span>
   <div><Badge tone="aqua" dot>Local workspace</Badge><h2 className="display">Good {hour<12?'morning':hour<18?'afternoon':'evening'}</h2><p>Your personal AI companion. Keep track of what matters, what’s running, and what needs your attention.</p></div>
   <form className="companion-input" onSubmit={e=>{e.preventDefault();if(question.trim()){onAsk(question.trim());setQuestion('')}}}><input aria-label="Ask U1 Companion" placeholder="What can I take off your plate?" value={question} onChange={e=>setQuestion(e.target.value)}/><button type="submit" className="btn primary" disabled={!question.trim()}><MessageCircle/> Ask U1</button></form>
  </motion.section>
  <div className="companion-stats"><Stat label="Needs approval" value={data?data.needs.length:'—'} tone={data?.needs.length?'ember':'neutral'}/><Stat label="Working now" value={data?data.running.length:'—'} tone={data?.running.length?'aqua':'neutral'}/><Stat label="Reminders" value={upcoming.length}/><Stat label="Open actions" value={actions?.length??'—'}/></div>
  <div className="companion-grid">
   <Panel title="Reminders" icon={CalendarClock} live={Boolean(next && next.nextRun<=Date.now())} action={<Badge>{upcoming.length} scheduled</Badge>}>
    <p className="companion-note">No AI model or internet needed. U1 must be running and the computer awake; missed reminders appear when it starts again.</p>
    <form className="companion-form" onSubmit={e=>{e.preventDefault();void run(async()=>{await studio<LocalTask>('tasks',reminderDraft(reminder,new Date(when).getTime(),repeat));await onRefreshTasks();setReminder('');onToast('Reminder scheduled.','success')})}}>
     <label>What to remember<input required maxLength={1000} placeholder="Check the oven" value={reminder} onChange={e=>setReminder(e.target.value)}/></label>
     <div className="companion-pair"><label>When<input required type="datetime-local" value={when} onChange={e=>setWhen(e.target.value)}/></label><label>Repeat<select value={repeat} onChange={e=>setRepeat(e.target.value as LocalTask['repeat'])}><option value="once">Once</option><option value="daily">Daily</option><option value="weekdays">Weekdays</option><option value="weekly">Weekly</option></select></label></div>
     <button className="btn primary" disabled={busy||!reminder.trim()}><Plus/> Set reminder</button>
    </form>
    <ul className="companion-list">{upcoming.slice(0,5).map(t=><li key={t.id}><span>{t.name}<small>{dueLabel(t.nextRun)}</small></span><button type="button" className="btn quiet" onClick={()=>onOpenTask(t)}>Review</button></li>)}</ul>
    {!upcoming.length&&<p className="companion-note">No reminders scheduled.</p>}
    <button type="button" className="btn quiet" onClick={onManageTasks}><CalendarClock/> Manage scheduled work</button>
   </Panel>
   <Panel title="Your actions" icon={ClipboardList} action={<Badge>{actions?`${actions.length} open`:error?'Unavailable':'Loading'}</Badge>}>
    <p className="companion-note">Keep a simple private list. Nothing is sent or completed without your action.</p>
    <form className="companion-input" onSubmit={e=>{e.preventDefault();void run(async()=>{await request(endpoint,'POST',{scope:'global',kind:'action',title:action.trim(),owner:'You',status:'open'});await refresh();setAction('')})}}><input required aria-label="New action" maxLength={300} placeholder="Add something to do" value={action} onChange={e=>setAction(e.target.value)}/><button className="btn" disabled={busy||!action.trim()}><Plus/> Add</button></form>
    {error&&<p role="alert" className="companion-note"><CircleAlert/> {error} <button className="btn quiet" onClick={()=>void run(refresh)}>Retry</button></p>}
    <ul className="companion-list">{actions?.map(item=><li key={item.id}><span>{item.title}{item.dueAt&&<small>{dueLabel(item.dueAt)}</small>}</span><button type="button" className="btn quiet" aria-label={`Complete ${item.title}`} disabled={busy} onClick={()=>void run(async()=>{await request(endpoint,'POST',{...item,status:'done'});await refresh()})}><Check/> Done</button></li>)}</ul>
    {actions?.length===0&&<p className="companion-note">Nothing on your list yet.</p>}
   </Panel>
   <Panel title="Memory" icon={BookOpen} action={<Badge>{library.memories.length} saved</Badge>}>
    <Toggle label="Learn from chats" checked={Boolean(settings.autoLearnMemory)} hint="Your choice. You can review, edit or forget memories in Settings." onChange={on=>void run(()=>onSettings({autoLearnMemory:on}))}/>
    <form className="companion-input" onSubmit={e=>{e.preventDefault();void run(async()=>{const item=await api.addMemory(memory.trim(),'preference');library.setMemories(old=>old.some(m=>m.id===item.id)?old:[item,...old]);setMemory('');onToast('Saved to U1 memory.','success')})}}><input aria-label="Something to remember" maxLength={1000} placeholder="Remember a preference" value={memory} onChange={e=>setMemory(e.target.value)}/><button className="btn" disabled={busy||!memory.trim()}><Plus/> Remember</button></form>
    <p className="companion-note">Your saved memory is separate from reminders and actions.</p>
   </Panel>
   <Panel title="Notifications & activity" icon={Bell} action={<Badge tone={notifying?'aqua':'neutral'}>{notifying?'Enabled':'Off or unavailable'}</Badge>}>
    <Toggle label="Desktop notifications" checked={notifying} onChange={on=>void run(async()=>{const granted=await setNotifications(on);setNotifying(granted);if(on&&!granted)onToast('Notification permission is not granted. Check system settings.','info')})} hint="System permission and quiet-hour settings apply. Reminder previews hide their text."/>
    <Toggle label="Morning summary" checked={Boolean(settings.morningSummary)} onChange={on=>void run(()=>onSettings({morningSummary:on}))} hint="A local summary of completed work and waiting approvals when U1 opens."/>
    <button className="btn" onClick={onOpenInbox}><Inbox/> Open inbox {inbox.count>0&&<Badge tone="ember">{inbox.count}</Badge>}</button>
    <p className="companion-note"><ShieldCheck/> No background web searches or purchases are started by this page. Schedule longer tasks explicitly.</p>
   </Panel>
  </div>
 </div>;
}
