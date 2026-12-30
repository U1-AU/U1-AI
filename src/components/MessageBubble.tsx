import { useEffect, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import { MoreMenu } from './MoreMenu';
import { askSave } from './SaveAs';
import remarkGfm from 'remark-gfm';
import { MarkdownImage } from './MarkdownImage';
import { MadePicture } from './Pictures';
import { AnswerTable } from './AnswerTable';
import rehypeHighlight from 'rehype-highlight';
import { motion, AnimatePresence } from 'framer-motion';
import {
    type LucideIcon,
    AlertTriangle,
    BookmarkPlus,
    GraduationCap,
    AppWindow,
    UsersRound,
    Check, ChevronDown,
    MousePointerClick,
    ChevronLeft,
    ChevronRight,
    Cloud,
    Laptop,
    Copy,
    FileCode2,
    FileDown,
    FilePlus2,
    FileX2,
    FolderSearch,
    GitFork,
    Pencil,
    Globe,
    Loader2,
    Play,
    RotateCcw,
    Search,
    Square,
    Terminal,
    ThumbsDown,
    ThumbsUp,
    SmilePlus,
    Volume2,
    ArrowUpRight,
    Paperclip,
    Sparkles
} from 'lucide-react';
import { bareModel, CLOUD, cloudProviderOf, MISSING_MODEL, runsOnline } from '../../shared/models';
import { planPercent } from '../../shared/progress';
import { ProgressBar } from './ProgressBar';
import { REACTIONS, type ArtifactItem, type ChatMessage, type MadeImage, type PlanStep, type Reaction, type ToolCallRecord } from '../../shared/types';
import { detectArtifactKind, deriveArtifactTitle, isPreviewableLanguage } from '../lib/artifacts';
import { getSmartFollowUps } from '../lib/smartRouter';
import { money } from '../../shared/prices';
import { DiffView } from './code/DiffView';
import { formatDuration } from '../lib/utils';
import { moveBetween } from '../lib/focus';
import { BrandIcon } from './BrandIcon';
import { U1Logo } from './U1Logo';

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

function extractRawText(node: ReactNode): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractRawText).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    return extractRawText((node as { props?: { children?: ReactNode } }).props?.children);
  }
  return '';
}

const TOOL_ICONS: Partial<Record<ToolCallRecord['name'], typeof Terminal>> = {
  run_command: Terminal,
  write_file: FilePlus2,
  edit_file: FilePlus2,
  delete_file: FileX2,
  search_files: Search,
  web_search: Globe,
  fetch_url: Globe,
  list_files: FolderSearch,
  browser: AppWindow,
  computer: MousePointerClick,
  ask_helpers: UsersRound,
};

/** One line per action. Open it to see the command, the diff and the full result. */
function ToolCallCard({ tc, diffsElsewhere }: { tc: ToolCallRecord; diffsElsewhere: boolean }) {
  const waiting = tc.status === 'pending_approval';
  const [open, setOpen] = useState(waiting && !diffsElsewhere && Boolean(tc.diff));
  const Icon = TOOL_ICONS[tc.name] ?? FileCode2;
  const outcome = {
    pending_approval: 'Waiting for you',
    running: 'Running',
    completed: tc.durationMs && tc.durationMs > 999 ? formatDuration(tc.durationMs) : '',
    rejected: 'Rejected',
    failed: 'Failed',
  }[tc.status];
  return (
    <div className="tool" data-status={tc.status}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {tc.status === 'running' ? <Loader2 className="animate-spin" /> : <Icon />}
        <span>{tc.command && tc.status !== 'completed' ? tc.command : tc.summary}</span>
        <small>{outcome}</small>
        <ChevronDown data-open={open} />
      </button>
      {open && (
        <div>
          {tc.riskReasons?.map((reason) => (
            <p key={reason} data-risk>
              <AlertTriangle /> {reason}
            </p>
          ))}
          {tc.command && <pre tabIndex={0}>$ {tc.command}</pre>}
          {tc.diff && <DiffView path={tc.targetPath ?? ''} patch={tc.diff} />}
          {tc.error && <p role="alert">{tc.error}</p>}
          {tc.result && <pre className="custom-scroll" tabIndex={0}>{tc.result}</pre>}
        </div>
      )}
    </div>
  );
}

