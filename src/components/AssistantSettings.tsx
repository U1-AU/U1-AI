import { useState, type ReactNode } from 'react';
import { SettingsPart } from './SettingsPart';
import type { AppSettings, Conversation, MemoryItem } from '../../shared/types';
import { api } from '../lib/api';
import type { Library } from '../lib/useLibrary';
import { formatRelativeTime } from '../lib/utils';
import { ImportChats } from './ImportChats';

const DEFAULT_PROMPT =
  'You are U1 AI, a sharp, concise local AI assistant running privately on this computer. Give accurate, well-structured, practical answers. When generating web UIs, SVG graphics, or self-contained prototypes, wrap complete runnable code inside fenced code blocks (e.g. ```html) so the user can launch them straight into the live Canvas preview.';
const DOCUMENTS = /\.(pdf|docx?|rtf)$/i;

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <details className="settings-section">
      <summary>
        {title}
        {count ? <small>{count}</small> : null}
      </summary>
      {children}
    </details>
  );
}

function Item({ title, note, children }: { title: ReactNode; note?: string; children: ReactNode }) {
  return (
    <li>
      <span>
        {title}
        {note && <small>{note}</small>}
      </span>
      <span className="item-actions">{children}</span>
    </li>
  );
}

function asBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** What U1 knows and follows in every chat, and the engine that answers. */
/** One thing that U1 remembers, where it came from, and ways to change it or take it back. */
function MemoryRow({ item, run, onChange }: { item: MemoryItem; run: (work: () => Promise<unknown>) => Promise<void>; onChange: (next: MemoryItem[] | ((previous: MemoryItem[]) => MemoryItem[])) => void }) {
  const [draft, setDraft] = useState<string>();
  const day = new Date(item.changedAt ?? item.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const origin = item.source === 'manual' ? `You added this on ${day}` : `Learned on ${day}${item.from ? ` from “${item.from.title}”` : ''}`;
  if (draft !== undefined) {
    return (
      <li>
        <form
          className="model-search"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const saved = await api.changeMemory(item.id, draft.trim());
              onChange((previous) => previous.map((entry) => (entry.id === saved.id ? saved : entry)));
              setDraft(undefined);
            });
          }}
        >
          <input autoFocus aria-label="What U1 should remember" value={draft} onChange={(event) => setDraft(event.target.value)} />
          <button className="btn" disabled={draft.trim().length < 2}>
            Save
          </button>
          <button type="button" className="link" onClick={() => setDraft(undefined)}>
            Cancel
          </button>
        </form>
      </li>
    );
  }
  return (
    <Item title={item.text} note={item.before ? `${origin}. Before: ${item.before}` : origin}>
      {item.before && (
        <button type="button" className="link" onClick={() => void run(async () => onChange(await api.undoMemory(item.id)))}>
          Undo change
        </button>
      )}
      <button type="button" className="link" onClick={() => setDraft(item.text)}>
        Edit
      </button>
      <button
        type="button"
        className="link"
        onClick={() =>
          void run(async () => {
            await api.deleteMemory(item.id);
            onChange((previous) => previous.filter((entry) => entry.id !== item.id));
          })
        }
      >
        Forget
      </button>
    </Item>
  );
}

