import { VersionLibrary } from './VersionLibrary';
import { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { MarkdownImage } from './MarkdownImage';
import { motion } from 'framer-motion';
import { askSave } from './SaveAs';
import { Check, Copy, Download, Layers, RefreshCw } from 'lucide-react';
import type { ArtifactItem } from '../../shared/types';
import { sure } from './Sure';

interface CanvasPanelProps {
  /** Outside connections are blocked */
  offline?: boolean;
  onCreate?: (item: ArtifactItem) => void;
  artifacts: ArtifactItem[];
  activeId: string | null;
  onSelectId: (id: string) => void;
}

/** Stops a preview from loading anything over the network. */
function withoutNetwork(html: string): string {
  const rule = `<meta http-equiv="Content-Security-Policy" content="default-src 'unsafe-inline' 'unsafe-eval' data: blob:">`;
  const doctype = html.match(/^\s*<!doctype[^>]*>/i)?.[0] ?? '';
  return doctype + rule + html.slice(doctype.length);
}

export function CanvasPanel({ offline = false, onCreate, artifacts, activeId, onSelectId }: CanvasPanelProps) {
  const [view, setView] = useState<'preview' | 'code'>('preview');
  const [copied, setCopied] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [libraryItem, load] = useState<ArtifactItem>();
  const choices = useMemo(
    () =>
      libraryItem ? [...artifacts.filter((item) => item.id !== libraryItem.id), libraryItem] : artifacts,
    [artifacts, libraryItem],
  );
  const original = useMemo(
    () => choices.find((a) => a.id === activeId) ?? choices[choices.length - 1] ?? null,
    [choices, activeId],
  );

  const [edits, setEdits] = useState<Record<string, string>>({});
  const current = useMemo(
    () => (original ? { ...original, content: edits[original.id] ?? original.content } : null),
    [original, edits],
  );
  const create = (html: boolean) => {
    onCreate?.({
      id: crypto.randomUUID(),
      title: html ? 'Untitled page' : 'Untitled document',
      language: html ? 'html' : 'md',
      kind: html ? 'html' : 'markdown',
      createdAt: Date.now(),
      content: html
        ? '<!doctype html>\n<html><body><h1>Hello, U1</h1></body></html>'
        : '# Untitled document\n\n',
    });
    setView('code');
  };
  const iframeDoc = useMemo(() => {
    if (!current) return '';
    if (current.kind === 'html') {
      const page = current.tool ? current.content.replace('<html>', `<html data-theme="${document.documentElement.dataset.theme}">`) : current.content;
      return offline || current.tool ? withoutNetwork(page) : page;
    }
    if (current.kind === 'svg') {
      const page = `<!doctype html><html><head><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#07090f;color:#fff;}svg{max-width:95%;max-height:95vh;}</style></head><body>${current.content}</body></html>`;
      return offline ? withoutNetwork(page) : page;
    }
    return '';
  }, [current, offline]);

  const handleCopy = () => {
    if (!current) return;
    navigator.clipboard.writeText(current.content).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    if (!current) return;
    if (current.kind === 'markdown') return askSave(current.content);
    const ext =
      current.kind === 'html'
        ? 'html'
        : current.kind === 'svg'
          ? 'svg'
          : current.language || 'txt';
    const blob = new Blob([current.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${current.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'canvas'}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const versions = (
    <VersionLibrary
      item={current}
      onOpen={(item) => {
        load(item);
        onSelectId(item.id);
        setEdits((old) => ({ ...old, [item.id]: item.content }));
        setView('code');
      }}
    />
  );
  if (!current) {
    return (
      <div className="canvas">
        {versions}
        <div className="canvas-empty">
          <Layers />
          <h3>Nothing open yet</h3>
          <p>Pages, drawings and documents that a model makes open here, beside the chat. You can also start one yourself.</p>
          {onCreate && (
            <div className="form-actions">
              <button type="button" className="btn primary" onClick={() => create(false)}>
                New document
              </button>
              <button type="button" className="btn" onClick={() => create(true)}>
                New web page
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const live = current.kind !== 'code';
  const shown = live && (view === 'preview' || current.tool);
  const edited = original && original.content !== current.content;
  return (
    <div className="canvas">
      <div className="canvas-bar">
        <select value={current.id} onChange={(event) => onSelectId(event.target.value)} aria-label="Open item">
          {choices.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
        {live && !current.tool && (
          <div className="panel-tabs" role="tablist">
            {(['preview', 'code'] as const).map((tab) => (
              <button key={tab} type="button" role="tab" aria-selected={view === tab} onClick={() => setView(tab)}>
                {tab === 'preview' ? 'View' : 'Edit'}
              </button>
            ))}
          </div>
        )}
        <span className="canvas-actions">
          {shown && current.kind !== 'markdown' && (
            <button type="button" title="Start again" aria-label="Start again" onClick={() => setReloadKey((key) => key + 1)}>
              <RefreshCw />
            </button>
          )}
          {!current.tool && (
            <>
              <button type="button" title={copied ? 'Copied' : 'Copy'} aria-label="Copy" onClick={handleCopy}>
                {copied ? <Check /> : <Copy />}
              </button>
              <button type="button" title="Download" aria-label="Download" onClick={handleDownload}>
                <Download />
              </button>
            </>
          )}
        </span>
      </div>

      {!current.tool && versions}
      <motion.div key={`${current.id}-${shown}`} initial={{ opacity: 0.4 }} animate={{ opacity: 1 }} className="canvas-body">
        {!shown ? (
          <>
            <textarea
              aria-label="Source"
              spellCheck={false}
              className="custom-scroll"
              value={current.content}
              onChange={(event) => setEdits({ ...edits, [current.id]: event.target.value })}
            />
            {edited && (
              <p className="canvas-note">
                <span>Your changes are lost when U1 closes. Save a version to keep them.</span>
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    void sure('Go back to the original?', 'Go back', 'Your changes here are lost.').then((yes) => yes && setEdits({ ...edits, [original.id]: original.content }));
                  }}
                >
                  Undo changes
                </button>
              </p>
            )}
          </>
        ) : current.kind === 'markdown' ? (
          <div className="custom-scroll canvas-text aether-prose">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ img: MarkdownImage }}>
              {current.content}
            </ReactMarkdown>
          </div>
        ) : (
          // Only U1's own tools may save files. A page from a model runs apart from U1, with no access to chats or files.
          <iframe key={reloadKey} title={current.title} sandbox={current.tool ? 'allow-scripts allow-downloads' : 'allow-scripts'} srcDoc={iframeDoc} />
        )}
      </motion.div>
    </div>
  );
}
