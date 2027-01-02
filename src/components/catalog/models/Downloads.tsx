import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import type { DownloadJob } from '../../../../shared/types';
import { api } from '../../../lib/api';
import { formatBytes } from '../../../lib/utils';
import { modelName, timeLeft } from '../../../../shared/progress';
import { ProgressBar } from '../../ProgressBar';
import { DownloadRing, LogoTile } from '../parts';

/** One download: how far it is, how fast it goes, and how to stop it. */
function DownloadRow({ job, onChange }: { job: DownloadJob; onChange: (jobs: DownloadJob[]) => void }) {
  const active = job.state === 'downloading';
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  const paused = job.state === 'cancelled';
  const update = async (retry = false) => {
    if (busy) return;
    setBusy(true);
    setIssue('');
    try {
      const result = await (retry ? api.startDownload(job.model) : active ? api.cancelDownload(job.id) : api.dismissDownload(job.id));
      onChange(result.downloads);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : 'Could not update downloads.');
    } finally {
      setBusy(false);
    }
  };
  const name = modelName(job.model);
  const words =
    job.error ||
    (active && job.total ? `${formatBytes(job.completed)} of ${formatBytes(job.total)}${job.bytesPerSec > 0 ? `, ${formatBytes(job.bytesPerSec, 1)}/s, ${timeLeft(job)}` : ''}` : job.status);
  return (
    <motion.li layout className="cat-download-row" data-state={job.state} data-error={job.error ? true : undefined} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
      <LogoTile of={[job.model]} size="m" />
      <span className="cat-download-text">
        <b>{name}</b>
        <small role={issue || job.error ? 'alert' : undefined}>{issue || (paused ? 'Paused' : words)}</small>
        {active && <ProgressBar percent={job.percent} label={`Downloading ${name}`} />}
      </span>
      {active && <DownloadRing percent={job.percent} label={`${name}, ${Math.round(job.percent)} percent`} size={36} />}
      {(paused || job.state === 'failed') && (
        <button type="button" className="cat-icon-btn" disabled={busy} aria-label={`${paused ? 'Resume' : 'Retry'} ${name}`} title={paused ? 'Resume' : 'Retry'} onClick={() => void update(true)}>
          {paused ? <Play /> : <RotateCcw />}
        </button>
      )}
      <button type="button" className="cat-icon-btn" disabled={busy} aria-label={active ? `Pause ${name}` : `Dismiss ${name}`} title={active ? 'Pause' : 'Dismiss'} onClick={() => void update()}>
        {active ? <Pause /> : <X />}
      </button>
    </motion.li>
  );
}

/** Downloads that are still going, or that ended and wait to be dismissed. Shown on every tab. */
export function Downloads({ jobs, onChange }: { jobs: DownloadJob[]; onChange: (jobs: DownloadJob[]) => void }) {
  const live = jobs.some((job) => job.state === 'downloading');
  return (
    <AnimatePresence>
      {jobs.length > 0 && (
        <motion.section className="cat-downloads ui-panel prism-edge" data-live={live || undefined} aria-label="Downloads" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
          <ul>
            <AnimatePresence initial={false}>
              {jobs.map((job) => (
                <DownloadRow key={job.id} job={job} onChange={onChange} />
              ))}
            </AnimatePresence>
          </ul>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
