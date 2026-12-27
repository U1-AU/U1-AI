import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, UploadCloud, X } from 'lucide-react';
import type { DownloadJob } from '../../shared/types';
import { modelName, timeLeft } from '../../shared/progress';
import { ProgressBar } from './ProgressBar';

export interface ToastItem {
  id: number;
  message: string;
  kind: 'info' | 'success' | 'error';
  /** Goes to what the message is about */
  open?: () => void;
  /** Something else to do with it, such as Undo */
  action?: { label: string; run: () => void };
}

export function DropOverlay({ visible }: { visible: boolean }) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center bg-[var(--bg-void)]/78 backdrop-blur-lg"
        >
          <motion.div
            initial={{ scale: 0.94 }}
            animate={{ scale: 1 }}
            className="flex flex-col items-center rounded-3xl border-2 border-dashed border-[var(--accent-a)]/70 bg-[var(--accent-soft)] px-14 py-12 text-center shadow-[0_0_60px_var(--accent-glow)]"
          >
            <UploadCloud className="h-12 w-12 text-[var(--accent-a)]" />
            <div className="mt-3 text-[20px] font-semibold text-white">Drop files or pictures here</div>
            <div className="mt-1 text-[13px] text-zinc-300">
              They are added to your message
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Downloads in a corner, for when the side menu that lists them is closed. */
export function DownloadTray({ downloads, onOpen, onCancel }: { downloads: DownloadJob[]; onOpen: () => void; onCancel: (id: string) => void }) {
  const active = downloads.filter((job) => job.state === 'downloading').slice(0, 3);
  return (
    <AnimatePresence>
      {active.length > 0 && (
        <motion.div className="download-tray" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}>
          {active.map((job) => (
            <div key={job.id}>
              <button type="button" onClick={onOpen}>
                <span>{modelName(job.model)}</span>
                <b className="percent">{Math.round(job.percent)}%</b>
              </button>
              <button type="button" aria-label={`Cancel downloading ${modelName(job.model)}`} onClick={() => onCancel(job.id)}>
                <X />
              </button>
              <ProgressBar percent={job.percent} label={`Downloading ${modelName(job.model)}`} />
              <small>{timeLeft(job) || job.status}</small>
            </div>
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Toasts({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed left-1/2 top-4 z-[60] flex w-max max-w-[90vw] -translate-x-1/2 flex-col items-center gap-2"
      role="status">
      <AnimatePresence>
        {items.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96 }}
            className="toast"
            data-kind={t.kind}
          >
            {t.kind === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            ) : t.kind === 'error' ? (
              <AlertCircle className="h-4 w-4 text-rose-400" />
            ) : (
              <Info className="h-4 w-4 text-[var(--accent-a)]" />
            )}
            <span>{t.message}</span>
            {t.open && (
              <button type="button" onClick={t.open}>
                Open
              </button>
            )}
            {t.action && (
              <button type="button" onClick={() => { t.action!.run(); onDismiss(t.id); }}>
                {t.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
