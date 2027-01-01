import { useEffect, useState, useRef } from 'react';
import { ArrowUp, MessageSquareDashed, Square } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { InstalledModel } from '../../shared/types';
import { api } from '../lib/api';
import { MarkdownImage } from './MarkdownImage';
import { ModelChoice as ModelSelect } from './overlays/ModelChoice';
import { Sheet } from './overlays/Sheet';

type Turn = { role: 'assistant' | 'user'; content: string };

/** A chat that keeps nothing: it is gone when the sheet closes. */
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
    <Sheet
      title="Temporary chat"
      icon={MessageSquareDashed}
      about="Gone when you close it. It can’t see your other chats, memory, files or the web. An online model’s company may still keep its own logs."
      size="l"
      className="ov-temporary"
      closeLabel="Close and discard"
      focus="textarea"
      onClose={onClose}
      footer={
        <div className="ov-composer">
          <textarea
            aria-label="Temporary message"
            rows={1}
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
            <button type="button" className="ov-send" data-stop title="Stop" aria-label="Stop" onClick={() => stream.current?.abort()}>
              <Square />
            </button>
          ) : (
            <button type="button" className="ov-send" title="Send temporary message" aria-label="Send temporary message" disabled={!selected || !prompt.trim()} onClick={() => void send()}>
              <ArrowUp />
            </button>
          )}
        </div>
      }
    >
      <div className="ov-sheet-bar">
        <ModelSelect label="Model for this chat" models={models} value={selected} disabled={busy} onChange={choose} />
      </div>
      <div className="ov-transcript custom-scroll" ref={body} aria-live="polite">
        {!messages.length && (
          <div className="ov-transcript-empty">
            <span className="ov-tile" aria-hidden="true">
              <MessageSquareDashed />
            </span>
            <h3 className="display">What’s on your mind?</h3>
            <p>Nothing here is saved.</p>
          </div>
        )}
        {messages.map((message, i) => (
          <div key={i} className={message.role === 'user' ? 'ov-turn' : 'ov-turn aether-prose'} data-role={message.role}>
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
      {error && (
        <p className="ov-error" role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
