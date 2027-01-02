export interface SkillRadarEntry { repo:string; stars:number; description:string; pushedAt:string; delta?:number; url:string }
export interface SkillRadar { observedAt:string; since:string; items:SkillRadarEntry[]; cached?:boolean; note:string }
