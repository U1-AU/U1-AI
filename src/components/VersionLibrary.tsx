import { useState, useEffect } from 'react';
import { Check, History, Save, Trash2, X } from 'lucide-react';
import type { CanvasVersion, ArtifactItem } from '../../shared/types';
import { studio } from '../lib/studio';
import { sure } from './Sure';

export function VersionLibrary({
  item,
  onOpen,
}: {
  item: ArtifactItem | null;
  onOpen: (item: ArtifactItem) => void;
}) {
  const [open, toggle] = useState(false);
  const [versions, list] = useState<CanvasVersion[]>([]);
  const [error, fail] = useState('');
  const [saved, notice] = useState('');
  const [title, rename] = useState(item?.title ?? '');
  const [busy, working] = useState(false);
  useEffect(() => {
    rename(item?.title ?? '');
    notice('');
  }, [item?.id]);
  useEffect(() => {
    notice('');
  }, [item?.content]);
  async function refresh() {
    list(await studio<CanvasVersion[]>('versions'));
  }
  async function perform(fn: () => Promise<void>) {
    working(true);
    fail('');
    try {
      await fn();
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      working(false);
    }
  }
  const save = () =>
    void perform(async () => {
      await studio('versions', { ...item, title, documentId: item!.id });
      notice('Saved');
      if (open) await refresh();
    });
  const openVersion = (version: CanvasVersion) =>
    void perform(async () => {
      const value = await studio<CanvasVersion & { content: string }>('versions/' + version.id);
      if (item && item.content !== value.content && !(await sure('Open this version?', 'Open', 'Save any changes that you want to keep first.'))) return;
      onOpen({ ...value, id: value.documentId });
      rename(value.title);
      toggle(false);
      notice('');
    });
  const remove = async (version: CanvasVersion) => {
    if (!(await sure(`Delete this saved version of “${version.title}”?`, 'Delete', 'It can’t be brought back.'))) return;
    void perform(async () => {
      await studio('versions/' + version.id, undefined, 'DELETE');
      await refresh();
      notice('');
    });
  };
  return (
    <div className="versions">
      <div className="version-controls">
        {item && (
          <>
            <input
              aria-label="Title"
              value={title}
              maxLength={120}
              onChange={(event) => {
                rename(event.target.value);
                notice('');
              }}
            />
            <button type="button" disabled={!title.trim() || busy} onClick={save}>
              {saved ? <Check /> : <Save />}
              {saved || 'Save version'}
            </button>
          </>
        )}
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            toggle(!open);
            if (!open) void perform(refresh);
          }}
        >
          {open ? <X /> : <History />}
          Saved versions
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {open && (
        <section className="custom-scroll">
          {versions.length > 0 ? (
            <ul>
              {versions.map((version) => (
                <li key={version.id}>
                  <button type="button" disabled={busy} onClick={() => openVersion(version)}>
                    <b>{version.title}</b>
                    <small>{new Date(version.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</small>
                  </button>
                  <button type="button" disabled={busy} title="Delete" aria-label={`Delete ${version.title}`} onClick={() => remove(version)}>
                    <Trash2 />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            !busy && <p>Versions you save, from any chat, are kept on this computer and listed here.</p>
          )}
        </section>
      )}
    </div>
  );
}
