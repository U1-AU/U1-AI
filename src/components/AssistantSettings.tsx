import { useState } from 'react';
import { BookOpen, Cpu, FileText, History, MessageSquareQuote, Newspaper, NotebookPen } from 'lucide-react';
import { SettingsPart } from './SettingsPart';
import type { AppSettings, Conversation, MemoryItem } from '../../shared/types';
import { api } from '../lib/api';
import type { Library } from '../lib/useLibrary';
import { formatRelativeTime } from '../lib/utils';
import { ImportChats } from './ImportChats';
import { Actions, Card, Field, Item, Items, Note, Row, Switch } from './settings/kit';

const DEFAULT_PROMPT =
  'You are U1 AI, a sharp, concise local AI assistant running privately on this computer. Give accurate, well-structured, practical answers. When generating web UIs, SVG graphics, or self-contained prototypes, wrap complete runnable code inside fenced code blocks (e.g. ```html) so the user can launch them straight into the live Canvas preview.';
const DOCUMENTS = /\.(pdf|docx?|rtf)$/i;

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

function asBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** A saved memory entry with origin metadata and edit/undo controls. */
function MemoryRow({ item, run, onChange }: { item: MemoryItem; run: (work: () => Promise<unknown>) => Promise<void>; onChange: (next: MemoryItem[] | ((previous: MemoryItem[]) => MemoryItem[])) => void }) {
  const [draft, setDraft] = useState<string>();
  const day = new Date(item.changedAt ?? item.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const origin = item.source === 'manual' ? `You added this on ${day}` : `Learned on ${day}${item.from ? ` from “${item.from.title}”` : ''}`;
  if (draft !== undefined) {
    return (
      <li className="st-item">
        <form
          className="st-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const saved = await api.changeMemory(item.id, draft.trim());
              onChange((previous) => previous.map((entry) => (entry.id === saved.id ? saved : entry)));
              setDraft(undefined);
            });
          }}
        >
          <input autoFocus aria-label="Memory entry" value={draft} onChange={(event) => setDraft(event.target.value)} />
          <button className="btn" disabled={draft.trim().length < 2}>
            Save
          </button>
          <button type="button" className="btn quiet" onClick={() => setDraft(undefined)}>
            Cancel
          </button>
        </form>
      </li>
    );
  }
  return (
    <Item title={item.text} note={item.before ? `${origin}. Before: ${item.before}` : origin}>
      {item.before && (
        <button type="button" className="btn quiet" onClick={() => void run(async () => onChange(await api.undoMemory(item.id)))}>
          Undo change
        </button>
      )}
      <button type="button" className="btn quiet" onClick={() => setDraft(item.text)}>
        Edit
      </button>
      <button
        type="button"
        className="btn quiet"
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
  const [heat, setHeat] = useState(settings.temperature);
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
    <Switch label={label} hint={hint} checked={Boolean(settings[key])} onChange={(on) => void onUpdate({ [key]: on })} />
  );
  const count = (value: number) => (value ? <span className="st-count num">{value}</span> : null);
  const upload = async (file: File) => {
    const result = DOCUMENTS.test(file.name)
      ? await api.uploadKnowledgeFile(file.name, await asBase64(file))
      : await api.addKnowledgeDoc(file.name, (await file.text()).slice(0, 75_000));
    setKnowledgeDocs(result.docs);
  };

  return (
    <>
      <SettingsPart name="Memory & Context">
        <Card title="Instructions for every chat" icon={NotebookPen}>
          <form className="st-form" onSubmit={submit(() => onUpdate({ systemPrompt: instructions }), 'Saved your instructions')}>
            <Field label="What U1 should always keep in mind" hint="Sent at the start of every chat, before your first message.">
              <textarea rows={6} value={instructions} onChange={(event) => setInstructions(event.target.value)} />
            </Field>
            <Actions>
              <button className="btn primary" disabled={busy || instructions === settings.systemPrompt}>
                Save
              </button>
              <button type="button" className="btn quiet" onClick={() => setInstructions(DEFAULT_PROMPT)}>
                Use the original
              </button>
            </Actions>
          </form>
        </Card>

        <Card title="Saved memories" icon={BookOpen} action={count(memories.length)}>
          {check('autoLearnMemory', 'Learn from chats', 'Saves your preferences on this computer and uses them in later chats.')}
          <form
            className="st-inline-form"
            onSubmit={submit(async () => {
              const item = await api.addMemory(memory.trim(), 'preference');
              setMemories((previous) => (previous.some((entry) => entry.id === item.id) ? previous : [item, ...previous]));
              setMemory('');
            })}
          >
            <input aria-label="Something to remember" placeholder="Something to remember, like “I prefer short answers”" value={memory} onChange={(event) => setMemory(event.target.value)} />
            <button className="btn" disabled={busy || !memory.trim()}>
              Add
            </button>
          </form>
          {memories.length > 0 && (
            <Items label="Saved memories">
              {memories.map((item) => (
                <MemoryRow key={item.id} item={item} run={run} onChange={setMemories} />
              ))}
            </Items>
          )}
          <Row as="div" label="Learn from recent chats now" hint="Reads your latest chats and keeps anything new about you.">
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
              Learn now
            </button>
          </Row>
        </Card>

        <Card title="Documents" icon={FileText} action={count(knowledgeDocs.length)}>
          <Note>U1 finds the passages that matter in these and cites them in its answers.</Note>
          {knowledgeDocs.length > 0 && (
            <Items label="Documents">
              {knowledgeDocs.map((doc) => (
                <Item key={doc.id} icon={<FileText />} title={doc.title} note={`${doc.sizeChars.toLocaleString()} characters`}>
                  <button type="button" className="btn quiet" onClick={() => void run(async () => setKnowledgeDocs((await api.deleteKnowledgeDoc(doc.id)).docs))}>
                    Remove
                  </button>
                </Item>
              ))}
            </Items>
          )}
          <Row as="div" label="Add a file" hint="PDF, Word, text, Markdown, code and data files.">
            <label className="btn">
              Choose a file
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
          </Row>
          <form
            className="st-form"
            onSubmit={submit(async () => {
              const result = await api.addKnowledgeDoc(note.title.trim(), note.content.trim());
              setKnowledgeDocs(result.docs);
              setNote({ title: '', content: '' });
            }, 'Added your note')}
          >
            <Field label="Or paste a note">
              <input required placeholder="Title" value={note.title} onChange={(event) => setNote({ ...note, title: event.target.value })} />
            </Field>
            <textarea aria-label="Note" required minLength={10} rows={3} placeholder="What the note says" value={note.content} onChange={(event) => setNote({ ...note, content: event.target.value })} />
            <Actions>
              <button className="btn" disabled={busy}>
                Add note
              </button>
            </Actions>
          </form>
        </Card>

        <Card title="Chats from ChatGPT or Claude" icon={History}>
          <ImportChats onImported={onImported} />
        </Card>

        <Card title="Saved prompts" icon={MessageSquareQuote} action={count(playbooks.length)}>
          {playbooks.length > 0 && (
            <Items label="Saved prompts">
              {playbooks.map((item) => (
                <Item key={item.id} title={item.title} note={item.prompt.slice(0, 80)}>
                  <button
                    type="button"
                    className="btn quiet"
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
                    className="btn quiet danger"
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
            </Items>
          )}
          <form
            className="st-form st-form-grid"
            onSubmit={submit(async () => {
              const item = await api.addPlaybook({ title: saved.title.trim(), prompt: saved.prompt.trim(), source: 'manual' });
              setPlaybooks((previous) => (previous.some((entry) => entry.id === item.id) ? previous : [item, ...previous]));
              setSaved({ title: '', prompt: '' });
            }, 'Saved the prompt')}
          >
            <div className="st-span">
              <Field label="Name">
                <input required value={saved.title} onChange={(event) => setSaved({ ...saved, title: event.target.value })} />
              </Field>
            </div>
            <div className="st-span">
              <Field label="Prompt">
                <textarea required rows={3} value={saved.prompt} onChange={(event) => setSaved({ ...saved, prompt: event.target.value })} />
              </Field>
            </div>
            <div className="st-span">
              <Actions>
                <button className="btn" disabled={busy}>
                  Save prompt
                </button>
              </Actions>
            </div>
          </form>
        </Card>
      </SettingsPart>

      <SettingsPart name="Models and news">
        <Card title="Engine" icon={Cpu}>
          <Row label="Answers come from" hint="The program on this computer that runs your models.">
            <select
              className="st-select"
              value={settings.provider}
              onChange={(event) =>
                void run(async () => {
                  await onUpdate({ provider: event.target.value as AppSettings['provider'] });
                  await library.refreshModels();
                })
              }
            >
              <option value="ollama">Ollama</option>
              <option value="local_api">Another local server</option>
            </select>
          </Row>
          <form
            className="st-form st-form-grid"
            onSubmit={submit(async () => {
              await onUpdate({ ollamaUrl: engine.ollamaUrl.trim(), localApiUrl: engine.localApiUrl.trim() });
              await library.refreshModels();
            }, 'Saved the addresses')}
          >
            <Field label="Ollama address">
              <input spellCheck={false} value={engine.ollamaUrl} onChange={(event) => setEngine({ ...engine, ollamaUrl: event.target.value })} />
            </Field>
            <Field label="Other server address">
              <input spellCheck={false} value={engine.localApiUrl} onChange={(event) => setEngine({ ...engine, localApiUrl: event.target.value })} />
            </Field>
            <div className="st-span">
              <Actions>
                <button className="btn" disabled={busy}>
                  Save addresses
                </button>
              </Actions>
            </div>
          </form>
          <Row label="Randomness" hint="Lower is steadier and more exact. Higher is more varied.">
            <span className="st-slider">
              <input
                type="range"
                min={0}
                max={1.4}
                step={0.05}
                aria-label="Randomness"
                value={heat}
                onChange={(event) => setHeat(Number(event.target.value))}
                onPointerUp={(event) => void onUpdate({ temperature: Number(event.currentTarget.value) })}
                onKeyUp={(event) => void onUpdate({ temperature: Number(event.currentTarget.value) })}
              />
              <output className="num">{heat.toFixed(2)}</output>
            </span>
          </Row>
          {check('autoUpdateModels', 'Update models by themselves', 'Pulls the newer version of a model when its maker updates it.')}
        </Card>

        <Card
          title="News about models"
          icon={Newspaper}
          action={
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
          }
        >
          {check('autoDiscoveryEnabled', 'Look for new models every 6 hours', 'Uses the internet. Nothing is downloaded.')}
          {lastDiscoveryAt && <Note>Last checked {formatRelativeTime(lastDiscoveryAt)}</Note>}
          {discoveries.length > 0 && (
            <Items label="News about models">
              {discoveries.slice(0, 10).map((item) => (
                <Item key={item.id} icon={<Newspaper />} title={item.title} note={item.summary}>
                  <a className="btn quiet" href={item.url} target="_blank" rel="noreferrer">
                    Open
                  </a>
                </Item>
              ))}
            </Items>
          )}
        </Card>
      </SettingsPart>
    </>
  );
}
