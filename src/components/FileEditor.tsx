import { useState } from 'react';
import { createTwoFilesPatch } from 'diff';
import { Pencil, X } from 'lucide-react';
import { sure } from './Sure';
import { approvedFileEdit, changeFileEdit, startFileEdit, type FileEditSession } from '../lib/fileEditSession';

type FileData = { path: string; content: string; truncated: boolean; size: number };

export function FileEditor({
  root,
  file,
  onSaved,
}: {
  root: string;
  file: FileData;
  onSaved: (value: FileData) => void;
}) {
  const [draft, setDraft] = useState<FileEditSession | null>(null);
  const [patch, review] = useState('');
  const [busy, working] = useState(false);
  const [error, report] = useState('');
  const close = async () => {
    if (busy || (draft && draft.content !== draft.original && !(await sure('Discard your changes?', 'Discard')))) return;
    setDraft(null);
    review('');
    report('');
  };
  async function save() {
    if (!patch || draft === null || busy) return;
    working(true);
    try {
      const res = await fetch('/api/workspace/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(approvedFileEdit(root, file.path, draft)),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      onSaved(result);
      setDraft(null);
      review('');
      report('');
    } catch (e) {
      report(e instanceof Error ? e.message : 'Could not save file');
    } finally {
      working(false);
    }
  }
  if (draft === null && (file.truncated || file.content.includes('\uFFFD') || file.content.includes('\0'))) return null;
  return (
    <>
      <button className="edit-trigger" onClick={() => setDraft(startFileEdit(file.content))}>
        <Pencil size={13} />
        Edit
      </button>
      {draft !== null && (
        <dialog
          className="editor file-editor"
          ref={(node) => {
            if (node && !node.open) node.showModal();
          }}
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <h2>
            <span className="truncate">{file.path}</span>
            <button onClick={close} title="Close editor">
              <X />
            </button>
          </h2>
          {patch ? (
            <pre className="custom-scroll" tabIndex={0}>
              {patch.split('\n').map((line, i) => (
                <div
                  key={i}
                  style={{
                    color: line.startsWith('+') ? '#8be4c0' : line.startsWith('-') ? '#ffa2ab' : undefined,
                  }}
                >
                  {line || ' '}
                </div>
              ))}
            </pre>
          ) : (
            <textarea
              spellCheck={false}
              wrap="off"
              aria-label="File contents"
              value={draft.content}
              autoFocus
              onChange={(event) => {
                const content = event.target.value;
                setDraft((session) => session ? changeFileEdit(session, content) : null);
              }}
            />
          )}
          {file.content !== draft.original && <p role="status">This file changed after you began editing. Your draft is preserved; saving will not replace the newer version.</p>}
          {error && <p role="alert">{error}</p>}
          <footer>
            {patch ? (
              <>
                <button disabled={busy} onClick={() => review('')}>
                  Back to editing
                </button>
                <button className="save" disabled={busy} onClick={() => void save()}>
                  {busy ? 'Saving…' : 'Approve & save'}
                </button>
              </>
            ) : (
              <button
                className="save"
                disabled={draft.content === draft.original}
                onClick={() => review(createTwoFilesPatch(file.path, file.path, draft.original, draft.content))}
              >
                Review changes
              </button>
            )}
          </footer>
        </dialog>
      )}
    </>
  );
}
