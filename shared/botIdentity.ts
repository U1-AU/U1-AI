import { BOT_DOMAINS, botDomain, type BotDomain } from './botDomains.js';
import type { Bot } from './types.js';

export const BOT_JOB_TITLES: Record<BotDomain,string> = {
 trading:'Market Research & Signals Analyst', finance:'Finance & Business Analyst', health:'Health Information Researcher', science:'Scientific Evidence Specialist',
 coding:'Software Engineering Specialist', research:'Research & Intelligence Analyst', creative:'Creative Design Specialist', productivity:'Personal Workflow Specialist', general:'Custom Task Specialist'
};
const labels:Record<BotDomain,string>={trading:'Signal',finance:'Ledger',health:'Wellness',science:'Lab',coding:'Forge',research:'Scout',creative:'Studio',productivity:'Flow',general:'Guide'};
const words=['Aster','Nova','Vela','Solis','Orion','Lyra','Atlas','Pavo','Nexus','Halo','Iris','Echo','Vega','Kite','Arc','Dawn'];
/** A presentation-only identity. No goal text is embedded in name or artwork seed. */
export function createBotIdentity(category:BotDomain,id:string):Required<Pick<Bot,'name'|'category'|'jobTitle'|'artworkSeed'|'hue'|'bio'>>{
 const seed=id.replace(/[^a-f0-9]/gi,'').toLowerCase().slice(0,12).padEnd(12,'0');
 const n=Number.parseInt(seed.slice(0,6),16);
 return {name:`${words[n%words.length]} ${labels[category]} ${seed.slice(0,8).toUpperCase()}`,category,jobTitle:BOT_JOB_TITLES[category],bio:BOT_DOMAINS[category].approach.slice(0,280),artworkSeed:seed,hue:n%360};
}
/** Legacy and plugin profiles still render; trading safety labels cannot be hidden by presentation metadata. */
export function botProfileCategory(bot:Pick<Bot,'name'|'description'|'instructions'|'category'>):BotDomain {
 if(bot.instructions.includes('## Mandatory Trading & Risk Guardrails')||botDomain(bot.description||bot.name)==='trading')return 'trading';
 return bot.category&&Object.hasOwn(BOT_DOMAINS,bot.category)?bot.category:botDomain(bot.description||bot.name);
}
export function botArtSeed(bot:Pick<Bot,'id'|'artworkSeed'>):number{
 if(bot.artworkSeed&&/^[0-9a-f]{12}$/.test(bot.artworkSeed))return Number.parseInt(bot.artworkSeed.slice(0,8),16);
 let hash=0;for(const char of bot.id)hash=(Math.imul(31,hash)+char.charCodeAt(0))>>>0;return hash;
}

/** Existing bot descriptions remain unchanged; a missing bio has a local specialty fallback. */
export function botProfileBio(bot:Pick<Bot,"name"|"description"|"instructions"|"category"|"bio">):string {
 return bot.bio?.trim() || BOT_DOMAINS[botProfileCategory(bot)].approach.slice(0,280);
}
