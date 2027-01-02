import { useEffect, useState } from 'react';
import { Badge } from '../../../ui';
import type { AppSettings, ImageMaker } from '../../../../shared/types';
import type { Library } from '../../../lib/useLibrary';
import { api } from '../../../lib/api';
import { Card, Grid, LogoTile, Section, Note } from '../parts';

export function CompatibilityPacks({library,settings,onCloud,onOpenRouter,onSources,onPlugins}:{library:Library;settings:AppSettings;onCloud:()=>void;onOpenRouter:()=>void;onSources:()=>void;onPlugins:(tab:'skills'|'connectors')=>void}){
 const [makers,setMakers]=useState<ImageMaker[]>();
 useEffect(()=>{let alive=true;void api.imageMakers().then(x=>{if(alive)setMakers(x);},()=>{});return()=>{alive=false;}},[settings.allowPaidModels,settings.blockOutside]);
 const canva=library.mcpServers.find(x=>x.name.toLowerCase()==='canva');
 const designSkill=library.extras.skills.find(x=>x.name.toLowerCase().includes('ui/ux pro max'));
 const freeConnected=library.models.some(x=>x.cloud==='openrouter'&&x.usageCost==='free');
 return <Section title="Compatibility packs" note="Choose a capability, not a pile of downloads. U1 checks what is actually available and keeps accounts and costs separate.">
 <Note>Local and verified free models are primary. Optional paid providers stay disabled until explicitly enabled; external skills and connectors require review.</Note>
 <Grid label="Compatibility packs">
 <Card logo={<LogoTile of={['stable diffusion']}/>} title="Local image studio" by="U1 · local image generation" badges={<Badge>{makers?makers.some(x=>x.id==='local')?'Engine detected':'Engine required':'Checking engine'}</Badge>} actions={<a className="btn" href="https://github.com/AUTOMATIC1111/stable-diffusion-webui" target="_blank" rel="noreferrer">Local setup guide</a>}>Generate or edit images without per-request fees when a compatible local engine is installed.</Card>
 <Card logo={<LogoTile of={['openrouter']}/>} title="Free model gateway" by="OpenRouter" badges={<Badge tone={freeConnected?'aqua':'neutral'}>{freeConnected?'Free models available':'Connect account'}</Badge>} actions={<button className="btn" onClick={onOpenRouter}>Configure free models</button>}>Browse verified free variants. No paid fallback, subject to provider limits and your model approval.</Card>
 <Card logo={<LogoTile of={['google']}/>} title="Nano Banana" by="Google · optional paid API" badges={<Badge>{makers?.some(x=>x.id==='google:gemini-nano-banana-3')?'Available':settings.allowPaidModels?'Account required':'Blocked by free-only policy'}</Badge>} actions={<button className="btn" onClick={onCloud}>View optional connection</button>}>Image generation and editing are available only after separate paid access and personal account authorization.</Card>
 <Card logo={<LogoTile of={['canva']}/>} title="Canva studio" by="Canva · editable designs" badges={<Badge>{canva?.enabled&&canva.status==='online'?'Connected':'Permission required'}</Badge>} actions={<button className="btn" onClick={()=>onPlugins('connectors')}>View connectors</button>}>Use your own Canva account to create and edit layouts through its authorized connector.</Card>
 <Card logo={<LogoTile of={['UI/UX']}/>} title="UI/UX Pro Max" by="Open design skill" badges={<Badge>{designSkill?'Imported':'Review required'}</Badge>} actions={<button className="btn" onClick={()=>onPlugins('skills')}>Review skill</button>}>Import reviewable design instructions. Supporting scripts are not silently executed.</Card>
 <Card logo={<LogoTile of={['omniroute']}/>} title="OmniRoute" by="Optional compatible gateway" badges={<Badge>{settings.allowPaidModels?'Check local service':'Price unknown · blocked'}</Badge>} actions={<button className="btn" onClick={onSources}>View local servers</button>}>A separate local gateway, not U1’s brain. It may route to paid services, so free-only U1 does not use it.</Card>
 </Grid></Section>;
}
