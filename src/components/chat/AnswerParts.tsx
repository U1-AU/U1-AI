import { useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, ArrowUpRight, Cloud, Globe, Laptop, Sparkles } from 'lucide-react';
import { bareModel, CLOUD, cloudProviderOf, MISSING_MODEL, runsOnline } from '../../../shared/models';
import { planPercent } from '../../../shared/progress';
import { money } from '../../../shared/prices';
import type { ChatMessage, PlanStep } from '../../../shared/types';
import { getSmartFollowUps } from '../../lib/smartRouter';
import { formatDuration } from '../../lib/utils';
import { BrandIcon } from '../BrandIcon';
import { ProgressBar } from '../ProgressBar';

/** The steps U1 set itself, ticked off as it goes. */
export function PlanList({ steps, running }: { steps: PlanStep[]; running: boolean }) {
  const done = steps.filter((step) => step.state === 'done').length;
  return (
    <section className="chat-plan" data-running={running || undefined} aria-label="Plan">
      <header>
        <b>Plan</b>
        <small className="num">
          {done} of {steps.length}
        </small>
        <ProgressBar percent={planPercent(steps)} label="Progress" />
      </header>
      <ol>
        {steps.map((step) => (
          <li key={step.title} data-state={step.state}>
            <i aria-hidden="true" />
            {step.title}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Where the answer was made: on this computer, or sent to a company. */
export function WhereItRan({ model, searched }: { model: string; searched: boolean }) {
  const cloud = cloudProviderOf(model);
  const company = cloud ? CLOUD[cloud].company : runsOnline(model) ? 'Ollama' : '';
  const where = company ? `sent to ${company}` : searched ? 'on this computer, with web search' : 'on this computer';
  return (
    <span className="chat-ran" data-cloud={Boolean(company) || undefined} title={company ? `Your messages were sent to ${company}.` : 'The model ran on this computer.'}>
      <BrandIcon of={model} size={13} fallback={company ? <Cloud /> : <Laptop />} />
      {model !== 'local' ? (
        <>
          <b>{bareModel(model)}</b> {where}
        </>
      ) : (
        where[0].toUpperCase() + where.slice(1)
      )}
    </span>
  );
}

/** Time, speed and cost of an answer, said plainly. */
export function AnswerMetrics({ metrics }: { metrics?: ChatMessage['metrics'] }) {
  if (!metrics?.tokensPerSecond && !metrics?.totalDurationMs) return null;
  const basis = metrics.speedBasis === 'engine' ? 'as the engine reported' : metrics.speedBasis === 'observed' ? 'as U1 measured the stream' : 'not verified';
  const parts = [metrics.totalDurationMs && formatDuration(metrics.totalDurationMs), metrics.tokensPerSecond && `${metrics.tokensPerSecond} tokens a second`, metrics.cost && money(metrics.cost)].filter(Boolean);
  return (
    <small className="chat-metrics num" title={metrics.tokensPerSecond ? `Speed ${basis}` : undefined}>
      {parts.join(', ')}
    </small>
  );
}

/** What U1 told the model about you for this answer. */
export function MemoriesUsed({ memories, onForget }: { memories: NonNullable<ChatMessage['memories']>; onForget: (id: string) => void }) {
  const [gone, setGone] = useState<string[]>([]);
  return (
    <details className="chat-memories">
      <summary>
        <Sparkles aria-hidden="true" />
        Used {memories.length} {memories.length === 1 ? 'memory' : 'memories'} about you
      </summary>
      <ul>
        {memories.map((item) => (
          <li key={item.id}>
            <span>{item.text}</span>
            {gone.includes(item.id) ? (
              <small>Forgotten</small>
            ) : (
              <button
                type="button"
                className="link"
                onClick={() => {
                  setGone([...gone, item.id]);
                  onForget(item.id);
                }}
              >
                Forget
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The pages an answer read, as numbered chips. */
export function Sources({ sources }: { sources: NonNullable<ChatMessage['sources']> }) {
  return (
    <div className="chat-sources">
      <Globe aria-label="Sources" />
      {sources.map((source, i) => (
        <a key={`${source.url}-${i}`} href={source.url} target="_blank" rel="noreferrer" title={source.snippet || source.title}>
          <b className="num">{i + 1}</b>
          <span>{source.domain || source.title}</span>
        </a>
      ))}
    </div>
  );
}

/** Errors and incomplete answers. */
export function AnswerNotes({ message, onModels }: { message: ChatMessage; onModels: () => void }) {
  return (
    <>
      {message.error && (
        <div role="alert" className="chat-note" data-tone="bad">
          <AlertTriangle aria-hidden="true" />
          <span>{message.error}</span>
          {message.error.includes(MISSING_MODEL) && (
            <button type="button" className="btn" onClick={onModels}>
              Open Models
            </button>
          )}
        </div>
      )}
      {message.interrupted && !message.streaming && (
        <div role="note" className="chat-note" data-tone="ember">
          <span>{message.interrupted === 'stopped' ? 'You stopped this answer, so it is incomplete.' : 'U1 restarted during this answer, so it is incomplete.'}</span>
        </div>
      )}
    </>
  );
}

/** Likely next questions, after the last answer. */
export function FollowUps({ message, onFollowUp }: { message: ChatMessage; onFollowUp: (prompt: string) => void }) {
  const items = getSmartFollowUps(message);
  if (!items.length) return null;
  return (
    <div className="chat-follow">
      {items.map((item, index) => (
        <motion.button key={item.label} type="button" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.12 + index * 0.05, type: 'spring', stiffness: 420, damping: 34 }} onClick={() => onFollowUp(item.prompt)}>
          {item.label}
          <ArrowUpRight aria-hidden="true" />
        </motion.button>
      ))}
    </div>
  );
}
