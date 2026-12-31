/** Check text before it leaves: the private-info check that runs on this computer. */
import { useId, useState, type FormEvent } from 'react';
import { EyeOff, ShieldCheck } from 'lucide-react';
import {
  runPreflight,
  type OutboundFlowResult,
} from '../../lib/missionApi';
import { formatErr, type Notify } from './format';
import { Card } from './parts';

/** Paste text and see what private details U1 would stop from leaving. */
export function PreflightPanel({ notify }: { notify: Notify }) {
  const uid = useId();
  const [dlpDestination, setDlpDestination] = useState('https://api.example.com/v1/responses');
  const [dlpModel, setDlpModel] = useState('');
  const [dlpIsLocal, setDlpIsLocal] = useState(false);
  const [dlpProjectLocalOnly, setDlpProjectLocalOnly] = useState(false);
  const [dlpExplicitOverride, setDlpExplicitOverride] = useState(false);
  const [dlpCategories, setDlpCategories] = useState('');
  const [dlpPayload, setDlpPayload] = useState('');
  const [dlpBusy, setDlpBusy] = useState(false);
  const [dlpError, setDlpError] = useState<string | null>(null);
  const [dlpResult, setDlpResult] = useState<OutboundFlowResult | null>(null);

  const handleRunPreflight = async (event: FormEvent) => {
    event.preventDefault();
    const destination = dlpDestination.trim();
    if (!destination) {
      setDlpError('Enter where the text would be sent.');
      return;
    }
    setDlpBusy(true);
    setDlpError(null);
    try {
      const dataCategories = dlpCategories
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const res = await runPreflight({
        destination,
        isLocal: dlpIsLocal,
        ...(dlpModel.trim() ? { model: dlpModel.trim() } : {}),
        ...(dataCategories.length > 0 ? { dataCategories } : {}),
        payloadText: dlpPayload,
        projectLocalOnly: dlpProjectLocalOnly,
        explicitOverride: dlpExplicitOverride,
      });
      setDlpResult(res);
      notify(
        res.allowed
          ? `Safe to send${res.findings.length ? `, with ${res.findings.length} thing(s) to note` : ''}.`
          : `Not safe to send: ${res.findings.length} problem(s) found.`,
        res.allowed ? 'success' : 'error',
      );
    } catch (err) {
      const msg = formatErr(err);
      setDlpError(msg);
      notify(`Could not check the text: ${msg}`, 'error');
    } finally {
      setDlpBusy(false);
    }
  };

  return (
      <Card
        icon={EyeOff}
        title="Check text before it leaves"
        desc="Paste some text and U1 looks for passwords, keys, card numbers and other private details before anything is sent."
      >
        <form className="mc-form" onSubmit={(e) => void handleRunPreflight(e)}>
          <div className="mc-field">
            <label className="mc-label" htmlFor={`${uid}-dlp-payload`}>
              Text to check
            </label>
            <span id={`${uid}-dlp-hint`} className="mc-hint">
              The check runs on this computer. Nothing is sent anywhere.
            </span>
            <textarea
              id={`${uid}-dlp-payload`}
              className="mc-textarea"
              aria-describedby={`${uid}-dlp-hint`}
              placeholder="Paste a message, a file or settings to check for passwords, keys, card numbers or tax file numbers…"
              value={dlpPayload}
              onChange={(e) => setDlpPayload(e.target.value)}
            />
          </div>

          <details className="mc-advanced">
            <summary>Advanced</summary>
          <div className="mc-row">
            <div className="mc-field">
              <label className="mc-label" htmlFor={`${uid}-dlp-dest`}>
                Where it would be sent
              </label>
              <input
                id={`${uid}-dlp-dest`}
                className="mc-input"
                value={dlpDestination}
                onChange={(e) => setDlpDestination(e.target.value)}
              />
            </div>
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-dlp-model`}>
                Model (optional)
              </label>
              <input
                id={`${uid}-dlp-model`}
                className="mc-input"
                placeholder="e.g. gpt-4o"
                value={dlpModel}
                onChange={(e) => setDlpModel(e.target.value)}
              />
            </div>
          </div>

          <div className="mc-field">
            <label className="mc-label" htmlFor={`${uid}-dlp-cats`}>
              Kinds of information, separated by commas (optional)
            </label>
            <input
              id={`${uid}-dlp-cats`}
              className="mc-input"
              placeholder="e.g. code, finance, health"
              value={dlpCategories}
              onChange={(e) => setDlpCategories(e.target.value)}
            />
          </div>

          <div className="mc-checkbox-row">
            <label className="mc-check" htmlFor={`${uid}-dlp-local`}>
              <input
                id={`${uid}-dlp-local`}
                type="checkbox"
                checked={dlpIsLocal}
                onChange={(e) => setDlpIsLocal(e.target.checked)}
              />
              <span>It stays on this computer</span>
            </label>
            <label className="mc-check" htmlFor={`${uid}-dlp-proj-local`}>
              <input
                id={`${uid}-dlp-proj-local`}
                type="checkbox"
                checked={dlpProjectLocalOnly}
                onChange={(e) => setDlpProjectLocalOnly(e.target.checked)}
              />
              <span>This project must stay on this computer</span>
            </label>
            <label className="mc-check" htmlFor={`${uid}-dlp-override`}>
              <input
                id={`${uid}-dlp-override`}
                type="checkbox"
                checked={dlpExplicitOverride}
                onChange={(e) => setDlpExplicitOverride(e.target.checked)}
              />
              <span>I have said this is OK to send</span>
            </label>
          </div>
          </details>

          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={dlpBusy}>
              <ShieldCheck size={14} aria-hidden="true" />
              {dlpBusy ? 'Checking…' : 'Check text'}
            </button>
          </div>
        </form>

        {dlpError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {dlpError}
          </div>
        )}

        {dlpResult && (
          <div className="mc-form">
            <hr className="mc-divider" />
            <div className="mc-actions">
              <span className="mc-badge" data-tone={dlpResult.allowed ? 'good' : 'bad'}>
                {dlpResult.allowed ? 'Safe to send' : 'Not safe to send'}
              </span>
              {dlpResult.highConfidenceCount > 0 && (
                <span className="mc-badge" data-tone="bad">
                  {dlpResult.highConfidenceCount} clear match(es)
                </span>
              )}
              {dlpResult.requiresReview && (
                <span className="mc-badge" data-tone="warn">
                  Take a look first
                </span>
              )}
            </div>

            {dlpResult.blockedReasons.length > 0 && (
              <div className="mc-callout" data-tone="bad">
                <strong>Why it was stopped</strong>
                <ul className="mc-sublist">
                  {dlpResult.blockedReasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            {dlpResult.warnings.length > 0 && (
              <div className="mc-callout" data-tone="warn">
                <strong>Worth knowing</strong>
                <ul className="mc-sublist">
                  {dlpResult.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <strong className="mc-label">What U1 found ({dlpResult.findings.length})</strong>
              {dlpResult.findings.length === 0 ? (
                <p className="mc-hint">Nothing private found.</p>
              ) : (
                <ul className="mc-list">
                  {dlpResult.findings.map((f, i) => (
                    <li key={`${f.kind}-${f.start}-${i}`} className="mc-item">
                      <div className="mc-item-head">
                        <span className="mc-item-title">
                          <span>{f.label}</span>
                        </span>
                        <span className="mc-badge" data-tone={f.confidence === 'high' ? 'bad' : 'warn'}>
                          {f.confidence === 'high' ? 'Clear match' : 'Possible match'}
                        </span>
                      </div>
                      <span className="mc-hint mc-mono">{f.maskedPreview}</span>
                      <details className="mc-advanced">
                        <summary>Advanced</summary>
                        <div className="mc-advanced-body mc-mono">
                          <span>Type: {f.kind}</span>
                          <span>Characters {f.start} to {f.end}</span>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="mc-field">
              <span className="mc-label">Your text with private parts hidden</span>
              <pre className="mc-code">{dlpResult.redactedPreview || '(no text)'}</pre>
            </div>
          </div>
        )}
      </Card>
  );
}
