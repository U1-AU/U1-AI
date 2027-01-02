import { ModelOfferBadges } from './ModelOfferBadges';
import { DeviceFitBadge } from './DeviceFitBadge';
import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { modelTags, tagById } from '../../shared/modelTags';
import { PACE_WORDS, paceOn, RECOMMENDED, USES, type Computer, type Recommended, type Use } from '../../shared/recommended';
import type { DownloadJob } from '../../shared/types';
import { Badge } from '../ui';
import { Tags } from './ModelTags';
import { WhatItIsLike } from './WhatItIsLike';
import { Card, DownloadRing, Grid, LogoTile, Pills, Section } from './catalog/parts';

const kindTag = (model: Recommended) => (model.kind ? tagById(model.kind.toLowerCase()) : undefined);
const PACE_TONE = { quick: 'aqua', steady: 'aqua', slow: 'ember', large: 'bad' } as const;

function Pick({ model, index, computer, installed, job, onPull }: { model: Recommended; index: number; computer: Computer; installed: boolean; job?: DownloadJob; onPull: (model: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const pace = paceOn(model, computer);
  const kind = kindTag(model);
  const can = modelTags({ name: '', capabilities: model.mixture ? [...model.capabilities, 'mixture'] : model.capabilities });
  return (
    <Card
      className="cat-recommended"
      index={index}
      logo={<LogoTile of={[model.id, model.title]} size="l" />}
      title={model.title}
      by={<span className="num">{model.sizeGb} GB</span>}
      side={
        <button type="button" className="cat-icon-btn" aria-expanded={open} aria-label={`About ${model.title}`} title="About this model" onClick={() => setOpen(!open)}>
          <ChevronDown className="cat-turn" data-open={open || undefined} />
        </button>
      }
      badges={
        <>
          <span title={PACE_WORDS[pace].about}>
            <Badge tone={PACE_TONE[pace]} dot>
              {PACE_WORDS[pace].label}
            </Badge>
          </span>
          <ModelOfferBadges name={model.id} downloadable />
          <DeviceFitBadge name={model.id} installed={installed} />
          {kind && <Tags tags={[kind]} />}
        </>
      }
      actions={
        job ? (
          <span className="cat-getting">
            <DownloadRing percent={job.percent} label={`Downloading ${model.title}`} size={30} />
            Getting it
          </span>
        ) : installed ? (
          <Badge tone="aqua" dot>
            On this computer
          </Badge>
        ) : (
          <button type="button" className="btn primary" disabled={pace === 'large'} onClick={() => void onPull(model.id)}>
            Get
          </button>
        )
      }
      more={
        <AnimatePresence initial={false}>
          {open && (
            <motion.div className="cat-card-more" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
              <h5>Not so good at</h5>
              <p>{model.weak}</p>
              <h5>What the labels mean</h5>
              <ul className="cat-tag-words">
                {[...(kind ? [kind] : []), ...can].map((tag) => (
                  <li key={tag.id}>
                    <span className="tag" data-kind={tag.kind}>
                      {tag.label}
                    </span>
                    {tag.about}
                  </li>
                ))}
              </ul>
              <WhatItIsLike model={model.id} />
              <a className="link" href={model.link} target="_blank" rel="noreferrer">
                {model.link.includes('huggingface') ? 'Open model page' : 'See it on Ollama'} <ExternalLink />
              </a>
            </motion.div>
          )}
        </AnimatePresence>
      }
    >
      <ul className="cat-good-for" aria-label="Good for">
        {model.usedFor.map((use) => (
          <li key={use}>{use}</li>
        ))}
      </ul>
    </Card>
  );
}

/** Models worth getting, grouped by what people use them for. */
export function RecommendedModels({ computer, installed, downloads, onPull }: { computer: Computer; installed: string[]; downloads: DownloadJob[]; onPull: (model: string) => Promise<void> }) {
  const [use, setUse] = useState<Use>('everyday');
  const have = new Set(installed.map((name) => name.toLowerCase()));
  const order = ['quick', 'steady', 'slow', 'large'];
  const rank = (model: Recommended) => (order.indexOf(paceOn(model, computer)) > 1 ? 1 : 0);
  // Best first, but what runs badly on this computer goes last.
  const shown = RECOMMENDED.filter((model) => model.use === use).sort((a, b) => rank(a) - rank(b));
  return (
    <Section title="Recommended for this computer" note={USES.find(([id]) => id === use)![2]} action={<Pills label="What for" items={USES.map(([id, label]) => ({ id, label }))} value={use} onChange={setUse} size="s" />}>
      <Grid key={use}>
        {shown.map((model, index) => (
          <Pick
            key={model.id}
            model={model}
            index={index}
            computer={computer}
            installed={have.has(model.id.toLowerCase())}
            job={downloads.find((item) => item.state === 'downloading' && item.model.toLowerCase() === model.id.toLowerCase())}
            onPull={onPull}
          />
        ))}
      </Grid>
    </Section>
  );
}
