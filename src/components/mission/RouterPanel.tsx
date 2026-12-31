/** How U1 picks a model: routing rules and measured results from real jobs. */
import { BarChart3, Route } from 'lucide-react';
import { formatUsd, formatPct } from './format';
import { Card, RefreshButton } from './parts';
import type { Overview } from './useOverview';

/** The rules U1 uses to pick a model, and how each model has really done. */
export function RouterPanel({ overview }: { overview: Overview }) {
  const { policies, activeDefaultPolicy, benchmarks, modelsTracked, totalSamples, routerLoading, routerError, loadRouterData } = overview;

  return (
    <Card
      icon={Route}
      title="How U1 picks a model"
      desc="The rules U1 uses to choose a model for each job, and how each model has really done so far."
      action={
<div className="mc-actions">
        {activeDefaultPolicy && (
          <span className="mc-badge" data-tone="accent">
            In use: {policies.find((p) => p.name === activeDefaultPolicy)?.label ?? activeDefaultPolicy}
          </span>
        )}
        <RefreshButton busy={routerLoading} onClick={() => void loadRouterData()} />
      </div>
}
    >
      {routerError && (
        <div className="mc-callout" data-tone="bad" role="alert">
          <strong>Could not load model choice.</strong>
          <span>{routerError}</span>
        </div>
      )}

      {routerLoading && policies.length === 0 && (
        <div className="mc-empty">Loading…</div>
      )}

      {policies.length > 0 && (
        <div className="mc-policy-grid">
          {policies.map((policy) => {
            const isDefault = policy.name === activeDefaultPolicy;
            return (
              <div key={policy.name} className="mc-item">
                <div className="mc-item-head">
                  <strong className="mc-item-name">{policy.label}</strong>
                  <div className="mc-actions">
                    {isDefault && (
                      <span className="mc-badge" data-tone="accent">
                        In use
                      </span>
                    )}
                    <span className="mc-badge" data-tone={policy.allowCloud ? 'warn' : 'good'}>
                      {policy.allowCloud ? 'Can use the cloud' : 'This computer only'}
                    </span>
                  </div>
                </div>
                <span className="mc-hint">{policy.description}</span>
                <details className="mc-advanced">
                  <summary>Advanced</summary>
                  <div className="mc-weight-row">
                    {Object.entries(policy.weights).map(([k, v]) => (
                      <span key={k} className="mc-badge mc-mono">
                        {k}: {(v * 100).toFixed(0)}%
                      </span>
                    ))}
                  </div>
                </details>
              </div>
            );
          })}
        </div>
      )}

      <hr className="mc-divider" />

      <div className="mc-card-head">
        <h3 className="mc-subhead">
          <BarChart3 size={14} aria-hidden="true" />
          How each model has done
        </h3>
        <span className="mc-hint">
          {modelsTracked} model(s) · {totalSamples} job(s) so far
        </span>
      </div>

      {!routerLoading && !routerError && benchmarks.length === 0 && (
        <div className="mc-empty">
          <BarChart3 size={20} aria-hidden="true" />
          <strong>Nothing to show yet.</strong>
          <span>
            Results appear here once U1 has finished some real jobs. Nothing is made up.
          </span>
        </div>
      )}

      {benchmarks.length > 0 && (
        <div className="mc-table-wrap">
          <table className="mc-table">
            <caption>Results from real jobs</caption>
            <thead>
              <tr>
                <th scope="col">Model</th>
                <th scope="col">Jobs</th>
                <th scope="col">Worked</th>
                <th scope="col">Usual wait</th>
                <th scope="col">Slow wait</th>
                <th scope="col">Total cost</th>
                <th scope="col">Cost per good job</th>
                <th scope="col">Sure when right</th>
              </tr>
            </thead>
            <tbody>
              {benchmarks.map((b) => (
                <tr key={b.modelId}>
                  <td className="mc-mono">{b.modelId}</td>
                  <td>
                    {b.sampleCount} ({b.successCount} worked, {b.failureCount} did not)
                  </td>
                  <td>{formatPct(b.measuredSuccessRate)}</td>
                  <td>{b.measuredLatencyMs.toFixed(1)} ms</td>
                  <td>{b.p95LatencyMs.toFixed(1)} ms</td>
                  <td>{formatUsd(b.totalCostUsd, 6)}</td>
                  <td>{formatUsd(b.costPerSuccessfulTaskUsd, 6)}</td>
                  <td>
                    {b.measuredConfidenceCalibration !== undefined
                      ? formatPct(b.measuredConfidenceCalibration)
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
