import type { LucideIcon } from 'lucide-react';
import type { Bot } from '../../../../shared/types';
import { botArtSeed } from '../../../../shared/botIdentity';

/** Original geometric artwork rendered locally, not a fetched portrait or a model-generated image. */
export function BotProfileArt({bot,Icon}:{bot:Pick<Bot,"id"|"name"|"artworkSeed"|"hue">;Icon:LucideIcon}){
 const seed=botArtSeed(bot), hue=Number.isFinite(bot.hue)?Math.max(0,Math.min(360,bot.hue)):seed%360;
 const initials=bot.name.trim().split(/\s+/).slice(0,2).map(w=>Array.from(w)[0]?.toUpperCase()??'').join('');
 const rotated=seed%180;
 return <span style={{position:'relative',display:'grid',placeItems:'center',width:'100%',height:'100%',overflow:'hidden',borderRadius:'inherit'}} aria-hidden="true">
  <svg viewBox="0 0 64 64" width="100%" height="100%" style={{position:'absolute',inset:0}} focusable="false">
   <rect width="64" height="64" rx="12" fill={`hsl(${hue} 45% 21%)`}/>
   <g transform={`rotate(${rotated} 32 32)`} fill="none">
    <circle cx="32" cy="32" r={18+seed%12} stroke={`hsl(${(hue+35)%360} 88% 72%)`} strokeWidth="1.5" opacity=".65" strokeDasharray={`${4+seed%8} 3`}/>
    <rect x="5" y="18" width="54" height="28" rx={4+seed%9} stroke={`hsl(${(hue+60)%360} 85% 66%)`} opacity=".45" />
    <circle cx={13+seed%8} cy="12" r="3" fill={`hsl(${(hue+80)%360} 90% 75%)`}/>
   </g>
   <text x="56" y="57" textAnchor="end" fontSize="7" fontWeight="700" fill="white" opacity=".85">{initials}</text>
  </svg>
  <Icon size={23} style={{position:'relative',color:'white',filter:'drop-shadow(0 1px 3px #000)'}}/>
 </span>;
}
