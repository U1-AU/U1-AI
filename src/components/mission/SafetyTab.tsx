/** Safety tab: what is switched on, the emergency stop, shared plans and model choice. */
import { useId, useState, type FormEvent } from 'react';
import { Check, CheckCircle2, Copy, OctagonX, ShieldAlert, ShieldCheck } from 'lucide-react';
import {
  engageEmergencyStop,
  releaseEmergencyStop,
} from '../../lib/missionApi';
import { formatErr, formatTime, plainStatus, type Notify } from './format';
import { Card, RefreshButton } from './parts';
import type { Overview } from './useOverview';
import { PlansPanel } from './PlansPanel';
import { RouterPanel } from './RouterPanel';

/** The safety summary and the emergency stop, side by side. */
export function SafetyTab({ overview, notify }: { overview: Overview; notify: Notify }) {
  const uid = useId();
  const { trustStatus, setTrustStatus, trustLoading, trustError, loadTrustStatus } = overview;
  const [stopActor, setStopActor] = useState('human');
  const [stopReason, setStopReason] = useState('');
  const [stopBusy, setStopBusy] = useState(false);
  const [lastIssuedCode, setLastIssuedCode] = useState<string | null>(null);
  const [releaseActor, setReleaseActor] = useState('human');
  const [releaseCode, setReleaseCode] = useState('');
  const [codeCopied, setCodeCopied] = useState(false);

  const handleEngageStop = async (event: FormEvent) => {
    event.preventDefault();
    const reason = stopReason.trim();
    const actor = stopActor.trim();
    if (!reason || !actor) {
      notify('Say why you are stopping U1 first.', 'error');
      return;
    }
    setStopBusy(true);
    try {
      const result = await engageEmergencyStop(reason, actor);
      setLastIssuedCode(result.confirmationCode);
      setReleaseCode(result.confirmationCode);
      setStopReason('');
      setTrustStatus((prev) => (prev ? { ...prev, emergencyStop: result.status } : prev));
      void loadTrustStatus();
      notify(
        'U1 is stopped. Keep the unlock code shown below so you can start it again.',
        'success',
      );
    } catch (err) {
      notify(`Could not stop U1: ${formatErr(err)}`, 'error');
    } finally {
      setStopBusy(false);
    }
  };

  const handleReleaseStop = async (event: FormEvent) => {
    event.preventDefault();
    const actor = releaseActor.trim();
    const code = releaseCode.trim();
    if (!actor || !code) {
      notify('Enter the unlock code to start U1 again.', 'error');
      return;
    }
    setStopBusy(true);
    try {
      const result = await releaseEmergencyStop(actor, code);
      setLastIssuedCode(null);
      setReleaseCode('');
      setTrustStatus((prev) => (prev ? { ...prev, emergencyStop: result.status } : prev));
      void loadTrustStatus();
      notify('U1 is running again.', 'success');
    } catch (err) {
      notify(`Could not start U1 again: ${formatErr(err)}`, 'error');
    } finally {
      setStopBusy(false);
    }
  };

  const copyStopCode = async () => {
    if (!lastIssuedCode) return;
    try {
      await navigator.clipboard.writeText(lastIssuedCode);
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 1800);
      notify('Unlock code copied.', 'info');
    } catch {
      notify('Could not copy. Select the unlock code and copy it yourself.', 'error');
    }
  };
  const isStopEngaged = trustStatus?.emergencyStop.engaged === true;

  return (
    <>
      <div className="mc-grid-2">
        <Card
          icon={ShieldCheck}
          title="Safety at a glance"
          action={<RefreshButton busy={trustLoading} onClick={() => void loadTrustStatus()} label="Reload" />}
        >
          {trustError && (
            <div className="mc-callout" data-tone="bad" role="alert">
              <strong>Could not load the safety summary.</strong>
              <span>{trustError}</span>
            </div>
          )}

          {trustLoading && !trustStatus && (
            <div className="mc-empty">Loading…</div>
          )}

          {trustStatus && (
            <>
              <div className="mc-grid-stats">
                <div className="mc-stat">
                  <span className="mc-stat-label">Emergency stop</span>
                  <span className="mc-stat-value">
                    {trustStatus.emergencyStop.engaged ? 'On, U1 is stopped' : 'Off'}
                  </span>
                </div>
                <div className="mc-stat">
                  <span className="mc-stat-label">Private info check</span>
                  <span className="mc-stat-value">
                    {trustStatus.privacyLens.dlpEnabled ? 'On' : 'Off'}
                  </span>
                </div>
                <div className="mc-stat">
                  <span className="mc-stat-label">Trading starts in</span>
                  <span className="mc-stat-value">{plainStatus(trustStatus.financialRiskGate.defaultMode)}</span>
                </div>
              </div>

              <div className="mc-actions">
                <span className="mc-badge" data-tone={trustStatus.privacyLens.blocksLocalToCloudViolations ? 'good' : 'warn'}>
                  {trustStatus.privacyLens.blocksLocalToCloudViolations
                    ? 'Local-only work stays on this computer'
                    : 'Local-only work can reach the cloud'}
                </span>
                <span className="mc-badge" data-tone={trustStatus.financialRiskGate.requiresExplicitLiveApproval ? 'good' : 'warn'}>
                  {trustStatus.financialRiskGate.requiresExplicitLiveApproval
                    ? 'Real-money trades need your OK'
                    : 'Real-money trades do not ask first'}
                </span>
              </div>

              <details className="mc-advanced">
                <summary>Advanced</summary>
                <div className="mc-advanced-body">
                  <span>People and apps told when U1 stops: {trustStatus.emergencyStop.subscriberCount}</span>
                  <span>Support contacts for: {trustStatus.humanSafety.supportedRegions.join(', ')}</span>
                  {Object.keys(trustStatus.cortex.byScope).length > 0 && (
                    <span>
                      Memory by place:{' '}
                      {Object.entries(trustStatus.cortex.byScope)
                        .map(([scope, count]) => `${scope} (${count})`)
                        .join(', ')}
                    </span>
                  )}
                </div>
              </details>
            </>
          )}
        </Card>

        {/* Emergency Stop Controller */}
        <Card
          icon={isStopEngaged ? ShieldAlert : OctagonX}
          title="Emergency stop"
          tone={isStopEngaged ? 'bad' : undefined}
          action={
            <span className="mc-badge" data-tone={isStopEngaged ? 'bad' : 'good'}>
              {isStopEngaged ? 'Stopped' : 'Ready'}
            </span>
          }
        >
          {isStopEngaged && trustStatus && (
            <div className="mc-callout" data-tone="bad" role="alert">
              <strong>U1 has stopped everything it was doing.</strong>
              <span>
                Stopped {formatTime(trustStatus.emergencyStop.engagedAt)}: {trustStatus.emergencyStop.reason ?? 'no reason given'}.
                {trustStatus.emergencyStop.actor ? ` By ${trustStatus.emergencyStop.actor}.` : ''}
              </span>
            </div>
          )}

          {lastIssuedCode && (
            <div className="mc-callout" data-tone="warn">
              <div className="mc-item-head">
                <strong>Your unlock code</strong>
                <button type="button" className="mc-btn mc-btn-sm" onClick={() => void copyStopCode()}>
                  {codeCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                  {codeCopied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <code className="mc-mono">{lastIssuedCode}</code>
              <span className="mc-hint">
                Keep this code. You need it to start U1 again, and it is only shown once.
              </span>
            </div>
          )}

          {!isStopEngaged ? (
            <form className="mc-form" onSubmit={(e) => void handleEngageStop(e)}>
              <p className="mc-card-desc">
                Stops everything U1 is doing right away. You get a code to start it again.
              </p>
              <div className="mc-field">
                <label className="mc-label" htmlFor={`${uid}-stop-reason`}>
                  Why are you stopping U1?
                </label>
                <input
                  id={`${uid}-stop-reason`}
                  className="mc-input"
                  placeholder="For example, it keeps repeating the same step"
                  value={stopReason}
                  onChange={(e) => setStopReason(e.target.value)}
                  required
                />
              </div>
              <details className="mc-advanced">
                <summary>Advanced</summary>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-stop-actor`}>
                    Who is stopping it
                  </label>
                  <input
                    id={`${uid}-stop-actor`}
                    className="mc-input"
                    value={stopActor}
                    onChange={(e) => setStopActor(e.target.value)}
                  />
                </div>
              </details>
              <div className="mc-actions">
                <button type="submit" className="mc-btn mc-btn-danger" disabled={stopBusy}>
                  <OctagonX size={14} aria-hidden="true" />
                  {stopBusy ? 'Stopping…' : 'Stop U1 now'}
                </button>
              </div>
            </form>
          ) : (
            <form className="mc-form" onSubmit={(e) => void handleReleaseStop(e)}>
              {!lastIssuedCode && (
                <p className="mc-hint">
                  U1 was stopped somewhere else. Enter the unlock code you were given to start it again.
                </p>
              )}
              <div className="mc-field">
                <label className="mc-label" htmlFor={`${uid}-rel-code`}>
                  Unlock code
                </label>
                <input
                  id={`${uid}-rel-code`}
                  className="mc-input mc-mono"
                  placeholder="ESTOP-XXXXXXXX"
                  value={releaseCode}
                  onChange={(e) => setReleaseCode(e.target.value)}
                  required
                />
              </div>
              <details className="mc-advanced">
                <summary>Advanced</summary>
                <div className="mc-field mc-field-sm">
                  <label className="mc-label" htmlFor={`${uid}-rel-actor`}>
                    Who is starting it again
                  </label>
                  <input
                    id={`${uid}-rel-actor`}
                    className="mc-input"
                    value={releaseActor}
                    onChange={(e) => setReleaseActor(e.target.value)}
                  />
                </div>
              </details>
              <div className="mc-actions">
                <button type="submit" className="mc-btn mc-btn-good" disabled={stopBusy}>
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {stopBusy ? 'Starting…' : 'Start U1 again'}
                </button>
              </div>
            </form>
          )}

          {trustStatus && trustStatus.emergencyStop.history.length > 0 && (
            <>
              <hr className="mc-divider" />
              <div className="mc-hint">
                Recent stops and starts
              </div>
              <ul className="mc-list">
                {trustStatus.emergencyStop.history
                  .slice(-4)
                  .reverse()
                  .map((ev, i) => (
                    <li key={`${ev.timestamp}-${i}`} className="mc-item">
                      <div className="mc-item-head">
                        <span className="mc-badge" data-tone={ev.type === 'engaged' ? 'bad' : 'good'}>
                          {plainStatus(ev.type)}
                        </span>
                        <span className="mc-hint">{formatTime(ev.timestamp)}</span>
                      </div>
                      <span>
                        {ev.reason}
                        {ev.actor ? <span className="mc-hint"> · by {ev.actor}</span> : null}
                      </span>
                    </li>
                  ))}
              </ul>
            </>
          )}
        </Card>
      </div>
      <PlansPanel overview={overview} notify={notify} />
      <RouterPanel overview={overview} />
    </>
  );
}
