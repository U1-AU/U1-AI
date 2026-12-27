import { useEffect, useState } from 'react';
import { ArrowUp, ChevronRight, Folder, FolderGit2, FolderOpen, X } from 'lucide-react';
import type { BrowseDirResponse } from '../../shared/types';
import { api } from '../lib/api';

const nameOf = (path: string) => path.split('/').filter(Boolean).pop() ?? path;

/** Chooses the folder that the open chat works in. */
export function FolderPicker({
  recent,
  active,
  onChoose,
  onLeave,
  onClose,
}: {
  recent: string[];
  active: string | null;
  onChoose: (path: string) => Promise<void>;
  onLeave: () => Promise<void>;
  onClose: () => void;
}) {
  const [place, setPlace] = useState<BrowseDirResponse>();
  const [path, setPath] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  };
  const look = (folder?: string) =>
    attempt(async () => {
      const found = await api.browseDirectories(folder);
      setPlace(found);
      setPath(found.currentPath);
    });
  useEffect(() => void look(active ?? undefined), []);

  const choose = (folder: string) =>
    attempt(async () => {
      await onChoose(folder);
      onClose();
    });
  const others = recent.filter((folder) => folder !== active).slice(0, 5);

  return (
    <dialog
      className="editor folders"
      ref={(node) => {
        if (!node || node.open) return;
        node.showModal();
        node.querySelector<HTMLElement>('.folder-list')?.focus();
      }}
      onCancel={onClose}
    >
      <h2>
        <span>
          <FolderOpen /> Work in a folder
        </span>
        <button type="button" title="Close" onClick={onClose}>
          <X />
        </button>
      </h2>
      <p>U1 reads and changes files in this folder only. It shows you each change and command first, unless you turn that off for a chat.</p>

      {active && (
        <div className="folder-active">
          <FolderGit2 />
          <span title={active}>
            <b>{nameOf(active)}</b>
            <small>This chat works here</small>
          </span>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() =>
              void attempt(async () => {
                await onLeave();
                onClose();
              })
            }
          >
            Leave folder
          </button>
        </div>
      )}

      {others.length > 0 && (
        <section>
          <h3>Recent</h3>
          <div className="folder-recent">
            {others.map((folder) => (
              <button key={folder} type="button" className="btn" title={folder} disabled={busy} onClick={() => void choose(folder)}>
                <FolderGit2 /> {nameOf(folder)}
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        <h3>Find a folder</h3>
        <div className="folder-list" tabIndex={-1}>
          <header>
            <button type="button" title="Go up a folder" disabled={!place?.parentPath || busy} onClick={() => void look(place!.parentPath!)}>
              <ArrowUp />
            </button>
            <b title={place?.currentPath}>{place ? nameOf(place.currentPath) : ''}</b>
            {place?.roots.map((root) => (
              <button key={root} type="button" className="link" aria-current={root === place.currentPath} onClick={() => void look(root)}>
                {nameOf(root)}
              </button>
            ))}
          </header>
          <ul className="custom-scroll" key={place?.currentPath}>
            {place?.entries.map((entry, index) => (
              <li key={entry.path} style={{ '--i': Math.min(index, 12) } as React.CSSProperties}>
                <button type="button" title={`Look inside ${entry.name}`} disabled={busy} onClick={() => void look(entry.path)}>
                  <Folder />
                  <span>{entry.name}</span>
                  <ChevronRight />
                </button>
              </li>
            ))}
            {place && !place.entries.length && <li className="muted">No folders in here. You can still use this one.</li>}
          </ul>
        </div>
      </section>

      {error && <p role="alert">{error}</p>}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (path.trim()) void choose(path.trim());
        }}
      >
        <input aria-label="Folder path" spellCheck={false} value={path} placeholder="/Users/you/Projects/website" onChange={(event) => setPath(event.target.value)} />
        <button type="submit" className="save" disabled={busy || !path.trim()}>
          Use this folder
        </button>
      </form>
    </dialog>
  );
}
