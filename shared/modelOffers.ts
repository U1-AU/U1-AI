import { cloudProviderOf, runsOnline } from './models.js';
import { costOf } from './prices.js';
import type { AppSettings, InstalledModel } from './types.js';

export type OfferFilter='all'|'free-local'|'free-cloud'|'paid'|'unknown'|'open-weights';
export const OFFER_FILTERS:Array<{id:OfferFilter;label:string}>=[
 {id:'all',label:'All models'},{id:'free-local',label:'Free / local'},{id:'free-cloud',label:'Free cloud'},
 {id:'paid',label:'Paid'},{id:'unknown',label:'Unknown'},{id:'open-weights',label:'Open weights'},
];
export type OfferInput=Pick<InstalledModel,'name'|'usageCost'|'cloud'|'remote'> & {
 /** A catalog download can run locally; its price is conditional on local execution. */
 downloadable?:boolean;
 /** Browsing an entry is not evidence it is installed or runnable through the selected engine. */
 catalogEntry?:boolean;
 /** Known online listing that is not an installed provider model. */
 onlineListing?:boolean;
 /** Declared metadata, not evidence of the exact installed artifact. */
 licence?:string;
 licenceOrigin?:'engine'|'catalog';
};
export type OfferSettings=Pick<AppSettings,'provider'|'ollamaUrl'|'localApiUrl'>;
export type OfferKind='free-local'|'free-cloud'|'paid'|'unknown';
export interface OfferLabel {label:string;detail:string;tone:'free'|'cloud'|'paid'|'unknown'|'license'}
export interface ModelOffer {kind:OfferKind;remote:boolean;labels:OfferLabel[];openWeights:boolean}

interface PublishedLicense {id:string;url:string;}
const qwen=(repo:string)=>({id:'Apache-2.0',url:'https://huggingface.co/Qwen/'+repo+'/blob/main/LICENSE'});
const q2=qwen('Qwen3.5-2B'),q4=qwen('Qwen3.5-4B'),q9=qwen('Qwen3.5-9B'),coder=qwen('Qwen3-Coder-30B-A3B-Instruct');
const gpt={id:'Apache-2.0',url:'https://huggingface.co/openai/gpt-oss-20b/blob/main/LICENSE'};
/** Selected exact upstream model identifiers. This documents published license terms,
 * not a guarantee of the digest, third-party derivative, training data, or OSI model status. */
