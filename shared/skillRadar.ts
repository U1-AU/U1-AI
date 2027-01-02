export const COMMUNITY_RADAR_KINDS = ['bots', 'skills', 'plugins', 'connectors', 'tools'] as const;
export type CommunityRadarKind = typeof COMMUNITY_RADAR_KINDS[number];
export const COMMUNITY_RADAR_LABELS: Record<CommunityRadarKind, string> = {
  bots: 'AI agents', skills: 'Skills', plugins: 'Plugins', connectors: 'Connectors', tools:'AI tools',
};
export const isCommunityRadarKind = (value: unknown): value is CommunityRadarKind =>
  typeof value === 'string' && COMMUNITY_RADAR_KINDS.some(kind => kind === value);
export const COMMUNITY_PERIODS = ['day','week','month','year'] as const;
export type CommunityPeriod=typeof COMMUNITY_PERIODS[number];
export const COMMUNITY_SCOPES=['created','updated'] as const;
export type CommunityScope=typeof COMMUNITY_SCOPES[number];
export const isCommunityPeriod=(value:unknown):value is CommunityPeriod=>COMMUNITY_PERIODS.some(period=>period===value);
export const isCommunityScope=(value:unknown):value is CommunityScope=>COMMUNITY_SCOPES.some(scope=>scope===value);
export interface SkillRadarEntry { repo:string; stars:number; description:string; pushedAt:string; delta?:number; url:string; createdAt?:string; language?:string; license?:string }
export interface SkillRadar { observedAt:string; since:string; items:SkillRadarEntry[]; cached?:boolean; note:string; period?:CommunityPeriod; scope?:CommunityScope; deltaSince?:string }
