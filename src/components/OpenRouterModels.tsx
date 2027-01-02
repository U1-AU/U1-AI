import {useEffect,useState} from 'react';
import {Badge,Panel,Toggle} from '../ui';
import {api} from '../lib/api';
import {request} from '../lib/local';
import {displayModelName} from '../../shared/models';
import type {AppSettings,CloudProvider,InstalledModel} from '../../shared/types';
import {Provider} from './CloudModels';
import {BrandIcon} from './BrandIcon';
import {Note} from './catalog/parts';
import {errorText} from './catalog/discover';

interface Props {settings:AppSettings;models:InstalledModel[];onUpdate:(patch:Partial<AppSettings>)=>Promise<void>;onRefresh:()=>Promise<void>;onPaidSettings:()=>void}

/** Built-in provider authorization and a separate, explicit routing eligibility list. */
export function OpenRouterModels({settings,models,onUpdate,onRefresh,onPaidSettings}:Props){
 const [provider,setProvider]=useState<CloudProvider>();
 const [catalog,setCatalog]=useState<InstalledModel[]>([]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [query,setQuery]=useState('');
 const allowed=settings.openRouterAllowedModels??[];
 const paused=!settings.openRouterEnabled;
 const connected=Boolean(provider?.keyEnding);
 const load=async(refresh=false)=>{const result=await request<{models:InstalledModel[]}>('/api/providers/openrouter/catalog',refresh?'POST':'GET');setCatalog(result.models)};
 const run=async(fn:()=>Promise<void>)=>{setBusy(true);setError('');try{await fn()}catch(e){setError(errorText(e))}finally{setBusy(false)}};
 useEffect(()=>{let live=true;void api.getProviders().then(rows=>{if(live)setProvider(rows.find(p=>p.id==='openrouter'))},e=>{if(live)setError(errorText(e))});void load().catch(e=>{if(live)setError(errorText(e))});return()=>{live=false}},[settings.blockOutside]);
 const update=async(patch:Partial<AppSettings>)=>{await onUpdate(patch);await onRefresh()};
 const shown=catalog.filter(m=>[m.name,m.label].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 return <div className="cat-cloud">
   <Panel title="OpenRouter · built into U1" action={<Badge tone={connected&&!paused&&!settings.blockOutside?'aqua':'neutral'}>{!connected?'Not connected':settings.blockOutside?'Offline':paused?'Inference paused':'Inference enabled'}</Badge>}>
    <p className="cat-panel-text">No separate application or service installation. Authorize your own account once, enable the connection, then choose the models U1 may use. Enabling models only makes them eligible; model-change approval still applies. Local models remain available without this connection.</p>
    <Toggle label="Enable OpenRouter inference" checked={!paused} disabled={busy||!connected||settings.blockOutside} onChange={on=>void run(()=>update({openRouterEnabled:on}))}/>
    <p className="cat-panel-text">Pause inference without removing your saved key. Messages sent to enabled cloud models leave this computer. Free inference is subject to availability and rate limits, and never falls back to paid inference.</p>
   </Panel>
   {provider&&<Provider provider={provider} index={0} models={models.filter(m=>m.cloud==='openrouter')} blocked={settings.blockOutside} onChange={async rows=>{
    setProvider(rows.find(p=>p.id==='openrouter'));await onUpdate({openRouterEnabled:false,openRouterAllowedModels:[]});await load();await onRefresh();
   }}/>}
   {connected&&<Panel title="Choose eligible models" action={<Badge>{allowed.length} allowed</Badge>}>
    <p className="cat-panel-text">Only individually enabled, verified free models enter U1’s model picker and automatic recommendations. Paid variants require separate paid opt-in and an individual enable switch; unknown prices stay unavailable.</p>
    <button type="button" className="btn" disabled={busy||settings.blockOutside} onClick={()=>void run(()=>load(true))}>Refresh OpenRouter catalog</button>
    <button type="button" className="btn quiet" onClick={onPaidSettings}>Paid model settings</button>
    <label>Find a model<input className="cat-field" type="search" value={query} onChange={event=>setQuery(event.target.value)} /></label>
    <ul className="cat-provider-models">{shown.map(model=>{
      const checked=allowed.includes(model.name);
      const freeVariant=model.name.endsWith(':free')||model.name==='openrouter:openrouter/free';
      const eligible=(freeVariant&&model.usageCost==='free')||(!freeVariant&&settings.allowPaidModels===true&&model.usageCost==='paid');
      return <li key={model.name}>
       <BrandIcon of={[model.name,model.label]} size={22}/>
       <Toggle label={displayModelName(model)} checked={checked&&eligible} disabled={busy||!eligible||settings.blockOutside} onChange={on=>void run(()=>update({openRouterAllowedModels:on?[...new Set([...allowed,model.name])]:allowed.filter(name=>name!==model.name)}))}/>
       <Badge tone={model.usageCost==='free'?'aqua':'neutral'}>{model.usageCost==='free'?'Verified free':model.usageCost==='paid'?'Paid':'Price unverified'}</Badge>
       {!eligible&&checked&&<button className="btn quiet" disabled={busy} onClick={()=>void run(()=>update({openRouterAllowedModels:allowed.filter(n=>n!==model.name)}))}>Remove saved eligibility</button>}
      </li>;
    })}</ul>
    {!catalog.length&&<Note>{settings.blockOutside?'Outside connections are blocked.': 'No catalog loaded. Refresh to verify available models; no availability is assumed.'}</Note>}
    {allowed.filter(name=>!catalog.some(m=>m.name===name)).map(name=><p key={name}>{name} · saved selection, availability unverified <button type="button" className="btn quiet" disabled={busy} onClick={()=>void run(()=>update({openRouterAllowedModels:allowed.filter(n=>n!==name)}))}>Remove</button></p>)}
   </Panel>}
   {error&&<Note alert>{error}</Note>}
 </div>
}
