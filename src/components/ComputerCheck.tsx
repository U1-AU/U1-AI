import { ModelOfferBadges } from './ModelOfferBadges';
import { DeviceFitBadge } from './DeviceFitBadge';
import { useId } from 'react';
import { motion } from 'framer-motion';
import { Check, Cpu, Gauge, HardDrive, MemoryStick, MonitorSmartphone, Zap } from 'lucide-react';
import type { DownloadJob, HardwareProfile } from '../../shared/types';
import { PACE_WORDS, paceOn, RECOMMENDED, suits, type Recommended } from '../../shared/recommended';
import { formatBytes } from '../lib/utils';
import { Badge, Ring } from '../ui';
import { DownloadRing, LogoTile } from './catalog/parts';

interface Props {
  hardware: HardwareProfile | null;
  installed: string[];
  downloads: DownloadJob[];
  onPull: (model: string) => void;
  onUse?: (model: string) => void;
  onMore?: () => void;
}

/** Room a model needs besides its own size, for the conversation. */
const ROOM_GB = 2;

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

const SPRING = { type: 'spring', stiffness: 420, damping: 32 } as const;

/** What this computer is, read by U1 itself, and the models that suit it best. */
export function ComputerCheck({ hardware, installed, downloads, onPull, onUse, onMore }: Props) {
  // Home and the Models page can both show this card, so the heading's id is its own.
  const heading = useId();
  if (!hardware) {
    return (
      <section className="cat-pc" data-reading aria-label="Best for this computer" aria-busy="true">
        <span className="cat-pc-chip" aria-hidden="true">
          <Gauge />
          <i className="cat-pc-scan" />
        </span>
        <p role="status">Reading this computer…</p>
      </section>
    );
  }
  const { computer } = hardware;
  const have = new Set(installed.map((name) => name.toLowerCase()));
  const picks = picksFor(hardware);
  const graphics = hardware.gpuSummary.find((gpu) => gpu.name)?.name;
  const largest = Math.max(0, ...RECOMMENDED.filter((model) => suits(model, computer)).map((model) => model.sizeGb));
  const memoryGb = Math.max(1, hardware.totalRamBytes / 1024 ** 3);
  const diskUsed = hardware.diskTotalBytes > 0 ? 1 - hardware.diskFreeBytes / hardware.diskTotalBytes : 0;
  const processor = hardware.cpuModel.replace(/\(R\)|\(TM\)|CPU|@.*$/gi, '').replace(/\s+/g, ' ').trim();

  const gauges = [
    {
      key: 'memory',
      icon: MemoryStick,
      label: 'Memory',
      value: formatBytes(hardware.totalRamBytes, 0),
      note: largest > 0 ? `Models up to ${Math.round(largest)} GB` : 'Small models only',
      ring: { share: largest > 0 ? Math.min(1, (largest + ROOM_GB) / memoryGb) : 0, label: 'Memory the largest model that runs well would use' },
    },
    {
      key: 'graphics',
      icon: MonitorSmartphone,
      label: 'Graphics',
      value: graphics ?? 'Processor only',
      note: computer.fast ? `Speeds up answers${computer.graphicsGb ? `, ${computer.graphicsGb} GB` : ''}` : 'Not used by the engine',
      flag: computer.fast,
    },
    { key: 'cpu', icon: Cpu, label: 'Processor', value: processor || 'Unknown', note: `${hardware.cpuCores} cores` },
    {
      key: 'disk',
      icon: HardDrive,
      label: 'Free space',
      value: formatBytes(hardware.diskFreeBytes, 0),
      note: hardware.diskTotalBytes > 0 ? `of ${formatBytes(hardware.diskTotalBytes, 0)}` : 'On this disk',
      ring: hardware.diskTotalBytes > 0 ? { share: diskUsed, label: 'Disk space used' } : undefined,
    },
  ];

  return (
    <section className="cat-pc" aria-labelledby={heading}>
      <i className="cat-pc-glow" aria-hidden="true" />
      <header className="cat-pc-head">
        <span className="cat-pc-chip" aria-hidden="true">
          <Gauge />
          <i className="cat-pc-scan" />
        </span>
        <div>
          <h2 id={heading} className="display">Best for this computer</h2>
          <p>
            {computer.fast ? 'A graphics chip does the work, so answers come quickly.' : 'Models run on the processor here, so smaller ones answer fastest.'}{' '}
            {largest > 0 ? `Models up to about ${Math.round(largest)} GB run well.` : 'Cloud models with your own key suit it best.'}
          </p>
        </div>
      </header>

      <dl className="cat-pc-gauges">
        {gauges.map(({ key, icon: Icon, label, value, note, ring, flag }, index) => (
          <motion.div key={key} className="cat-gauge" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay: 0.05 * index }}>
            {ring ? (
              <Ring share={ring.share} size={42} label={ring.label}>
                <Icon aria-hidden="true" />
              </Ring>
            ) : (
              <span className="cat-gauge-icon" data-on={flag || undefined} aria-hidden="true">
                {flag ? <Zap /> : <Icon />}
              </span>
            )}
            <span className="cat-gauge-text">
              <dt>{label}</dt>
              <dd title={value}>{value}</dd>
              <small>{note}</small>
            </span>
          </motion.div>
        ))}
      </dl>

      {picks.length > 0 && (
        <ul className="cat-picks">
          {picks.map(([why, model], index) => {
            const pace = paceOn(model, computer);
            const job = downloads.find((item) => item.state === 'downloading' && item.model.toLowerCase() === model.id.toLowerCase());
            const owned = have.has(model.id.toLowerCase());
            const share = Math.min(1, (model.sizeGb + ROOM_GB) / memoryGb);
            return (
              <motion.li key={model.id} className="cat-pick" data-first={index === 0 || undefined} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay: 0.16 + 0.07 * index }}>
                <span className="cat-pick-why">{why}</span>
                <span className="cat-pick-name">
                  <LogoTile of={[model.id, model.title]} size="xl" />
                  <span>
                    <b>{model.title}</b>
                    <small>{model.usedFor.slice(0, 2).join(', ')}</small>
                  </span>
                </span>
                <span className="cat-pick-fit">
                  <span className="cat-pick-meter" role="meter" aria-label={`${model.title} uses about ${Math.round(share * 100)} percent of memory`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
                    <i style={{ transform: `scaleX(${share})` }} />
                  </span>
                  <span className="cat-pick-facts">
                    <span className="num">{model.sizeGb} GB</span>
                    <ModelOfferBadges name={model.id} downloadable />
                    <DeviceFitBadge name={model.id} installed={owned} />
                    <Badge tone={pace === 'quick' || pace === 'steady' ? 'aqua' : pace === 'slow' ? 'ember' : 'bad'} dot>
                      {PACE_WORDS[pace].label}
                    </Badge>
                  </span>
                </span>
                {job ? (
                  <span className="cat-pick-progress">
                    <DownloadRing percent={job.percent} label={`Downloading ${model.title}`} size={30} />
                    <span>Getting it, {Math.round(job.percent)}%</span>
                  </span>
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
        <button type="button" className="link cat-pc-more" onClick={onMore}>
          See every model that fits
        </button>
      )}
    </section>
  );
}
