import { memo, useMemo, useRef } from 'react';
import type { ArtifactItem, ChatMessage, Conversation, MadeImage, Reaction } from '../../shared/types';
import { ApprovalCard, type Decision } from './ApprovalCard';
import { BotProposalCard } from './BotProposalCard';
import { MessageBubble } from './MessageBubble';
import { proofOf, type Proof } from '../../shared/proof';
import { CircleCheck, CircleDashed, CircleX, FileDiff, Terminal } from 'lucide-react';

export interface TranscriptActions {
  openArtifact: (artifact: ArtifactItem) => void;
  botProposal?: (conversationId: string, messageId: string, decision: 'create' | 'dismiss', research?: boolean) => Promise<void>;
  openBots?: () => void;
  feedback: (messageId: string, feedback: 'up' | 'down' | null) => void;
  react?: (messageId: string, reaction: Reaction | null) => void;
  saveMemory: (text: string) => void;
  savePlaybook: (title: string, prompt: string) => void;
  retry: (messageId: string) => void;
  chooseVersion: (messageId: string, index: number) => void;
  speak: (messageId: string, text: string) => void;
  followUp: (prompt: string) => void;
  changePicture: (picture: MadeImage) => void;
  branch: (message: ChatMessage) => void;
  edit: (message: ChatMessage, text: string) => void;
  forget: (memoryId: string) => void;
  openModels: () => void;
  studyCards: (messageId: string) => void;
  /** Missing when no online model may be used */
  askStronger?: () => void;
}

/** Gives message rows callbacks that never change, while always running the latest version. */
function useStableActions(actions: TranscriptActions): TranscriptActions {
  const latest = useRef(actions);
  latest.current = actions;
  const canAsk = Boolean(actions.askStronger);
  return useMemo(() => {
    const call =
      <K extends keyof TranscriptActions>(key: K) =>
      (...args: unknown[]) =>
        (latest.current[key] as (...args: unknown[]) => void)(...args);
    return Object.fromEntries(
      Object.entries(latest.current).filter(([, action]) => action).map(([key]) => [key, call(key as keyof TranscriptActions)]),
    ) as unknown as TranscriptActions;
  }, [canAsk]);
}

interface RowProps {
  message: ChatMessage;
  actions: TranscriptActions;
  isLast: boolean;
  canRetry: boolean;
  busy: boolean;
  speaking: boolean;
  diffsElsewhere: boolean;
  /** A later step of the same turn shows a newer plan */
  hidePlan: boolean;
  step: boolean;
}

const Row = memo(function Row({ message, actions, isLast, canRetry, busy, speaking, diffsElsewhere, hidePlan, step }: RowProps) {
  return (
    <div className="turn" data-role={message.role} data-step={step || undefined} data-last={isLast || undefined}>
      <MessageBubble
        message={message}
        onOpenArtifact={actions.openArtifact}
        onFeedback={actions.feedback}
        onReact={actions.react}
        onSaveMemory={actions.saveMemory}
        onSavePlaybook={actions.savePlaybook}
        onRegenerate={canRetry ? actions.retry : undefined}
        onChooseVersion={busy ? undefined : actions.chooseVersion}
        onSpeak={actions.speak}
        onFollowUp={actions.followUp}
        onChangePicture={actions.changePicture}
        showFollowUps={isLast && message.role === 'assistant' && !busy && !message.botProposal && !message.toolCalls?.length}
        onForget={actions.forget}
        onModels={actions.openModels}
        onAskStronger={isLast && !busy && !message.askedModel && !message.toolCalls?.some((call) => call.status === 'pending_approval') ? actions.askStronger : undefined}
        onStudyCards={busy || message.streaming || message.content.length < 200 ? undefined : actions.studyCards}
        onEdit={busy ? undefined : actions.edit}
        onBranch={busy || message.streaming ? undefined : actions.branch}
        speaking={speaking}
        diffsElsewhere={diffsElsewhere}
        hidePlan={hidePlan}
        step={step}
      />
    </div>
  );
});

