/** Shared task plans: the steps U1 split a big job into, with controls for each plan. */
import { useId, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, GitBranch, Pause, Play, Skull, XCircle } from 'lucide-react';
import {
  approveCollectiveNode,
  killCollectiveGraph,
  pauseCollectiveGraph,
  resumeCollectiveGraph,
} from '../../lib/missionApi';
import { formatErr, formatTime, formatUsd, graphStatusTone, nodeStatusTone, plainStatus, type Notify } from './format';
import { Card, RefreshButton } from './parts';
import type { Overview } from './useOverview';

/** Bigger jobs split into steps: pause, resume, stop for good and approve waiting steps. */
export function PlansPanel({ overview, notify }: { overview: Overview; notify: Notify }) {
  const uid = useId();
  const { graphs, graphDetails, graphDetailErrors, graphsLoading, graphsError, loadCollectiveGraphs } = overview;
  const [graphBusyId, setGraphBusyId] = useState<string | null>(null);
  const [expandedGraphs, setExpandedGraphs] = useState<Record<string, boolean>>({});
  const [killDraftId, setKillDraftId] = useState<string | null>(null);
  const [killReason, setKillReason] = useState('Stopped from Mission Control');
  const [approverId, setApproverId] = useState('human-operator');
  const [approverReason, setApproverReason] = useState('Approved in Mission Control');


  const handleGraphAction = async (
    graphId: string,
    action: 'pause' | 'resume' | 'kill',
    reasonText?: string,
  ) => {
    setGraphBusyId(graphId);
    try {
      if (action === 'pause') {
        await pauseCollectiveGraph(graphId, { actor: 'human', reason: 'Paused from Mission Control' });
        notify('Plan paused.', 'success');
      } else if (action === 'resume') {
        await resumeCollectiveGraph(graphId, 'human');
        notify('Plan running again.', 'success');
      } else {
        const cleanReason = reasonText?.trim() || 'Stopped from Mission Control';
        await killCollectiveGraph(graphId, cleanReason, 'human');
        setKillDraftId(null);
        notify('Plan stopped for good.', 'success');
      }
      await loadCollectiveGraphs();
    } catch (err) {
      notify(`Could not ${action === 'kill' ? 'stop' : action} the plan: ${formatErr(err)}`, 'error');
    } finally {
      setGraphBusyId(null);
    }
  };

  const handleApproveNode = async (graphId: string, nodeId: string) => {
    const id = approverId.trim();
    if (!id) {
      notify('Add your name under Advanced before you approve a step.', 'error');
      return;
    }
    setGraphBusyId(graphId);
    try {
      await approveCollectiveNode(graphId, nodeId, {
        kind: 'human',
        id,
        ...(approverReason.trim() ? { reason: approverReason.trim() } : {}),
      });
      notify('Step approved.', 'success');
      await loadCollectiveGraphs();
    } catch (err) {
      notify(`Could not approve the step: ${formatErr(err)}`, 'error');
    } finally {
      setGraphBusyId(null);
    }
  };

  return (
    <Card
      icon={GitBranch}
      title="Shared task plans"
      desc="Bigger jobs U1 splits into steps. Pause or stop a plan, and approve steps that wait for you."
      action={<RefreshButton busy={graphsLoading} onClick={() => void loadCollectiveGraphs()} />}
    >
      {graphsError && (
        <div className="mc-callout" data-tone="bad" role="alert">
          <strong>Could not load your plans.</strong>
          <span>{graphsError}</span>
        </div>
      )}

      {graphsLoading && graphs.length === 0 && (
        <div className="mc-empty">Loading plans…</div>
      )}

      {!graphsLoading && !graphsError && graphs.length === 0 && (
        <div className="mc-empty">
          <GitBranch size={20} aria-hidden="true" />
          <strong>No plans yet.</strong>
          <span>When U1 splits a big job into steps, the plan shows up here.</span>
        </div>
      )}

      {graphs.length > 0 && (
        <ul className="mc-list">
          {graphs.map((g) => {
            const detail = graphDetails[g.id];
            const detailErr = graphDetailErrors[g.id];
            const chain = detail?.receiptChain;
            const isBusy = graphBusyId === g.id;
            const isExpanded = Boolean(expandedGraphs[g.id]);
            const awaitingCount = g.nodeCounts.awaiting_approval ?? 0;

            return (
              <li key={g.id} className="mc-item">
                <div className="mc-item-head">
                  <div className="mc-item-title">
                    <span>{g.title}</span>
                    <span className="mc-badge" data-tone={graphStatusTone(g.status)}>
                      {plainStatus(g.status)}
                    </span>
                    {chain && !chain.valid && (
                      <span className="mc-badge" data-tone="bad">
                        <XCircle size={12} aria-hidden="true" />
                        History may have been changed
                      </span>
                    )}
                    {awaitingCount > 0 && (
                      <span className="mc-badge" data-tone="warn">
                        {awaitingCount} waiting for your OK
                      </span>
                    )}
                  </div>

                  <div className="mc-actions">
                    {g.status === 'active' && (
                      <button
                        type="button"
                        className="mc-btn mc-btn-sm"
                        disabled={isBusy}
                        onClick={() => void handleGraphAction(g.id, 'pause')}
                      >
                        <Pause size={12} aria-hidden="true" />
                        Pause
                      </button>
                    )}
                    {g.status === 'paused' && (
                      <button
                        type="button"
                        className="mc-btn mc-btn-sm mc-btn-good"
                        disabled={isBusy}
                        onClick={() => void handleGraphAction(g.id, 'resume')}
                      >
                        <Play size={12} aria-hidden="true" />
                        Resume
                      </button>
                    )}
                    {(g.status === 'active' || g.status === 'paused') && (
                      <button
                        type="button"
                        className="mc-btn mc-btn-sm mc-btn-danger"
                        disabled={isBusy}
                        onClick={() => setKillDraftId(killDraftId === g.id ? null : g.id)}
                      >
                        <Skull size={12} aria-hidden="true" />
                        Stop for good
                      </button>
                    )}
                    <button
                      type="button"
                      className="mc-btn mc-btn-sm"
                      aria-expanded={isExpanded}
                      onClick={() =>
                        setExpandedGraphs((prev) => ({ ...prev, [g.id]: !prev[g.id] }))
                      }
                    >
                      {isExpanded ? <ChevronUp size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
                      Steps ({g.totalNodes})
                    </button>
                  </div>
                </div>

                <div className="mc-actions">
                  <span className="mc-hint">
                    Spent {formatUsd(g.spentUsd)}
                    {g.budgetCapUsd !== null ? ` of ${formatUsd(g.budgetCapUsd)}` : ''} · Updated{' '}
                    {formatTime(g.updatedAt)}
                  </span>
                </div>

                <div className="mc-weight-row">
                  {Object.entries(g.nodeCounts)
                    .filter(([, count]) => count > 0)
                    .map(([status, count]) => (
                      <span key={status} className="mc-badge" data-tone={nodeStatusTone(status)}>
                        {plainStatus(status)}: {count}
                      </span>
                    ))}
                </div>

                {g.killReason && (
                  <div className="mc-callout" data-tone="bad">
                    Why it was stopped: {g.killReason}
                  </div>
                )}

                {detailErr && (
                  <div className="mc-callout" data-tone="warn">
                    Could not load the steps for this plan.
                  </div>
                )}

                <details className="mc-advanced">
                  <summary>Advanced</summary>
                  <div className="mc-advanced-body">
                    <span>Plan id: <code className="mc-mono">{g.id}</code></span>
                    <span>Steps that can run at once: {g.maxConcurrency}</span>
                    <span>
                      History check:{' '}
                      {chain
                        ? chain.valid
                          ? `${chain.count} receipts, none changed`
                          : `receipt chain broken at #${chain.brokenAt ?? '?'}`
                        : detailErr
                          ? 'could not run'
                          : 'checking…'}
                    </span>
                    {detailErr && <span>Error: {detailErr}</span>}
                  </div>
                </details>

                {killDraftId === g.id && (
                  <form
                    className="mc-callout"
                    data-tone="bad"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleGraphAction(g.id, 'kill', killReason);
                    }}
                  >
                    <label className="mc-label" htmlFor={`${uid}-kill-${g.id}`}>
                      Stop &ldquo;{g.title}&rdquo; for good? It cannot be restarted. Say why:
                    </label>
                    <div className="mc-row">
                      <input
                        id={`${uid}-kill-${g.id}`}
                        className="mc-input"
                        value={killReason}
                        onChange={(e) => setKillReason(e.target.value)}
                        required
                      />
                      <button type="submit" className="mc-btn mc-btn-danger mc-btn-sm" disabled={isBusy}>
                        Stop for good
                      </button>
                      <button
                        type="button"
                        className="mc-btn mc-btn-sm"
                        onClick={() => setKillDraftId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {isExpanded && detail && (
                  <>
                    <hr className="mc-divider" />
                    {detail.nodes.some((n) => n.status === 'awaiting_approval') && (
                      <details className="mc-advanced">
                        <summary>Advanced: approval details</summary>
                        <div className="mc-row">
                          <div className="mc-field mc-field-sm">
                            <label className="mc-label" htmlFor={`${uid}-appr-id-${g.id}`}>
                              Your name
                            </label>
                            <input
                              id={`${uid}-appr-id-${g.id}`}
                              className="mc-input"
                              value={approverId}
                              onChange={(e) => setApproverId(e.target.value)}
                            />
                          </div>
                          <div className="mc-field">
                            <label className="mc-label" htmlFor={`${uid}-appr-reason-${g.id}`}>
                              Note
                            </label>
                            <input
                              id={`${uid}-appr-reason-${g.id}`}
                              className="mc-input"
                              value={approverReason}
                              onChange={(e) => setApproverReason(e.target.value)}
                            />
                          </div>
                        </div>
                      </details>
                    )}
                    <ul className="mc-list">
                      {detail.nodes.map((node) => (
                        <li key={node.id} className="mc-item">
                          <div className="mc-item-head">
                            <div className="mc-item-title">
                              <span>{node.title}</span>
                              <span className="mc-badge" data-tone={nodeStatusTone(node.status)}>
                                {plainStatus(node.status)}
                              </span>
                            </div>
                            {node.status === 'awaiting_approval' && (
                              <button
                                type="button"
                                className="mc-btn mc-btn-sm mc-btn-good"
                                disabled={isBusy}
                                onClick={() => void handleApproveNode(g.id, node.id)}
                              >
                                <CheckCircle2 size={12} aria-hidden="true" />
                                Approve
                              </button>
                            )}
                          </div>
                          {node.approvedBy && (
                            <span className="mc-hint">Approved by {node.approvedBy}</span>
                          )}
                          {node.errorMessage && (
                            <span className="mc-hint" data-tone="bad">
                              Something went wrong: {node.errorMessage}
                            </span>
                          )}
                          <details className="mc-advanced">
                            <summary>Advanced</summary>
                            <div className="mc-advanced-body">
                              <span>Step id: <code className="mc-mono">{node.id}</code></span>
                              <span>Role: {node.role}</span>
                              <span>Tries: {node.retryCount} of {node.maxRetries}</span>
                              {node.dependsOn.length > 0 && <span>Waits for: {node.dependsOn.join(', ')}</span>}
                            </div>
                          </details>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
