import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import type { PhoneState } from '../../shared/phone';
import { request } from '../lib/local';
import { Plus, Smartphone } from 'lucide-react';
import { Card, Fold, Item, Items, Note, Row, Switch } from './settings/kit';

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
    <svg className="st-pair-square" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Point your phone’s camera here" shapeRendering="crispEdges">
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
  if (!state) return error ? <Card title="Phone"><Note tone="bad" role="alert">{error}</Note></Card> : null;
  const [address] = state.addresses;
  return (
    <>
      <Card title="Your phone" icon={Smartphone}>
        <Switch
          label="Use U1 from your phone"
          hint="Read chats, ask, and approve work from a phone on the same Wi-Fi. This computer must be awake with U1 AI open. Use it only on a network that you trust."
          checked={state.on}
          disabled={busy}
          onChange={(on) => void call('', 'POST', { on })}
        />
        {!state.on && !state.devices.length && (
          <ol className="st-steps" aria-label="How it works">
            <li>
              <b>Switch it on</b>
              <small>U1 opens a private page on this computer for your Wi-Fi.</small>
            </li>
            <li>
              <b>Point your camera</b>
              <small>Scan the square that U1 shows, or type its short code.</small>
            </li>
            <li>
              <b>Ask and approve</b>
              <small>Read your chats and say yes to work from the sofa.</small>
            </li>
          </ol>
        )}
        {(error || state.problem) && <Note tone="bad" role="alert">{error || state.problem}</Note>}
        {state.on && !address && <Note>This computer is not on a home or office network right now.</Note>}
        {state.on && state.certificateFingerprint && (
          <div className="st-pair-text">
            <p><b>Native Android companion</b></p>
            <small>Enter one of these addresses, the new eight-digit code, and the exact SHA-256 certificate fingerprint below. Read it directly from this computer. Never accept a changed fingerprint without checking this screen and re-pairing.</small>
            {state.addresses.map((url) => <small key={url}>{url}</small>)}
            <code style={{ overflowWrap: 'anywhere', userSelect: 'text' }}>{state.certificateFingerprint}</code>
            <button type="button" className="btn quiet" onClick={() => { void navigator.clipboard.writeText(state.certificateFingerprint!).catch(() => setError('Copy was unavailable. Select the fingerprint and copy it manually.')); }}>Copy fingerprint</button>
          </div>
        )}
        {state.on && address && !state.code && (
          <Row as="div" label="Add a phone" hint="Shows a code and a square for the phone's camera.">
            <button type="button" className="btn primary" disabled={busy} onClick={() => void call('/code', 'POST', {})}>
              <Plus aria-hidden="true" />
              Add a phone
            </button>
          </Row>
        )}
        {state.on && state.code && address && (
          <div className="st-pair">
            <Square text={`${address}/#${state.code.text}`} />
            <div className="st-pair-text">
              <p>
                Point the phone’s camera at the square, or open <b>{address}</b> and type this code:
              </p>
              <strong className="st-pair-code num">{state.code.text.replace(/(\d{4})/, '$1 ')}</strong>
              <small>
                The phone warns once that the connection is not private, because no company has signed this computer’s certificate. Choose to open the page anyway. The code works until {new Date(state.code.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.
              </small>
              {state.addresses.length > 1 && <small>If that address doesn’t open, try {state.addresses.slice(1).join(' or ')}.</small>}
            </div>
          </div>
        )}
      </Card>
      {(state.devices.length > 0 || state.log.length > 0) && (
        <Card title="Paired phones">
          {!state.devices.length && <Note>No phone is paired now.</Note>}
          {state.devices.length > 0 && <Items>
            {state.devices.map((device) => (
              <Item key={device.id} icon={<Smartphone />} title={device.name} note={`Last used ${new Date(device.seenAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`}>
                <button type="button" className="btn quiet" disabled={busy} onClick={() => void call(`/${device.id}`, 'DELETE')}>
                  Remove
                </button>
              </Item>
            ))}
          </Items>}
          {state.log.length > 0 && (
            <Fold title="What was done from a phone" count={state.log.length}>
              <Items>
                {state.log.slice(0, 30).map((item) => (
                  <Item key={item.at + item.what} title={item.what} note={`${item.device}, ${new Date(item.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`} />
                ))}
              </Items>
            </Fold>
          )}
        </Card>
      )}
    </>
  );
}
