import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Download, Info, UploadCloud } from 'lucide-react';
import type { DownloadJob } from '../../shared/types';
import { modelName, timeLeft } from '../../shared/progress';
import { ProgressBar } from './ProgressBar';
import { Notice, NoticeLayer } from './overlays/Notices';
import { BrandIcon } from './BrandIcon';

export interface ToastItem {
  id: number;
  message: string;
  kind: 'info' | 'success' | 'error';
  /** Goes to what the message is about */
  open?: () => void;
  /** Something else to do with it, such as Undo */
  action?: { label: string; run: () => void };
}

/** The glass that covers the window while files are dragged over it. */
export function DropOverlay({ visible }: { visible: boolean }) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div className="ov-drop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div className="ov-drop-card" initial={{ scale: 0.92, y: 10 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 30 }}>
            <span className="ov-drop-icon" aria-hidden="true">
              <UploadCloud />
            </span>
            <b className="display">Drop files or pictures here</b>
            <small>They are added to your message</small>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Downloads in the notice stack, for when the side menu that lists them is closed. */
export function DownloadTray({ downloads, onOpen, onCancel }: { downloads: DownloadJob[]; onOpen: () => void; onCancel: (id: string) => void }) {
  const active = downloads.filter((job) => job.state === 'downloading').slice(0, 3);
  return (
    <NoticeLayer label="Downloads" live="off">
      <AnimatePresence>
        {active.map((job) => (
          <Notice
            key={job.id}
            tone="aqua"
            live
            className="ov-download"
            onDismiss={() => onCancel(job.id)}
            dismissLabel={`Cancel downloading ${modelName(job.model)}`}
          >
            <button type="button" className="ov-download-head" onClick={onOpen}>
              <BrandIcon of={job.model} size={16} fallback={<Download aria-hidden="true" />} />
              <span>{modelName(job.model)}</span>
              <b className="num">{Math.round(job.percent)}%</b>
            </button>
            <ProgressBar percent={job.percent} label={`Downloading ${modelName(job.model)}`} />
            <small>{timeLeft(job) || job.status}</small>
          </Notice>
        ))}
      </AnimatePresence>
    </NoticeLayer>
  );
}

const TOAST_LOOK = {
  success: { tone: 'aqua', icon: CheckCircle2 },
  error: { tone: 'bad', icon: AlertCircle },
  info: { tone: 'iris', icon: Info },
} as const;

/** Short messages: they rise into the stack and leave by themselves, or with a swipe to the right. */
export function Toasts({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  return (
    <NoticeLayer label="Messages">
      <AnimatePresence initial={false}>
        {items.map((item) => (
          <Notice
            key={item.id}
            tone={TOAST_LOOK[item.kind].tone}
            icon={TOAST_LOOK[item.kind].icon}
            className="ov-toast"
            onDismiss={() => onDismiss(item.id)}
            actions={
              (item.open || item.action) && (
                <>
                  {item.open && (
                    <button type="button" className="ov-chip" onClick={item.open}>
                      Open
                    </button>
                  )}
                  {item.action && (
                    <button
                      type="button"
                      className="ov-chip"
                      onClick={() => {
                        item.action!.run();
                        onDismiss(item.id);
                      }}
                    >
                      {item.action.label}
                    </button>
                  )}
                </>
              )
            }
          >
            <span>{item.message}</span>
          </Notice>
        ))}
      </AnimatePresence>
    </NoticeLayer>
  );
}