/** What U1 did before it answered: its thinking and each action. It folds away once the answer is there. */
function Activity({ message, diffsElsewhere, step }: { message: ChatMessage; diffsElsewhere: boolean; step?: boolean }) {
  const [chosen, choose] = useState<boolean>();
  const calls = message.toolCalls ?? [];
  const thinking = message.thinking?.trim();
  const working = Boolean(message.streaming) && !message.content && !message.image;
  if (!working && !thinking && !calls.length) return message.streaming && message.statusNote ? <p className="activity-now shimmer">{message.statusNote}</p> : null;
  const open = chosen ?? (calls.length > 0 && (Boolean(message.streaming) || calls.some((call) => (call.status === 'pending_approval' && !step) || call.status === 'failed')));
  const took = (calls.length ? message.metrics?.totalDurationMs : undefined) ?? message.thinkingDurationMs;
  const running = calls.findLast((call) => call.status === 'running');
  const label = message.streaming && (working || running)
    ? (message.statusNote || running?.summary || (thinking ? 'Thinking' : 'Starting'))
    : calls.some((call) => call.status === 'pending_approval')
      ? 'Waiting for you'
      : calls.length === 1
      ? calls[0].summary
      : calls.length
      ? `${took ? `Worked for ${formatDuration(took)}` : 'Worked'}, ${calls.length} ${calls.length === 1 ? 'action' : 'actions'}`
      : took
        ? `Thought for ${formatDuration(took)}`
        : 'Thinking';
  return (
    <div className="activity" data-working={working || Boolean(running)}>
      <button type="button" aria-expanded={open} onClick={() => choose(!open)}>
        <span className={working || running ? 'shimmer' : undefined}>{label}</span>
        <ChevronRight data-open={open} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}>
            {thinking && <p className="thought custom-scroll">{thinking}</p>}
            {calls.map((call) => (
              <ToolCallCard key={call.id} tc={call} diffsElsewhere={diffsElsewhere} />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function PlanList({ steps, running }: { steps: PlanStep[]; running: boolean }) {
  return (
    <div className="plan" data-running={running}>
      <ProgressBar percent={planPercent(steps)} label="Progress" />
      <ol>
        {steps.map((step) => (
          <li key={step.title} data-state={step.state}>
            {step.title}
          </li>
        ))}
      </ol>
    </div>
  );
}

function WhereItRan({ model, searched }: { model: string; searched: boolean }) {
  const cloud = cloudProviderOf(model);
  const company = cloud ? CLOUD[cloud].company : runsOnline(model) ? 'Ollama' : '';
  return (
    <span className="ran" data-cloud={Boolean(company)} title={company ? `Your messages were sent to ${company}.` : 'The model ran on this computer.'}>
      <BrandIcon of={model} size={13} fallback={company ? <Cloud /> : <Laptop />} />
      {company ? `Sent to ${company}` : searched ? 'On this computer, with web search' : 'On this computer'}{model !== 'local' && ` · ${bareModel(model)}`}
    </span>
  );
}

/** What U1 told the model about you for this answer. */
function MemoriesUsed({ memories, onForget }: { memories: NonNullable<ChatMessage['memories']>; onForget: (id: string) => void }) {
  const [gone, setGone] = useState<string[]>([]);
  return (
    <details className="memories-used">
      <summary>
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

/** What each reaction is called, for screen readers and tooltips */
const REACTION_NAMES: Record<Reaction, string> = { '👍': 'Thumbs up', '❤️': 'Love', '😂': 'Funny', '🤯': 'Mind blown', '🔥': 'Fire', '👀': 'Looking' };

/** The emoji reactions under an answer. The chosen one stays; the rest open on a press. */
function ReactionBar({ current, onPick }: { current?: Reaction; onPick: (reaction: Reaction | null) => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    // The keyboard starts on the chosen reaction, or the first.
    if (open) (picker.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? picker.current?.querySelector<HTMLElement>('button'))?.focus();
  }, [open]);
  /** Closes the picker; if the keyboard was in it, it goes back to the button that opened it. */
  const close = () => {
    if (picker.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(false);
  };
  return (
    <span
      className="reactions"
      onMouseLeave={() => open && close()}
      onBlur={(event) => open && !event.currentTarget.contains(event.relatedTarget as Node | null) && setOpen(false)}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === 'Escape') {
          event.stopPropagation();
          close();
        } else if (picker.current?.contains(document.activeElement)) {
          moveBetween(event, [...picker.current.querySelectorAll<HTMLElement>('button')], 'both');
        }
      }}
    >
      {current && (
        <motion.button key={current} type="button" className="reaction-chosen" aria-label={`Remove reaction: ${REACTION_NAMES[current]}`} title="Remove reaction" initial={{ scale: 0.3, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 600, damping: 18 }} onClick={() => onPick(null)}>
          {current}
        </motion.button>
      )}
      <button ref={trigger} type="button" title="React" aria-label="React to this answer" aria-haspopup="menu" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}>
        <SmilePlus />
      </button>
      <AnimatePresence>
        {open && (
          <motion.span ref={picker} className="reaction-pick" role="menu" aria-label="Reactions" initial={{ opacity: 0, y: 6, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 4, scale: 0.95 }} transition={{ type: 'spring', stiffness: 520, damping: 30 }}>
            {REACTIONS.map((reaction, index) => (
              <motion.button
                key={reaction}
                type="button"
                role="menuitemradio"
                aria-label={REACTION_NAMES[reaction]}
                title={REACTION_NAMES[reaction]}
                aria-checked={current === reaction}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.025 }}
                whileHover={{ scale: 1.3, y: -3 }}
                whileTap={{ scale: 0.9 }}
                onClick={() => {
                  close();
                  onPick(current === reaction ? null : reaction);
                }}
              >
                {reaction}
              </motion.button>
            ))}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

function Action({ icon: Icon, label, on, disabled, onClick }: { icon: LucideIcon; label: string; on?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={on} disabled={disabled} onClick={onClick}>
      <Icon />
    </button>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Action
      icon={copied ? Check : Copy}
      label={copied ? 'Copied' : 'Copy'}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        });
      }}
    />
  );
}

