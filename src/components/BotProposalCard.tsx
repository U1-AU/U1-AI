import { useRef, useState } from 'react';
import { Bot, Check, Globe, ShieldCheck, X, ChartNoAxesCombined, Wallet, HeartPulse, FlaskConical, Code2, Telescope, Palette, CalendarClock } from 'lucide-react';
import { BOT_DOMAINS } from '../../shared/botDomains';
import { BotProfileArt } from './catalog/plugins/BotProfileArt';
import type { ChatMessage } from '../../shared/types';

const icons={trading:ChartNoAxesCombined,finance:Wallet,health:HeartPulse,science:FlaskConical,coding:Code2,research:Telescope,creative:Palette,productivity:CalendarClock,general:Bot} as const;
type Proposal = NonNullable<ChatMessage['botProposal']>;
export function BotProposalCard({proposal,busy,onDecide,onOpenBots}:{proposal:Proposal;busy:boolean;onDecide?:(decision:'create'|'dismiss',research?:boolean)=>Promise<void>;onOpenBots?:()=>void}) {
 const [working,setWorking]=useState(false), [error,setError]=useState('');
 const locked=useRef(false);
 const profile=BOT_DOMAINS[proposal.domain]??BOT_DOMAINS.general;
 async function decide(decision:'create'|'dismiss',research=false){
   if(locked.current||busy||!onDecide)return;
   locked.current=true;setWorking(true);setError('');
   try{await onDecide(decision,research);}catch(e){setError(e instanceof Error?e.message:'Could not save the decision. Try again.');}
   finally{locked.current=false;setWorking(false);}
 }
 return <section className="bot-proposal-card" aria-label="Bot proposal" aria-busy={working}>
   <header>{proposal.profile?<span className="bot-proposal-avatar"><BotProfileArt bot={{id:proposal.botId??proposal.profile.artworkSeed,...proposal.profile}} Icon={icons[proposal.domain]??Bot}/></span>:<Bot aria-hidden="true"/>}<div><strong>{proposal.profile?.name??`${profile.label} bot`}</strong>{proposal.profile&&<small>{proposal.profile.jobTitle}</small>}<small>{proposal.status==='created'?'Created · not running':proposal.status==='dismissed'?'Dismissed · no bot created':'Proposed · awaiting approval'}</small></div></header>
   {proposal.profile&&<p className="bot-proposal-bio">{proposal.profile.bio}</p>}
   <p className="bot-proposal-goal">{proposal.goal}</p>
   {proposal.status==='pending' && <>
     <p>{profile.approach}</p><p className="bot-proposal-permission"><ShieldCheck aria-hidden="true"/>{profile.permission}. Model: {proposal.model}. Approval creates a profile only — no schedule, connector or background work starts.</p>
     {proposal.domain==='trading'&&<p><strong>Research and paper trading only.</strong> You must review and submit any actual order yourself.</p>}
     {proposal.webAllowed&&<p>Optional public research searches generic documentation about this specialty; your private goal is not sent to search.</p>}
     <div className="bot-proposal-actions">
       <button className="btn primary" disabled={busy||working||!onDecide} onClick={()=>void decide('create')}><Check/>Approve &amp; create</button>
       {proposal.webAllowed&&<button className="btn" disabled={busy||working||!onDecide} onClick={()=>void decide('create',true)}><Globe/>Approve, research &amp; create</button>}
       <button className="btn quiet" disabled={busy||working||!onDecide} onClick={()=>void decide('dismiss')}><X/>Dismiss</button>
     </div>
     {working&&<p role="status">Saving your decision…</p>}
     {error&&<p role="alert">{error}</p>}
   </>}
   {proposal.status==='created'&&onOpenBots&&<button className="btn" onClick={onOpenBots}>Open Bots</button>}
 </section>;
}
