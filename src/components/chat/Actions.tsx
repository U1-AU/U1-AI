import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, type LucideIcon } from 'lucide-react';

/** A small icon button in the row under a message. */
export function Action({ icon: Icon, label, on, disabled, onClick }: { icon: LucideIcon; label: string; on?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <motion.button type="button" className="chat-act" title={label} aria-label={label} aria-pressed={on} disabled={disabled} whileTap={disabled ? undefined : { scale: 0.86 }} transition={{ type: 'spring', stiffness: 520, damping: 26 }} onClick={onClick}>
      <Icon />
    </motion.button>
  );
}

/** Copies text, and says so with a tick for a moment. */
export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="chat-act"
      title={copied ? 'Copied' : 'Copy'}
      aria-label={copied ? 'Copied' : 'Copy'}
      data-done={copied || undefined}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        });
      }}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={copied ? 'done' : 'copy'} className="chat-act-icon" initial={{ opacity: 0, scale: 0.5, rotate: -30 }} animate={{ opacity: 1, scale: 1, rotate: 0 }} exit={{ opacity: 0, scale: 0.5 }} transition={{ type: 'spring', stiffness: 560, damping: 26 }}>
          {copied ? <Check /> : <Copy />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}
