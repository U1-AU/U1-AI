import { useState } from 'react';
import { ExternalLink, Info } from 'lucide-react';
import { modelTags, tagById } from '../../shared/modelTags';
import { PACE_WORDS, paceOn, RECOMMENDED, USES, type Computer, type Recommended, type Use } from '../../shared/recommended';
import type { DownloadJob } from '../../shared/types';
import { ProgressBar } from './ProgressBar';
import { Tags } from './ModelTags';
import { WhatItIsLike } from './WhatItIsLike';
import { BrandIcon } from './BrandIcon';

const kindTag = (model: Recommended) => (model.kind ? tagById(model.kind.toLowerCase()) : undefined);

function Card({ model, computer, installed, job, onPull }: { model: Recommended; computer: Computer; installed: boolean; job?: DownloadJob; onPull: (model: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const pace = paceOn(model, computer);
  const kind = kindTag(model);
  const can = modelTags({ name: '', capabilities: model.mixture ? [...model.capabilities, 'mixture'] : model.capabilities });
  return (
    <li className="pick" data-open={open}>
      <header>
        <h4><BrandIcon of={[model.id, model.title]} size={18} /> {model.title}</h4>
        <button type="button" aria-expanded={open} aria-label={`About ${model.title}`} title="About this model" onClick={() => setOpen(!open)}>
          <Info />
        </button>
      </header>
      <p className="pick-line">
        <span className="pace" data-pace={pace} title={PACE_WORDS[pace].about}>
          {PACE_WORDS[pace].label}
        </span>
        {model.sizeGb} GB
        {kind && <Tags tags={[kind]} />}
      </p>
      <h5>Good for</h5>
      <ul>
        {model.usedFor.map((use) => (
          <li key={use}>{use}</li>
        ))}
      </ul>
      {open && (
        <div className="pick-more">
          <h5>Not so good at</h5>
          <p>{model.weak}</p>
          <h5>What the labels mean</h5>
          <ul className="pick-tags">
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
            {model.link.includes('huggingface') ? 'See it on Hugging Face' : 'See it on Ollama'} <ExternalLink />
          </a>
        </div>
      )}
      <footer>
        {job ? (
          <ProgressBar percent={job.percent} label={`Downloading ${model.title}`} />
        ) : installed ? (
          <span className="muted">On this computer</span>
        ) : (
          <button type="button" className="btn primary" disabled={pace === 'large'} onClick={() => void onPull(model.id)}>
            Pull
          </button>
        )}
      </footer>
    </li>
  );
}

/** Models worth pulling, grouped by what people use them for. */
export function RecommendedModels({ computer, installed, downloads, onPull }: { computer: Computer; installed: string[]; downloads: DownloadJob[]; onPull: (model: string) => Promise<void> }) {
  const [use, setUse] = useState<Use>('everyday');
  const have = new Set(installed.map((name) => name.toLowerCase()));
  const order = ['quick', 'steady', 'slow', 'large'];
  const rank = (model: Recommended) => (order.indexOf(paceOn(model, computer)) > 1 ? 1 : 0);
  // Best first, but what runs badly on this computer goes last.
  const shown = RECOMMENDED.filter((model) => model.use === use).sort((a, b) => rank(a) - rank(b));
  return (
    <section className="picks" aria-labelledby="picks">
      <h3 id="picks">Recommended for this computer</h3>
      <div role="group" aria-label="What for" className="pick-uses">
        {USES.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={use === id} onClick={() => setUse(id)}>
            {label}
          </button>
        ))}
      </div>
      <p className="muted">{USES.find(([id]) => id === use)![2]}</p>
      <ul className="pick-grid">
        {shown.map((model) => (
          <Card
            key={model.id}
            model={model}
            computer={computer}
            installed={have.has(model.id.toLowerCase())}
            job={downloads.find((item) => item.state === 'downloading' && item.model.toLowerCase() === model.id.toLowerCase())}
            onPull={onPull}
          />
        ))}
      </ul>
    </section>
  );
}
