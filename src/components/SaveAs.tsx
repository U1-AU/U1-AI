import { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, FileText, FileType, Presentation, Printer, type LucideIcon } from 'lucide-react';
import { hasTable, saveAs, type FileKind } from '../lib/saveAs';

const KINDS: Array<[FileKind, LucideIcon, string, string]> = [
  ['docx', FileText, 'Word', 'A document that you can keep editing'],
  ['pdf', Printer, 'PDF', 'Opens the print window. Choose Save as PDF there'],
  ['xlsx', FileSpreadsheet, 'Excel', 'The tables, one on each sheet'],
  ['pptx', Presentation, 'PowerPoint', 'A slide for each heading'],
  ['md', FileType, 'Markdown', 'The text as it was written'],
];
let show: ((text: string) => void) | undefined;

/** Asks what kind of file to make of this text, and saves it. */
export const askSave = (text: string): void => show?.(text);

/** The window of `askSave`. It sits once in the app. */
export function SaveDialog() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<FileKind>();
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    show = (next) => {
      setText(next);
      setError('');
      dialog.current?.showModal();
    };
    return () => {
      show = undefined;
    };
  }, []);
  const save = async (kind: FileKind) => {
    setBusy(kind);
    setError('');
    try {
      await saveAs(text, kind);
      dialog.current?.close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(undefined);
    }
  };
  const table = hasTable(text);
  return (
    <dialog ref={dialog} className="sure" aria-labelledby="save-title" onClick={(event) => event.target === dialog.current && dialog.current.close()} onKeyDown={(event) => event.stopPropagation()}>
      <h2 id="save-title">Save as a file</h2>
      <div className="save-kinds">
        {KINDS.map(([kind, Icon, name, about]) => (
          <button key={kind} type="button" disabled={Boolean(busy) || (kind === 'xlsx' && !table)} onClick={() => void save(kind)}>
            <Icon />
            <b>{busy === kind ? 'Saving…' : name}</b>
            <small>{kind === 'xlsx' && !table ? 'Needs an answer with a table' : about}</small>
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" className="btn quiet" onClick={() => dialog.current?.close()}>
          Cancel
        </button>
      </footer>
    </dialog>
  );
}
