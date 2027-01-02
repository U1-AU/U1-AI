import { ModelOfferBadges } from './ModelOfferBadges';
import { DeviceFitBadge } from './DeviceFitBadge';
import { useState } from 'react';
import type { DownloadJob, HuggingFaceFile } from '../../shared/types';
import { fitsMemory } from '../../shared/models';
import { compressionWords } from '../../shared/modelTags';
import { formatBytes } from '../lib/utils';
import { Badge } from '../ui';
import { DownloadRing } from './catalog/parts';

/** How many sizes show before "Show all" */
const SHORT = 4;

/** The sizes of one model to choose from, the best one for this computer first. */
export function Files({
  files,
  memoryBytes,
  downloads,
  onPull,
  bestWords = 'Best for this computer',
  nameOf,
}: {
  files: HuggingFaceFile[];
  memoryBytes: number;
  downloads: DownloadJob[];
  onPull: (ref: string) => Promise<void>;
  bestWords?: string;
  /** What to call a file, when its size alone says too little */
  nameOf?: (file: HuggingFaceFile) => string;
}) {
  const [all, setAll] = useState(false);
  const known = (file: HuggingFaceFile) => file.sizeBytes>0&&memoryBytes>0;
  const fits = (file: HuggingFaceFile) => known(file)&&fitsMemory(file.sizeBytes, memoryBytes);
  // The largest file that leaves room for the chat gives the best answers. Nothing is gained above 8 bits.
  const best = files.findLast((file) => file.sizeBytes > 0 && fits(file) && !/F16|F32/.test(file.quant)) ?? files.findLast(fits);
  const order = [...files].sort((a, b) => Number(b === best) - Number(a === best) || Number(fits(b)) - Number(fits(a)) || b.sizeBytes - a.sizeBytes);
  const shown = all || files.length <= SHORT + 1 ? order : order.slice(0, SHORT);
  if (!files.length) return <p className="cat-note">It has no files that Ollama can run.</p>;
  return (
    <div className="cat-files">
      <ul>
        {shown.map((file) => {
          const job = downloads.find((item) => item.state === 'downloading' && item.model === file.pullRef);
          const name = nameOf?.(file) ?? (file.sizeBytes ? formatBytes(file.sizeBytes) : file.quant);
          return (
            <li key={file.pullRef} data-best={file === best || undefined} data-too-large={(known(file)&&!fits(file)) || undefined}>
              <span className="cat-file-text">
                <b>
                  {name}
                  {file === best && (
                    <Badge tone="aqua" dot>
                      {bestWords}
                    </Badge>
                  )}
                </b>
                <small>{[nameOf && formatBytes(file.sizeBytes), file.quant, compressionWords(file.quant), known(file) && !fits(file) && 'probably too large for this computer'].filter(Boolean).join(', ')}</small>
                <ModelOfferBadges name={file.pullRef} downloadable />
                <DeviceFitBadge name={file.pullRef} sizeBytes={file.sizeBytes} />
              </span>
              {job ? (
                <DownloadRing percent={job.percent} label={`Downloading ${name}`} size={30} />
              ) : (
                <button type="button" className={file === best ? 'btn primary' : 'btn'} onClick={() => void onPull(file.pullRef)}>
                  Get
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {shown.length < files.length && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Show all {files.length} versions
        </button>
      )}
    </div>
  );
}
