import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { ProjectChanges, WorkspaceNode } from '../../../shared/types';
import { api } from '../../lib/api';
import { formatBytes } from '../../lib/utils';

interface Block {
  folder: string;
  files: Array<{ path: string; size: number }>;
}
const MOST = 200;
/** How many files and folders the server lists at most */
const LISTED = 450;

/** The files of a project by the folder at the top, in the order of the folders. */
export function blocksOf(nodes: WorkspaceNode[]): Block[] {
  const filesIn = (node: WorkspaceNode): Block['files'] => (node.type === 'file' ? [{ path: node.path, size: node.size ?? 0 }] : (node.children ?? []).flatMap(filesIn));
  const loose = nodes.filter((node) => node.type === 'file').flatMap(filesIn);
  return [...nodes.filter((node) => node.type === 'directory').map((node) => ({ folder: node.name, files: filesIn(node) })), { folder: '', files: loose }].filter((block) => block.files.length > 0);
}
const countNodes = (nodes: WorkspaceNode[]): number => nodes.reduce((sum, node) => sum + 1 + countNodes(node.children ?? []), 0);
const many = (count: number, word: string) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;

/** The project as a skyline: each file is a column, as high as it is large, and what changed is lit. */
export function ProjectSkyline({ root, changes, onOpen }: { root: string; changes: ProjectChanges | null; onOpen: (path: string) => void }) {
  const [nodes, setNodes] = useState<WorkspaceNode[]>();
  const [over, setOver] = useState<{ path: string; size: number }>();
  useEffect(() => {
    let current = true;
    setNodes(undefined);
    api.getWorkspaceTree(root).then((data) => current && setNodes(data.nodes), () => {});
    return () => {
      current = false;
    };
  }, [root]);
  const { blocks, files, top } = useMemo(() => {
    const all = blocksOf(nodes ?? []);
    const sizes = all.flatMap((block) => block.files.map((file) => file.size)).sort((a, b) => b - a);
    const least = sizes[MOST - 1] ?? 0;
    let left = MOST;
    const shown = all.map((block) => ({ ...block, files: block.files.filter((file) => file.size >= least && left-- > 0) })).filter((block) => block.files.length > 0);
    // One huge file, such as a lock file, would press all others flat.
    return { blocks: shown, files: sizes.length, top: Math.max(1, sizes[Math.floor(sizes.length * 0.04)] ?? 1) };
  }, [nodes]);
  const changed = useMemo(() => new Set(changes?.files.map((file) => file.path)), [changes]);
  if (!nodes) return <div className="skyline" aria-hidden="true" />;
  if (files < 3) return null;
  let at = 0;
  return (
    <figure className="skyline">
      <div onPointerLeave={() => setOver(undefined)}>
        {blocks.map((block) => (
          <section key={block.folder || '.'} style={{ '--files': block.files.length } as CSSProperties}>
            <span>
              {block.files.map((file) => (
                <button
                  key={file.path}
                  type="button"
                  tabIndex={-1}
                  aria-hidden="true"
                  data-changed={changed.has(file.path) || undefined}
                  style={{ '--h': Math.max(0.05, Math.min(1, Math.sqrt(file.size / top))).toFixed(3), '--i': (at += 1) } as CSSProperties}
                  onPointerEnter={() => setOver(file)}
                  onClick={() => onOpen(file.path)}
                />
              ))}
            </span>
            {block.files.length / Math.min(files, MOST) > 0.07 && <small>{block.folder}</small>}
          </section>
        ))}
        <i aria-hidden="true" />
      </div>
      <figcaption>
        {over ? (
          <>
            <b>{over.path}</b> {formatBytes(over.size)}
            {changed.has(over.path) && ', changed since your last commit'}
          </>
        ) : (
          <>
            {countNodes(nodes) >= LISTED ? `More than ${many(files, 'file')}` : many(files, 'file')}
            {changed.size > 0 && <b data-changed>{many(changed.size, 'change')} since your last commit</b>}
          </>
        )}
      </figcaption>
    </figure>
  );
}
