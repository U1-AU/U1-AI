export const BRIEFING_CATEGORIES = ['projects','tasks','inbox','system','trading','github'] as const;
export type BriefingCategory = typeof BRIEFING_CATEGORIES[number];
export const BRIEFING_LABELS: Record<BriefingCategory,string> = {projects:'Project activity',tasks:'Tasks and reminders',inbox:'Inbox',system:'System and models',trading:'Trading overview',github:'GitHub repositories'};
export interface BriefingSubscriptions {categories:BriefingCategory[]; projectIds:string[]; botIds:string[]}
export const defaultBriefingSubscriptions = ():BriefingSubscriptions=>({categories:['projects','tasks','inbox','system','trading'],projectIds:[],botIds:[]});
export function updateBriefingItem(prefs:BriefingSubscriptions,kind:'projectIds'|'botIds',id:string,on:boolean):BriefingSubscriptions {
 return {...prefs,[kind]:on?[...new Set([...prefs[kind],id])]:prefs[kind].filter(item=>item!==id)};
}
