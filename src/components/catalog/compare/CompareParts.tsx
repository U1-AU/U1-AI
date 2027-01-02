import { ModelOfferBadges } from '../../ModelOfferBadges';
import { DeviceFitBadge } from '../../DeviceFitBadge';
import { Award, Check, Cloud, Download, Gauge, LoaderCircle, MemoryStick, Plus, RefreshCw, ScanText, Sparkles, Trophy, X, Zap, type LucideIcon } from 'lucide-react';
import { motion } from 'framer-motion';
import { Badge, Panel } from '../../../ui';
import { isInstalled, SOURCE_LABEL } from '../discover';
import { Fit, LogoTile, Section } from '../parts';
import { FIT_WORDS, SCORE_METRICS, type CatalogOption, type ComparedModel, type PairwiseEntry, type SimilarModelEntry, type WinnerBadge } from './normalize';

const SPRING = { type: 'spring', stiffness: 440, damping: 34 } as const;

/** The models being compared, with a way to add one more. */
export function ComparePicker({
  selectedIds,
  nameById,
  providerById,
  options,
  ramGb,
  loading,
  onAdd,
  onRemove,
  onRefresh,
}: {
  selectedIds: string[];
  nameById: Map<string, string>;
  providerById: Map<string, string>;
  options: CatalogOption[];
  ramGb: number;
  loading: boolean;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
  onRefresh: () => void;
}) {
  const full = selectedIds.length >= 4;
  return (
    <Panel
      className="cat-compare-picker"
      title={
        <>
          Side by side <span className="cat-count num">{selectedIds.length} of 4</span>
        </>
      }
      icon={Gauge}
      action={
        <>
          <span className="cat-ram" title="Memory on this computer">
            <MemoryStick aria-hidden="true" /> <span className="num">{ramGb} GB</span> memory
          </span>
          <select className="cat-select" aria-label="Add a model to compare" value="" disabled={full || options.length === 0} onChange={(event) => event.target.value && onAdd(event.target.value)}>
            <option value="">{full ? 'Four is the most' : 'Add a model'}</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name} ({[SOURCE_LABEL[option.source], option.paramsLabel].filter(Boolean).join(', ')})
              </option>
            ))}
          </select>
          <button type="button" className="cat-icon-btn" disabled={loading || selectedIds.length === 0} onClick={onRefresh} aria-label="Compare again" title="Compare again">
            <RefreshCw className={loading ? 'cat-spin' : undefined} />
          </button>
        </>
      }
    >
      <ul className="cat-chips">
        {selectedIds.map((id) => (
          <motion.li key={id} layout initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING}>
            <LogoTile of={[providerById.get(id), id, nameById.get(id)]} size="s" />
            <span>{nameById.get(id) ?? id}</span>
            <button type="button" aria-label={`Remove ${nameById.get(id) ?? id}`} onClick={() => onRemove(id)}>
              <X />
            </button>
          </motion.li>
        ))}
        {selectedIds.length < 2 && <li className="cat-chips-hint">Pick two to four models to see them side by side.</li>}
      </ul>
    </Panel>
  );
}

const WINNER_ICON: Record<WinnerBadge['key'], LucideIcon> = { overall: Trophy, coding: Award, reasoning: Sparkles, speed: Zap, context: ScanText, ram: MemoryStick };

/** The leader of each category, as a row of tiles. */
export function Winners({ winners }: { winners: WinnerBadge[] }) {
  return (
    <Section title="Who leads">
      <ul className="cat-winners">
        {winners.map((badge, index) => {
          const Icon = WINNER_ICON[badge.key];
          return (
            <motion.li key={badge.key} data-key={badge.key} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay: index * 0.04 }}>
              <span className="cat-winner-label">
                <Icon aria-hidden="true" /> {badge.label}
              </span>
              <span className="cat-winner-model">
                <LogoTile of={[badge.provider, badge.modelId, badge.modelName]} size="s" />
                <b>{badge.modelName}</b>
              </span>
              <span className="cat-winner-detail num">{badge.detail}</span>
            </motion.li>
          );
        })}
      </ul>
    </Section>
  );
}

/** What to do with a model in the comparison: it is here already, it can be pulled, or it runs in the cloud. */
function GetCell({ model, installed, pullingRef, onPull }: { model: ComparedModel; installed: string[]; pullingRef: string | null; onPull: (ref: string) => void }) {
  if (isInstalled(installed, model.pullRef, model.id, model.name))
    return (
      <Badge tone="aqua" dot>
        Installed
      </Badge>
    );
  if (model.pullable && model.pullRef)
    return (
      <button type="button" className="btn primary" disabled={pullingRef === model.pullRef} onClick={() => onPull(model.pullRef)}>
        {pullingRef === model.pullRef ? <LoaderCircle className="cat-spin" /> : <Download />}
        Get
      </button>
    );
  return (
    <span className="cat-cloud-note">
      <Cloud aria-hidden="true" /> Runs in the cloud
    </span>
  );
}

