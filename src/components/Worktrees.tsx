import { useEffect, useState } from 'react';
import { GitBranch, Plus } from 'lucide-react';
import { studio } from '../lib/studio';

type Tree = { folder: string; branch: string };
export function Worktrees({
  root,
  onAttach,
  blocked,
}: {
  root: string;
  onAttach: (path: string) => Promise<void>;
  blocked: boolean;
}) {
  const [trees, list] = useState<Tree[]>([]);
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  const [slug, setSlug] = useState('');
  const [open, toggle] = useState(false);
  useEffect(() => {
    let active = true;
    studio<Tree[]>('worktrees?root=' + encodeURIComponent(root))
      .then((data) => {
        if (active) list(data);
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [root]);
  async function change(tree?: Tree) {
    fail('');
    setBusy(true);
    try {
      const next = tree ?? (await studio<Tree>('worktrees', { root, slug, approved: true }));
      if (!tree) list((prev) => [next, ...prev]);
      await onAttach(next.folder);
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="worktrees">
      <button disabled={blocked} title="New worktree" onClick={() => toggle(!open)}>
        <Plus size={14} />
        New worktree
      </button>
      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void change();
          }}
        >
          <input
            required
            pattern="[a-z0-9][a-z0-9\-]{0,47}"
            maxLength={48}
            aria-label="Branch name"
            value={slug}
            placeholder="feature-name"
            onChange={(e) => setSlug(e.target.value)}
          />
          <p>
            Create u1/{slug || '…'} from HEAD in {root}.u1-{slug || '…'}. Uncommitted changes stay here.
          </p>
          <button disabled={busy || blocked || !slug}>Create and open</button>
        </form>
      )}
      {trees.map((tree) => (
        <button
          key={tree.folder}
          title={tree.folder}
          disabled={tree.folder === root || busy || blocked}
          onClick={() => void change(tree)}
        >
          <GitBranch size={13} />
          <span className="truncate">{tree.branch}</span>
          {tree.folder === root ? ' ✓' : ''}
        </button>
      ))}
      {blocked && <p>Finish the current turn and resolve pending approvals before switching.</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
