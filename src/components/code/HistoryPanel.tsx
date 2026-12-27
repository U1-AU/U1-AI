import { useEffect, useState } from 'react';
import type { AuditEntry, FileCheckpointMeta, GitStatusInfo } from '../../../shared/types';
import { api } from '../../lib/api';
import { formatRelativeTime } from '../../lib/utils';
import { sure } from '../Sure';

const RESULT = { completed: 'Done', rejected: 'Rejected', failed: 'Failed' };

/** Saved versions of files that U1 changed, recent commits, and what the agent did in this chat. */
export function HistoryPanel({
  root,
  conversationId,
  auditLog,
  busy,
  onRestored,
  onToast,
}: {
  root: string;
  conversationId?: string;
  auditLog: AuditEntry[];
  busy: boolean;
  onRestored: () => void;
  onToast: (message: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [versions, setVersions] = useState<FileCheckpointMeta[]>([]);
  const [git, setGit] = useState<GitStatusInfo | null>(null);
  const report = (err: unknown) => onToast(err instanceof Error ? err.message : String(err), 'error');
  const load = async () => {
    const [saved, status] = await Promise.all([api.getCheckpoints(), api.getGitStatus(root)]);
    setVersions(saved.filter((item) => item.workspaceRoot === root));
    setGit(status);
  };
  useEffect(() => {
    void load().catch(report);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, auditLog.length]);

  const restore = async (item: FileCheckpointMeta) => {
    const effect = item.existed ? 'Its current text is replaced.' : 'The file did not exist then, so it is removed.';
    if (!(await sure(`Restore ${item.relPath} to how it was before this change?`, 'Restore', effect))) return;
    try {
      await api.restoreCheckpoint(item.id);
      onToast(`Restored ${item.relPath}`, 'success');
      await load();
      onRestored();
    } catch (err) {
      report(err);
    }
  };
  const actions = auditLog.filter((item) => item.conversationId === conversationId).slice(0, 60);

  return (
    <div className="panel-body">
      <div className="panel-scroll custom-scroll history-list">
        <h3 className="panel-label">Saved versions</h3>
        {versions.map((item) => (
          <div key={item.id}>
            <span title={item.relPath}>{item.summary}</span>
            <small>
              {formatRelativeTime(item.createdAt)}
              {item.restored && ' · restored'}
            </small>
            <button type="button" className="link" disabled={busy} onClick={() => void restore(item)}>
              Undo
            </button>
          </div>
        ))}
        {!versions.length && <p className="muted">U1 saves the earlier version of each file before it changes it.</p>}

        <h3 className="panel-label">Actions in this task</h3>
        {actions.map((item) => (
          <div key={item.id}>
            <span title={item.summary}>{item.command ?? item.summary}</span>
            <small data-failed={item.status === 'failed'}>{RESULT[item.status]}</small>
          </div>
        ))}
        {!actions.length && <p className="muted">Files read, edits and commands are listed here.</p>}

        {git?.isRepo && (
          <>
            <h3 className="panel-label">Commits on {git.branch}</h3>
            {git.commits.map((item) => (
              <div key={item.hash}>
                <span title={item.subject}>{item.subject}</span>
                <small>
                  {item.hash} · {item.relativeDate}
                </small>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
