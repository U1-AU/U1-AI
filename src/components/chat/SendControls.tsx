import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, AudioLines, Loader2, Mic, Square } from 'lucide-react';

const spring = { type: 'spring', stiffness: 520, damping: 26 } as const;
const swap = { initial: { opacity: 0, scale: 0.4, rotate: -45 }, animate: { opacity: 1, scale: 1, rotate: 0 }, exit: { opacity: 0, scale: 0.4, rotate: 45 }, transition: spring } as const;

/** Dictation: a microphone, live bars while it listens, a spinner while it writes. */
export function MicButton({ listening, transcribing, onToggle }: { listening: boolean; transcribing: boolean; onToggle: () => void }) {
  return (
    <motion.button
      type="button"
      className="chat-mic"
      data-on={listening || undefined}
      data-busy={transcribing || undefined}
      disabled={transcribing}
      whileTap={{ scale: 0.88 }}
      transition={spring}
      onClick={onToggle}
      aria-pressed={listening}
      aria-label={transcribing ? 'Writing down what you said' : listening ? 'Stop dictating' : 'Dictate'}
      title={transcribing ? 'Writing down what you said…' : listening ? 'Stop recording and write it down here' : 'Dictate'}
    >
      {transcribing ? (
        <>
          <Loader2 className="chat-spin" aria-hidden="true" />
          <span>Writing</span>
        </>
      ) : listening ? (
        <span className="chat-bars" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
      ) : (
        <Mic aria-hidden="true" />
      )}
    </motion.button>
  );
}

type SendKind = 'stop' | 'talk' | 'send';

/** The round button at the end of the box: send, stop, or talk when the box is empty. */
export function SendButtons({
  streaming,
  canQueue,
  canTalk,
  canSend,
  onSend,
  onStop,
  onTalk,
}: {
  streaming: boolean;
  /** Something is typed while an answer is written: it can go out after it */
  canQueue: boolean;
  canTalk: boolean;
  canSend: boolean;
  onSend: () => void;
  onStop: () => void;
  onTalk?: () => void;
}) {
  const kind: SendKind = streaming ? 'stop' : canTalk ? 'talk' : 'send';
  const label = { stop: 'Stop', talk: 'Talk with U1', send: 'Send' }[kind];
  const Icon = { stop: Square, talk: AudioLines, send: ArrowUp }[kind];
  return (
    <>
      <AnimatePresence initial={false}>
        {streaming && canQueue && (
          <motion.button key="later" type="button" className="chat-send" data-kind="later" aria-label="Send after this answer" title="Send after this answer (Enter)" initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.5 }} whileTap={{ scale: 0.86 }} transition={spring} onClick={onSend}>
            <ArrowUp aria-hidden="true" />
          </motion.button>
        )}
      </AnimatePresence>
      <motion.button
        type="button"
        className="chat-send"
        data-kind={kind}
        data-ready={(kind === 'send' && canSend) || kind !== 'send' || undefined}
        disabled={kind === 'send' && !canSend}
        aria-label={label}
        title={kind === 'send' ? 'Send (Enter)' : label}
        whileHover={kind === 'send' && !canSend ? undefined : { scale: 1.06 }}
        whileTap={kind === 'send' && !canSend ? undefined : { scale: 0.84 }}
        transition={spring}
        onClick={kind === 'stop' ? onStop : kind === 'talk' ? onTalk : onSend}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={kind} className="chat-send-icon" {...swap}>
            <Icon aria-hidden="true" />
          </motion.span>
        </AnimatePresence>
      </motion.button>
    </>
  );
}
