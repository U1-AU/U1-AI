import { ModelOfferBadges } from '../../ModelOfferBadges';
import { DeviceFitBadge } from '../../DeviceFitBadge';
import { Check, Cloud, Download, ExternalLink, Flame, GitCompare, Heart, LoaderCircle, Sparkles } from 'lucide-react';
import type { DownloadJob } from '../../../../shared/types';
import { Badge } from '../../../ui';
import { compact, SOURCE_LABEL, type FitKind } from '../discover';
import { Card, DownloadRing, Fit, LogoTile, Meter } from '../parts';
import type { CatalogModel } from './model';

/** One model in the catalogue: who makes it, how big it is, whether it fits, and the one thing to do. */
export function PullCard({
  model,
  index,
  fit,
  trend,
  selected,
  installed,
  job,
  finding,
  onPull,
  onCompare,
  onSimilar,
}: {
  model: CatalogModel;
  index: number;
  fit: { kind: FitKind; label: string };
  trend: number;
  selected: boolean;
  installed: boolean;
  job?: DownloadJob;
  finding: boolean;
  onPull: () => void;
  onCompare: () => void;
  onSimilar: () => void;
}) {
  const chatbot = model.tags.some((tag) => /^(chatbot|chat|qa|general|conversation)$/i.test(tag)) || (model.scores.overall >= 82 && !model.tags.includes('coding-only'));
  const lead = Math.max(model.scores.coding, model.scores.reasoning, model.scores.speed);
  return (
    <Card
      className="cat-pull"
      index={index}
      selected={selected}
      logo={<LogoTile of={[model.provider, model.id, model.name, model.source]} size="l" />}
      title={model.name}
      by={model.provider}
      side={
        trend > 0 && (
          <span className="cat-trend" title="How much people are talking about it in this window">
            <Flame aria-hidden="true" />
            <span className="num">{trend}</span>
          </span>
        )
      }
      badges={
        <>
          <Fit kind={fit.kind} label={fit.label} />
          <ModelOfferBadges name={model.pullRef||model.id} catalogEntry downloadable={model.pullable} onlineListing={model.onlineListing} usageCost={model.usageCost} licence={model.license} licenceOrigin="catalog" />
          <DeviceFitBadge name={model.pullRef||model.id} sizeBytes={model.sizeBytes} remote={model.onlineListing} />
          <Badge>{SOURCE_LABEL[model.source]}</Badge>
          {chatbot && <Badge tone="iris">Chats</Badge>}
        </>
      }
      facts={
        <>
          <span className="cat-facts">
            {model.paramsLabel && <span title="Parameters">{model.paramsLabel}</span>}
            {model.contextLabel && <span title="How much it reads at once">{model.contextLabel} context</span>}
            {model.downloads > 0 && (
              <span title="Downloads">
                <Download aria-hidden="true" /> {compact.format(model.downloads)}
              </span>
            )}
            {model.likes > 0 && (
              <span title="Likes">
                <Heart aria-hidden="true" /> {compact.format(model.likes)}
              </span>
            )}
          </span>
          {lead > 0 && (
            <span className="cat-meters">
              <Meter label="Code" value={model.scores.coding} lead={model.scores.coding === lead} />
              <Meter label="Reasoning" value={model.scores.reasoning} lead={model.scores.reasoning === lead} />
              <Meter label="Speed" value={model.scores.speed} lead={model.scores.speed === lead} />
            </span>
          )}
        </>
      }
      actions={
        <>
          {job ? (
            <span className="cat-getting">
              <DownloadRing percent={job.percent} label={`Downloading ${model.name}`} size={30} />
              Getting it
            </span>
          ) : installed ? (
            <Badge tone="aqua" dot>
              <Check aria-hidden="true" /> Installed
            </Badge>
          ) : model.pullable && model.pullRef ? (
            <button type="button" className="btn primary" onClick={onPull}>
              <Download /> Get
            </button>
          ) : (
            <span className="cat-cloud-note">
              <Cloud aria-hidden="true" /> Runs in the cloud
            </span>
          )}
          <span className="cat-card-tools">
            <button type="button" className="cat-icon-btn" aria-pressed={selected} aria-label={selected ? `Take ${model.name} out of the comparison` : `Add ${model.name} to the comparison`} title={selected ? 'In the comparison' : 'Compare'} onClick={onCompare}>
              {selected ? <Check /> : <GitCompare />}
            </button>
            <button type="button" className="cat-icon-btn" disabled={finding} aria-label={`Find models like ${model.name}`} title="Find similar models" onClick={onSimilar}>
              {finding ? <LoaderCircle className="cat-spin" /> : <Sparkles />}
            </button>
            {model.url && (
              <a className="cat-icon-btn" href={model.url} target="_blank" rel="noreferrer" aria-label={`Open ${model.name} homepage`} title="Open its page">
                <ExternalLink />
              </a>
            )}
          </span>
        </>
      }
    >
      {model.description && <p className="cat-clamp">{model.description}</p>}
    </Card>
  );
}