export function AssistantSettings({
  settings,
  library,
  onUpdate,
  onSend,
  onOpenConversation,
  onImported,
  onToast,
}: {
  settings: AppSettings;
  library: Library;
  onUpdate: (patch: Partial<AppSettings>) => Promise<void>;
  onSend: (prompt: string) => Promise<void>;
  onOpenConversation: (conversation: Conversation) => void;
  onImported: (chats: Conversation[]) => void;
  onToast: Toast;
}) {
  const { memories, knowledgeDocs, playbooks, discoveries, lastDiscoveryAt, setMemories, setKnowledgeDocs, setPlaybooks } = library;
  const [busy, setBusy] = useState(false);
  const [instructions, setInstructions] = useState(settings.systemPrompt);
  const [memory, setMemory] = useState('');
  const [note, setNote] = useState({ title: '', content: '' });
  const [saved, setSaved] = useState({ title: '', prompt: '' });
  const [engine, setEngine] = useState({ ollamaUrl: settings.ollamaUrl, localApiUrl: settings.localApiUrl });

  const run = async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await work();
      if (done) onToast(done, 'success');
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
    }
  };
  const submit = (work: () => Promise<unknown>, done?: string) => (event: React.FormEvent) => {
    event.preventDefault();
    void run(work, done);
  };
  const check = (key: 'autoLearnMemory' | 'autoUpdateModels' | 'autoDiscoveryEnabled', label: string, hint?: string) => (
    <label className="setting">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" role="switch" checked={Boolean(settings[key])} onChange={(event) => void onUpdate({ [key]: event.target.checked })} />
    </label>
  );
  const upload = async (file: File) => {
    const result = DOCUMENTS.test(file.name)
      ? await api.uploadKnowledgeFile(file.name, await asBase64(file))
      : await api.addKnowledgeDoc(file.name, (await file.text()).slice(0, 75_000));
    setKnowledgeDocs(result.docs);
  };

  return (
    <>
      <SettingsPart name="What U1 knows">
      <Section title="Instructions for every chat">
        <form className="stack-form" onSubmit={submit(() => onUpdate({ systemPrompt: instructions }), 'Saved your instructions')}>
          <textarea aria-label="Instructions" rows={6} value={instructions} onChange={(event) => setInstructions(event.target.value)} />
          <div className="form-actions">
            <button className="btn primary" disabled={busy || instructions === settings.systemPrompt}>
              Save
            </button>
            <button type="button" className="btn quiet" onClick={() => setInstructions(DEFAULT_PROMPT)}>
              Use the original
            </button>
          </div>
        </form>
      </Section>

      <Section title="Things U1 remembers" count={memories.length}>
        {check('autoLearnMemory', 'Learn from chats', 'Saves your preferences on this computer and uses them in later chats.')}
        <form
          className="model-search"
          onSubmit={submit(async () => {
            const item = await api.addMemory(memory.trim(), 'preference');
            setMemories((previous) => (previous.some((entry) => entry.id === item.id) ? previous : [item, ...previous]));
            setMemory('');
          })}
        >
          <input aria-label="Something to remember" placeholder="I prefer short answers" value={memory} onChange={(event) => setMemory(event.target.value)} />
          <button className="btn" disabled={busy || !memory.trim()}>
            Add
          </button>
        </form>
        <ul className="connections">
          {memories.map((item) => (
            <MemoryRow key={item.id} item={item} run={run} onChange={setMemories} />
          ))}
        </ul>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const result = await api.distillMemories();
              setMemories(result.memories ?? []);
              onToast(result.added?.length ? `Learned ${result.added.length} new things` : 'Nothing new to learn', 'success');
            })
          }
        >
          Learn from recent chats now
        </button>
      </Section>

      <Section title="Documents" count={knowledgeDocs.length}>
        <p className="muted">U1 finds the parts that match your question and names the document in its answer.</p>
        <ul className="connections">
          {knowledgeDocs.map((doc) => (
            <Item key={doc.id} title={doc.title} note={`${doc.sizeChars.toLocaleString()} characters`}>
              <button type="button" className="link" onClick={() => void run(async () => setKnowledgeDocs((await api.deleteKnowledgeDoc(doc.id)).docs))}>
                Remove
              </button>
            </Item>
          ))}
        </ul>
        <label className="btn">
          Add a file
          <input
            type="file"
            hidden
            accept=".pdf,.docx,.doc,.rtf,.txt,.md,.json,.csv,.ts,.tsx,.js,.py,.html,.css,.sql,.yml,.yaml"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void run(() => upload(file), `Added ${file.name}`);
            }}
          />
        </label>
        <form
          className="stack-form"
          onSubmit={submit(async () => {
            const result = await api.addKnowledgeDoc(note.title.trim(), note.content.trim());
            setKnowledgeDocs(result.docs);
            setNote({ title: '', content: '' });
          }, 'Added your note')}
        >
          <label>
            Or paste a note
            <input required placeholder="Title" value={note.title} onChange={(event) => setNote({ ...note, title: event.target.value })} />
          </label>
          <textarea aria-label="Note" required minLength={10} rows={3} value={note.content} onChange={(event) => setNote({ ...note, content: event.target.value })} />
          <button className="btn" disabled={busy}>
            Add note
          </button>
        </form>
      </Section>

      <Section title="Chats from ChatGPT or Claude">
        <ImportChats onImported={onImported} />
      </Section>

      <Section title="Saved prompts" count={playbooks.length}>
        <ul className="connections">
          {playbooks.map((item) => (
            <Item key={item.id} title={item.title} note={item.prompt.slice(0, 80)}>
              <button
                type="button"
                className="link"
                onClick={() =>
                  void run(async () => {
                    const updated = await api.usePlaybook(item.id);
                    setPlaybooks((previous) => previous.map((entry) => (entry.id === updated.id ? updated : entry)));
                    await onSend(item.prompt);
                  })
                }
              >
                Send
              </button>
              <button
                type="button"
                className="link"
                onClick={() =>
                  void run(async () => {
                    await api.deletePlaybook(item.id);
                    setPlaybooks((previous) => previous.filter((entry) => entry.id !== item.id));
                  })
                }
              >
                Delete
              </button>
            </Item>
          ))}
        </ul>
        <form
          className="stack-form"
          onSubmit={submit(async () => {
            const item = await api.addPlaybook({ title: saved.title.trim(), prompt: saved.prompt.trim(), source: 'manual' });
            setPlaybooks((previous) => (previous.some((entry) => entry.id === item.id) ? previous : [item, ...previous]));
            setSaved({ title: '', prompt: '' });
          }, 'Saved the prompt')}
        >
          <label>
            Name
            <input required value={saved.title} onChange={(event) => setSaved({ ...saved, title: event.target.value })} />
          </label>
          <label>
            Prompt
            <textarea required rows={3} value={saved.prompt} onChange={(event) => setSaved({ ...saved, prompt: event.target.value })} />
          </label>
          <button className="btn" disabled={busy}>
            Save prompt
          </button>
        </form>
      </Section>

      </SettingsPart>
      <SettingsPart name="Models and news">
      <Section title="Engine">
        <form
          className="stack-form"
          onSubmit={submit(async () => {
            await onUpdate({ ollamaUrl: engine.ollamaUrl.trim(), localApiUrl: engine.localApiUrl.trim() });
            await library.refreshModels();
          }, 'Saved the addresses')}
        >
          <label>
            Answers come from
            <select value={settings.provider} onChange={(event) => void run(async () => {
              await onUpdate({ provider: event.target.value as AppSettings['provider'] });
              await library.refreshModels();
            })}>
              <option value="ollama">Ollama</option>
              <option value="local_api">Another local server</option>
            </select>
          </label>
          <label>
            Ollama address
            <input spellCheck={false} value={engine.ollamaUrl} onChange={(event) => setEngine({ ...engine, ollamaUrl: event.target.value })} />
          </label>
          <label>
            Other server address
            <input spellCheck={false} value={engine.localApiUrl} onChange={(event) => setEngine({ ...engine, localApiUrl: event.target.value })} />
          </label>
          <button className="btn" disabled={busy}>
            Save addresses
          </button>
          <label>
            Randomness: {settings.temperature.toFixed(2)}
            <input type="range" min={0} max={1.4} step={0.05} defaultValue={settings.temperature} onPointerUp={(event) => void onUpdate({ temperature: Number(event.currentTarget.value) })} onKeyUp={(event) => void onUpdate({ temperature: Number(event.currentTarget.value) })} />
          </label>
        </form>
        {check('autoUpdateModels', 'Update models by themselves')}
      </Section>
      <Section title="News about models" count={discoveries.length}>
        {check('autoDiscoveryEnabled', 'Look for new models every 6 hours', 'Uses the internet. Nothing is downloaded.')}
        <div className="form-actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const result = await api.runDiscoveryScan();
                library.setDiscoveries(result.discoveries ?? []);
                library.setLastDiscoveryAt(result.lastDiscoveryAt);
              })
            }
          >
            Look now
          </button>
        </div>
        {lastDiscoveryAt && <p className="muted">Last checked {formatRelativeTime(lastDiscoveryAt)}</p>}
        <ul className="connections">
          {discoveries.slice(0, 10).map((item) => (
            <Item key={item.id} title={item.title} note={item.summary}>
              <a className="link" href={item.url} target="_blank" rel="noreferrer">
                Open
              </a>
            </Item>
          ))}
        </ul>
      </Section>
      </SettingsPart>
    </>
  );
}
