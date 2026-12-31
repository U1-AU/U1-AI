import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUp, ChevronRight, Folder, FolderGit2, FolderOpen } from 'lucide-react';
import type { BrowseDirResponse } from '../../shared/types';
import { api } from '../lib/api';
import { Sheet } from './overlays/Sheet';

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
    <Sheet
      title="Work in a folder"
      icon={FolderOpen}
      about="U1 reads and changes files in this folder only. It shows you each change and command first, unless you turn that off for a chat."
      size="m"
      className="ov-folders"
      focus=".ov-folder-list"
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        if (path.trim()) void choose(path.trim());
      }}
      footer={
        <>
          <label className="ov-path">
            <Folder aria-hidden="true" />
            <input aria-label="Folder path" spellCheck={false} value={path} placeholder="/Users/you/Projects/website" onChange={(event) => setPath(event.target.value)} />
          </label>
          <button type="submit" className="btn primary" disabled={busy || !path.trim()}>
            Use this folder
          </button>
        </>
      }
    >
      {active && (
        <div className="ov-folder-active">
          <span className="ov-tile" data-tone="aqua" aria-hidden="true">
            <FolderGit2 />
          </span>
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
        <section className="ov-folder-section">
          <h3>Recent</h3>
          <div className="ov-folder-recent">
            {others.map((folder) => (
              <button key={folder} type="button" className="ov-chip" title={folder} disabled={busy} onClick={() => void choose(folder)}>
                <FolderGit2 aria-hidden="true" /> {nameOf(folder)}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="ov-folder-section">
        <h3>Find a folder</h3>
        <div className="ov-folder-list" tabIndex={-1} data-busy={busy || undefined}>
          <header>
            <button type="button" className="ov-icon-btn" title="Go up a folder" aria-label="Go up a folder" disabled={!place?.parentPath || busy} onClick={() => void look(place!.parentPath!)}>
              <ArrowUp />
            </button>
            <b title={place?.currentPath}>{place ? nameOf(place.currentPath) : ''}</b>
            {place?.roots.map((root) => (
              <button key={root} type="button" className="ov-chip" aria-current={root === place.currentPath} onClick={() => void look(root)}>
                {nameOf(root)}
              </button>
            ))}
          </header>
          <ul className="custom-scroll" key={place?.currentPath}>
            {place?.entries.map((entry, index) => (
              <motion.li key={entry.path} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(index, 12) * 0.018, duration: 0.18 }}>
                <button type="button" title={`Look inside ${entry.name}`} disabled={busy} onClick={() => void look(entry.path)}>
                  <Folder aria-hidden="true" />
                  <span>{entry.name}</span>
                  <ChevronRight aria-hidden="true" />
                </button>
              </motion.li>
            ))}
            {place && !place.entries.length && <li className="ov-muted">No folders in here. You can still use this one.</li>}
          </ul>
        </div>
      </section>

      {error && (
        <p className="ov-error" role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
