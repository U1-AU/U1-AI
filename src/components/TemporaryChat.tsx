import { useEffect, useState, useRef } from 'react';
import { ArrowUp, MessageSquareDashed, Square, X } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { InstalledModel } from '../../shared/types';
import { api } from '../lib/api';
import { MarkdownImage } from './MarkdownImage';
import { ModelSelect } from './ModelSelect';

type Turn = { role: 'assistant' | 'user'; content: string };

export function TemporaryChat({
  models,
  model,
  onClose,
}: {
  models: InstalledModel[];
  model: string;
  onClose: () => void;
}) {
  const [selected, choose] = useState(models.some((m) => m.name === model) ? model : (models[0]?.name ?? ''));
  const [messages, update] = useState<Turn[]>([]);
  const [prompt, write] = useState('');
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  const stream = useRef<AbortController | null>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => () => stream.current?.abort(), []);
  useEffect(() => {
    if (body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [messages]);
  async function send() {
    if (!prompt.trim() || busy || !selected) return;
    const history: Turn[] = [...messages.filter((m) => m.content), { role: 'user', content: prompt.trim() }];
    fail('');
    write('');
    setBusy(true);
    const controller = new AbortController();
    stream.current = controller;
    let reply = '';
    update([...history, { role: 'assistant', content: '' }]);
    try {
      await api.temporary(selected, history.slice(-39), controller.signal, (delta) => {
        reply += delta;
        update([...history, { role: 'assistant', content: reply }]);
      });
      if (!controller.signal.aborted && !reply) throw new Error('No response from this model.');
    } catch (e) {
      if (!controller.signal.aborted) fail(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      stream.current = null;
      if (!reply) {
        update(history.slice(0, -1));
        write(history.at(-1)!.content);
      }
    }
  }
  return (
    <dialog
      className="editor temporary"
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      onCancel={onClose}
    >
      <h2>
        <span>
          <MessageSquareDashed size={20} />
          Temporary chat
        </span>
        <button title="Close and discard" onClick={onClose}>
          <X />
        </button>
      </h2>
      <p>
        Gone when you close it. It can’t see your other chats, memory, files or the web. An online model’s company may
        still keep its own logs.
      </p>
      <ModelSelect label="Model for this chat" models={models} value={selected} disabled={busy} onChange={choose} />
      <div className="custom-scroll" ref={body} aria-live="polite">
        {!messages.length && <h3>What’s on your mind?</h3>}
        {messages.map((message, i) => (
          <div key={i} className={message.role === 'user' ? 'user' : 'assistant aether-prose'}>
            {message.role === 'user' ? (
              message.content
            ) : (
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ img: MarkdownImage }}>
                {message.content || 'Starting…'}
              </ReactMarkdown>
            )}
          </div>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <textarea
          autoFocus
          aria-label="Temporary message"
          maxLength={32000}
          value={prompt}
          disabled={busy}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (!e.nativeEvent.isComposing && e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder={selected ? 'Ask something you don’t want kept' : 'Get a model first'}
        />
        {busy ? (
          <button title="Stop" onClick={() => stream.current?.abort()}>
            <Square />
          </button>
        ) : (
          <button
            title="Send temporary message"
            className="save"
            disabled={!selected || !prompt.trim()}
            onClick={() => void send()}
          >
            <ArrowUp />
          </button>
        )}
      </footer>
    </dialog>
  );
}