/** What a finished coding task changed, and what shows that it works. */
function ProofCard({ proof }: { proof?: Proof }) {
  if (!proof) return null;
  const failed = proof.checks.some((check) => !check.passed);
  const tone = !proof.checks.length ? 'ember' : failed ? 'bad' : 'aqua';
  const Icon = !proof.checks.length ? CircleDashed : failed ? CircleX : CircleCheck;
  return (
    <section className="chat-proof" data-tone={tone} aria-label="Result">
      <header>
        <Icon aria-hidden="true" />
        <h3>{!proof.checks.length ? 'Changed, but not tested' : failed ? 'A check failed' : 'Changed and checked'}</h3>
      </header>
      <ul>
        <li>
          <FileDiff aria-hidden="true" />
          <span>
            {proof.files.length === 1 ? '1 file changed' : `${proof.files.length} files changed`}: {proof.files.slice(0, 4).join(', ')}
            {proof.files.length > 4 && ' and more'}
          </span>
        </li>
        {proof.checks.map((check, index) => (
          <li key={index} data-passed={check.passed}>
            <Terminal aria-hidden="true" />
            <span>
              <code>{check.command}</code> {check.passed ? 'finished without errors' : 'ended with an error'}
            </span>
          </li>
        ))}
        {!proof.checks.length && (
          <li>
            <CircleDashed aria-hidden="true" />
            <span>No command ran after the last change, so nobody knows yet whether it works.</span>
          </li>
        )}
      </ul>
    </section>
  );
}

export function Transcript({
  conversation,
  actions,
  busy,
  speakingId,
  resolvingIds,
  onDecide,
  diffsElsewhere = false,
}: {
  conversation: Conversation;
  actions: TranscriptActions;
  busy: boolean;
  speakingId: string | null;
  resolvingIds: Set<string>;
  onDecide: (decisions: Decision[]) => void;
  diffsElsewhere?: boolean;
}) {
  const stable = useStableActions(actions);
  const { messages, compacted } = conversation.partial ? { messages: [], compacted: undefined } : conversation;
  const newerPlan = (index: number) => {
    for (const later of messages.slice(index + 1)) {
      if (later.role === 'user') return false;
      if (later.plan) return true;
    }
    return false;
  };
  return (
    <>
      {messages.map((message, index) => {
        const waiting = message.toolCalls?.filter((call) => call.status === 'pending_approval') ?? [];
        const isLast = index === messages.length - 1;
        return (
          <div key={message.id} className="chat-row">
            <Row
              message={message}
              actions={stable}
              isLast={isLast}
              canRetry={
                isLast && !busy && !message.botProposal && !message.toolCalls?.length && messages[index - 1]?.role === 'user'
              }
              busy={busy}
              speaking={speakingId === message.id}
              diffsElsewhere={diffsElsewhere}
              hidePlan={newerPlan(index)}
              step={message.role === 'assistant' && !message.content.trim() && !message.error && Boolean(message.toolCalls?.length) && (waiting.length > 0 || messages[index + 1]?.role === 'assistant')}
            />
            {message.botProposal && !message.streaming && <BotProposalCard proposal={message.botProposal} busy={busy} onDecide={stable.botProposal ? (decision, research) => stable.botProposal!(conversation.id, message.id, decision, research) : undefined} onOpenBots={stable.openBots} />}
            {waiting.length > 0 && !message.streaming && (
              <ApprovalCard
                calls={waiting}
                busy={busy || waiting.some((call) => resolvingIds.has(call.id))}
                onDecide={onDecide}
              />
            )}
            {isLast && !busy && !waiting.length && <ProofCard proof={proofOf(messages)} />}
            {compacted?.throughId === message.id && (
              <details className="chat-compacted">
                <summary>The model now receives a summary of everything above. Your chat is unchanged.</summary>
                <p>{compacted.summary}</p>
              </details>
            )}
          </div>
        );
      })}
    </>
  );
}
