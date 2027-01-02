export const COMMUNITY_RADAR_KINDS = ['bots', 'skills', 'plugins', 'connectors'] as const;
export type CommunityRadarKind = typeof COMMUNITY_RADAR_KINDS[number];
export const COMMUNITY_RADAR_LABELS: Record<CommunityRadarKind, string> = {
  bots: 'AI agents', skills: 'Skills', plugins: 'Plugins', connectors: 'Connectors',
};
export const isCommunityRadarKind = (value: unknown): value is CommunityRadarKind =>
  typeof value === 'string' && COMMUNITY_RADAR_KINDS.some(kind => kind === value);
export interface SkillRadarEntry { repo:string; stars:number; description:string; pushedAt:string; delta?:number; url:string }
export interface SkillRadar { observedAt:string; since:string; items:SkillRadarEntry[]; cached?:boolean; note:string }
