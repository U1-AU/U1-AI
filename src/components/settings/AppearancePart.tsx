import { useState } from 'react';
import { motion } from 'framer-motion';
import { Bell, Check, Moon, MonitorSmartphone, Palette, Sparkles, Volume2 } from 'lucide-react';
import type { AccentTheme, AppSettings } from '../../../shared/types';
import { notificationsOn, setNotifications } from '../../lib/notify';
import { getNotificationPrefs, saveNotificationPrefs, SOUND_CATEGORIES, type NotificationPreferences } from '../../lib/notificationPrefs';
import { sounds, stopSoundEffects } from '../../lib/sounds';
import { openWidget } from '../../lib/widget';
import { radioKeys } from '../../lib/focus';
import { Card, Row, Switch } from './kit';

const THEMES = [
  ['system', 'Match system', 'Follows your computer'],
  ['light', 'Light', 'Bright and paper-clean'],
  ['dark', 'Dark', 'Ink and glass'],
] as const;
const ACCENTS: Array<[AccentTheme, string]> = [
  ['aurora', 'Blue'],
  ['violet', 'Indigo'],
  ['emerald', 'Green'],
  ['amber', 'Amber'],
];
const SOUND_LABELS = {
  interaction: ['Interface clicks', 'Soft ticks when you press and open things.'],
  completion: ['Completed work', 'A chime when an answer or a task is done.'],
  approval: ['Approval requests', 'When U1 waits for your yes.'],
  failure: ['Errors and warnings', 'When something did not work.'],
  voice: ['Voice start and end', 'When the microphone opens and closes.'],
} as const;

/** A tiny window drawn in the colours of a theme: a sidebar, a message and the message box. */
function ThemePreview({ look }: { look: 'system' | 'light' | 'dark' }) {
  const half = (tone: 'light' | 'dark') => (
    <span className="st-theme-shot" data-tone={tone}>
      <span className="st-theme-side">
        <i />
        <i />
        <i />
      </span>
      <span className="st-theme-main">
        <i className="st-theme-bubble" />
        <i className="st-theme-reply" />
        <i className="st-theme-reply short" />
        <i className="st-theme-box" />
      </span>
    </span>
  );
  return (
    <span className="st-theme-preview" data-look={look} aria-hidden="true">
      {look === 'system' ? (
        <>
          {half('light')}
          {half('dark')}
        </>
      ) : (
        half(look)
      )}
    </span>
  );
}

const pick = <T extends string>(list: ReadonlyArray<readonly [T, ...string[]]>, value: T, index: number) => value === list[index][0] || (index === 0 && !list.some(([id]) => id === value));

