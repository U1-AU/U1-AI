import { useEffect, useState } from 'react';
import { request } from '../lib/local';
import { Note } from './settings/kit';

export function OwnerReleaseAccess(){
 const [configured,setConfigured]=useState<boolean>();
 const [available,setAvailable]=useState(true);
 const [token,setToken]=useState('');
 const [busy,setBusy]=useState(false);
 const [status,setStatus]=useState('');
 useEffect(()=>{let live=true;void request<{configured:boolean;available:boolean}>('/api/upkeep/owner-release-access').then(data=>{if(live){setConfigured(data.configured);setAvailable(data.available)}},()=>{if(live)setStatus('Owner connection status unavailable.')});return()=>{live=false};},[]);
 const change=async(remove:boolean)=>{
  setBusy(true);setStatus('');
  const value=token.trim();setToken('');
  try{
   const data=await request<{configured:boolean;available:boolean}>('/api/upkeep/owner-release-access',remove?'DELETE':'PUT',remove?{confirmed:true}:{token:value});
   setConfigured(data.configured);setAvailable(data.available);setStatus(remove?'Owner credential removed.':'Saved locally. Use Check now to verify access.');
  }catch(error){setStatus(error instanceof Error?error.message:'Owner connection unavailable.');}
  finally{setBusy(false);}
 };
 return <details>
  <summary>Private GitHub releases (owner only)</summary>
  <Note>Use your own fine-grained GitHub personal access token for U1-AU/U1-AI only, Contents: Read. Never give this token to beta testers. It stays in the Mac’s private encrypted credential store. A token grants repository read access; this is not a tester download service.</Note>
  <Note>{configured===true?(available?'Owner token saved (not a live access check).':'Saved owner token unavailable. Unlock the Keychain or explicitly remove the saved token, then save a new one.'):configured===false?'No owner token saved. Public releases can still be checked.':'Checking saved credential status…'}</Note>
  <form onSubmit={event=>{event.preventDefault();if(token.trim())void change(false)}}>
   <label>Owner release token <input type="password" aria-label="Owner release token" autoComplete="new-password" maxLength={512} value={token} onChange={event=>setToken(event.target.value)} placeholder="github_pat_…"/></label>
   <button className="btn" disabled={busy||!token.trim()} type="submit">Save owner token</button>
  </form>
  {configured&&<button type="button" className="btn quiet" disabled={busy} onClick={()=>void change(true)}>Remove owner token</button>}
  {status&&<Note role="status">{status}</Note>}
 </details>;
}
