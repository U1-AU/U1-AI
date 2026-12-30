import { useId } from 'react';
import { motion } from 'framer-motion';
import { Check, Cpu, Gauge, HardDrive, MemoryStick, MonitorSmartphone } from 'lucide-react';
import type { DownloadJob, HardwareProfile } from '../../shared/types';
import { PACE_WORDS, paceOn, RECOMMENDED, suits, type Recommended } from '../../shared/recommended';
import { formatBytes } from '../lib/utils';
import { useReducedMotionPreference } from '../lib/theme';
import { BrandIcon } from './BrandIcon';
import { ProgressBar } from './ProgressBar';

interface Props {
  hardware: HardwareProfile | null;
  installed: string[];
  downloads: DownloadJob[];
  onPull: (model: string) => void;
  onUse?: (model: string) => void;
  onMore?: () => void;
}

/** The three picks for this computer: the strongest everyday model, the strongest for code and hard questions, and the quickest. */
export function picksFor(hardware: HardwareProfile): Array<[string, Recommended]> {
  const { computer } = hardware;
  const usable = RECOMMENDED.filter((model) => model.use !== 'open' && suits(model, computer));
  const biggest = (list: Recommended[]) => [...list].sort((a, b) => b.sizeGb - a.sizeGb)[0];
  const everyday = biggest(usable.filter((model) => model.use === 'everyday'));
  const work = biggest(usable.filter((model) => model.use === 'work'));
  const quick = [...usable].filter((model) => model !== everyday && model !== work).sort((a, b) => a.sizeGb - b.sizeGb)[0];
  return ([['Best all-rounder', everyday], ['Best for code and hard questions', work], ['Quickest answers', quick]] as Array<[string, Recommended | undefined]>).filter(
    (entry): entry is [string, Recommended] => Boolean(entry[1]),
  );
}

/** What this computer is, read by U1 itself, and the models that suit it best. */
export function ComputerCheck({ hardware, installed, downloads, onPull, onUse, onMore }: Props) {
  const reduce = useReducedMotionPreference();
  // Home and the Models page can both show this card, so the heading's id is its own.
  const heading = useId();
  if (!hardware) {
    return (
      <section className="pc-check" data-reading aria-label="Best for this computer" aria-busy="true">
        <div className="pc-scan" aria-hidden="true" />
        <p className="muted" role="status">Reading this computer…</p>
      </section>
    );
  }
  const { computer } = hardware;
  const have = new Set(installed.map((name) => name.toLowerCase()));
  const picks = picksFor(hardware);
  const graphics = hardware.gpuSummary.find((gpu) => gpu.name)?.name;
  const largest = Math.max(0, ...RECOMMENDED.filter((model) => suits(model, computer)).map((model) => model.sizeGb));
  const specs: Array<[typeof Cpu, string, string]> = [
    [Cpu, 'Processor', `${hardware.cpuModel.replace(/\(R\)|\(TM\)|CPU|@.*$/gi, '').replace(/\s+/g, ' ').trim()}, ${hardware.cpuCores} cores`],
    [MemoryStick, 'Memory', formatBytes(hardware.totalRamBytes, 0)],
    [MonitorSmartphone, 'Graphics', graphics ? `${graphics}${computer.graphicsGb ? `, ${computer.graphicsGb} GB` : ''}` : 'None the engine can use'],
    [HardDrive, 'Free space', formatBytes(hardware.diskFreeBytes, 0)],
  ];
  return (
    <section className="pc-check" aria-labelledby={heading}>
      <header>
        <span className="pc-chip" aria-hidden="true">
          <Gauge />
          <i className="pc-scan" />
        </span>
        <div>
          <h2 id={heading}>Best for this computer</h2>
          <p>
            {computer.fast ? 'A graphics chip does the work, so answers come quickly.' : 'Models run on the processor here, so smaller ones answer fastest.'}{' '}
            {largest > 0 ? `Models up to about ${Math.round(largest)} GB run well.` : 'Cloud models with your own key suit it best.'}
          </p>
        </div>
      </header>
      <dl className="pc-specs">
        {specs.map(([Icon, label, value], index) => (
          <motion.div key={label} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06 * index, duration: 0.3 }}>
            <dt><Icon aria-hidden="true" /> {label}</dt>
            <dd title={value}>{value}</dd>
          </motion.div>
        ))}
      </dl>
      {picks.length > 0 && (
        <ul className="pc-picks">
          {picks.map(([why, model], index) => {
            const pace = paceOn(model, computer);
            const job = downloads.find((item) => item.state === 'downloading' && item.model.toLowerCase() === model.id.toLowerCase());
            const owned = have.has(model.id.toLowerCase());
            return (
              <motion.li
                key={model.id}
                initial={reduce ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 + 0.08 * index, type: 'spring', stiffness: 360, damping: 30 }}
              >
                <small className="pc-why">{why}</small>
                <span className="pc-name">
                  <span className="brand-tile"><BrandIcon of={[model.id, model.title]} size={20} /></span>
                  <span>
                    <b>{model.title}</b>
                    <small className="pc-meta"><span>{model.sizeGb} GB</span><span data-pace={pace}>{PACE_WORDS[pace].label}</span></small>
                  </span>
                </span>
                <p>{model.usedFor.slice(0, 2).join(', ')}</p>
                {job ? (
                  <ProgressBar percent={job.percent} label={`Downloading ${model.title}`} />
                ) : owned ? (
                  <button type="button" className="btn" onClick={() => onUse?.(model.id)} disabled={!onUse}>
                    <Check /> {onUse ? 'Use it' : 'On this computer'}
                  </button>
                ) : (
                  <button type="button" className="btn primary" onClick={() => onPull(model.id)}>
                    Get it
                  </button>
                )}
              </motion.li>
            );
          })}
        </ul>
      )}
      {onMore && (
        <button type="button" className="link pc-more" onClick={onMore}>
          See every model that fits
        </button>
      )}
    </section>
  );
}
