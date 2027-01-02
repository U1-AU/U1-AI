import fs from 'node:fs';
import { writePrivate } from './secrets.js';
import type { DailyBriefing } from '../shared/types.js';
import { defaultBriefingSubscriptions, type BriefingSubscriptions, type BriefingCategory } from '../shared/briefingPreferences.js';

const calendar = new Intl.DateTimeFormat('en-CA', {timeZone:'Australia/Melbourne',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
export function melbourneDay(now:number): {day:string;due:boolean} {
 const parts=Object.fromEntries(calendar.formatToParts(now).map(p=>[p.type,p.value]));
 return {day:`${parts.year}-${parts.month}-${parts.day}`,due:Number(parts.hour)>=11};
}

export interface BriefingInput {
 subscriptions?:BriefingSubscriptions; selected?:DailyBriefing['sections']; github?:string;
 projects:number; activeProjects:number; projectChats:number; reminders:number; overdueReminders:number; scheduledTasks:number; completed:number; failures:number; approvals:number; running:number; defaultModel:string; provider:string; offline:boolean; halted:boolean;
}
export function buildDailyBriefing(day:string,at:number,s:BriefingInput):DailyBriefing {
 const categories=s.subscriptions??defaultBriefingSubscriptions();
 const core: Array<{category:BriefingCategory;title:string;body:string}> = [
  {category:'projects',title:'Project activity',body:`${s.projects} projects with saved chats; ${s.activeProjects} with activity in the last 24 hours (${s.projectChats} updated project chats). This reflects saved chat activity, not code verification.`},
  {category:'tasks',title:'Tasks & reminders',body:`${s.reminders} reminders enabled, ${s.overdueReminders} due or overdue; ${s.scheduledTasks} other scheduled tasks enabled.`},
  {category:'inbox',title:'Inbox',body:`${s.completed} successful inbox results and ${s.failures} failed results in the last 24 hours; ${s.approvals} waiting for approval; ${s.running} running now.`},
  {category:'system',title:'System & models',body:`U1 server running; emergency stop ${s.halted?'engaged':'not engaged'}. Default model: ${s.defaultModel} (${s.provider}); availability not checked. Outside connections ${s.offline?'blocked':'subject to permissions'}.`},
  {category:'trading',title:'Trading overview',body:'Live market feed not connected to this briefing. No market signal is available. Review any separately generated supervised signals in their bot; you submit any real order yourself.'}
 ];
 const sections=core.filter(r=>categories.categories.includes(r.category)).map(({title,body})=>({title,body}));
 sections.push(...(s.selected??[]));
 if(categories.categories.includes('github')) sections.push({title:'GitHub repositories',body:s.github??'GitHub not connected to this briefing.'});
 return {id:`briefing:${day}`,day,at,sections};
}

/** One receipt per Melbourne calendar day. No model, web searches or private chat excerpts. */
export class BriefingLedger {
 constructor(private file:string){}
 private read():DailyBriefing[] {
  try {
   const data:unknown=JSON.parse(fs.readFileSync(this.file,'utf8'));
   if(!Array.isArray(data)) throw new Error('Invalid daily briefing receipts');
   if(data.some(r=>!r || typeof r.day!=='string'||typeof r.id!=='string'||typeof r.at!=='number'||!Array.isArray(r.sections))) throw new Error('Invalid daily briefing receipt');
   return data as DailyBriefing[];
  } catch(error) {
   if((error as NodeJS.ErrnoException).code==='ENOENT') return [];
   throw error;
  }
 }
 latest():DailyBriefing|undefined {return this.read().at(-1)}
 due(enabled:boolean,now=Date.now()):boolean {const {day,due}=melbourneDay(now);return enabled&&due&&!this.read().some(r=>r.day===day)}
 tick(enabled:boolean,snapshot:()=>BriefingInput,now=Date.now()):DailyBriefing|undefined {
  if(!enabled) return;
  const {day,due}=melbourneDay(now);
  if(!due) return;
  const previous=this.read();
  if(previous.some(r=>r.day===day)) return previous.find(r=>r.day===day);
  // Fail before publishing if the receipt cannot be persisted.
  const next=buildDailyBriefing(day,now,snapshot());
  writePrivate(this.file,JSON.stringify([...previous,next].sort((a,b)=>a.day.localeCompare(b.day)).slice(-31)));
  return next;
 }
}