/** Theme, accent, motion, notifications and sounds. */
export function AppearancePart({ settings, sound, onSound, onUpdate }: { settings: AppSettings; sound: boolean; onSound: () => void; onUpdate: (patch: Partial<AppSettings>) => Promise<void> }) {
  const [notifying, setNotifying] = useState(notificationsOn);
  const [prefs, setPrefs] = useState(getNotificationPrefs);
  const change = (patch: Partial<NotificationPreferences>) => {
    const next = saveNotificationPrefs(patch);
    setPrefs(next);
    if (next.soundVolume === 0) stopSoundEffects();
  };
  const volume = Math.round(prefs.soundVolume * 100);
  return (
    <>
      <Card title="Theme" icon={Palette}>
        <div className="st-themes" role="radiogroup" aria-label="Theme" onKeyDown={radioKeys}>
          {THEMES.map(([id, label, about], index) => {
            const on = settings.theme === id;
            return (
              <button key={id} type="button" role="radio" aria-checked={on} tabIndex={pick(THEMES, settings.theme, index) ? 0 : -1} className="st-theme" onClick={() => void onUpdate({ theme: id })}>
                <ThemePreview look={id} />
                {on && <motion.span className="st-theme-ring" layoutId="st-theme-ring" transition={{ type: 'spring', stiffness: 480, damping: 34 }} aria-hidden="true" />}
                <span className="st-theme-words">
                  <b>{label}</b>
                  <small>{about}</small>
                </span>
                <span className="st-tick" aria-hidden="true">
                  <Check />
                </span>
              </button>
            );
          })}
        </div>
        <Row as="div" label="Accent colour" hint="The colour of links, selection and focus.">
          <span className="st-accents" role="radiogroup" aria-label="Accent colour" onKeyDown={radioKeys}>
            {ACCENTS.map(([id, label], index) => {
              const on = settings.accent === id;
              return (
                <button key={id} type="button" role="radio" aria-checked={on} tabIndex={pick(ACCENTS, settings.accent, index) ? 0 : -1} aria-label={label} title={label} className="st-accent" data-accent={id} onClick={() => void onUpdate({ accent: id })}>
                  {on && <motion.span className="st-accent-ring" layoutId="st-accent-ring" transition={{ type: 'spring', stiffness: 520, damping: 32 }} />}
                  <i />
                </button>
              );
            })}
          </span>
        </Row>
      </Card>

      <Card title="Motion and contrast" icon={Sparkles}>
        <Switch label="Reduce motion" hint="Keeps visual effects still. U1 always follows your computer's reduced-motion setting too." checked={Boolean(settings.reduceMotion)} onChange={(on) => void onUpdate({ reduceMotion: on })} />
        <Switch label="High contrast" hint="Sharper text, borders and keyboard focus in both themes." checked={Boolean(settings.highContrast)} onChange={(on) => void onUpdate({ highContrast: on })} />
      </Card>

      <Card title="Notifications" icon={Bell}>
        <Switch label="Notifications" hint="Tells you when an answer is ready or needs your yes while you use another app." checked={notifying} onChange={(on) => void setNotifications(on).then(setNotifying)} />
        <Switch label="Daily briefing" hint="11 am Australia/Melbourne; saved in Inbox when U1 is running, or on same-day reopening." checked={settings.morningSummary} onChange={(on) => void onUpdate({ morningSummary: on })} />
        <Row as="div" label="Desktop widget" hint="A small window that stays on top and shows what is running.">
          <button type="button" className="btn" onClick={openWidget}>
            <MonitorSmartphone aria-hidden="true" />
            Open
          </button>
        </Row>
      </Card>

      <Card title="Sounds" icon={Volume2}>
        <Switch label="Interface sounds" hint="Short, quiet sounds that confirm what happened." checked={sound} onChange={onSound} />
        <Row label="Volume" hint="Applies to every sound U1 makes.">
          <span className="st-slider">
            <input type="range" min="0" max="100" step="5" aria-label="Sound volume" value={volume} disabled={!sound} onChange={(event) => change({ soundVolume: Number(event.target.value) / 100 })} />
            <output className="num">{volume}%</output>
          </span>
        </Row>
        {SOUND_CATEGORIES.map((category) => (
          <Switch key={category} label={SOUND_LABELS[category][0]} hint={SOUND_LABELS[category][1]} checked={prefs.soundCategories[category] !== false} disabled={!sound} onChange={(on) => change({ soundCategories: { [category]: on } })} />
        ))}
        <Row as="div" label="Preview" hint="Plays the completed-work sound at your volume, unless it is quiet hours.">
          <button type="button" className="btn" disabled={!sound} onClick={() => sounds.complete()}>
            Play
          </button>
        </Row>
      </Card>

      <Card title="Quiet hours" icon={Moon}>
        <Switch label="Quiet hours" hint="Mutes ordinary notifications and sounds during these hours, in local time." checked={prefs.quietHoursEnabled} onChange={(on) => change({ quietHoursEnabled: on })} />
        {prefs.quietHoursEnabled && (
          <>
            <Row as="div" label="From and until">
              <span className="st-times">
                <input type="time" aria-label="Quiet hours start" value={prefs.quietStart} onChange={(event) => change({ quietStart: event.target.value })} />
                <span aria-hidden="true">to</span>
                <input type="time" aria-label="Quiet hours end" value={prefs.quietEnd} onChange={(event) => change({ quietEnd: event.target.value })} />
              </span>
            </Row>
            <Switch label="Let urgent approvals through" hint="Work that waits for your yes still tells you." checked={prefs.allowUrgentInQuietHours} onChange={(on) => change({ allowUrgentInQuietHours: on })} />
          </>
        )}
      </Card>
    </>
  );
}
