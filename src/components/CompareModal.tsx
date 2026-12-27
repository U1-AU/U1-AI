import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Columns2, Combine, MessageSquarePlus, Square, X } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import type { CompareEvent, CompareSide, InstalledModel } from '../../shared/types';
import { money } from '../../shared/prices';
import { api } from '../lib/api';
import { MarkdownImage } from './MarkdownImage';
import { ModelSelect } from './ModelSelect';

interface Answer {
  model: string;
  text: string;
  state: 'waiting' | 'writing' | 'done' | 'failed' | 'stopped';
  durationMs?: number;
  tokensPerSecond?: number;
  cost?: number;
  error?: string;
}

/** Asks two models the same question and shows both answers as they are written. */
export function CompareModal({
  models,
  activeModel,
  conversationId,
  onClose,
  onKeep,
}: {
  models: InstalledModel[];
  activeModel: string;
  /** The open chat, whose project may allow only models on this computer */
  conversationId?: string;
  onClose: () => void;
  onKeep: (prompt: string, answer: string, model: string) => Promise<void>;
}) {
  const [modelA, setModelA] = useState(() => (models.some((model) => model.name === activeModel) ? activeModel : (models[0]?.name ?? '')));
  const [modelB, setModelB] = useState(() => models.find((model) => model.name !== modelA)?.name ?? modelA);
  const [draft, setDraft] = useState('');
  const [prompt, setPrompt] = useState('');
  const [answers, setAnswers] = useState<Partial<Record<CompareSide, Answer>>>({});
  const [error, setError] = useState('');
  const bothRef = useRef<HTMLElement>(null);
  const running = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => running.current?.abort(), []);

  const change = (side: CompareSide, patch: (answer: Answer) => Partial<Answer>) =>
    setAnswers((all) => (all[side] ? { ...all, [side]: { ...all[side], ...patch(all[side]) } } : all));

  const onEvent = (event: CompareEvent) => {
    if (event.type === 'start') change(event.side, () => ({ state: 'writing' }));
    else if (event.type === 'delta') change(event.side, (answer) => ({ text: answer.text + event.delta }));
    else if (event.type === 'error') change(event.side, () => ({ state: 'failed', error: event.error }));
    else change(event.side, () => ({ state: 'done', durationMs: event.durationMs, tokensPerSecond: event.tokensPerSecond, cost: event.cost }));
  };

  async function run(route: 'compare' | 'compare/merge', body: Record<string, string>) {
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setError('');
    try {
      await api.compare(route, body, onEvent, controller.signal);
    } catch (problem) {
      if (!controller.signal.aborted) setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      // Whatever has not finished by now never will.
      setAnswers((all) =>
        Object.fromEntries(Object.entries(all).map(([side, answer]) => [side, answer.state === 'waiting' || answer.state === 'writing' ? { ...answer, state: 'stopped' } : answer])),
      );
      setBusy(false);
      running.current = null;
    }
  }

  const ask = () => {
    const question = draft.trim();
    if (!question || busy || !modelA || !modelB) return;
    setPrompt(question);
    setAnswers({ a: { model: modelA, text: '', state: 'waiting' }, b: { model: modelB, text: '', state: 'waiting' } });
    void run('compare', { prompt: question, modelA, modelB, ...(conversationId && { conversationId }) });
  };
  useEffect(() => {
    if (answers.both) bothRef.current?.scrollIntoView({ block: 'nearest' });
  }, [answers.both?.text]);
  const combine = () => {
    setAnswers((all) => ({ ...all, both: { model: modelA, text: '', state: 'waiting' } }));
    void run('compare/merge', { prompt, model: modelA, answerA: answers.a!.text, answerB: answers.b!.text, ...(conversationId && { conversationId }) });
  };
  const keep = async (answer: Answer) => {
    try {
      await onKeep(prompt, answer.text, answer.model);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  };

  const nameOf = (name: string) => models.find((model) => model.name === name)?.label ?? name;
  const quickest = answers.a?.state === 'done' && answers.b?.state === 'done' ? (answers.a.durationMs! <= answers.b.durationMs! ? 'a' : 'b') : undefined;
  const card = (side: CompareSide) => {
    const answer = answers[side];
    if (!answer) return null;
    return (
      <article key={side} ref={side === 'both' ? bothRef : undefined} data-side={side} data-state={answer.state}>
        <header>
          <b>{side === 'both' ? 'Best of both' : nameOf(answer.model)}</b>
          {answer.state === 'done' && (
            <small>
              {[
                `${(answer.durationMs! / 1000).toFixed(1)} s`,
                answer.tokensPerSecond && `${answer.tokensPerSecond} tokens per second`,
                !!answer.cost && money(answer.cost),
              ]
                .filter(Boolean)
                .join(', ')}
            </small>
          )}
          {side === quickest && <span className="tag">Quicker</span>}
        </header>
        {answer.text ? (
          <div className="aether-prose">
            <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={{ img: MarkdownImage }}>
              {answer.text}
            </ReactMarkdown>
          </div>
        ) : (
          (answer.state === 'waiting' || answer.state === 'writing') && (
            <p className="compare-wait">{answer.state === 'waiting' && side === 'b' ? 'Next, after the first model' : 'Starting the model'}</p>
          )
        )}
        {answer.error && <p role="alert">{answer.error}</p>}
        {answer.state === 'stopped' && <p className="muted">Stopped.</p>}
        {answer.text && answer.state === 'done' && (
          <button type="button" className="btn" onClick={() => void keep(answer)}>
            <MessageSquarePlus /> Keep this one in the chat
          </button>
        )}
      </article>
    );
  };

  return (
    <dialog
      className="editor compare"
      ref={(node) => {
        if (!node || node.open) return;
        node.showModal();
        node.querySelector('textarea')?.focus();
      }}
      onCancel={onClose}
    >
      <h2>
        <span>
          <Columns2 /> Compare two models
        </span>
        <button type="button" title="Close" onClick={onClose}>
          <X />
        </button>
      </h2>
      <div className="compare-models">
        <ModelSelect label="First model" models={models} value={modelA} disabled={busy} onChange={setModelA} />
        <span>and</span>
        <ModelSelect label="Second model" models={models} value={modelB} disabled={busy} onChange={setModelB} />
      </div>
      <div className="compare-answers custom-scroll" aria-live="polite">
        {answers.a ? (
          <>
            {card('a')}
            {card('b')}
            {answers.a.state === 'done' && answers.b?.state === 'done' && !answers.both && (
              <button type="button" className="btn compare-both" disabled={busy} onClick={combine}>
                <Combine /> Combine them into one answer
              </button>
            )}
            {card('both')}
          </>
        ) : (
          <p className="compare-empty">Ask one question and watch both answers arrive. Models on this computer take turns, online models answer at the same time.</p>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <textarea
          autoFocus
          rows={2}
          aria-label="Question for both models"
          maxLength={20000}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (!event.nativeEvent.isComposing && event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              ask();
            }
          }}
          placeholder={models.length ? 'Ask both models' : 'Get a model first'}
        />
        {busy ? (
          <button type="button" title="Stop" onClick={() => running.current?.abort()}>
            <Square />
          </button>
        ) : (
          <button type="button" title="Ask both models" className="save" disabled={!draft.trim() || !modelA || !modelB} onClick={ask}>
            <ArrowUp />
          </button>
        )}
      </footer>
    </dialog>
  );
}
