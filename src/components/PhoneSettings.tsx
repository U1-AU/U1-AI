import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import type { PhoneState } from '../../shared/phone';
import { request } from '../lib/local';

/** The address and the code as a picture, for the phone's camera. */
function Square({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const code = qrcode(0, 'M');
    code.addData(text);
    code.make();
    const count = code.getModuleCount();
    let drawn = '';
    for (let row = 0; row < count; row += 1) for (let column = 0; column < count; column += 1) if (code.isDark(row, column)) drawn += `M${column + 4} ${row + 4}h1v1h-1z`;
    return { size: count + 8, path: drawn };
  }, [text]);
  return (
    <svg className="phone-square" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Point your phone’s camera here" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

/** Lets a phone on the same network read chats, ask and approve. Off until the person switches it on. */
export function PhoneSettings() {
  const [state, setState] = useState<PhoneState>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const call = async (path = '', method = 'GET', body?: object) => {
    setBusy(true);
    setError('');
    try {
      setState(await request<PhoneState>(`/api/phone${path}`, method, body));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
    setBusy(false);
  };
  useEffect(() => void call(), []);
  // While a code is open, look whether the phone has used it.
  const waiting = Boolean(state?.code);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void request<PhoneState>('/api/phone').then(setState, () => {}), 2000);
    return () => clearInterval(timer);
  }, [waiting]);
  if (!state) return error ? <p role="alert">{error}</p> : null;
  const [address] = state.addresses;
  return (
    <>
      <label className="setting">
        <span>
          Use U1 from your phone
          <small>Read chats, ask, and approve work from a phone on the same Wi-Fi. This computer must be awake with U1 AI open. Use it only on a network that you trust.</small>
        </span>
        <input type="checkbox" role="switch" checked={state.on} disabled={busy} onChange={(event) => void call('', 'POST', { on: event.target.checked })} />
      </label>
      {(error || state.problem) && <p role="alert">{error || state.problem}</p>}
      {state.on && !address && <p className="muted">This computer is not on a home or office network right now.</p>}
      {state.on && address && !state.code && (
        <button type="button" className="btn" disabled={busy} onClick={() => void call('/code', 'POST', {})}>
          Add a phone
        </button>
      )}
      {state.on && state.code && address && (
        <div className="phone-add">
          <Square text={`${address}/#${state.code.text}`} />
          <div>
            <p>
              Point the phone’s camera at the square, or open <b>{address}</b> and type this code:
            </p>
            <strong>{state.code.text.replace(/(\d{4})/, '$1 ')}</strong>
            <p className="muted">
              The phone warns once that the connection is not private, because no company has signed this computer’s certificate. Choose to open the page anyway. The code works until {new Date(state.code.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.
            </p>
            {state.addresses.length > 1 && <p className="muted">If that address doesn’t open, try {state.addresses.slice(1).join(' or ')}.</p>}
          </div>
        </div>
      )}
      {state.devices.length > 0 && (
        <ul className="phone-list">
          {state.devices.map((device) => (
            <li key={device.id}>
              <span>
                {device.name}
                <small>Last used {new Date(device.seenAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</small>
              </span>
              <button type="button" className="btn" disabled={busy} onClick={() => void call(`/${device.id}`, 'DELETE')}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {state.log.length > 0 && (
        <details>
          <summary>What was done from a phone</summary>
          <ul className="phone-list">
            {state.log.slice(0, 30).map((item) => (
              <li key={item.at + item.what}>
                <span>
                  {item.what}
                  <small>
                    {item.device}, {new Date(item.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
