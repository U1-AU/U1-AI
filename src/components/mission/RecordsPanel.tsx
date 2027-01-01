/** Work records: what each code change did to the tests, with a tamper check. */
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FileCheck2, ShieldCheck } from 'lucide-react';
import {
  listPassports,
  verifyPassportById,
  type EvidenceOutcome,
  type EvidencePassport,
  type PassportVerificationResult,
} from '../../lib/missionApi';
import { formatErr, formatTime, shortHash, outcomeTone, plainStatus, EVIDENCE_OUTCOMES, type Notify } from './format';
import { Card, RefreshButton } from './parts';

/** Work records for code changes, and the check that a record was not changed. */
export function RecordsPanel({ notify }: { notify: Notify }) {
  const uid = useId();
  const [passports, setPassports] = useState<EvidencePassport[]>([]);
  const [passportOutcomeFilter, setPassportOutcomeFilter] = useState<EvidenceOutcome | ''>('');
  const [passportCommitFilter, setPassportCommitFilter] = useState('');
  const [passportsLoading, setPassportsLoading] = useState(false);
  const [passportsError, setPassportsError] = useState<string | null>(null);

  const [manualVerifyId, setManualVerifyId] = useState('');
  const [manualVerifySecret, setManualVerifySecret] = useState('');
  const [manualVerifyResult, setManualVerifyResult] = useState<PassportVerificationResult | null>(null);
  const [manualVerifyError, setManualVerifyError] = useState<string | null>(null);
  const [manualVerifyBusy, setManualVerifyBusy] = useState(false);

  const [passportSecrets, setPassportSecrets] = useState<Record<string, string>>({});
  const [passportVerifyResults, setPassportVerifyResults] = useState<
    Record<string, PassportVerificationResult>
  >({});
  const [passportVerifyErrors, setPassportVerifyErrors] = useState<Record<string, string>>({});
  const [verifyingPassportId, setVerifyingPassportId] = useState<string | null>(null);

  const loadPassports = useCallback(async () => {
    setPassportsLoading(true);
    setPassportsError(null);
    try {
      const res = await listPassports({
        limit: 50,
        ...(passportOutcomeFilter ? { outcome: passportOutcomeFilter } : {}),
        ...(passportCommitFilter.trim() ? { baseCommit: passportCommitFilter.trim() } : {}),
      });
      setPassports(res.passports);
    } catch (err) {
      setPassportsError(formatErr(err));
    } finally {
      setPassportsLoading(false);
    }
  }, [passportOutcomeFilter, passportCommitFilter]);

  const loadedOnce = useRef(false);
  useEffect(() => {
    if (loadedOnce.current) return;
    loadedOnce.current = true;
    void loadPassports();
  }, [loadPassports]);

  const handleVerifyPassport = async (id: string) => {
    setVerifyingPassportId(id);
    setPassportVerifyErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    try {
      const secret = passportSecrets[id]?.trim() || undefined;
      const result = await verifyPassportById(id, secret);
      setPassportVerifyResults((prev) => ({ ...prev, [id]: result }));
      notify(
        result.valid ? 'This record has not been changed.' : 'This record may have been changed.',
        result.valid ? 'success' : 'error',
      );
    } catch (err) {
      const msg = formatErr(err);
      setPassportVerifyErrors((prev) => ({ ...prev, [id]: msg }));
      notify(`Could not check the record: ${msg}`, 'error');
    } finally {
      setVerifyingPassportId(null);
    }
  };

  const handleManualVerify = async (event: FormEvent) => {
    event.preventDefault();
    const id = manualVerifyId.trim();
    if (!id) {
      setManualVerifyError('Enter the record number to check.');
      return;
    }
    setManualVerifyBusy(true);
    setManualVerifyError(null);
    try {
      const result = await verifyPassportById(id, manualVerifySecret.trim() || undefined);
      setManualVerifyResult(result);
      notify(
        result.valid ? 'This record has not been changed.' : 'This record may have been changed.',
        result.valid ? 'success' : 'error',
      );
    } catch (err) {
      const msg = formatErr(err);
      setManualVerifyError(msg);
      setManualVerifyResult(null);
      notify(`Could not check the record: ${msg}`, 'error');
    } finally {
      setManualVerifyBusy(false);
    }
  };
  return (
    <Card
      icon={FileCheck2}
      title="Work records"
      desc="A record of each code change U1 made and whether the tests passed. Check that a record has not been changed since."
      action={<RefreshButton busy={passportsLoading} onClick={() => void loadPassports()} />}
    >
      {/* Check one record by its number */}
      <details className="mc-advanced">
        <summary>Advanced: check a record by its number</summary>
        <form className="mc-row" onSubmit={(e) => void handleManualVerify(e)}>
          <div className="mc-field mc-field-sm">
            <label className="mc-label" htmlFor={`${uid}-mv-id`}>
              Record number
            </label>
            <input
              id={`${uid}-mv-id`}
              className="mc-input mc-mono"
              placeholder="passport-id"
              value={manualVerifyId}
              onChange={(e) => setManualVerifyId(e.target.value)}
            />
          </div>
          <div className="mc-field mc-field-sm">
            <label className="mc-label" htmlFor={`${uid}-mv-sec`}>
              Signing key (optional)
            </label>
            <input
              id={`${uid}-mv-sec`}
              type="password"
              className="mc-input"
              autoComplete="off"
              placeholder="Only for signed records"
              value={manualVerifySecret}
              onChange={(e) => setManualVerifySecret(e.target.value)}
            />
          </div>
          <button type="submit" className="mc-btn" disabled={manualVerifyBusy}>
            <ShieldCheck size={14} aria-hidden="true" />
            {manualVerifyBusy ? 'Checking…' : 'Check record'}
          </button>
        </form>
      </details>

      {manualVerifyError && (
        <div className="mc-callout" data-tone="bad" role="alert">
          {manualVerifyError}
        </div>
      )}

      {manualVerifyResult && (
        <div className="mc-callout" data-tone={manualVerifyResult.valid ? 'good' : 'bad'}>
          <strong>
            {manualVerifyResult.valid ? 'This record has not been changed.' : 'This record may have been changed.'}
          </strong>
          {manualVerifyResult.errors.length > 0 && (
            <ul className="mc-sublist">
              {manualVerifyResult.errors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          )}
          <details className="mc-advanced">
            <summary>Advanced</summary>
            <div className="mc-advanced-body mc-mono">
              <span>Contents match: {manualVerifyResult.digestValid ? 'yes' : 'no'}</span>
              <span>
                Signature:{' '}
                {manualVerifyResult.signatureValid === null
                  ? 'not signed or not checked'
                  : manualVerifyResult.signatureValid
                    ? 'good'
                    : 'does not match'}
              </span>
              <span>Expected {manualVerifyResult.expectedDigest}</span>
              <span>Found {manualVerifyResult.actualDigest}</span>
            </div>
          </details>
        </div>
      )}

      <hr className="mc-divider" />

      {/* Filter passports */}
      <form
        className="mc-row"
        onSubmit={(e) => {
          e.preventDefault();
          void loadPassports();
        }}
      >
        <div className="mc-field mc-field-sm">
          <label className="mc-label" htmlFor={`${uid}-pf-outcome`}>
            Show
          </label>
          <select
            id={`${uid}-pf-outcome`}
            className="mc-select"
            value={passportOutcomeFilter}
            onChange={(e) => setPassportOutcomeFilter(e.target.value as EvidenceOutcome | '')}
          >
            <option value="">All results</option>
            {EVIDENCE_OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {plainStatus(o)}
              </option>
            ))}
          </select>
        </div>
        <div className="mc-field mc-field-sm">
          <label className="mc-label" htmlFor={`${uid}-pf-commit`}>
            Starting version (optional)
          </label>
          <input
            id={`${uid}-pf-commit`}
            className="mc-input mc-mono"
            placeholder="Commit id"
            value={passportCommitFilter}
            onChange={(e) => setPassportCommitFilter(e.target.value)}
          />
        </div>
        <button type="submit" className="mc-btn" disabled={passportsLoading}>
          Show
        </button>
      </form>

      {passportsError && (
        <div className="mc-callout" data-tone="bad" role="alert">
          {passportsError}
        </div>
      )}

      {passportsLoading && passports.length === 0 && (
        <div className="mc-empty">Loading records…</div>
      )}

      {!passportsLoading && !passportsError && passports.length === 0 && (
        <div className="mc-empty">
          <FileCheck2 size={20} aria-hidden="true" />
          <strong>No work records yet.</strong>
          <span>When U1 changes code and runs the tests, a record shows up here.</span>
        </div>
      )}

      {passports.length > 0 && (
        <ul className="mc-list">
          {passports.map((p) => {
            const verifyRes = passportVerifyResults[p.id];
            const verifyErr = passportVerifyErrors[p.id];
            return (
              <li key={p.id} className="mc-item">
                <div className="mc-item-head">
                  <div className="mc-item-title">
                    <span>{p.changedFiles.length} file(s) changed</span>
                    <span className="mc-badge" data-tone={outcomeTone(p.outcome)}>
                      {p.outcomeLabel}
                    </span>
                    {p.signature && (
                      <span className="mc-badge" data-tone="accent">
                        Signed
                      </span>
                    )}
                  </div>
                  <span className="mc-hint">{formatTime(p.createdAt)}</span>
                </div>

                <div className="mc-hint">
                  Made with {p.model.model}
                </div>

                {p.warningSignals.length > 0 && (
                  <div className="mc-callout" data-tone="warn">
                    <strong>{p.warningSignals.length} thing(s) worth a second look</strong>
                    <span>{p.warningDisclaimer}</span>
                    <ul className="mc-sublist">
                      {p.warningSignals.map((w, i) => (
                        <li key={i}>
                          <code className="mc-mono">{w.path}</code>: {w.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mc-actions">
                  <button
                    type="button"
                    className="mc-btn mc-btn-sm"
                    disabled={verifyingPassportId === p.id}
                    onClick={() => void handleVerifyPassport(p.id)}
                  >
                    <ShieldCheck size={13} aria-hidden="true" />
                    {verifyingPassportId === p.id ? 'Checking…' : 'Check it was not changed'}
                  </button>
                </div>

                <details className="mc-advanced">
                  <summary>Advanced</summary>
                  <div className="mc-advanced-body mc-mono">
                    <span>Record number: {p.id}</span>
                    <span>Starting version: {shortHash(p.baseCommit, 12)}</span>
                    <span>Model: {p.model.provider}/{p.model.model}</span>
                    <span>Fingerprint: {shortHash(p.manifestDigest, 16)}</span>
                    {p.signature && <span>Signed with {p.signature.algorithm}</span>}
                    {p.baselineCheck && <span>Tests before: exit {String(p.baselineCheck.exitCode)}</span>}
                    {p.candidateCheck && <span>Tests after: exit {String(p.candidateCheck.exitCode)}</span>}
                    {p.warningSignals.length > 0 && <span>Warning levels: {p.warningSignals.map((w) => w.severity).join(', ')}</span>}
                  </div>
                  <div className="mc-field mc-field-sm">
                    <label className="mc-label" htmlFor={`${uid}-ps-${p.id}`}>
                      Signing key (optional)
                    </label>
                    <input
                      id={`${uid}-ps-${p.id}`}
                      type="password"
                      className="mc-input"
                      autoComplete="off"
                      placeholder="Leave empty to check the contents only"
                      value={passportSecrets[p.id] ?? ''}
                      onChange={(e) =>
                        setPassportSecrets((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                    />
                  </div>
                </details>

                {verifyErr && (
                  <div className="mc-callout" data-tone="bad" role="alert">
                    {verifyErr}
                  </div>
                )}

                {verifyRes && (
                  <div className="mc-callout" data-tone={verifyRes.valid ? 'good' : 'bad'}>
                    <strong>{verifyRes.valid ? 'Not changed since it was made.' : 'This record may have been changed.'}</strong>
                    <span className="mc-hint">
                      Contents {verifyRes.digestValid ? 'match' : 'do not match'}
                      {verifyRes.signatureValid === null
                        ? ''
                        : verifyRes.signatureValid
                          ? ' · signature good'
                          : ' · signature does not match'}
                    </span>
                    {verifyRes.errors.length > 0 && (
                      <ul className="mc-sublist">
                        {verifyRes.errors.map((err, i) => (
                          <li key={i}>{err}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
