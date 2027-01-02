import type { FormEvent, ReactNode } from 'react';
import { Box, Brain, Check, Download, Trash2 } from 'lucide-react';
import { BrandIcon } from '../BrandIcon';
import { Badge, Stat } from '../../ui';
import { Actions, Field } from './kit';

export interface BrainProfileView {
  id: string;
  name: string;
  description: string;
  version: string;
  createdAt: string;
  updatedAt: string;
  systemInstructions: string;
  chatbotModel: string;
  codingModel: string;
  autoSwitchModels: boolean;
  selfImprove: boolean;
  temperature: number;
  memoryRules: string[];
  tags: string[];
  syncedAt?: string;
  checksum: string;
}

/** Stored selection is not proof that its current revision has been applied. */
export function isBrainApplied(brain: BrainProfileView | null | undefined, activeId: string | undefined, settings: {systemPrompt: string; temperature: number}): boolean {
  return Boolean(brain && brain.id === activeId && brain.systemInstructions === settings.systemPrompt && brain.temperature === settings.temperature);
}

export interface BrainLearningView {
  totalRecordedTurns: number;
  modelsTracked: number;
  topChatbotModel: string | null;
  topCodingModel: string | null;
  selfImprovementActive: boolean;
}

export const formatTimestamp = (iso?: string): string => {
  if (!iso) return 'never';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};

/** A model's name with its maker's logo. */
export function ModelChip({ model, role }: { model: string; role: string }) {
  return (
    <span className="st-model" title={`${role}: ${model}`}>
      <span className="st-model-logo" aria-hidden="true">
        <BrandIcon of={model} size={14} fallback={<Box />} />
      </span>
      <span className="st-model-role">{role}</span>
      <code>{model}</code>
    </span>
  );
}

/** The brain in use, large, with what it has learned so far. */
export function BrainHero({ brain, fallbackModel, learning, applied = false }: { brain: BrainProfileView | null; fallbackModel: string; learning?: BrainLearningView; applied?: boolean }) {
  return (
    <div className="st-brain-hero">
      <div className="st-brain-now">
        <span className="st-brain-orb" aria-hidden="true">
          <Brain />
        </span>
        <div>
          <div className="st-brain-title">
            <h3 className="display">{brain?.name ?? 'Everyday and coding'}</h3>
            <Badge tone={applied ? "aqua" : "neutral"} dot>
              {applied ? "In use" : brain ? "Review and apply" : "Not yet loaded"}
            </Badge>
          </div>
          <p>{brain?.description ?? 'An everyday instruction profile.'}</p>
          <div className="st-models">
            <ModelChip role="Default chat model" model={fallbackModel} />
            <ModelChip role="Coding suggestion" model={brain?.codingModel ?? 'qwen2.5-coder:14b'} />
          </div>
          <small className="st-brain-synced">Last synced {formatTimestamp(brain?.syncedAt)}</small>
        </div>
      </div>
      <div className="st-brain-stats" aria-label="Recorded model feedback">
        <Stat label="Replies observed" value={learning?.totalRecordedTurns ?? 0} tone="iris" />
        <Stat label="Models compared" value={learning?.modelsTracked ?? 0} />
        <Stat label="Best for chat" value={<span className="st-stat-word">{learning?.topChatbotModel ?? 'Still learning'}</span>} />
        <Stat label="Best for coding" value={<span className="st-stat-word">{learning?.topCodingModel ?? 'Still learning'}</span>} />
      </div>
    </div>
  );
}

/** One brain to pick, as a card. */
export function BrainCard({ brain, active, busy, onUse, onExport, onDelete, useWords }: { brain: BrainProfileView; active: boolean; busy: boolean; onUse: () => void; onExport: () => void; onDelete?: () => void; useWords: string }) {
  return (
    <li className="st-brain" data-on={active || undefined}>
      <div className="st-brain-top">
        <span className="st-brain-icon" aria-hidden="true">
          <Brain />
        </span>
        <b>{brain.name}</b>
      </div>
      <p>{brain.description || 'A brain you made.'}</p>
      <div className="st-models">
        <ModelChip role="Chat suggestion" model={brain.chatbotModel} />
        <ModelChip role="Code suggestion" model={brain.codingModel} />
      </div>
      <div className="st-brain-actions">
        <button type="button" className={active ? 'btn quiet' : 'btn primary'} disabled={busy || active} onClick={onUse}>
          {active ? (
            <>
              <Check aria-hidden="true" /> In use
            </>
          ) : (
            useWords
          )}
        </button>
        <button type="button" className="btn quiet" disabled={busy} aria-label={`Export ${brain.name}`} title="Export" onClick={onExport}>
          <Download aria-hidden="true" />
        </button>
        {onDelete && (
          <button type="button" className="btn quiet danger" disabled={busy} aria-label={`Delete ${brain.name}`} title="Delete" onClick={onDelete}>
            <Trash2 aria-hidden="true" />
          </button>
        )}
      </div>
    </li>
  );
}

export interface BrainDraft {
  name: string;
  description: string;
  chatbotModel: string;
  codingModel: string;
  systemInstructions: string;
}

/** The form that makes a new brain and switches to it. */
export function BrainMaker({ draft, onDraft, onSubmit, busy, making }: { draft: BrainDraft; onDraft: (next: BrainDraft) => void; onSubmit: (event: FormEvent) => void; busy: boolean; making: boolean }) {
  const set = (key: keyof BrainDraft) => (event: { target: { value: string } }) => onDraft({ ...draft, [key]: event.target.value });
  return (
    <form className="st-form st-form-grid" onSubmit={onSubmit}>
      <Field label="Name">
        <input required type="text" maxLength={120} placeholder="For example, Swift and everyday help" value={draft.name} onChange={set('name')} />
      </Field>
      <Field label="Description">
        <input type="text" maxLength={600} placeholder="What this brain is tuned for" value={draft.description} onChange={set('description')} />
      </Field>
      <Field label="Suggested model for chatting">
        <input required type="text" maxLength={120} placeholder="gemma3:12b" value={draft.chatbotModel} onChange={set('chatbotModel')} />
      </Field>
      <Field label="Suggested model for coding">
        <input required type="text" maxLength={120} placeholder="qwen2.5-coder:14b" value={draft.codingModel} onChange={set('codingModel')} />
      </Field>
      <div className="st-span">
        <Field label="How it should behave" hint="Keys are never saved in a brain.">
          <textarea required rows={4} maxLength={12000} placeholder="How should it think, answer, write code and check its work?" value={draft.systemInstructions} onChange={set('systemInstructions')} />
        </Field>
      </div>
      <div className="st-span">
        <Actions>
          <button type="submit" className="btn primary" disabled={busy || !draft.name.trim() || !draft.systemInstructions.trim()}>
            {making ? 'Making…' : 'Make and use this brain'}
          </button>
        </Actions>
      </div>
    </form>
  );
}

/** A grid of brain cards. */
export function BrainGrid({ children }: { children: ReactNode }) {
  return <ul className="st-brains">{children}</ul>;
}
