/** The models table on the Analytics screen: who answered, how much and how fast. */
import type { CSSProperties } from 'react';
import { Cpu } from 'lucide-react';
import type { AnalyticsReport } from '../../../shared/types';
import { Panel } from '../../ui';
import { BrandIcon } from '../BrandIcon';
import { count, money } from './analyticsData';

const notMeasured = <span className="an-muted">Not measured</span>;

export function ModelTable({ report, nameOf, online }: { report: AnalyticsReport; nameOf: (id: string) => string; online: boolean }) {
  const most = Math.max(1, report.models[0]?.tokens ?? 1);
  return (
    <Panel icon={Cpu} title="Models" className="an-models">
      <p className="an-panel-desc">
        Engine speed is what the model reported for writing. Stream speed is what reached U1, so it includes the network. Samples U1 could not check, and older ones, are left out of the speeds.
      </p>
      <div className="an-table-wrap custom-scroll">
        <table className="an-table">
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col">Answers</th>
              <th scope="col">Tokens</th>
              <th scope="col">Engine tokens a second</th>
              <th scope="col">Stream tokens a second</th>
              <th scope="col">First words after</th>
              <th scope="col">Not checked</th>
              {online && <th scope="col">Cost</th>}
            </tr>
          </thead>
          <tbody>
            {report.models.map((model) => (
              <tr key={model.model}>
                <th scope="row">
                  <span className="an-model">
                    <BrandIcon of={model.model} size={18} />
                    <span>{nameOf(model.model)}</span>
                  </span>
                  <span className="share" aria-hidden>
                    <i data-where={model.cloud ? 'cloud' : 'local'} style={{ '--share': model.tokens / most } as CSSProperties} />
                  </span>
                </th>
                <td>{count(model.answers)}</td>
                <td>{count(model.tokens)}</td>
                <td>{model.speed === undefined ? notMeasured : <>{model.speed} <small>from {model.engineSamples ?? 0}</small></>}</td>
                <td>{model.observedSpeed === undefined ? notMeasured : <>{model.observedSpeed} <small>from {model.observedSamples ?? 0}</small></>}</td>
                <td>{model.firstOutputMs === undefined ? notMeasured : <>{(model.firstOutputMs / 1000).toFixed(2)} s <small>from {model.firstOutputSamples ?? 0}</small></>}</td>
                <td>{model.unverifiedSamples ?? '–'}</td>
                {online && <td>{!model.cloud ? 'Free' : report.unpriced.includes(model.model) ? 'No price known' : money(model.cost)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
