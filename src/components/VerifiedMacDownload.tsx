import { useEffect, useState } from 'react';
import { Note } from './settings/kit';

type Prepared={id:string;commit:string;arch:'x64'|'arm64';digest:string;size:number;name:string;file:string;health:'sent'|'failed'|'disabled'};

async function call<T>(url:string,body?:unknown):Promise<T>{
 const response=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:undefined);
 const result=await response.json();
 if(!response.ok)throw new Error(result.error||'The verified update is unavailable.');
 return result as T;
}

/** No in-place executable modification: download and verify the published disk image, then reveal it. */
export function VerifiedMacDownload({latest,installed,blocked}:{latest?:string;installed:string;blocked:boolean}){
 const [prepared,setPrepared]=useState<Prepared|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{
  let live=true;
  call<{prepared:Prepared|null;busy:boolean}>('/api/upkeep/mac-release/prepared').then(result=>{if(live)setPrepared(result.prepared);},()=>undefined);
  return()=>{live=false;};
 },[]);
 const download=async()=>{
  if(!latest||blocked||latest===installed||busy)return;
  setBusy(true);setError('');
  try{
   const result=await call<{prepared:Prepared}>('/api/upkeep/mac-release/prepare',{expected:latest,confirmed:true});
   setPrepared(result.prepared);
  }catch(e){setError(e instanceof Error?e.message:'The update could not be prepared.');}
  finally{setBusy(false);}
 };
 const reveal=async()=>{
  if(!prepared||busy)return;
  setBusy(true);setError('');
  try{await call('/api/upkeep/mac-release/reveal',{id:prepared.id});}
  catch(e){setError(e instanceof Error?e.message:'The verified download cannot be revealed.');}
  finally{setBusy(false);}
 };
 const current=prepared&&prepared.commit===latest;
 return <div className="st-form">
  {latest&&latest!==installed&&!current&&<button type="button" className="btn primary" disabled={blocked||busy} onClick={()=>void download()}>{busy?'Downloading and verifying…':'Prepare verified Mac installer'}</button>}
  {error&&<Note tone="bad" role="alert">{error}</Note>}
  {prepared&&<>
    <Note role="status">Checksum-verified disk image for {prepared.commit.slice(0,7)} · {(prepared.size/1024/1024).toFixed(1)} MiB. It has not been mounted, installed or launched. Your app and data are unchanged.</Note>
    <details><summary>Verified download details</summary><p style={{overflowWrap:'anywhere'}}>{prepared.file}</p><code style={{overflowWrap:'anywhere'}}>{prepared.digest}</code></details>
    {prepared.health==='sent'?<Note>Sent the existing opted-in numeric HEALTH summary.</Note>:prepared.health==='failed'?<Note tone="ember">HEALTH reporting failed; the installer download is still verified.</Note>:<Note>Automatic HEALTH reporting is not configured or allowed.</Note>}
    <button type="button" className="btn" disabled={busy} onClick={()=>void reveal()}>Show verified installer in Finder</button>
    <Note>This checks the published checksum and release provenance, not Apple notarization. Back up your current app and encrypted profile, then quit U1 normally before a manual install. Review macOS security prompts. Automatic replacement/relaunch is not enabled by this verifier.</Note>
  </>}
 </div>;
}