const published:Record<string,PublishedLicense>={
 'qwen3.5:2b':q2,'qwen3.5:2b-q4_k_m':q2,'qwen3.5:4b':q4,'qwen3.5:9b':q9,
 'qwen3-coder:30b':coder,'gpt-oss:20b':gpt,
 'openrouter:qwen/qwen3.5-2b':q2,'openrouter:qwen/qwen3.5-4b':q4,'openrouter:qwen/qwen3.5-9b':q9,
 'openrouter:qwen/qwen3-coder-30b-a3b-instruct':coder,'openrouter:openai/gpt-oss-20b':gpt,
};
const reviewed=(name:string)=>published[name.toLowerCase().replace(/^(openrouter:.*):free$/,'$1')];
const SPDX=new Set(['apache-2.0','mit','bsd-2-clause','bsd-3-clause','isc','mpl-2.0','gpl-2.0','gpl-3.0','agpl-3.0','cc0-1.0']);
const meaningless=/^(open|community|unknown|unverified|other|none|commercial api|n\/a|-)$/i;
const loopback=(value:string|undefined):boolean=>{
 try{const url=new URL(value||'');return ['http:','https:'].includes(url.protocol)&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&!url.username&&!url.password;}catch{return false;}
};
export function modelOffer(model:OfferInput,settings?:OfferSettings):ModelOffer {
 const labels:OfferLabel[]=[];
 const billedName=model.onlineListing?model.name.replace(/^(openai|anthropic|google)\//i,'$1:'):model.name;
 const provider=model.cloud??cloudProviderOf(billedName);
 const configured=settings?.provider==='ollama'?settings.ollamaUrl:settings?.localApiUrl;
 const catalogDownload=model.downloadable===true;
 const remote=Boolean(provider||model.remote||runsOnline(model.name)||model.onlineListing||(!model.catalogEntry&&!catalogDownload&&configured&&!loopback(configured)));
 const confirmedLocal=!remote&&(catalogDownload||(!model.catalogEntry&&settings?.provider==='ollama'&&loopback(configured)));
 let kind:OfferKind='unknown';
 const declared=model.usageCost;
 // Free cloud is only the verified free catalog classification plus the exact free variant.
 const verifiedFreeCloud=provider==='openrouter'&&declared==='free'&&(model.name.endsWith(':free')||model.name==='openrouter:openrouter/free');
 if(remote){
   labels.push({label:'CLOUD',tone:'cloud',detail:'Inference runs beyond this device or uses an online provider; account authorization and network controls apply.'});
   if(verifiedFreeCloud){kind='free-cloud';labels.push({label:'FREE',tone:'free',detail:'Verified free OpenRouter variant; availability and rate limits apply, no paid fallback.'});}
   else if(declared==='paid'||(provider&&provider!=='openrouter'&&Number(costOf(billedName,{read:1,written:1}))>0)){
     kind='paid';labels.push({label:'PAID',tone:'paid',detail:'This model has a listed paid inference tariff; account credits or separate free limits do not guarantee zero cost.'});
   }else labels.push({label:declared==='zero-listed'?'$0 LISTED · UNVERIFIED':'PRICE UNKNOWN',tone:'unknown',detail:'No verified free inference entitlement. Check the provider and account terms; do not assume it is free.'});
 }else if(confirmedLocal&&!declared){
   kind='free-local';labels.push({label:'FREE / LOCAL',tone:'free',detail:catalogDownload?'Downloadable model for local execution; no per-token provider fee when run locally. Download access and hardware costs can vary.':'Runs through local Ollama; no per-token provider fee. Local electricity and hardware costs still apply.'});
 }else if(declared==='paid'){
   kind='paid';labels.push({label:'PAID',tone:'paid',detail:'A paid price was declared by its provider.'});
 }else{
   if(!model.catalogEntry&&settings&&loopback(configured))labels.push({label:'LOCAL ENDPOINT',tone:'cloud',detail:'The endpoint is local, but a compatible gateway can forward requests elsewhere.'});
   labels.push({label:'PRICE UNKNOWN',tone:'unknown',detail:'The provider or local execution cost cannot be verified.'});
 }
 const raw=model.licence?.trim().slice(0,80);
 const known=reviewed(model.name);
 // Prefer actual metadata, including restrictive terms and conflicts, over a published base-name match.
 const licence=raw&&!meaningless.test(raw)?raw:known?.id;
 const permissive=!!licence&&SPDX.has(licence.toLowerCase());
 const openWeights=permissive&&Boolean(known||catalogDownload||confirmedLocal);
 if(!licence) labels.push({label:'LICENSE UNKNOWN',tone:'unknown',detail:'No specific license evidence was provided. Free inference does not make a model open source.'});
 else {
   const provenance=raw&&!meaningless.test(raw)?(model.licenceOrigin==='engine'?'engine metadata':'catalog metadata'):'published base';
   const detail=(openWeights?'Open-weight license terms; not a certification of training-data openness or the exact installed artifact. ':permissive?'Permissive license metadata; published model weights have not been established for this offer. ':'Review these model-specific or restrictive terms; not certified open source. ')
      + 'Source: '+provenance+(known&&known.id.toLowerCase()===licence.toLowerCase()?'. '+known.url:'')+'.';
   labels.push({label:(openWeights?'OPEN WEIGHTS · ':'LICENSE · ')+licence,tone:'license',detail});
 }
 return {kind,remote,labels,openWeights};
}
export function matchesOfferFilter(offer:ModelOffer,filter:OfferFilter):boolean {
 return filter==='all'||(filter==='open-weights'?offer.openWeights:offer.kind===filter);
}
