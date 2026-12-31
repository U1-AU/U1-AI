import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  AppWindow,
  Check,
  ChevronDown,
  FileCode2,
  FilePlus2,
  FileX2,
  FolderSearch,
  Globe,
  Loader2,
  MousePointerClick,
  Search,
  Terminal,
  UsersRound,
  X,
} from 'lucide-react';
import type { ChatMessage, ToolCallRecord } from '../../../shared/types';
import { formatDuration } from '../../lib/utils';
import { DiffView } from '../code/DiffView';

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

const fold = { initial: { height: 0, opacity: 0 }, animate: { height: 'auto', opacity: 1 }, exit: { height: 0, opacity: 0 }, transition: { type: 'spring', stiffness: 420, damping: 38 } } as const;

/** The state of one action, in a word. */
function ToolState({ call }: { call: ToolCallRecord }) {
  switch (call.status) {
    case 'pending_approval':
      return <span className="chat-tool-state" data-tone="ember">Waiting for you</span>;
    case 'running':
      return <span className="chat-tool-state" data-tone="aqua">Running</span>;
    case 'rejected':
      return <span className="chat-tool-state" data-tone="neutral"><X aria-hidden="true" /> Rejected</span>;
    case 'failed':
      return <span className="chat-tool-state" data-tone="bad"><AlertTriangle aria-hidden="true" /> Failed</span>;
    default:
      return (
        <span className="chat-tool-state" data-tone="good">
          <Check aria-hidden="true" />
          {call.durationMs && call.durationMs > 999 ? <span className="num">{formatDuration(call.durationMs)}</span> : 'Done'}
        </span>
      );
  }
}

/** One action as a tidy card. Open it to see the command, the diff and the full result. */
export function ToolCallCard({ tc, diffsElsewhere }: { tc: ToolCallRecord; diffsElsewhere: boolean }) {
  const waiting = tc.status === 'pending_approval';
  const [open, setOpen] = useState(waiting && !diffsElsewhere && Boolean(tc.diff));
  const Icon = TOOL_ICONS[tc.name] ?? FileCode2;
  const detail = Boolean(tc.riskReasons?.length || tc.command || tc.diff || tc.error || tc.result);
  return (
    <div className="chat-tool" data-status={tc.status}>
      <button type="button" aria-expanded={open} disabled={!detail} onClick={() => setOpen(!open)}>
        <span className="chat-tool-icon" aria-hidden="true">
          {tc.status === 'running' ? <Loader2 className="chat-spin" /> : <Icon />}
        </span>
        <span className="chat-tool-what">{tc.command && tc.status !== 'completed' ? <code>{tc.command}</code> : tc.summary}</span>
        <ToolState call={tc} />
        {detail && <ChevronDown className="chat-chevron" data-open={open} aria-hidden="true" />}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="chat-tool-body" {...fold}>
            <div>
              {tc.riskReasons?.map((reason) => (
                <p key={reason} className="chat-tool-risk">
                  <AlertTriangle aria-hidden="true" /> {reason}
                </p>
              ))}
              {tc.command && (
                <pre className="chat-tool-cmd custom-scroll" tabIndex={0}>
                  <span aria-hidden="true">$ </span>
                  {tc.command}
                </pre>
              )}
              {tc.diff && <DiffView path={tc.targetPath ?? ''} patch={tc.diff} />}
              {tc.error && (
                <p className="chat-tool-error" role="alert">
                  {tc.error}
                </p>
              )}
              {tc.result && (
                <pre className="chat-tool-out custom-scroll" tabIndex={0}>
                  {tc.result}
                </pre>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** What U1 did before it answered: its thinking and each action. Live while it works, folded once the answer is there. */
export function Activity({ message, diffsElsewhere, step }: { message: ChatMessage; diffsElsewhere: boolean; step?: boolean }) {
  const [chosen, choose] = useState<boolean>();
  const calls = message.toolCalls ?? [];
  const thinking = message.thinking?.trim();
  const working = Boolean(message.streaming) && !message.content && !message.image;
  if (!working && !thinking && !calls.length) {
    return message.streaming && message.statusNote ? (
      <p className="chat-now" role="status">
        <span className="chat-pulse" aria-hidden="true" />
        <span className="chat-shimmer">{message.statusNote}</span>
      </p>
    ) : null;
  }
  const open = chosen ?? (calls.length > 0 && (Boolean(message.streaming) || calls.some((call) => (call.status === 'pending_approval' && !step) || call.status === 'failed')));
  const took = (calls.length ? message.metrics?.totalDurationMs : undefined) ?? message.thinkingDurationMs;
  const running = calls.findLast((call) => call.status === 'running');
  const live = working || Boolean(running);
  const waiting = calls.some((call) => call.status === 'pending_approval');
  const label =
    message.streaming && live
      ? message.statusNote || running?.summary || (thinking ? 'Thinking' : 'Starting')
      : waiting
        ? 'Waiting for you'
        : calls.length === 1
          ? calls[0].summary
          : calls.length
            ? `${took ? `Worked for ${formatDuration(took)}` : 'Worked'}, ${calls.length} actions`
            : took
              ? `Thought for ${formatDuration(took)}`
              : 'Thinking';
  return (
    <div className="chat-activity" data-live={live || undefined} data-waiting={waiting || undefined} role={live ? 'status' : undefined}>
      <button type="button" aria-expanded={open} onClick={() => choose(!open)}>
        <span className="chat-pulse" aria-hidden="true" />
        <span className={live ? 'chat-shimmer' : undefined}>{label}</span>
        <ChevronDown className="chat-chevron" data-open={open} aria-hidden="true" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="chat-activity-body" {...fold}>
            <div>
              {thinking && <p className="chat-thought custom-scroll">{thinking}</p>}
              {calls.map((call) => (
                <ToolCallCard key={call.id} tc={call} diffsElsewhere={diffsElsewhere} />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
