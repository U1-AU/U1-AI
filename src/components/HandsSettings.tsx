import { useEffect, useState } from 'react';
import type { AppSettings, HandsStatus, HandsUse } from '../../shared/types';
import { handsApi } from '../lib/plugins';
import { every } from '../lib/every';
import { sure } from './Sure';
import { Note, Row } from './settings/kit';

const CHOICES: Array<[HandsUse, string]> = [
  ['off', 'Off'],
  ['ask', 'Ask before each step'],
  ['full', 'Allow read-only steps'],
];
const NEVER = 'U1 always asks before opening a new site or app, clicking, typing, sending or changing anything. Read-only permission applies only to the observed page or app.';

/** Lets models use a browser of their own, and the apps on this Mac. */
export function HandsSettings({ settings, onUpdate }: { settings: AppSettings; onUpdate: (patch: Partial<AppSettings>) => Promise<void> }) {
  const [status, setStatus] = useState<HandsStatus>();
  const [error, setError] = useState('');
  const missing = settings.macUse !== 'off' && Boolean(status?.supported) && !(status?.accessibility && status.screen);
  // While a permission is missing, look whether the person has given it in System Settings.
  useEffect(() => {
    const look = () => handsApi.status().then(setStatus, () => {});
    void look();
    return missing ? every(look, 3000) : undefined;
  }, [missing, settings.macUse]);
  const open = async (what: Parameters<typeof handsApi.open>[0]) => {
    setError('');
    try {
      setStatus(await handsApi.open(what));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  const forget = async () => {
    if (await sure('Sign U1’s browser out everywhere?', 'Sign out', 'This removes the sign-ins, cookies and history of U1’s own browser. Your other browsers stay as they are.')) await open('forget');
  };
  const choice = (key: 'browserUse' | 'macUse', label: string) => (
    <select className="st-select" aria-label={label} value={settings[key]} onChange={(event) => void onUpdate({ [key]: event.target.value as HandsUse })}>
      {CHOICES.map(([id, name]) => (
        <option key={id} value={id} disabled={key === 'macUse' && id !== 'off' && status?.ready && !status.supported}>
          {name}
        </option>
      ))}
    </select>
  );
  const away = status && !status.ready;
  return (
    <>
      <Row
        as="div"
        label="Browser access"
        hint={
          <>
            U1 uses its own visible browser, with your approval for actions. It shares sign-ins across ordinary chats, not isolated projects. Page text may go to your chosen model; screenshots need separate cloud permission. Sign in there yourself: U1 never types passwords or card numbers. {settings.browserUse === 'full' && NEVER}
            {settings.browserUse !== 'off' && !settings.blockOutside && !away && (
              <span className="st-links">
                <button type="button" className="link" onClick={() => void open('browser')}>
                  Open its browser to sign in
                </button>
                <button type="button" className="link" onClick={() => void forget()}>
                  Sign out everywhere
                </button>
              </span>
            )}
          </>
        }
      >
        {choice('browserUse', 'Browser access')}
      </Row>
      <Row
        as="div"
        label="Computer access"
        hint={
          <>
            On macOS, U1 can read the active app, click and type with your approval. A sign stays on screen while it does, and Control+Escape stops it. It waits while you move the mouse. {settings.macUse === 'full' && NEVER}
            {missing && (
              <span className="st-links">
                {!status?.accessibility && (
                  <button type="button" className="link" onClick={() => void open('accessibility')}>
                    Allow clicking and typing
                  </button>
                )}
                {!status?.screen && (
                  <button type="button" className="link" onClick={() => void open('screen')}>
                    Allow seeing the screen
                  </button>
                )}
              </span>
            )}
            {missing && <span className="st-hint-line">macOS asks for these once. After an update of U1 AI, it may ask again.</span>}
            {status?.ready && !status.supported && <span className="st-hint-line">Native desktop control is unavailable on this platform. Browser access is separate.</span>}
          </>
        }
      >
        {choice('macUse', 'Computer access')}
      </Row>
      {settings.blockOutside && <Note>Browser and computer access are paused while outside connections are blocked. They also pause in local-only or isolated projects.</Note>}
      {(settings.browserUse !== 'off' || settings.macUse !== 'off') && status?.ready && <Note><button type="button" className="link" onClick={() => void open('stop')}>Stop current browser or computer activity</button>. Set access to Off to revoke future permission. Stop cannot undo an action that already began.</Note>}
      {away && (settings.browserUse !== 'off' || settings.macUse !== 'off') && <Note>Both work only while the U1 AI app is open. This page is open somewhere else.</Note>}
      {error && <Note tone="bad" role="alert">{error}</Note>}
    </>
  );
}
