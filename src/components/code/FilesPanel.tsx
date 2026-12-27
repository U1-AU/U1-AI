import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, FileCode2, Folder, Search } from 'lucide-react';
import type { ProjectChanges, WorkspaceNode } from '../../../shared/types';
import { api } from '../../lib/api';
import { formatBytes } from '../../lib/utils';
import { FileEditor } from '../FileEditor';

interface OpenFile {
  path: string;
  content: string;
  size: number;
  truncated: boolean;
  line?: number;
}

const QUESTIONS = [
  ['Explain', 'Explain what this file does, its key functions and its less obvious dependencies'],
  ['Find bugs', 'Review this file for bugs, security risks and edge cases, and propose minimal fixes'],
  ['Write tests', 'Write focused tests for the core behaviour and edge cases in this file'],
];

function TreeItem({
  node,
  depth,
  status,
  onOpen,
}: {
  node: WorkspaceNode;
  depth: number;
  status: Map<string, string>;
  onOpen: (path: string) => void;
}) {
  const [open, setOpen] = useState(depth < 1);
  const folder = node.type === 'directory';
  return (
    <>
      <button
        type="button"
        className="tree-item"
        style={{ paddingLeft: 10 + depth * 14 }}
        aria-expanded={folder ? open : undefined}
        onClick={() => (folder ? setOpen(!open) : onOpen(node.path))}
      >
        {folder ? <ChevronRight data-open={open} /> : <FileCode2 />}
        {folder && <Folder />}
        <span>{node.name}</span>
        {status.has(node.path) && <small>{status.get(node.path)}</small>}
      </button>
      {folder &&
        open &&
        node.children?.map((child) => (
          <TreeItem key={child.path} node={child} depth={depth + 1} status={status} onOpen={onOpen} />
        ))}
    </>
  );
}

export function FilesPanel({
  root,
  changes,
  busy,
  openFile,
  onAsk,
  onSaved,
}: {
  root: string;
  /** A file to show. A new object shows it again */
  openFile?: { path: string };
  changes: ProjectChanges | null;
  busy: boolean;
  onAsk: (prompt: string) => void;
  onSaved: () => void;
}) {
  const [tree, setTree] = useState<WorkspaceNode[] | null>(null);
  const [file, setFile] = useState<OpenFile | null>(null);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<Array<{ path: string; line: number; snippet: string }> | null>(null);
  const [error, setError] = useState('');
  const report = (err: unknown) => setError(err instanceof Error ? err.message : String(err));

  // Reload the tree when files appear or disappear, not on every edit.
  const shape = changes?.files.filter((item) => item.status !== 'modified').map((item) => item.path).join('\n');
  useEffect(() => {
    let current = true;
    api
      .getWorkspaceTree(root)
      .then((data) => current && setTree(data.nodes))
      .catch((err) => current && report(err));
    return () => {
      current = false;
    };
  }, [root, shape]);
  useEffect(() => setFile(null), [root]);
  useEffect(() => {
    if (openFile) void open(openFile.path);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFile]);
  // Show the new text when the agent edits the open file.
  const openPatch = changes?.files.find((item) => item.path === file?.path)?.patch;
  useEffect(() => {
    if (file) void open(file.path, file.line);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openPatch]);

  async function open(path: string, line?: number) {
    setError('');
    try {
      setFile({ ...(await api.readWorkspaceFile(path, root)), line });
    } catch (err) {
      report(err);
    }
  }

  if (file) {
    return (
      <div className="panel-body">
        <header className="file-head">
          <button type="button" className="btn quiet" aria-label="Back to files" onClick={() => setFile(null)}>
            <ArrowLeft />
          </button>
          <strong title={file.path}>{file.path}</strong>
          <FileEditor
            key={file.path}
            root={root}
            file={file}
            onSaved={(saved) => {
              setFile(saved);
              onSaved();
            }}
          />
        </header>
        <div className="file-actions">
          {QUESTIONS.map(([label, prompt]) => (
            <button key={label} type="button" className="btn" disabled={busy} onClick={() => onAsk(`${prompt}: ${file.path}`)}>
              {label}
            </button>
          ))}
          <small>
            {formatBytes(file.size)}
            {file.truncated && ' · only the first part is shown'}
          </small>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="panel-scroll custom-scroll code-lines">
          {file.content.split('\n').map((text, index) => (
            <div
              key={index}
              data-target={file.line === index + 1}
              ref={file.line === index + 1 ? (node) => node?.scrollIntoView({ block: 'center' }) : undefined}
            >
              <span>{index + 1}</span>
              <code>{text || ' '}</code>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const status = new Map(
    changes?.files.map((item) => [item.path, { added: 'New', modified: 'Edited', deleted: 'Deleted' }[item.status]]),
  );
  return (
    <div className="panel-body">
      <form
        className="panel-search"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!query.trim()) return setMatches(null);
          try {
            setMatches((await api.searchWorkspace(query, root)).matches);
          } catch (err) {
            report(err);
          }
        }}
      >
        <Search />
        <input
          aria-label="Search in files"
          placeholder="Search in files"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (!event.target.value) setMatches(null);
          }}
        />
      </form>
      {error && <p role="alert">{error}</p>}
      <div className="panel-scroll custom-scroll">
        {matches?.map((match, index) => (
          <button key={index} type="button" className="match" onClick={() => void open(match.path, match.line)}>
            <span>
              {match.path}:{match.line}
            </span>
            <code>{match.snippet}</code>
          </button>
        ))}
        {matches && !matches.length && <p className="muted">No matches for “{query}”.</p>}
        {!matches &&
          tree?.map((node) => (
            <TreeItem key={node.path} node={node} depth={0} status={status} onOpen={(path) => void open(path)} />
          ))}
        {!matches && tree?.length === 0 && <p className="muted">This folder is empty.</p>}
      </div>
    </div>
  );
}
