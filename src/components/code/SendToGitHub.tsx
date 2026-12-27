import { useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import type { ProjectChanges, Publishable } from '../../../shared/types';
import { api } from '../../lib/api';

const branchFrom = (title: string) => `u1/${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '') || 'changes'}`;

/** Sends the commits to GitHub on their own branch, then links to the page that makes the pull request. */
export function SendToGitHub({
  root,
  state,
  busy,
  unsaved,
  onChanges,
  onClose,
}: {
  root: string;
  state: Publishable;
  busy: boolean;
  /** Changed files that are in no commit yet */
  unsaved: number;
  onChanges: (changes: ProjectChanges) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(state.titles.at(-1) ?? '');
  const [text, setText] = useState(state.titles.length > 1 ? [...state.titles].reverse().map((line) => `- ${line}`).join('\n') : '');
  const [branch, setBranch] = useState(state.branch ?? branchFrom(state.titles.at(-1) ?? ''));
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');

  if (url) {
    return (
      <div className="commit">
        <p role="status">
          Your commits are on GitHub, in the branch {branch}. The last step is there: check the text and create the pull request.
        </p>
        <footer>
          <span />
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <a className="btn primary" href={url} target="_blank" rel="noreferrer">
            Open GitHub <ExternalLink />
          </a>
        </footer>
      </div>
    );
  }
  return (
    <form
      className="commit"
      onSubmit={(event) => {
        event.preventDefault();
        setWorking(true);
        setError('');
        api
          .publish(root, { branch: branch.trim(), title: title.trim(), text })
          .then((result) => {
            onChanges(result.changes);
            setUrl(result.url);
          })
          .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
          .finally(() => setWorking(false));
      }}
    >
      <p>
        Sends {state.titles.length} {state.titles.length === 1 ? 'commit' : 'commits'} to {state.repo}. Everyone who can open that repository can read them.
        {unsaved > 0 && ` ${unsaved} changed ${unsaved === 1 ? 'file is' : 'files are'} not in a commit, so ${unsaved === 1 ? 'it stays' : 'they stay'} here.`}
      </p>
      {state.secrets.length > 0 && <p role="alert">These commits touch files that often hold secrets: {state.secrets.join(', ')}. Check them before you send.</p>}
      <label>
        Title
        <input required maxLength={250} value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label>
        What changed
        <textarea rows={3} maxLength={4000} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <label>
        Branch
        <input required spellCheck={false} maxLength={200} value={branch} onChange={(event) => setBranch(event.target.value)} />
      </label>
      {error && <p role="alert">{error}</p>}
      <footer>
        <span />
        <button type="button" className="btn" disabled={working} onClick={onClose}>
          Cancel
        </button>
        <button className="btn primary" disabled={busy || working || !title.trim() || !branch.trim()}>
          {working && <Loader2 className="animate-spin" />}
          Send to GitHub
        </button>
      </footer>
    </form>
  );
}
