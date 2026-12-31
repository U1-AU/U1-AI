import { useEffect, useState } from 'react';
import type { AppSettings, HandsStatus, HandsUse } from '../../shared/types';
import { handsApi } from '../lib/plugins';
import { every } from '../lib/every';
import { sure } from './Sure';
import { Note, Row } from './settings/kit';

const CHOICES: Array<[HandsUse, string]> = [
  ['off', 'Off'],
  ['ask', 'Ask before each step'],
  ['full', 'Full access'],
];
const NEVER = 'Even with full access, U1 asks before it buys, sends, posts or deletes anything.';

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
        <option key={id} value={id}>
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
        label="Use a browser"
        hint={
          <>
            U1 opens sites, reads them, clicks and fills in forms, in a window of its own that you can watch. Sign in there yourself: U1 never types passwords or card numbers. {settings.browserUse === 'full' && NEVER}
            {settings.browserUse !== 'off' && !away && (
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
        {choice('browserUse', 'Use a browser')}
      </Row>
      <Row
        as="div"
        label="Use this Mac"
        hint={
          <>
            U1 sees your screen, clicks and types in your apps. A sign stays on screen while it does, and Control+Escape stops it. It waits while you move the mouse. {settings.macUse === 'full' && NEVER}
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
            {status?.ready && !status.supported && <span className="st-hint-line">This works on a Mac only.</span>}
          </>
        }
      >
        {choice('macUse', 'Use this Mac')}
      </Row>
      {away && (settings.browserUse !== 'off' || settings.macUse !== 'off') && <Note>Both work only while the U1 AI app is open. This page is open somewhere else.</Note>}
      {error && <Note tone="bad" role="alert">{error}</Note>}
    </>
  );
}
