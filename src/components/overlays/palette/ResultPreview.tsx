import { useEffect, useState } from 'react';
import type { Conversation, McpServerConfig, Project } from '../../../../shared/types';
import { readPaletteText, type PalettePreview, type PaletteText } from '../../../lib/paletteSearch';

export function ResultPreview({ item, projects, connections, conversations, workspace, conversationId, onSelect, onOpenChat, onProjectChat }: {
  item: PalettePreview;
  projects: Project[];
  connections: McpServerConfig[];
  conversations: Conversation[];
  workspace: string | null;
  conversationId?: string;
  onSelect: (item: PalettePreview) => void;
  onOpenChat: (id: string) => void;
  onProjectChat: (id: string) => void;
}) {
  const [loaded, setLoaded] = useState<{item: PalettePreview; data?: PaletteText; error?: string}>();
  const staleFile = item.kind === 'file' && (item.root !== workspace || item.conversationId !== conversationId);
  useEffect(() => {
    if (item.kind !== 'doc' && item.kind !== 'file' || staleFile) return;
    const stop = new AbortController();
    readPaletteText(item, stop.signal).then(
      data => { if (!stop.signal.aborted) setLoaded({item, data}); },
      err => { if (!stop.signal.aborted) setLoaded({item, error: err instanceof Error ? err.message : 'Preview unavailable.'}); },
    );
    return () => stop.abort();
  }, [item, staleFile]);

  const textPreview = (data: PaletteText) => (
    <>
      <p className="muted">Read-only local preview{data.truncated ? ' · only the first part is shown' : ''}. Nothing has been sent to a model.</p>
      <pre>{data.text || '(Empty document)'}</pre>
    </>
  );

  if (staleFile) return <p role="alert">The attached workspace changed. Search again in the new folder.</p>;
  if (item.kind === 'doc' || item.kind === 'file') {
    if (loaded?.item !== item) return <p role="status">Opening local preview…</p>;
    return loaded.error ? <p role="alert">{loaded.error}</p> : loaded.data ? textPreview(loaded.data) : null;
  }

  if (item.kind === 'connector') {
    const matches = connections.filter(c => c.id === item.id && c.enabled);
    if (matches.length !== 1) return <p role="alert">This connection is no longer available.</p>;
    const c = matches[0];
    return (
      <>
        <p>Enabled connection · {c.needsSignIn ? 'Sign-in needed' : c.status === 'online' ? 'Available at last check' : c.status === 'error' ? 'Needs attention' : 'Not verified yet'}</p>
        <p className="muted">This shows its saved local name and status only. Search does not connect to the service, read remote records or use its tools. Manage authorizations in the Plugins and connectors screen.</p>
      </>
    );
  }

  const matching = projects.filter(p => p.id === item.projectId);
  if (matching.length !== 1) return <p role="alert">This project is unavailable. No information has been moved between projects.</p>;
  const project = matching[0];
  if (item.kind === 'source') {
    const sources = (project.sources ?? []).filter(s => s.name === item.sourceName);
    if (sources.length !== 1) return <p role="alert">This reference is no longer available.</p>;
    return (
      <>
        <p>{project.name}{project.localOnly ? ' · Local-only' : project.isolated ? ' · Project-only context' : ''}</p>
        {textPreview({ text: sources[0].text.slice(0, 48_000), truncated: sources[0].text.length > 48_000 })}
      </>
    );
  }
  const chats = conversations.filter(c => c.projectId === project.id && !c.archived).sort((a,b) => b.updatedAt - a.updatedAt).slice(0, 8);
  return (
    <>
      <p>{project.localOnly ? 'Local-only. Chats here cannot use outside models or tools.' : project.isolated ? 'Project-only context.' : 'Project'}</p>
      <button type="button" className="btn" onClick={() => onProjectChat(project.id)}>Start a chat in this project</button>
      {chats.length > 0 && <h3>Recent project chats</h3>}
      {chats.map(chat => <button type="button" className="btn quiet" key={chat.id} onClick={() => onOpenChat(chat.id)}>{chat.title}</button>)}
      {!!project.sources?.length && <h3>Project reference files</h3>}
      {(project.sources ?? []).map((source, i) => <button type="button" className="btn quiet" key={i} onClick={() => onSelect({ kind:'source', id:JSON.stringify([project.id, source.name]), title:source.name, subtitle:project.name, projectId:project.id, sourceName:source.name })}>{source.name}</button>)}
    </>
  );
}
