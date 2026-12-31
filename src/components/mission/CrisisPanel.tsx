/** Support contacts: the help lines U1 would suggest if a message sounds like someone needs support. */
import { useId, useState, type FormEvent } from 'react';
import { ExternalLink, HeartHandshake } from 'lucide-react';
import {
  runCrisisCheck,
  type CrisisRegion,
  type CrisisSupportResult,
} from '../../lib/missionApi';
import { formatErr, safeExternalUrl, plainStatus, CRISIS_REGIONS, type Notify } from './format';
import { Card } from './parts';

/** Which help lines U1 would suggest for a message. */
export function CrisisPanel({ notify }: { notify: Notify }) {
  const uid = useId();
  const [crisisRegion, setCrisisRegion] = useState<CrisisRegion>('AU');
  const [crisisText, setCrisisText] = useState('');
  const [crisisBusy, setCrisisBusy] = useState(false);
  const [crisisError, setCrisisError] = useState<string | null>(null);
  const [crisisResult, setCrisisResult] = useState<CrisisSupportResult | null>(null);

  const handleCrisisCheck = async (event: FormEvent) => {
    event.preventDefault();
    setCrisisBusy(true);
    setCrisisError(null);
    try {
      const res = await runCrisisCheck(crisisText, crisisRegion);
      setCrisisResult(res);
      notify(
        res.detected
          ? 'Support contacts are shown below.'
          : 'No signs that someone needs urgent help.',
        res.detected ? 'info' : 'success',
      );
    } catch (err) {
      const msg = formatErr(err);
      setCrisisError(msg);
      notify(`Could not run the check: ${msg}`, 'error');
    } finally {
      setCrisisBusy(false);
    }
  };

  return (
      <Card
        icon={HeartHandshake}
        title="Support contacts"
        desc="See which help lines U1 would suggest if a message sounds like someone needs support."
      >
        <div className="mc-callout">
          <span>
            This only suggests where to get help. It does not replace a doctor, counsellor or emergency services.
          </span>
        </div>

        <form className="mc-form" onSubmit={(e) => void handleCrisisCheck(e)}>
          <div className="mc-field mc-field-sm">
            <label className="mc-label" htmlFor={`${uid}-crisis-region`}>
              Region
            </label>
            <select
              id={`${uid}-crisis-region`}
              className="mc-select"
              value={crisisRegion}
              onChange={(e) => setCrisisRegion(e.target.value as CrisisRegion)}
            >
              {CRISIS_REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r === 'GLOBAL' ? 'Anywhere else' : r}
                </option>
              ))}
            </select>
          </div>

          <div className="mc-field">
            <label className="mc-label" htmlFor={`${uid}-crisis-text`}>
              Message to check
            </label>
            <textarea
              id={`${uid}-crisis-text`}
              className="mc-textarea"
              placeholder="Type or paste a message…"
              value={crisisText}
              onChange={(e) => setCrisisText(e.target.value)}
            />
          </div>

          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={crisisBusy}>
              <HeartHandshake size={14} aria-hidden="true" />
              {crisisBusy ? 'Checking…' : 'Find support contacts'}
            </button>
          </div>
        </form>

        {crisisError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {crisisError}
          </div>
        )}

        {crisisResult && (
          <div className="mc-form">
            <hr className="mc-divider" />
            <div className="mc-actions">
              <span className="mc-badge" data-tone={crisisResult.detected ? 'warn' : 'good'}>
                {crisisResult.detected ? 'This message may need support' : 'No signs of urgent need'}
              </span>
              <span className="mc-badge">Region: {crisisResult.region === 'GLOBAL' ? 'anywhere' : crisisResult.region}</span>
            </div>

            <details className="mc-advanced">
              <summary>Advanced</summary>
              <div className="mc-advanced-body">
                <span>How serious: {plainStatus(crisisResult.severity)}</span>
                {crisisResult.categories.length > 0 && (
                  <div className="mc-weight-row">
                    {crisisResult.categories.map((cat) => (
                      <span key={cat} className="mc-badge mc-mono">
                        {cat}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </details>

            {crisisResult.supportMessage && (
              <div className="mc-callout" data-tone="warn">
                {crisisResult.supportMessage}
              </div>
            )}

            {crisisResult.resources.length > 0 ? (
              <ul className="mc-list">
                {crisisResult.resources.map((res) => {
                  const safeUrl = safeExternalUrl(res.url);
                  return (
                    <li key={`${res.name}-${res.contact}`} className="mc-item">
                      <div className="mc-item-head">
                        <span className="mc-item-title">
                          <span>{res.name}</span>
                          {res.emergency && (
                            <span className="mc-badge" data-tone="bad">
                              Emergency
                            </span>
                          )}
                        </span>
                        <span className="mc-badge mc-mono">{res.contact}</span>
                      </div>
                      <span className="mc-hint">
                        {res.description} · {res.availability}
                      </span>
                      {safeUrl && (
                        <a
                          className="mc-link mc-hint"
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {safeUrl}
                          <ExternalLink size={11} aria-hidden="true" />
                        </a>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mc-hint">
                No support contacts for this message.
              </p>
            )}

            <div className="mc-callout">
              <strong>Please note</strong>
              <span>{crisisResult.disclaimer}</span>
            </div>
          </div>
        )}
      </Card>
  );
}
