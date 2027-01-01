import { motion } from 'framer-motion';
import { ArrowUpRight, BookmarkPlus, ChevronLeft, ChevronRight, FileDown, GitFork, GraduationCap, RotateCcw, Square, ThumbsDown, ThumbsUp, Volume2 } from 'lucide-react';
import type { ArtifactItem, ChatMessage, MadeImage, Reaction } from '../../shared/types';
import { MoreMenu } from './MoreMenu';
import { askSave } from './SaveAs';
import { MadePicture } from './Pictures';
import { U1Logo } from './U1Logo';
import { Action, CopyButton } from './chat/Actions';
import { Activity } from './chat/Activity';
import { AnswerMetrics, AnswerNotes, FollowUps, MemoriesUsed, PlanList, Sources, WhereItRan } from './chat/AnswerParts';
import { Prose } from './chat/Prose';
import { ReactionBar } from './chat/Reactions';
import { UserMessage } from './chat/UserMessage';

interface MessageBubbleProps {
  message: ChatMessage;
  onOpenArtifact: (artifact: ArtifactItem) => void;
  /** File changes are already shown in a panel beside the chat */
  diffsElsewhere?: boolean;
  hidePlan?: boolean;
  /** One of several actions before the answer: it gets one line and no buttons */
  step?: boolean;
  onFeedback?: (msgId: string, feedback: 'up' | 'down' | null) => void;
  onReact?: (msgId: string, reaction: Reaction | null) => void;
  onSaveMemory?: (text: string) => void;
  onSavePlaybook?: (title: string, prompt: string) => void;
  onRegenerate?: (msgId: string) => void;
  onSpeak?: (msgId: string, text: string) => void;
  onFollowUp?: (prompt: string) => void;
  onChangePicture: (picture: MadeImage) => void;
  showFollowUps?: boolean;
  onChooseVersion?: (msgId: string, index: number) => void;
  /** Left out while an answer is being written */
  onBranch?: (message: ChatMessage) => void;
  /** Asks the message again with other words, in this chat */
  onEdit?: (message: ChatMessage, text: string) => void;
  speaking?: boolean;
  onForget: (memoryId: string) => void;
  onModels: () => void;
  onAskStronger?: () => void;
  onStudyCards?: (messageId: string) => void;
}

/** Earlier and later answers to the same message. */
function Versions({ message, onChoose }: { message: ChatMessage; onChoose?: (msgId: string, index: number) => void }) {
  const at = message.versionIndex ?? 0;
  const count = message.versions?.length ?? 0;
  return (
    <span className="chat-versions" aria-label="Answer versions">
      <Action icon={ChevronLeft} label="Earlier answer" disabled={!onChoose || !at} onClick={() => onChoose?.(message.id, at - 1)} />
      <span className="num">
        {at + 1} of {count}
      </span>
      <Action icon={ChevronRight} label="Later answer" disabled={!onChoose || at >= count - 1} onClick={() => onChoose?.(message.id, at + 1)} />
    </span>
  );
}

/** The row under an answer: copy, again, reactions, feedback, more, and where it ran. Shown on hover, and always for the last answer. */
function AnswerActions(props: MessageBubbleProps) {
  const { message, onRegenerate, onChooseVersion, onSpeak, onReact, onFeedback, onAskStronger, onStudyCards, onSaveMemory, onBranch, speaking } = props;
  const words = message.content;
  return (
    <div className="chat-actions">
      {words && <CopyButton text={words} />}
      {onRegenerate && <Action icon={RotateCcw} label="Answer again" onClick={() => onRegenerate(message.id)} />}
      {message.versions && message.versions.length > 1 && <Versions message={message} onChoose={onChooseVersion} />}
      {speaking && onSpeak && <Action icon={Square} label="Stop reading" on onClick={() => onSpeak(message.id, words)} />}
      {onReact && words && <ReactionBar current={message.reaction} onPick={(reaction) => onReact(message.id, reaction)} />}
      {onFeedback && words && (
        <>
          <Action icon={ThumbsUp} label="Good answer" on={message.feedback === 'up'} onClick={() => onFeedback(message.id, message.feedback === 'up' ? null : 'up')} />
          <Action icon={ThumbsDown} label="Bad answer" on={message.feedback === 'down'} onClick={() => onFeedback(message.id, message.feedback === 'down' ? null : 'down')} />
        </>
      )}
      <MoreMenu
        items={[
          ...(onSpeak && words && !speaking ? [{ icon: Volume2, label: 'Read aloud', run: () => onSpeak(message.id, words) }] : []),
          ...(onAskStronger && words ? [{ icon: ArrowUpRight, label: 'Get a second opinion', run: onAskStronger }] : []),
          ...(onStudyCards ? [{ icon: GraduationCap, label: 'Make study cards', run: () => onStudyCards(message.id) }] : []),
          ...(onSaveMemory && words ? [{ icon: BookmarkPlus, label: 'Remember this', run: () => onSaveMemory(words.slice(0, 180)) }] : []),
          ...(words ? [{ icon: FileDown, label: 'Save as a file', run: () => askSave(words) }] : []),
          ...(onBranch ? [{ icon: GitFork, label: 'Continue from here in a new chat', run: () => onBranch(message) }] : []),
        ]}
      />
      <span className="chat-actions-grow" />
      {message.metrics?.model && <WhereItRan model={message.metrics.model} searched={Boolean(message.sources?.length)} />}
      <AnswerMetrics metrics={message.metrics} />
    </div>
  );
}

/** One message in a chat. Yours sits on the right in glass; U1's answer is set on the page with its mark. */
export function MessageBubble(props: MessageBubbleProps) {
  const { message, onOpenArtifact, diffsElsewhere = false, hidePlan, step, onChangePicture, showFollowUps = false, onFollowUp, onForget, onModels } = props;

  if (message.role === 'user') return <UserMessage message={message} onEdit={props.onEdit} onSavePlaybook={props.onSavePlaybook} />;

  const live = Boolean(message.streaming);
  return (
    <motion.article className="chat-answer" data-live={live || undefined} data-step={step || undefined} aria-busy={live || undefined} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 36 }}>
      {!step && (
        <span className="chat-mark prism-edge" data-live={live || undefined} aria-hidden="true">
          <U1Logo size={18} />
        </span>
      )}
      <div className="chat-answer-body">
        <Activity message={message} diffsElsewhere={diffsElsewhere} step={step} />
        {message.plan && !hidePlan && <PlanList steps={message.plan} running={live} />}
        {message.image && <MadePicture message={message} onChange={onChangePicture} />}
        {message.content && <Prose message={message} onOpenArtifact={onOpenArtifact} />}
        <AnswerNotes message={message} onModels={onModels} />
        {message.sources && message.sources.length > 0 && <Sources sources={message.sources} />}
        {!live && Boolean(message.memories?.length) && <MemoriesUsed memories={message.memories!} onForget={onForget} />}
        {!live && !step && <AnswerActions {...props} />}
        {showFollowUps && onFollowUp && !live && message.content && <FollowUps message={message} onFollowUp={onFollowUp} />}
      </div>
    </motion.article>
  );
}
