import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Loader2, Sparkles } from 'lucide-react';
import type { ChangedFile, ProjectChanges, ToolCallRecord } from '../../../shared/types';
import { api } from '../../lib/api';
import { countChanges, describeComments, type LineComment } from '../../lib/diff';
import { isEdit } from '../../lib/taskStatus';
import { DiffView, type CommentActions } from './DiffView';
import { SendToGitHub } from './SendToGitHub';
import { sure } from '../Sure';

interface Props {
  root: string;
  changes: ProjectChanges | null;
  error: string;
  pending: ToolCallRecord[];
  busy: boolean;
  comments: LineComment[];
  onComments: (update: (previous: LineComment[]) => LineComment[]) => void;
  /** Sends review comments. Waiting proposals are rejected with them. */
  onSendReview: (text: string) => void;
  onChanges: (changes: ProjectChanges) => void;
  onToast: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

const STATUS = { added: 'New file', modified: '', deleted: 'Deleted' };

function FileCard({
  path,
  status,
  added,
  removed,
  patch,
  note,
  comments,
  actions,
  children,
}: ChangedFile & { comments: LineComment[]; actions: CommentActions; children?: React.ReactNode }) {
  const [open, setOpen] = useState(patch.length < 40_000);
  return (
    <article className="change">
      <header>
        <button type="button" className="change-name" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronRight data-open={open} />
          <span title={path}>{path}</span>
        </button>
        <small>
          {STATUS[status]}
          {added > 0 && <b data-kind="add">+{added}</b>}
          {removed > 0 && <b data-kind="remove">−{removed}</b>}
        </small>
        {children}
      </header>
      {open && note && <p className="muted">{note}</p>}
      {open && patch && <DiffView path={path} patch={patch} comments={comments} actions={actions} />}
    </article>
  );
}

export function ChangesPanel({
  root,
  changes,
  error,
  pending,
  busy,
  comments,
  onComments,
  onSendReview,
  onChanges,
  onToast,
}: Props) {
  const [committing, setCommitting] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState('');
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [working, setWorking] = useState<'' | 'draft' | 'commit' | 'revert'>('');
  useEffect(() => {
    setCommitting(false);
    setSending(false);
    setExcluded(new Set());
  }, [root]);

  const actions = useMemo<CommentActions>(
    () => ({
      add: (comment) => onComments((previous) => [...previous, { ...comment, id: crypto.randomUUID() }]),
      remove: (id) => onComments((previous) => previous.filter((comment) => comment.id !== id)),
    }),
    [onComments],
  );
  const edits = pending.filter(isEdit);
  const files = changes?.files ?? [];
  const canSend = Boolean(changes?.publish?.titles.length);
  // Files that may hold secrets are never part of a commit made here.
  const chosen = files.filter((file) => !file.secret && !excluded.has(file.path));

  const run = async (kind: 'draft' | 'commit' | 'revert', work: () => Promise<void>) => {
    setWorking(kind);
    try {
      await work();
    } catch (err) {
      onToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setWorking('');
    }
  };
  const revert = async (file: ChangedFile) => {
    const effect = file.status === 'added' ? 'This removes the new file.' : 'This restores its earlier version.';
    if (!(await sure(`Revert ${file.path}?`, 'Revert', `${effect} You can undo it in History.`))) return;
    void run('revert', async () => onChanges(await api.revertFile(root, file.path)));
  };

  return (
    <div className="panel-body">
      <div className="panel-scroll custom-scroll">
        {error && <p role="alert">{error}</p>}
        {edits.length > 0 && (
          <>
            <h3 className="panel-label" data-tone="warn">Waiting for your approval</h3>
            {edits.map((call) => (
              <FileCard
                key={call.id}
                path={call.targetPath ?? ''}
                status={call.name === 'delete_file' ? 'deleted' : call.isNewFile ? 'added' : 'modified'}
                {...countChanges(call.diff ?? '')}
                patch={call.diff ?? ''}
                comments={comments.filter((comment) => comment.path === call.targetPath)}
                actions={actions}
              />
            ))}
          </>
        )}
        {edits.length > 0 && files.length > 0 && <h3 className="panel-label">Already in the folder</h3>}
        {files.map((file) => (
          <FileCard
            key={file.path}
            {...file}
            comments={edits.some((call) => call.targetPath === file.path) ? [] : comments.filter((c) => c.path === file.path)}
            actions={actions}
          >
            {committing ? (
              <input
                type="checkbox"
                aria-label={`Include ${file.path}`}
                disabled={file.secret}
                checked={chosen.includes(file)}
                onChange={() =>
                  setExcluded((previous) => {
                    const next = new Set(previous);
                    if (!next.delete(file.path)) next.add(file.path);
                    return next;
                  })
                }
              />
            ) : (
              <button type="button" className="link" disabled={busy || working !== ''} onClick={() => revert(file)}>
                Revert
              </button>
            )}
          </FileCard>
        ))}
        {changes && changes.omitted > 0 && <p className="muted">{changes.omitted} more changed files are not listed.</p>}
        {changes && !files.length && !edits.length && (
          <div className="panel-empty">
            <strong>No changes yet</strong>
            <p>
              {changes.source === 'git'
                ? 'Edits to this folder appear here, compared with your last commit.'
                : 'Edits that U1 makes appear here. This folder does not use Git, so your own edits are not tracked.'}
            </p>
          </div>
        )}
      </div>

      {committing && (
        <form
          className="commit"
          onSubmit={(event) => {
            event.preventDefault();
            void run('commit', async () => {
              const result = await api.commitFiles(root, message, chosen.map((file) => file.path));
              onChanges(result.changes);
              setCommitting(false);
              setMessage('');
              onToast(`Committed ${result.hash} on ${result.changes.branch}`, 'success');
            });
          }}
        >
          <textarea
            autoFocus
            rows={3}
            aria-label="Commit message"
            placeholder="Describe this change"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
          />
          <footer>
            <button
              type="button"
              className="btn quiet"
              disabled={working !== ''}
              onClick={() => void run('draft', async () => setMessage((await api.draftCommitMessage(root)).message))}
            >
              {working === 'draft' ? <Loader2 className="animate-spin" /> : <Sparkles />}
              Draft for me
            </button>
            <span />
            <button type="button" className="btn" onClick={() => setCommitting(false)}>
              Cancel
            </button>
            <button className="btn primary" disabled={!message.trim() || !chosen.length || busy || working !== ''}>
              {working === 'commit' && <Loader2 className="animate-spin" />}
              Commit {chosen.length} {chosen.length === 1 ? 'file' : 'files'}
            </button>
          </footer>
        </form>
      )}

      {sending && changes?.publish && (
        <SendToGitHub root={root} state={changes.publish} busy={busy} unsaved={files.length} onChanges={onChanges} onClose={() => setSending(false)} />
      )}

      {!committing && !sending && (comments.length > 0 || canSend || (changes?.source === 'git' && files.length > 0)) && (
        <footer className="panel-footer">
          <span>
            {comments.length > 0
              ? `${comments.length} ${comments.length === 1 ? 'comment' : 'comments'}`
              : canSend && `${changes!.publish!.titles.length} ${changes!.publish!.titles.length === 1 ? 'commit is' : 'commits are'} not in ${changes!.publish!.base} on GitHub`}
          </span>
          {comments.length > 0 && (
            <button
              className="btn"
              disabled={busy}
              title={pending.length ? 'Rejects the waiting proposals and asks for a new version' : undefined}
              onClick={() => {
                onSendReview(describeComments(comments));
                onComments(() => []);
              }}
            >
              {pending.length ? 'Reject and send comments' : 'Send comments'}
            </button>
          )}
          {canSend && (
            <button className={files.length ? 'btn' : 'btn primary'} disabled={busy} onClick={() => setSending(true)}>
              Pull request
            </button>
          )}
          {changes?.source === 'git' && files.length > 0 && (
            <button className="btn primary" disabled={busy || edits.length > 0} onClick={() => setCommitting(true)}>
              Commit
            </button>
          )}
        </footer>
      )}
    </div>
  );
}
