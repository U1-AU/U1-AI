import { useState } from 'react';
import { GitBranch, ShieldCheck } from 'lucide-react';
import type { PluginSourcePreview } from '../../shared/plugins';
import { pluginsApi } from '../lib/plugins';
import { errorText } from './catalog/discover';
import type { RunPlugin } from './InstalledPlugins';

/** Explicit review and install of a public, pinned, text-only plugin. */
export function PluginSourcePull({conversationId,run,onClose,initialLink=''}:{initialLink?:string;conversationId?:string;run:RunPlugin;onClose:()=>void}) {
  const [link,setLink]=useState(initialLink);
  const [preview,setPreview]=useState<PluginSourcePreview>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  return <section className="cat-detail" aria-label="Pull plugin from source">
    <h2><GitBranch size={20}/> Pull plugin from source</h2>
    <p>Review a public GitHub repository containing a root Claude or Codex plugin manifest and standard SKILL.md files. Only reviewed text instructions are imported. No scripts, hooks, connectors, dependencies, agents or supporting files are installed. The plugin starts disabled.</p>
    <label htmlFor="plugin-source-url">Public GitHub repository URL</label>
    <input id="plugin-source-url" className="st-input" value={link} disabled={busy} placeholder="https://github.com/owner/repository" onChange={event=>{setLink(event.target.value);setPreview(undefined);setError('');}}/>
    <p className="cat-note">Inspecting contacts GitHub for this public repository only. No chat, files, credentials or project contents are sent. Private/offline projects cannot pull a source.</p>
    <div className="cat-form-actions">
      <button type="button" className="btn primary" disabled={busy||!link.trim()} onClick={async()=>{
        setBusy(true);setError('');setPreview(undefined);
        try{setPreview(await pluginsApi.previewSource(link,conversationId));}catch(failure){setError(errorText(failure));}finally{setBusy(false);}
      }}>{busy&&!preview?'Inspecting…':'Inspect source'}</button>
      <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>
    </div>
    {error&&<p role="alert" className="cat-note">{error}</p>}
    {preview&&<section aria-label="Reviewed source preview">
      <h3>{preview.name}</h3><p>{preview.description}</p>
      <dl><dt>Repository</dt><dd>{preview.repository}</dd><dt>Pinned commit</dt><dd><code>{preview.commit}</code></dd><dt>Repository-declared license</dt><dd>{preview.license}</dd><dt>Original manifest</dt><dd>{preview.madeFor}</dd></dl>
      <p><ShieldCheck size={16}/> Review untrusted instructions before enabling. U1 does not verify the publisher's identity or safety beyond matching the repository and pinned source. Compatibility is limited to instruction text.</p>
      <details><summary>Original manifest (not installed)</summary><pre className="cat-source-text">{preview.manifest}</pre></details>
      {preview.skills.map(skill=><details key={skill.path} open><summary>{skill.path}</summary><pre className="cat-source-text">{skill.text}</pre></details>)}
      <button type="button" className="btn primary" disabled={busy} onClick={async()=>{
        setBusy(true);
        try{if(await run(()=>pluginsApi.installSource(preview.token,conversationId),'Installed reviewed instructions. The plugin is disabled.'))onClose();}finally{setBusy(false);}
      }}>Approve and install disabled</button>
    </section>}
  </section>;
}
