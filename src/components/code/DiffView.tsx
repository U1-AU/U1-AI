import { memo, useMemo, useState } from 'react';
import { MessageSquarePlus, X } from 'lucide-react';
import { parseDiff, type DiffRow, type LineComment } from '../../lib/diff';

const SIGN = { add: '+', remove: '−', same: ' ', gap: '' };
const PAGE = 600;

export interface CommentActions {
  add: (comment: Omit<LineComment, 'id'>) => void;
  remove: (id: string) => void;
}

/** One file's changes. Click a line to leave a comment for the model. */
export const DiffView = memo(function DiffView({
  path,
  patch,
  comments = [],
  actions,
}: {
  path: string;
  patch: string;
  comments?: LineComment[];
  actions?: CommentActions;
}) {
  const rows = useMemo(() => parseDiff(patch), [patch]);
  const [limit, setLimit] = useState(PAGE);
  const [writing, setWriting] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const keyOf = (row: Pick<DiffRow, 'line'> & { kind: string }) =>
    `${row.kind === 'remove' ? 'old' : 'new'}:${row.line}`;
  const byLine = new Map<string, LineComment[]>();
  for (const comment of comments) {
    const key = keyOf({ kind: comment.side, line: comment.line });
    byLine.set(key, [...(byLine.get(key) ?? []), comment]);
  }
  const save = (row: DiffRow) => {
    if (row.kind === 'gap' || !draft.trim()) return;
    actions?.add({ path, line: row.line, side: row.kind, quote: row.text, text: draft.trim() });
    setWriting(null);
    setDraft('');
  };

  return (
    <div className="diff custom-scroll" tabIndex={0} role="region" aria-label="Changed lines">
      {rows.slice(0, limit).map((row, index) => {
        if (row.kind === 'gap') return <div key={index} className="diff-gap">⋯</div>;
        const key = keyOf(row);
        return (
          <div key={index}>
            <div className="diff-row" data-kind={row.kind}>
              <span className="diff-line">{row.line}</span>
              <span className="diff-sign">{SIGN[row.kind]}</span>
              <code>{row.text || ' '}</code>
              {actions && (
                <button
                  type="button"
                  aria-label={`Comment on line ${row.line}`}
                  title="Comment on this line"
                  onClick={() => {
                    setWriting(key);
                    setDraft('');
                  }}
                >
                  <MessageSquarePlus />
                </button>
              )}
            </div>
            {byLine.get(key)?.map((comment) => (
              <div key={comment.id} className="diff-comment">
                <strong>Your comment</strong>
                <button type="button" aria-label="Delete comment" onClick={() => actions?.remove(comment.id)}>
                  <X />
                </button>
                <p>{comment.text}</p>
              </div>
            ))}
            {writing === key && (
              <form
                className="diff-comment"
                onSubmit={(event) => {
                  event.preventDefault();
                  save(row);
                }}
              >
                <textarea
                  autoFocus
                  rows={2}
                  aria-label={`Comment for line ${row.line}`}
                  placeholder="What should change here?"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === 'Escape') setWriting(null);
                    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) save(row);
                  }}
                />
                <footer>
                  <button type="button" className="btn" onClick={() => setWriting(null)}>
                    Cancel
                  </button>
                  <button className="btn primary" disabled={!draft.trim()}>
                    Add comment
                  </button>
                </footer>
              </form>
            )}
          </div>
        );
      })}
      {rows.length > limit && (
        <button type="button" className="diff-more" onClick={() => setLimit(limit + PAGE * 4)}>
          Show {Math.min(rows.length - limit, PAGE * 4)} more lines
        </button>
      )}
    </div>
  );
});
