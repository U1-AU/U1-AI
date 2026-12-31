import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Columns2, Combine, Cpu, MessageSquarePlus, Square } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import type { CompareEvent, CompareSide, InstalledModel } from '../../shared/types';
import { money } from '../../shared/prices';
import { api } from '../lib/api';
import { MarkdownImage } from './MarkdownImage';
import { BrandIcon } from './BrandIcon';
import { Badge } from '../ui';
import { Sheet } from './overlays/Sheet';
import { ModelChoice as ModelSelect } from './overlays/ModelChoice';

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
      <article key={side} ref={side === 'both' ? bothRef : undefined} className="ov-answer" data-side={side} data-state={answer.state}>
        <header>
          {side === 'both' ? (
            <span className="ov-answer-mark" aria-hidden="true">
              <Combine />
            </span>
          ) : (
            <BrandIcon of={[answer.model, nameOf(answer.model)]} size={16} fallback={<Cpu aria-hidden="true" />} />
          )}
          <b>{side === 'both' ? 'Best of both' : nameOf(answer.model)}</b>
          {side === quickest && <Badge tone="aqua">Quicker</Badge>}
          {(answer.state === 'waiting' || answer.state === 'writing') && <i className="ov-answer-live" aria-hidden="true" />}
        </header>
        {answer.state === 'done' && (
          <div className="ov-answer-stats num">
            <span>{(answer.durationMs! / 1000).toFixed(1)} s</span>
            {answer.tokensPerSecond ? <span>{answer.tokensPerSecond} tokens per second</span> : null}
            {answer.cost ? <span>{money(answer.cost)}</span> : null}
          </div>
        )}
        {answer.text ? (
          <div className="aether-prose">
            <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={{ img: MarkdownImage }}>
              {answer.text}
            </ReactMarkdown>
          </div>
        ) : (
          (answer.state === 'waiting' || answer.state === 'writing') && (
            <p className="ov-answer-wait">{answer.state === 'waiting' && side === 'b' ? 'Next, after the first model' : 'Starting the model'}</p>
          )
        )}
        {answer.error && (
          <p className="ov-error" role="alert">
            {answer.error}
          </p>
        )}
        {answer.state === 'stopped' && <p className="ov-muted">Stopped.</p>}
        {answer.text && answer.state === 'done' && (
          <button type="button" className="btn" onClick={() => void keep(answer)}>
            <MessageSquarePlus /> Keep this one in the chat
          </button>
        )}
      </article>
    );
  };

  return (
    <Sheet
      title="Compare two models"
      icon={Columns2}
      about="Ask one question and watch both answers arrive."
      size="xl"
      className="ov-compare"
      focus="textarea"
      onClose={onClose}
      footer={
        <div className="ov-composer">
          <textarea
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
            <button type="button" className="ov-send" data-stop title="Stop" aria-label="Stop" onClick={() => running.current?.abort()}>
              <Square />
            </button>
          ) : (
            <button type="button" className="ov-send" title="Ask both models" aria-label="Ask both models" disabled={!draft.trim() || !modelA || !modelB} onClick={ask}>
              <ArrowUp />
            </button>
          )}
        </div>
      }
    >
      <div className="ov-sheet-bar ov-compare-models">
        <ModelSelect label="First model" models={models} value={modelA} disabled={busy} onChange={setModelA} />
        <span className="ov-versus" aria-hidden="true">
          and
        </span>
        <ModelSelect label="Second model" models={models} value={modelB} disabled={busy} onChange={setModelB} />
      </div>
      <div className="ov-compare-answers custom-scroll" aria-live="polite">
        {answers.a ? (
          <>
            <div className="ov-compare-pair">
              {card('a')}
              {card('b')}
            </div>
            {answers.a.state === 'done' && answers.b?.state === 'done' && !answers.both && (
              <button type="button" className="btn ov-compare-both" disabled={busy} onClick={combine}>
                <Combine /> Combine them into one answer
              </button>
            )}
            {card('both')}
          </>
        ) : (
          <div className="ov-transcript-empty">
            <span className="ov-tile" aria-hidden="true">
              <Columns2 />
            </span>
            <h3 className="display">Two answers, side by side</h3>
            <p>Models on this computer take turns. Online models answer at the same time.</p>
          </div>
        )}
      </div>
      {error && (
        <p className="ov-error" role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
