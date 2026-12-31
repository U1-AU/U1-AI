/** Trading practice tab: a risk check that starts in practice mode and never trades by itself. */
import { useId, useState, type FormEvent } from 'react';
import { CheckCircle2, Scale, XCircle } from 'lucide-react';
import {
  runRiskCheck,
  type TradeMode,
  type TradeRiskDecision,
  type TradeSide,
} from '../../lib/missionApi';
import { formatErr, formatTime, formatUsd, plainStatus, STATIC_RISK_DISCLAIMER, type Notify } from './format';
import { Card } from './parts';

/** Practice trading: check a trade against your limits before anything happens. */
export function RiskTab({ notify }: { notify: Notify }) {
  const uid = useId();
  const [riskSymbol, setRiskSymbol] = useState('AAPL');
  const [riskSide, setRiskSide] = useState<TradeSide>('buy');
  const [riskMode, setRiskMode] = useState<TradeMode>('simulation');
  const [riskNotionalUsd, setRiskNotionalUsd] = useState('2500');
  const [riskStrategyId, setRiskStrategyId] = useState('');
  const [riskRationale, setRiskRationale] = useState('');
  const [riskLiveApproved, setRiskLiveApproved] = useState(false);
  const [riskRulesVerified, setRiskRulesVerified] = useState(false);

  const [riskMaxOrderUsd, setRiskMaxOrderUsd] = useState('10000');
  const [riskMaxPositionPct, setRiskMaxPositionPct] = useState('20');
  const [riskMaxDailyLossPct, setRiskMaxDailyLossPct] = useState('3');
  const [riskMaxDrawdownPct, setRiskMaxDrawdownPct] = useState('10');

  const [riskEquityUsd, setRiskEquityUsd] = useState('50000');
  const [riskCurrentPosUsd, setRiskCurrentPosUsd] = useState('0');
  const [riskDailyLossPct, setRiskDailyLossPct] = useState('0');
  const [riskDrawdownPct, setRiskDrawdownPct] = useState('0');
  const [riskOverrideStop, setRiskOverrideStop] = useState(false);

  const [riskBusy, setRiskBusy] = useState(false);
  const [riskError, setRiskError] = useState<string | null>(null);
  const [riskResult, setRiskResult] = useState<TradeRiskDecision | null>(null);

  const handleRiskCheck = async (event: FormEvent) => {
    event.preventDefault();
    const symbol = riskSymbol.trim().toUpperCase();
    const notionalUsd = Number(riskNotionalUsd);
    const maxOrderUsd = Number(riskMaxOrderUsd);
    const maxPositionPct = Number(riskMaxPositionPct);
    const maxDailyLossPct = Number(riskMaxDailyLossPct);
    const maxDrawdownPct = Number(riskMaxDrawdownPct);
    const equityUsd = Number(riskEquityUsd);
    const currentPositionUsd = Number(riskCurrentPosUsd || '0');
    const dailyLossPct = Number(riskDailyLossPct || '0');
    const drawdownPct = Number(riskDrawdownPct || '0');

    if (!symbol) {
      setRiskError('Enter a ticker, such as AAPL.');
      return;
    }
    const positiveNumbers = [
      notionalUsd,
      maxOrderUsd,
      maxPositionPct,
      maxDailyLossPct,
      maxDrawdownPct,
      equityUsd,
    ];
    if (positiveNumbers.some((n) => !Number.isFinite(n) || n <= 0)) {
      setRiskError('Trade size, account size and every limit need to be numbers above zero.');
      return;
    }
    if (maxPositionPct > 100 || maxDailyLossPct > 100 || maxDrawdownPct > 100) {
      setRiskError('Percent limits need to be between 0 and 100.');
      return;
    }
    if (
      !Number.isFinite(currentPositionUsd) ||
      !Number.isFinite(dailyLossPct) ||
      dailyLossPct < 0 ||
      !Number.isFinite(drawdownPct) ||
      drawdownPct < 0
    ) {
      setRiskError('Check the numbers: today\'s loss and the drop from the peak cannot be below zero.');
      return;
    }

    setRiskBusy(true);
    setRiskError(null);
    try {
      const res = await runRiskCheck({
        proposal: {
          symbol,
          side: riskSide,
          notionalUsd,
          mode: riskMode,
          ...(riskMode === 'live'
            ? {
                liveExplicitlyApproved: riskLiveApproved,
                providerRulesVerified: riskRulesVerified,
              }
            : {}),
          ...(riskStrategyId.trim() ? { strategyId: riskStrategyId.trim() } : {}),
          ...(riskRationale.trim() ? { rationale: riskRationale.trim() } : {}),
        },
        limits: {
          maxOrderUsd,
          maxPositionPct,
          maxDailyLossPct,
          maxDrawdownPct,
        },
        state: {
          equityUsd,
          currentPositionUsd,
          dailyLossPct,
          drawdownPct,
          emergencyStopEngaged: riskOverrideStop,
        },
      });
      setRiskResult(res);
      notify(
        res.allowed
          ? `This trade is within your limits (${plainStatus(res.executionMode).toLowerCase()}).`
          : `This trade breaks ${res.violations.length} of your limits.`,
        res.allowed ? 'success' : 'error',
      );
    } catch (err) {
      const msg = formatErr(err);
      setRiskError(msg);
      notify(`Could not run the check: ${msg}`, 'error');
    } finally {
      setRiskBusy(false);
    }
  };

  return (
    <>
      <div className="mc-callout" data-tone="warn">
        <strong>Practice only, no real money</strong>
        <span>{riskResult?.disclaimer ?? STATIC_RISK_DISCLAIMER}</span>
      </div>

      <Card
        icon={Scale}
        title="Check a trade against your limits"
        desc="Before U1 places a trade, it checks the size, your losses today, the drop from your peak and the emergency stop. It starts in practice mode."
        action={
          <span className="mc-badge" data-tone={riskMode === 'simulation' ? 'accent' : 'bad'}>
            {riskMode === 'simulation' ? 'Practice' : 'Real money'}
          </span>
        }
      >
        <form className="mc-form" onSubmit={(e) => void handleRiskCheck(e)}>
          <div className="mc-row">
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-sym`}>
                Ticker
              </label>
              <input
                id={`${uid}-rk-sym`}
                className="mc-input mc-mono"
                value={riskSymbol}
                onChange={(e) => setRiskSymbol(e.target.value)}
                required
              />
            </div>
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-side`}>
                Buy or sell
              </label>
              <select
                id={`${uid}-rk-side`}
                className="mc-select"
                value={riskSide}
                onChange={(e) => setRiskSide(e.target.value as TradeSide)}
              >
                <option value="buy">Buy</option>
                <option value="sell">Sell</option>
              </select>
            </div>
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-notional`}>
                Trade size (US dollars)
              </label>
              <input
                id={`${uid}-rk-notional`}
                type="number"
                min="0.01"
                step="any"
                className="mc-input mc-mono"
                value={riskNotionalUsd}
                onChange={(e) => setRiskNotionalUsd(e.target.value)}
                required
              />
            </div>
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-mode`}>
                Mode
              </label>
              <select
                id={`${uid}-rk-mode`}
                className="mc-select"
                value={riskMode}
                onChange={(e) => setRiskMode(e.target.value as TradeMode)}
              >
                <option value="simulation">Practice (no real money)</option>
                <option value="live">Real money (asks you first)</option>
              </select>
            </div>
          </div>

          {riskMode === 'live' && (
            <div className="mc-callout" data-tone="bad">
              <strong>Real-money trades stay blocked until you tick both boxes.</strong>
              <div className="mc-checkbox-row">
                <label className="mc-check" htmlFor={`${uid}-rk-live-appr`}>
                  <input
                    id={`${uid}-rk-live-appr`}
                    type="checkbox"
                    checked={riskLiveApproved}
                    onChange={(e) => setRiskLiveApproved(e.target.checked)}
                  />
                  <span>I approve trading with real money</span>
                </label>
                <label className="mc-check" htmlFor={`${uid}-rk-rules`}>
                  <input
                    id={`${uid}-rk-rules`}
                    type="checkbox"
                    checked={riskRulesVerified}
                    onChange={(e) => setRiskRulesVerified(e.target.checked)}
                  />
                  <span>I have checked my broker&rsquo;s rules allow this</span>
                </label>
              </div>
            </div>
          )}

          <hr className="mc-divider" />
          <span className="mc-label">Your limits</span>
          <div className="mc-row">
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-maxorder`}>
                Largest trade (US dollars)
              </label>
              <input
                id={`${uid}-rk-maxorder`}
                type="number"
                min="0.01"
                step="any"
                className="mc-input mc-mono"
                value={riskMaxOrderUsd}
                onChange={(e) => setRiskMaxOrderUsd(e.target.value)}
                required
              />
            </div>
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-maxpos`}>
                Most of your account in one stock (%)
              </label>
              <input
                id={`${uid}-rk-maxpos`}
                type="number"
                min="0.01"
                max="100"
                step="any"
                className="mc-input mc-mono"
                value={riskMaxPositionPct}
                onChange={(e) => setRiskMaxPositionPct(e.target.value)}
                required
              />
            </div>
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-maxloss`}>
                Most you can lose in a day (%)
              </label>
              <input
                id={`${uid}-rk-maxloss`}
                type="number"
                min="0.01"
                max="100"
                step="any"
                className="mc-input mc-mono"
                value={riskMaxDailyLossPct}
                onChange={(e) => setRiskMaxDailyLossPct(e.target.value)}
                required
              />
            </div>
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-maxdd`}>
                Largest drop from your peak (%)
              </label>
              <input
                id={`${uid}-rk-maxdd`}
                type="number"
                min="0.01"
                max="100"
                step="any"
                className="mc-input mc-mono"
                value={riskMaxDrawdownPct}
                onChange={(e) => setRiskMaxDrawdownPct(e.target.value)}
                required
              />
            </div>
          </div>

          <hr className="mc-divider" />
          <span className="mc-label">Your account right now (practice numbers)</span>
          <div className="mc-row">
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-eq`}>
                Account size (US dollars)
              </label>
              <input
                id={`${uid}-rk-eq`}
                type="number"
                min="0.01"
                step="any"
                className="mc-input mc-mono"
                value={riskEquityUsd}
                onChange={(e) => setRiskEquityUsd(e.target.value)}
                required
              />
            </div>
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-curpos`}>
                Already own in this stock (US dollars)
              </label>
              <input
                id={`${uid}-rk-curpos`}
                type="number"
                step="any"
                className="mc-input mc-mono"
                value={riskCurrentPosUsd}
                onChange={(e) => setRiskCurrentPosUsd(e.target.value)}
              />
            </div>
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-curloss`}>
                Lost today (%)
              </label>
              <input
                id={`${uid}-rk-curloss`}
                type="number"
                min="0"
                step="any"
                className="mc-input mc-mono"
                value={riskDailyLossPct}
                onChange={(e) => setRiskDailyLossPct(e.target.value)}
              />
            </div>
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-curdd`}>
                Down from your peak (%)
              </label>
              <input
                id={`${uid}-rk-curdd`}
                type="number"
                min="0"
                step="any"
                className="mc-input mc-mono"
                value={riskDrawdownPct}
                onChange={(e) => setRiskDrawdownPct(e.target.value)}
              />
            </div>
          </div>

          <details className="mc-advanced">
            <summary>Advanced</summary>
          <div className="mc-row">
            <div className="mc-field mc-field-sm">
              <label className="mc-label" htmlFor={`${uid}-rk-strat`}>
                Strategy name (optional)
              </label>
              <input
                id={`${uid}-rk-strat`}
                className="mc-input"
                placeholder="For example, momentum-sim-v1"
                value={riskStrategyId}
                onChange={(e) => setRiskStrategyId(e.target.value)}
              />
            </div>
            <div className="mc-field">
              <label className="mc-label" htmlFor={`${uid}-rk-rat`}>
                Why this trade (optional)
              </label>
              <input
                id={`${uid}-rk-rat`}
                className="mc-input"
                placeholder="A note kept with the check"
                value={riskRationale}
                onChange={(e) => setRiskRationale(e.target.value)}
              />
            </div>
          </div>

          <div className="mc-checkbox-row">
            <label className="mc-check" htmlFor={`${uid}-rk-estop`}>
              <input
                id={`${uid}-rk-estop`}
                type="checkbox"
                checked={riskOverrideStop}
                onChange={(e) => setRiskOverrideStop(e.target.checked)}
              />
              <span>Pretend the emergency stop is on (the real stop always counts)</span>
            </label>
          </div>
          </details>

          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={riskBusy}>
              <Scale size={14} aria-hidden="true" />
              {riskBusy ? 'Checking…' : 'Check this trade'}
            </button>
          </div>
        </form>

        {riskError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {riskError}
          </div>
        )}

        {riskResult && (
          <div className="mc-form">
            <hr className="mc-divider" />
            <div className="mc-actions">
              <span className="mc-badge" data-tone={riskResult.allowed ? 'good' : 'bad'}>
                {riskResult.allowed ? (
                  <CheckCircle2 size={12} aria-hidden="true" />
                ) : (
                  <XCircle size={12} aria-hidden="true" />
                )}
                {riskResult.allowed ? 'Within your limits' : 'Blocked'} · {plainStatus(riskResult.executionMode)}
              </span>
              <span className="mc-hint">Checked {formatTime(riskResult.evaluatedAt)}</span>
            </div>

            <div className="mc-grid-stats">
              <div className="mc-stat">
                <span className="mc-stat-label">Trade size</span>
                <span className="mc-stat-value">{formatUsd(riskResult.metrics.orderUsd)}</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">You would own</span>
                <span className="mc-stat-value">{formatUsd(riskResult.metrics.projectedPositionUsd)}</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Share of your account</span>
                <span className="mc-stat-value">
                  {Number.isFinite(riskResult.metrics.projectedPositionPct)
                    ? `${riskResult.metrics.projectedPositionPct.toFixed(2)}%`
                    : '∞'}
                </span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Lost today</span>
                <span className="mc-stat-value">{riskResult.metrics.dailyLossPct.toFixed(2)}%</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Down from peak</span>
                <span className="mc-stat-value">{riskResult.metrics.drawdownPct.toFixed(2)}%</span>
              </div>
            </div>

            {riskResult.violations.length === 0 ? (
              <div className="mc-callout" data-tone="good">
                <strong>Nothing breaks your limits.</strong>
                <span>This trade fits every limit you set.</span>
              </div>
            ) : (
              <div className="mc-callout" data-tone="bad">
                <strong>This trade breaks {riskResult.violations.length} limit(s)</strong>
                <ul className="mc-sublist">
                  {riskResult.violations.map((v, i) => (
                    <li key={`${v.code}-${i}`}>
                      {v.message}
                      {v.limit !== undefined || v.observed !== undefined
                        ? ` (this trade: ${v.observed ?? '—'}, your limit: ${v.limit ?? '—'})`
                        : ''}
                    </li>
                  ))}
                </ul>
                <details className="mc-advanced">
                  <summary>Advanced</summary>
                  <div className="mc-advanced-body mc-mono">
                    {riskResult.violations.map((v, i) => (
                      <span key={`${v.code}-code-${i}`}>{v.code}</span>
                    ))}
                  </div>
                </details>
              </div>
            )}

            <div className="mc-callout">
              <strong>Please note</strong>
              <span>{riskResult.disclaimer}</span>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
