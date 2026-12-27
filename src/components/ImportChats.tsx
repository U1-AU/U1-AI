import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { Conversation, ImportedChat } from '../../shared/types';
import { openExport } from '../lib/importChats';
import { request } from '../lib/local';

const AT_ONCE = 500;
const BATCH = 6_000_000;

/** Brings chats over from an export of ChatGPT or Claude. The person picks which. */
export function ImportChats({ onImported }: { onImported: (chats: Conversation[]) => void }) {
  const [found, setFound] = useState<{ from: string; chats: ImportedChat[] }>();
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ text: string; bad?: boolean }>();
  const shown = useMemo(() => {
    const word = search.trim().toLowerCase();
    return (found?.chats ?? []).filter((chat) => !word || chat.title.toLowerCase().includes(word) || chat.messages.some((message) => message.content.toLowerCase().includes(word)));
  }, [found, search]);

  const work = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    setNote(undefined);
    try {
      await job();
    } catch (error) {
      setNote({ text: error instanceof Error ? error.message : String(error), bad: true });
    } finally {
      setBusy('');
    }
  };
  const open = (file: File) =>
    work('Opening the export', async () => {
      const result = await openExport(file);
      setFound(result);
      setChosen(new Set(result.chats.slice(0, 100).map((chat) => chat.id)));
      setSearch('');
    });
  const bring = () =>
    work('Bringing chats over', async () => {
      const wanted = found!.chats.filter((chat) => chosen.has(chat.id));
      let [added, skipped, size] = [0, 0, 0];
      let batch: ImportedChat[] = [];
      const send = async () => {
        if (!batch.length) return;
        const result = await request<{ chats: Conversation[]; skipped: number }>('/api/conversations/import', 'POST', { chats: batch });
        onImported(result.chats);
        added += result.chats.length;
        skipped += result.skipped;
        [batch, size] = [[], 0];
        setBusy(`Bringing chats over, ${added + skipped} of ${wanted.length}`);
      };
      for (const chat of wanted) {
        const letters = chat.messages.reduce((sum, message) => sum + message.content.length, 0);
        if (batch.length >= 50 || size + letters > BATCH) await send();
        batch.push(chat);
        size += letters;
      }
      await send();
      setFound(undefined);
      setNote({ text: `Brought over ${added} ${added === 1 ? 'chat' : 'chats'}.${skipped ? ` ${skipped} were already here.` : ''}` });
    });
  const toggle = (id: string) =>
    setChosen((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="import-chats">
      <p className="muted">
        In ChatGPT, open Settings, Data controls, Export data. In Claude, open Settings, Privacy, Export data. Both send you a ZIP file by email. U1 reads it on this computer. Pictures and files are not brought over.
      </p>
      {!found && (
        <label className="btn" data-busy={Boolean(busy)}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          {busy || 'Choose the export'}
          <input
            type="file"
            hidden
            disabled={Boolean(busy)}
            accept=".zip,.json"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void open(file);
            }}
          />
        </label>
      )}
      {found && (
        <>
          <p>
            {found.chats.length.toLocaleString()} {found.chats.length === 1 ? 'chat' : 'chats'} from {found.from}
          </p>
          <input aria-label="Search these chats" placeholder="Search these chats" value={search} onChange={(event) => setSearch(event.target.value)} />
          <div className="import-tools">
            <button type="button" className="link" onClick={() => setChosen(new Set([...chosen, ...shown.slice(0, AT_ONCE).map((chat) => chat.id)]))}>
              Choose {shown.length > AT_ONCE ? `the newest ${AT_ONCE}` : 'all'}
            </button>
            <button type="button" className="link" onClick={() => setChosen(new Set())}>
              Choose none
            </button>
          </div>
          <ul className="import-list custom-scroll">
            {shown.slice(0, AT_ONCE).map((chat) => (
              <li key={chat.id}>
                <label>
                  <input type="checkbox" checked={chosen.has(chat.id)} onChange={() => toggle(chat.id)} />
                  <span>{chat.title}</span>
                  <small>{chat.updatedAt ? new Date(chat.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</small>
                </label>
              </li>
            ))}
          </ul>
          {shown.length > AT_ONCE && <p className="muted">Search to see older ones.</p>}
          {chosen.size > AT_ONCE && <p role="alert">Choose at most {AT_ONCE} at a time, so that U1 stays quick.</p>}
          <div className="form-actions">
            <button type="button" className="btn primary" disabled={Boolean(busy) || !chosen.size || chosen.size > AT_ONCE} onClick={() => void bring()}>
              {busy || `Bring over ${chosen.size} ${chosen.size === 1 ? 'chat' : 'chats'}`}
            </button>
            <button type="button" className="btn quiet" disabled={Boolean(busy)} onClick={() => setFound(undefined)}>
              Cancel
            </button>
          </div>
        </>
      )}
      {note && <p role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
    </div>
  );
}
