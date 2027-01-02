import { useEffect, useRef, useState } from 'react';
import { Note } from './settings/kit';

type Prepared={id:string;commit:string;arch:'x64'|'arm64';digest:string;size:number;name:string;file:string;health:'sent'|'failed'|'disabled'|'pending';state:'verified'|'unavailable'|'pending';at:number};
type Snapshot={prepared:Prepared|null;records:Prepared[];busy:boolean;error?:string;untracked?:number;incomplete?:boolean};

async function call<T>(url:string,body?:unknown,signal?:AbortSignal):Promise<T>{
 const response=await fetch(url,{signal,...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const result=await response.json();
 if(!response.ok)throw new Error(result.error||'The verified update is unavailable.');
 return result as T;
}

/** No in-place executable modification: download and verify the published disk image, then reveal it. */
export function VerifiedMacDownload({latest,installed,blocked}:{latest?:string;installed:string;blocked:boolean}){
 const [snapshot,setSnapshot]=useState<Snapshot>();
 const [actionBusy,setActionBusy]=useState(false);
 const [error,setError]=useState('');
 const [eligibility,setEligibility]=useState<string>();
 const live=useRef(true);
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 useEffect(()=>{
  let active=true,timer:number|undefined;
  const controller=new AbortController();
  const refresh=async()=>{
   try{
    const result=await call<Snapshot>('/api/upkeep/mac-release/prepared',undefined,controller.signal);
    if(!active)return;
    setSnapshot(result);
    // A download continues if Settings is closed. Reopening while the backend is busy
    // must keep the action disabled and observe the final persisted receipt.
    if(result.busy||actionBusy)timer=window.setTimeout(refresh,900);
   }catch(e){
    if(!active||controller.signal.aborted)return;
    setError(e instanceof Error?e.message:'Prepared update status unavailable.');
    if(actionBusy)timer=window.setTimeout(refresh,1200);
   }
  };
  void refresh();
  return()=>{active=false;controller.abort();window.clearTimeout(timer);};
 },[actionBusy]);
 const busy=actionBusy||snapshot?.busy===true||!snapshot;
 const records=snapshot?.records??[];
 const prepared=records.find(r=>r.state==='verified'&&r.commit===latest)??snapshot?.prepared??null;
 const current=prepared&&prepared.commit===latest;
 useEffect(()=>{setEligibility(undefined);},[prepared?.id]);
 const history=records.filter(r=>r.id!==prepared?.id);
 const download=async()=>{
  if(!latest||blocked||latest===installed||busy)return;
  setActionBusy(true);setError('');setEligibility(undefined);
  try{
   const result=await call<Snapshot>('/api/upkeep/mac-release/prepare',{expected:latest,confirmed:true});
   if(live.current)setSnapshot(result);
  }catch(e){if(live.current)setError(e instanceof Error?e.message:'The update could not be prepared.');}
  finally{if(live.current)setActionBusy(false);}
 };
 const reveal=async(id:string)=>{
  if(busy)return;
  setActionBusy(true);setError('');
  try{const result=await call<Snapshot>('/api/upkeep/mac-release/reveal',{id});if(live.current)setSnapshot(result);}
  catch(e){if(live.current)setError(e instanceof Error?e.message:'The verified download cannot be revealed.');}
  finally{if(live.current)setActionBusy(false);}
 };
 const preflight=async()=>{
  if(!prepared||busy||blocked)return;
  setActionBusy(true);setError('');setEligibility(undefined);
  try{
   const result=await call<Snapshot&{eligible:{notarized:true}}>('/api/upkeep/mac-release/preflight',{id:prepared.id,confirmed:true});
   if(live.current){setSnapshot(result);setEligibility(prepared.id);}
  }catch(e){if(live.current)setError(e instanceof Error?e.message:'Native inspection failed. No app was replaced.');}
  finally{if(live.current)setActionBusy(false);}
 };
 return <div className="st-form">
  {latest&&latest!==installed&&<button type="button" className="btn primary" disabled={blocked||busy} onClick={()=>void download()}>{busy?'Downloading and verifying…':current?'Verify or refresh installer':'Prepare verified Mac installer'}</button>}
  {(error||snapshot?.error)&&<Note tone="bad" role="alert">{error||snapshot?.error}</Note>}
  {prepared&&<>
    <Note role="status">Checksum-verified disk image for {prepared.commit.slice(0,7)} · {(prepared.size/1024/1024).toFixed(1)} MiB. U1 rechecks the saved bytes before revealing them. No app has been installed or launched by this verifier. Your app and data are unchanged.</Note>
    <details><summary>Verified download details</summary><p style={{overflowWrap:'anywhere'}}>{prepared.file}</p><code style={{overflowWrap:'anywhere'}}>{prepared.digest}</code></details>
    {prepared.health==='sent'?<Note>Sent the existing opted-in numeric HEALTH summary.</Note>:prepared.health==='failed'?<Note tone="ember">HEALTH reporting failed; the installer download is still verified.</Note>:prepared.health==='pending'?<Note>HEALTH delivery has not completed; the verified archive is retained.</Note>:<Note>Automatic HEALTH reporting is not configured or allowed.</Note>}
    <button type="button" className="btn" disabled={busy} onClick={()=>void reveal(prepared.id)}>Show verified installer in Finder</button>
    <button type="button" className="btn quiet" disabled={busy||blocked} onClick={()=>void preflight()}>Check native signature and notarization</button>
    {eligibility===prepared.id&&<Note role="status">Apple-notarized Developer ID, app identity, architecture and embedded source verified. No app was replaced or launched.</Note>}
    <Note>The download checks the published checksum and release provenance, not Apple notarization. Back up your current app and encrypted profile, then quit U1 normally before a manual install. Review macOS security prompts. Automatic replacement/relaunch is not enabled by this verifier.</Note>
  </>}
  {!!history.length&&<details><summary>Retained downloads ({history.length})</summary>{history.map(record=><div key={record.id}>
    <p>{record.commit.slice(0,7)} · {record.state==='verified'?'Previously verified':record.state==='pending'?'Preparing':'Unavailable or interrupted'}</p>
    <small style={{overflowWrap:'anywhere'}}>{record.file}</small>
    {record.state==='verified'?<button type="button" className="btn quiet" disabled={busy} onClick={()=>void reveal(record.id)}>Show retained installer in Finder</button>:<Note tone="ember">This local path is retained for recovery only. Do not use an unverified installer; prepare a new download.</Note>}
  </div>)}</details>}
  {!!snapshot?.untracked&&<Note tone="ember">Older untracked staging folders are preserved as-is. U1 does not delete files it cannot identify.</Note>}
  {snapshot?.incomplete&&<Note tone="ember">The staging list reached its safety limit. Move or remove old downloads yourself before preparing another.</Note>}
 </div>;
}