/** Every number side by side, the leader of each row lit. */
export function CompareTable({ compared, installed, pullingRef, onPull }: { compared: ComparedModel[]; installed: string[]; pullingRef: string | null; onPull: (ref: string) => void }) {
  return (
    <div className="cat-table-wrap custom-scroll">
      <table className="cat-table">
        <thead>
          <tr>
            <th scope="col" className="cat-table-corner">
              <span className="sr-only">What is compared</span>
            </th>
            {compared.map((model) => (
              <th key={model.id} scope="col">
                <span className="cat-table-model">
                  <LogoTile of={[model.provider, model.id, model.name, model.source]} size="l" />
                  <span>
                    <b>{model.name}</b>
                    <small>
                      {model.provider}, {SOURCE_LABEL[model.source]}
                    </small>
                  </span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {SCORE_METRICS.map((metric) => {
            const top = Math.max(...compared.map((model) => model.scores[metric.key]), 0);
            return (
              <tr key={metric.key}>
                <th scope="row">{metric.label}</th>
                {compared.map((model) => {
                  const value = model.scores[metric.key];
                  const lead = value > 0 && value === top && compared.length > 1;
                  return (
                    <td key={model.id}>
                      <span className="cat-score" data-lead={lead || undefined}>
                        <span className="cat-score-track" aria-hidden="true">
                          <i style={{ transform: `scaleX(${value / 100})` }} />
                        </span>
                        <span className="num">{value > 0 ? value : '–'}</span>
                        {lead && <span className="sr-only">, the highest</span>}
                      </span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
          <tr>
            <th scope="row">Size</th>
            {compared.map((model) => (
              <td key={model.id} className="num">
                {model.paramsLabel || '–'}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Reads at once</th>
            {compared.map((model) => (
              <td key={model.id} className="num">
                {model.contextLabel || '–'}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Memory</th>
            {compared.map((model) => (
              <td key={model.id}>
                <Fit kind={model.ramFit} label={`${FIT_WORDS[model.ramFit]}${model.ramGb > 0 && model.ramFit !== 'cloud' ? `, ${model.ramGb} GB` : ''}`} />
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Device compatibility</th>
            {compared.map(model=><td key={model.id}><ModelOfferBadges name={model.pullRef||model.id} catalogEntry downloadable={model.pullable} onlineListing={model.onlineListing} usageCost={model.usageCost} licence={model.license} licenceOrigin="catalog" /><DeviceFitBadge name={model.pullRef||model.id} sizeBytes={model.sizeBytes} remote={model.onlineListing} /></td>)}
          </tr>
          <tr>
            <th scope="row">Licence</th>
            {compared.map((model) => (
              <td key={model.id} className="cat-table-quiet">
                {model.license || '–'}
              </td>
            ))}
          </tr>
          <tr className="cat-table-actions">
            <th scope="row">Get it</th>
            {compared.map((model) => (
              <td key={model.id}>
                <GetCell model={model} installed={installed} pullingRef={pullingRef} onPull={onPull} />
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** How alike each two of them are. */
export function Pairs({ pairs }: { pairs: PairwiseEntry[] }) {
  return (
    <Section title="How alike they are">
      <ul className="cat-pairs">
        {pairs.map((pair) => (
          <li key={`${pair.aId}-${pair.bId}`}>
            <span className="cat-pair-names">
              {pair.aName} <span className="cat-pair-and">and</span> {pair.bName}
            </span>
            <span className="cat-pair-bar" aria-hidden="true">
              <i style={{ transform: `scaleX(${pair.percent / 100})` }} />
            </span>
            <span className="num">{pair.percent}%</span>
            {pair.sharedStrengths.length > 0 && <small>Both strong at {pair.sharedStrengths.join(', ').toLowerCase()}</small>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Models that perform like these, to add to the comparison or get. */
export function Similar({ similar, selectedIds, installed, pullingRef, onAdd, onPull }: { similar: SimilarModelEntry[]; selectedIds: string[]; installed: string[]; pullingRef: string | null; onAdd: (id: string) => void; onPull: (ref: string) => void }) {
  return (
    <Section title="Models that perform alike" note={`The ${similar.length} closest, by their published scores.`}>
      <ul className="cat-rows">
        {similar.map((item, index) => {
          const comparing = selectedIds.includes(item.id);
          return (
            <motion.li key={item.id} className="cat-row" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay: index * 0.04 }}>
              <div className="cat-row-main">
                <LogoTile of={[item.provider, item.id, item.name, item.source]} size="m" />
                <span className="cat-row-name">
                  <b>{item.name}</b>
                  <small className="cat-facts">
                    <span>{item.provider}</span>
                    {item.paramsLabel && <span>{item.paramsLabel}</span>}
                    {item.contextLabel && <span>{item.contextLabel} context</span>}
                  </small>
                </span>
                <span className="cat-row-badges">
                  <Badge tone="iris">{item.similarityPct}% alike</Badge>
                  <Fit kind={item.ramFit} label={`${FIT_WORDS[item.ramFit]}${item.ramGb > 0 && item.ramFit !== 'cloud' ? `, ${item.ramGb} GB` : ''}`} />
                </span>
                <span className="cat-row-actions">
                  <button type="button" className="btn" disabled={comparing} onClick={() => onAdd(item.id)}>
                    {comparing ? <Check /> : <Plus />}
                    {comparing ? 'Comparing' : 'Compare'}
                  </button>
                  <GetCell model={item} installed={installed} pullingRef={pullingRef} onPull={onPull} />
                </span>
              </div>
              {(item.matchedStrengths.length > 0 || item.tradeoffs.length > 0) && (
                <div className="cat-row-tags">
                  {item.matchedStrengths.map((strength) => (
                    <Badge key={strength} tone="aqua">
                      {strength}
                    </Badge>
                  ))}
                  {item.tradeoffs.map((tradeoff) => (
                    <Badge key={tradeoff}>{tradeoff}</Badge>
                  ))}
                </div>
              )}
            </motion.li>
          );
        })}
      </ul>
    </Section>
  );
}
