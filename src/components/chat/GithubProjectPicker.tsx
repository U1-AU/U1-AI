import { useEffect, useState } from 'react';
import { GitBranch } from 'lucide-react';
import { filterGithubProjects, githubProjectQuery, githubPickerAction, type GithubProject, type GithubProjectsResponse } from '../../../shared/githubProjects';
import { request } from '../../lib/local';

export function useGithubProjectPicker({text, conversationId, blocked, enabled}:{text:string;conversationId?:string;blocked:boolean;enabled:boolean}) {
  const query = githubProjectQuery(text);
  const [dismissed,setDismissed] = useState(false);
  const [result,setResult] = useState<GithubProjectsResponse>();
  const [index,setIndex] = useState(0);
  const [selected,setSelected] = useState<GithubProject>();
  const active = enabled && query !== undefined;
  useEffect(()=>{setDismissed(false);setIndex(0);setSelected(undefined)},[text,conversationId,blocked,enabled]);
  useEffect(()=>{
    setResult(undefined);
    if (!active || blocked) return;
    let alive=true;
    void request<GithubProjectsResponse>('/api/apps/github-projects','POST',{conversationId}).then(data=>{if(alive)setResult(data)},()=>{if(alive)setResult({state:'unavailable',repositories:[]})});
    return()=>{alive=false};
  },[active,conversationId,blocked]);
  const open = active && !dismissed;
  const items = open && !blocked && result?.state==='connected' ? filterGithubProjects(result.repositories,query) : [];
  return {open, items, index, selected:open&&!blocked?selected:undefined, result:blocked ? {state:'blocked' as const,repositories:[]} : result,
    pick:(item:GithubProject)=>setSelected(item),
    dismiss:()=>{setDismissed(true);setSelected(undefined)},
    key:(key:string,shift:boolean)=>{
      if (!open) return false;
      if (selected && key==='Enter' && !shift) return true;
      const action=githubPickerAction(key,shift,selected?0:items.length);
      if(!action)return false;
      if(action==='dismiss'){setDismissed(true);setSelected(undefined)}
      if(action==='next')setIndex(i=>(i+1)%items.length);
      if(action==='previous')setIndex(i=>(i+items.length-1)%items.length);
      if(action==='select')setSelected(items[index]??items[0]);
      return true;
    }};
}

export function GithubProjectPicker({picker,conversationId,onAttach,onOpenLocal}:{picker:ReturnType<typeof useGithubProjectPicker>;conversationId?:string;onAttach:(path:string)=>Promise<void>;onOpenLocal:()=>void}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [downloaded,setDownloaded] = useState<{path:string;repo:string}>();
  const choice=picker.selected;
  useEffect(()=>{setDownloaded(undefined);setError('')},[choice?.fullName,conversationId]);
  if (!picker.open) return null;
  const state=picker.result?.state;
  return <div className="chat-pop chat-suggest github-project-picker custom-scroll" aria-label="GitHub projects">
    {choice ? <div className="chat-suggest-text">
      <b>{choice.fullName}</b>
      <small>{choice.private ? 'Private repository — metadata only. Choose an existing local checkout; no credentials will be passed to Git.' : 'Public repository — download with no credentials, then explicitly open in Code.'}</small>
      {choice.private ? <button type="button" className="btn" onClick={()=>{picker.dismiss();onOpenLocal()}}>Choose local checkout (not yet verified)</button> : downloaded?.repo.toLowerCase()===choice.fullName.toLowerCase() ? <button type="button" className="btn" disabled={busy} onClick={()=>{setBusy(true);void onAttach(downloaded.path).then(()=>picker.dismiss(),()=>setError('Could not attach the downloaded checkout.')).finally(()=>setBusy(false))}}>Open verified checkout in Code</button> :
      <button type="button" className="btn" disabled={busy} onClick={()=>{setBusy(true);setError('');void request<{path:string;repo:string}>('/api/apps/git-clone','POST',{url:choice.fullName,conversationId}).then(setDownloaded,()=>setError('Download failed. For private repositories, choose an existing local checkout.')).finally(()=>setBusy(false))}}>{busy?'Downloading…':'Download public repository'}</button>}
      {!choice.private && !downloaded && <button type="button" className="btn quiet" disabled={busy} onClick={()=>{picker.dismiss();onOpenLocal()}}>Use an existing local checkout instead</button>}
      {error&&<small role="alert">{error}</small>}
    </div> : <>
      <div className="chat-suggest-text"><b>GitHub projects</b><small>{state==='blocked'?'Outside connections or private project mode block GitHub lookup.':state==='disconnected'?'GitHub not connected. Configure the read-only metadata connection in Companion.':state==='unavailable'?'GitHub unavailable. Check the configured connection.':state==='connected'?'Choose a repository to review. No chat text is sent.':'Checking authorized repositories…'}</small></div>
      {state==='connected'&&<div role="listbox" aria-label="Authorized repositories" className="github-project-options">{picker.items.map((repo,i)=><button type="button" role="option" aria-selected={i===picker.index} key={repo.fullName} ref={node=>{if(i===picker.index)node?.scrollIntoView({block:'nearest'})}} onMouseDown={e=>e.preventDefault()} onClick={()=>picker.pick(repo)}><span className="chat-suggest-icon"><GitBranch/></span><span className="chat-suggest-text"><b>{repo.fullName}</b><small>{repo.private?'Private metadata':'Public'}{repo.defaultBranch?' · '+repo.defaultBranch:''}</small></span></button>)}</div>}
      {state==='connected'&&!picker.items.length&&<small>No matching accessible repository.</small>}
      {picker.result?.limited&&<small>First 500 accessible repositories; some may be omitted.</small>}
    </>}
    <button type="button" className="btn quiet" onClick={picker.dismiss}>Dismiss · Escape</button>
  </div>;
}