/** Changes a message where it stands. Enter sends it, and Escape leaves it as it was. */
function EditMessage({ text, onSend, onCancel }: { text: string; onSend: (text: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(text);
  const ready = draft.trim() && draft.trim() !== text.trim();
  return (
    <form
      className="edit-message"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onSend(draft.trim());
      }}
    >
      <textarea
        autoFocus
        aria-label="Your message"
        rows={Math.min(12, Math.max(2, draft.split('\n').length))}
        value={draft}
        onFocus={(event) => event.target.setSelectionRange(draft.length, draft.length)}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onCancel();
          }
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (ready) onSend(draft.trim());
          }
        }}
      />
      <footer>
        <small>What came after it is left out. The chat as it was stays as a copy.</small>
        <button type="button" className="btn quiet" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn primary" disabled={!ready}>
          Send
        </button>
      </footer>
    </form>
  );
}

export function MessageBubble({
  message,
  onOpenArtifact,
  diffsElsewhere = false,
  hidePlan,
  step,
  onFeedback,
  onReact,
  onSaveMemory,
  onModels,
  onSavePlaybook,
  onRegenerate,
  onSpeak,
  onFollowUp,
  onChangePicture,
  showFollowUps = false,
  onChooseVersion,
  onBranch,
  onEdit,
  speaking = false,
  onForget,
  onAskStronger,
  onStudyCards,
}: MessageBubbleProps) {
  const isUser = message.role === 'user';
  const [editing, setEditing] = useState(false);

  if (isUser && editing && onEdit) {
    return (
      <EditMessage
        text={message.content}
        onCancel={() => setEditing(false)}
        onSend={(text) => {
          setEditing(false);
          onEdit(message, text);
        }}
      />
    );
  }

  if (isUser) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
        className="asked"
      >
        <div className="said">
          {message.attachments && message.attachments.length > 0 && (
            <div className="flex flex-wrap gap-2 pb-1">
              {message.attachments.map((att) =>
                att.kind === 'image' ? (
                  <img
                    key={att.id}
                    src={att.previewUrl || `data:${att.mimeType};base64,${att.data}`}
                    alt={att.name}
                    className="max-h-48 rounded-xl border border-white/10 object-cover"
                  />
                ) : (
                  <div
                    key={att.id}
                    className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/35 px-2.5 py-1 text-xs text-zinc-300"
                  >
                    <Paperclip className="h-3 w-3 text-[var(--accent-a)]" />
                    {att.name}
                  </div>
                ),
              )}
            </div>
          )}
          {message.askedModel && <small className="asked-model">Only this text went to {bareModel(message.askedModel)}</small>}
          <div className="whitespace-pre-wrap break-words">{message.content}</div>
        </div>
        <div className="actions">
          {onEdit && !message.askedModel && <Action icon={Pencil} label="Edit" onClick={() => setEditing(true)} />}
          {message.content && <CopyButton text={message.content} />}
          {onSavePlaybook && message.content && (
            <Action icon={BookmarkPlus} label="Save as a prompt" onClick={() => onSavePlaybook(message.content.trim().split('\n')[0].slice(0, 56), message.content.slice(0, 1200))} />
          )}
        </div>
      </motion.div>
    );
  }

  let blockCounter = 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: 'easeOut' }}
      className="answer"
    >
        <span className="answer-mark" data-streaming={message.streaming || undefined} aria-hidden="true"><U1Logo size={20} /></span>
        <Activity message={message} diffsElsewhere={diffsElsewhere} step={step} />

        {message.plan && !hidePlan && <PlanList steps={message.plan} running={Boolean(message.streaming)} />}

        {message.image && <MadePicture message={message} onChange={onChangePicture} />}

        {/* Main markdown content */}
        {message.content && (
          <div className="aether-prose" data-streaming={message.streaming}>
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
              components={{
                img: MarkdownImage,
                table: AnswerTable,
                pre({ children }) {
                  const codeEl = Array.isArray(children) ? children[0] : children;
                  const className =
                    codeEl && typeof codeEl === 'object' && 'props' in codeEl
                      ? String((codeEl as { props?: { className?: string } }).props?.className || '')
                      : '';
                  const langMatch = className.match(/language-([a-zA-Z0-9_+-]+)/);
                  const lang = langMatch?.[1] || 'text';
                  const rawCode = extractRawText(codeEl).replace(/\n$/, '');
                  const idx = blockCounter++;
                  const previewable = isPreviewableLanguage(lang, rawCode);
                  return (
                    <CodeBlockCard
                      lang={lang}
                      rawCode={rawCode}
                      previewable={previewable}
                      onPreview={() => {
                        const kind = detectArtifactKind(lang, rawCode);
                        onOpenArtifact({
                          id: `${message.id}-${idx}`,
                          title: deriveArtifactTitle(lang, rawCode, idx),
                          language: lang,
                          kind,
                          content: rawCode,
                          messageId: message.id,
                          createdAt: message.createdAt,
                        });
                      }}
                    >
                      {children}
                    </CodeBlockCard>
                  );
                },
              }}
            >
              {message.content}
            </ReactMarkdown>
            {message.streaming && <span className="streaming-caret" />}
          </div>
        )}

        {message.error && (
          <div role="alert" className="answer-note" data-tone="bad">
            <AlertTriangle /> {message.error}
            {message.error.includes(MISSING_MODEL) && (
              <button type="button" className="btn" onClick={onModels}>
                Open Models
              </button>
            )}
          </div>
        )}

        {message.interrupted && !message.streaming && (
          <div role="note" className="answer-note" data-tone="warn">
            {message.interrupted === 'stopped'
              ? 'You stopped this answer, so it is incomplete.'
              : 'U1 restarted during this answer, so it is incomplete.'}
          </div>
        )}

        {message.sources && message.sources.length > 0 && (
          <div className="sources-row">
            <Globe aria-label="Sources" />
            {message.sources.map((source, i) => (
              <a key={`${source.url}-${i}`} href={source.url} target="_blank" rel="noreferrer" title={source.snippet || source.title}>
                <b>{i + 1}</b>
                <span>{source.domain || source.title}</span>
              </a>
            ))}
          </div>
        )}

        {!message.streaming && Boolean(message.memories?.length) && <MemoriesUsed memories={message.memories!} onForget={onForget} />}

        {!message.streaming && !step && (
          <div className="actions">
            {message.content && <CopyButton text={message.content} />}
            {onRegenerate && <Action icon={RotateCcw} label="Answer again" onClick={() => onRegenerate(message.id)} />}
            {message.versions && message.versions.length > 1 && (
              <span className="versions" aria-label="Answer versions">
                <Action icon={ChevronLeft} label="Earlier answer" disabled={!onChooseVersion || !message.versionIndex} onClick={() => onChooseVersion?.(message.id, (message.versionIndex ?? 0) - 1)} />
                {(message.versionIndex ?? 0) + 1} of {message.versions.length}
                <Action icon={ChevronRight} label="Later answer" disabled={!onChooseVersion || (message.versionIndex ?? 0) >= message.versions.length - 1} onClick={() => onChooseVersion?.(message.id, (message.versionIndex ?? 0) + 1)} />
              </span>
            )}
            {speaking && onSpeak && <Action icon={Square} label="Stop reading" on onClick={() => onSpeak(message.id, message.content)} />}
            {onReact && message.content && !message.streaming && <ReactionBar current={message.reaction} onPick={(reaction) => onReact(message.id, reaction)} />}
            {onFeedback && message.content && (
              <>
                <Action icon={ThumbsUp} label="Good answer" on={message.feedback === 'up'} onClick={() => onFeedback(message.id, message.feedback === 'up' ? null : 'up')} />
                <Action icon={ThumbsDown} label="Bad answer" on={message.feedback === 'down'} onClick={() => onFeedback(message.id, message.feedback === 'down' ? null : 'down')} />
              </>
            )}
            <MoreMenu
              items={[
                ...(onSpeak && message.content && !speaking ? [{ icon: Volume2, label: 'Read aloud', run: () => onSpeak(message.id, message.content) }] : []),
                ...(onAskStronger && message.content ? [{ icon: ArrowUpRight, label: 'Get a second opinion', run: onAskStronger }] : []),
                ...(onStudyCards ? [{ icon: GraduationCap, label: 'Make study cards', run: () => onStudyCards(message.id) }] : []),
                ...(onSaveMemory && message.content ? [{ icon: BookmarkPlus, label: 'Remember this', run: () => onSaveMemory(message.content.slice(0, 180)) }] : []),
                ...(message.content ? [{ icon: FileDown, label: 'Save as a file', run: () => askSave(message.content) }] : []),
                ...(onBranch ? [{ icon: GitFork, label: 'Continue from here in a new chat', run: () => onBranch(message) }] : []),
              ]}
            />
            {message.metrics?.model && <WhereItRan model={message.metrics.model} searched={Boolean(message.sources?.length)} />}
            {Boolean(message.metrics?.tokensPerSecond || message.metrics?.totalDurationMs) && (
              <small>
                {[message.metrics?.totalDurationMs && formatDuration(message.metrics.totalDurationMs), message.metrics?.tokensPerSecond && `${message.metrics.tokensPerSecond} tokens/s (${message.metrics.speedBasis === 'engine' ? 'engine' : message.metrics.speedBasis === 'observed' ? 'stream observed' : 'unverified'})`, message.metrics?.cost && money(message.metrics.cost)].filter(Boolean).join(', ')}
              </small>
            )}
          </div>
        )}

        {/* Smart contextual follow-up chips */}
        {showFollowUps && onFollowUp && !message.streaming && message.content && (
          <div className="follow-ups">
            {getSmartFollowUps(message).map((fu) => (
              <button
                key={fu.label}
                type="button"
                onClick={() => onFollowUp(fu.prompt)}
              >
                {fu.label}
              </button>
            ))}
          </div>
        )}
    </motion.div>
  );
}

function CodeBlockCard({
  lang,
  rawCode,
  previewable,
  onPreview,
  children,
}: {
  lang: string;
  rawCode: string;
  previewable: boolean;
  onPreview: () => void;
  children: ReactNode;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(rawCode).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="code-block">
      <div>
        <span>
          {lang}
        </span>
        <div>
          {previewable && (
            <button
              onClick={onPreview}
            >
              <Play />
              Open in Canvas
            </button>
          )}
          <button
            onClick={handleCopy}
          >
            {copied ? <Check /> : <Copy />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
      <pre className="custom-scroll" tabIndex={0}>
        {children}
      </pre>
    </div>
  );
}
