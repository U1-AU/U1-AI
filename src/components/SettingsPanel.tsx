import { Backup } from './Backup';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { notificationsOn, setNotifications } from '../lib/notify';
import { getNotificationPrefs, saveNotificationPrefs, SOUND_CATEGORIES, type NotificationPreferences } from '../lib/notificationPrefs';
import { sounds, stopSoundEffects } from '../lib/sounds';
import { openWidget } from '../lib/widget';
import type { AccentTheme, AppSettings } from '../../shared/types';
import { ConnectionLog } from './ConnectionLog';
import { AllowedCommands, SearchSettings } from './WebSettings';
import { HandsSettings } from './HandsSettings';
import { PhoneSettings } from './PhoneSettings';
import { BrainSettings } from './BrainSettings';
import { PART_GROUPS, PART_INFO, PARTS, PartContext, SettingsPart, onWantedPart, type Part } from './SettingsPart';
import { motion } from 'framer-motion';
import { Search } from 'lucide-react';
import { radioKeys } from '../lib/focus';

const THEMES = [
  ['system', 'Match system'],
  ['light', 'Light'],
  ['dark', 'Dark'],
] as const;
const ACCENTS: Array<[AccentTheme, string]> = [
  ['aurora', 'Blue'],
  ['violet', 'Indigo'],
  ['emerald', 'Green'],
  ['amber', 'Amber'],
];

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="setting">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {children}
    </label>
  );
}

/** Leaves only the rows on the page that hold every word of the search. A part whose name fits stays whole. */
function useSearch(query: string) {
  const list = useRef<HTMLDivElement>(null);
  const [none, setNone] = useState(false);
  useEffect(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const fits = (text: string | null) => words.every((word) => (text ?? '').toLowerCase().includes(word));
    const look = () => {
      let found = 0;
      for (const part of list.current?.querySelectorAll<HTMLElement>('.settings-part') ?? []) {
        const whole = !words.length || fits(part.dataset.part ?? '');
        let shown = 0;
        for (const row of [...(part.querySelector('.settings-group')?.children ?? [])]) {
          const show = whole || fits(row.textContent);
          row.toggleAttribute('data-miss', !show);
          if (show) shown += 1;
        }
        part.toggleAttribute('data-miss', !whole && !shown);
        if (whole || shown) found += 1;
      }
      setNone(words.length > 0 && !found);
    };
    look();
    if (!words.length) return;
    // Some parts load what they show.
    const watch = new MutationObserver(look);
    watch.observe(list.current!, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [query]);
  return { list, none };
}

export function SettingsPanel({
  settings,
  sound,
  onSound,
  onUpdate,
  assistant,
  upkeep,
  children,
}: {
  settings: AppSettings;
  sound: boolean;
  onSound: () => void;
  onUpdate: (patch: Partial<AppSettings>) => Promise<void>;
  /** Memory, documents, prompts and the engine */
  assistant: ReactNode;
  /** Updates, repairs and improvements of U1 itself */
  upkeep: ReactNode;
  /** Hardware, speed and protection checks */
  children: ReactNode;
}) {
  const [part, setPart] = useState<Part>('Appearance');
  const [query, setQuery] = useState('');
  const { list, none } = useSearch(query.trim());
  const page = useRef<HTMLDivElement>(null);
  const show = (next: Part) => {
    setQuery('');
    setPart(next);
    if (page.current) page.current.scrollTop = 0;
  };
  useEffect(() => onWantedPart(show), []);
  const [notifying, setNotifying] = useState(notificationsOn);
  const [notificationPrefs, setNotificationPrefs] = useState(getNotificationPrefs);
  const updateNotificationPrefs = (patch: Partial<NotificationPreferences>) => {
    const next = saveNotificationPrefs(patch);
    setNotificationPrefs(next);
    if (next.soundVolume === 0) stopSoundEffects();
  };
  const soundLabels = { interaction: 'Interface clicks', completion: 'Completed work', approval: 'Approval requests', failure: 'Errors and warnings', voice: 'Voice start and end' };
  const toggle = (key: 'askBeforeRead' | 'commandSandbox' | 'enableThinking' | 'blockOutside' | 'wakeWord' | 'screenLook' | 'screenToCloud') => (
    <input
      type="checkbox"
      role="switch"
      checked={settings[key]}
      onChange={(event) => void onUpdate({ [key]: event.target.checked })}
    />
  );
  return (
    <PartContext.Provider value={{ part, searching: Boolean(query.trim()) }}>
    <div className="settings custom-scroll" ref={page}>
      <nav aria-label="Settings">
        <label className="settings-search">
          <Search aria-hidden="true" />
          <input type="search" aria-label="Search settings" placeholder="Search settings" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        {PART_GROUPS.map((group) => (
          <div key={group} className="settings-nav-group" role="group" aria-label={group}>
            <span className="settings-nav-label">{group}</span>
            {PARTS.filter((name) => PART_INFO[name].group === group).map((name) => {
              const Icon = PART_INFO[name].icon;
              const current = !query.trim() && part === name;
              return (
                <button key={name} type="button" aria-current={current || undefined} onClick={() => show(name)}>
                  {current && <motion.i layoutId="settings-here" transition={{ type: 'spring', stiffness: 480, damping: 36 }} />}
                  <Icon aria-hidden="true" />
                  <span>{name}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="settings-parts" ref={list}>
      <SettingsPart name="Appearance">
      <div className="setting setting-wide">
        <span>
          Theme
          <small>Light, dark, or the same as your Mac.</small>
        </span>
        <div className="theme-tiles" role="radiogroup" aria-label="Theme" onKeyDown={radioKeys}>
          {THEMES.map(([id, label], index) => (
            <button key={id} type="button" role="radio" aria-checked={settings.theme === id} tabIndex={settings.theme === id || (index === 0 && !THEMES.some(([theme]) => theme === settings.theme)) ? 0 : -1} className="theme-tile" data-look={id} onClick={() => void onUpdate({ theme: id })}>
              <span className="theme-preview" aria-hidden="true"><i /><i /><i /></span>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="setting">
        <span>
          Accent colour
          <small>The colour of links, selection and focus.</small>
        </span>
        <div className="swatches" role="radiogroup" aria-label="Accent colour" onKeyDown={radioKeys}>
          {ACCENTS.map(([id, label], index) => (
            <button key={id} type="button" role="radio" aria-checked={settings.accent === id} tabIndex={settings.accent === id || (index === 0 && !ACCENTS.some(([accent]) => accent === settings.accent)) ? 0 : -1} aria-label={label} title={label} className="swatch" data-accent={id} onClick={() => void onUpdate({ accent: id })} />
          ))}
        </div>
      </div>
      <Row label="Reduce motion" hint="Keep visual effects still. Always respects your Mac's reduced-motion setting.">
        <input type="checkbox" role="switch" checked={Boolean(settings.reduceMotion)} onChange={(event) => void onUpdate({ reduceMotion: event.target.checked })} />
      </Row>
      <Row label="High contrast" hint="Sharper text, borders and keyboard focus in both light and dark themes.">
        <input type="checkbox" role="switch" checked={Boolean(settings.highContrast)} onChange={(event) => void onUpdate({ highContrast: event.target.checked })} />
      </Row>
      <Row label="Notifications" hint="Tells you when an answer is ready or needs your approval while you use another app.">
        <input
          type="checkbox"
          role="switch"
          checked={notifying}
          onChange={(event) => void setNotifications(event.target.checked).then(setNotifying)}
        />
      </Row>
      <Row label="Morning summary" hint="Shows a daily summary of completed tasks and pending approvals on launch.">
        <input type="checkbox" role="switch" checked={settings.morningSummary} onChange={(event) => void onUpdate({ morningSummary: event.target.checked })} />
      </Row>
      <Row label="Desktop widget" hint="A small window that stays on top and shows what is running.">
        <button type="button" className="btn" onClick={openWidget}>
          Open
        </button>
      </Row>
      <Row label="Interface sounds">
        <input type="checkbox" role="switch" checked={sound} onChange={onSound} />
      </Row>
      <Row label="Sound volume" hint={`${Math.round(notificationPrefs.soundVolume * 100)}%`}>
        <input type="range" min="0" max="100" step="5" aria-label="Sound volume" value={Math.round(notificationPrefs.soundVolume * 100)} onChange={event => updateNotificationPrefs({ soundVolume: Number(event.target.value) / 100 })} disabled={!sound} />
      </Row>
      {SOUND_CATEGORIES.map(category => (
        <Row key={category} label={soundLabels[category]}>
          <input type="checkbox" role="switch" checked={notificationPrefs.soundCategories[category] !== false} disabled={!sound} onChange={event => updateNotificationPrefs({ soundCategories: { [category]: event.target.checked } })} />
        </Row>
      ))}
      <Row label="Preview sound" hint="Uses your current volume, quiet hours and completed-work sound setting.">
        <button type="button" className="btn" disabled={!sound} onClick={() => sounds.complete()}>Play</button>
      </Row>
      <Row label="Quiet hours" hint="Mute ordinary notifications and sounds during this window, using local time.">
        <input type="checkbox" role="switch" checked={notificationPrefs.quietHoursEnabled} onChange={event => updateNotificationPrefs({ quietHoursEnabled: event.target.checked })} />
      </Row>
      {notificationPrefs.quietHoursEnabled && <>
        <Row label="Quiet hours start">
          <input type="time" value={notificationPrefs.quietStart} onChange={event => updateNotificationPrefs({ quietStart: event.target.value })} />
        </Row>
        <Row label="Quiet hours end">
          <input type="time" value={notificationPrefs.quietEnd} onChange={event => updateNotificationPrefs({ quietEnd: event.target.value })} />
        </Row>
        <Row label="Allow urgent approvals in quiet hours">
          <input type="checkbox" role="switch" checked={notificationPrefs.allowUrgentInQuietHours} onChange={event => updateNotificationPrefs({ allowUrgentInQuietHours: event.target.checked })} />
        </Row>
      </>}

      </SettingsPart>
      <SettingsPart name="Permissions">
      <Row label="Limit commands to the project folder" hint="On a Mac, commands can't change other files or read saved keys.">
        {toggle('commandSandbox')}
      </Row>
      <Row label="Ask before reading files" hint="Also prompts for confirmation before searching the web.">
        {toggle('askBeforeRead')}
      </Row>
      <AllowedCommands />
      <Row label="Listen for “Hey U1”" hint="Keeps the microphone on while U1 AI is open. Your words are written down on this Mac, and everything that doesn’t start with “Hey U1” is thrown away. A sign stays on screen while it listens.">
        {toggle('wakeWord')}
      </Row>
      <Row label="Dictate into any app" hint="Press Option+Shift+Space, talk, and press it again. Your words are written down on this Mac and put where you are typing. The microphone is only on in between.">
        <kbd>⌥⇧ Space</kbd>
      </Row>
      <Row label="Screen capture in chat" hint="Adds screen capture to the + menu in chats. Choose a screen or window each time to attach a snapshot to your message.">
        {toggle('screenLook')}
      </Row>
      <HandsSettings settings={settings} onUpdate={onUpdate} />
      {(settings.screenLook || settings.macUse !== 'off') && (
        <Row label="Cloud models may see my screen" hint="Off: pictures of your screen only go to models on this Mac. What an answer says about them stays in the chat.">
          {toggle('screenToCloud')}
        </Row>
      )}

      </SettingsPart>
      <SettingsPart name="Outside connections">
      <Row
        label="Block outside connections"
        hint="Stops searches, downloads, updates, cloud models and connectors. Commands run without a network. An app you preview, or a connector on this computer, can still go online by itself."
      >
        {toggle('blockOutside')}
      </Row>
      <SearchSettings />
      <ConnectionLog />

      </SettingsPart>
      <SettingsPart name="Brain">
      <BrainSettings settings={settings} onUpdate={onUpdate} />

      </SettingsPart>
      <SettingsPart name="Phone">
      <PhoneSettings />

      </SettingsPart>
      <SettingsPart name="Answers">
      <Row label="Think before answering" hint="For models that can. At medium effort, a model on this Mac thinks only when a question needs it. On a Mac without an Apple chip, only when you ask it to think.">
        {toggle('enableThinking')}
      </Row>
      <Row label="Answers at the same time" hint="Custom maximum for chats using the same model. A workload profile may cap it further.">
        <select
          value={settings.maxParallelTurns}
          onChange={(e) => void onUpdate({ maxParallelTurns: Number(e.target.value) })}
        >
          {[1, 2, 3, 4].map((count) => (
            <option key={count}>{count}</option>
          ))}
        </select>
      </Row>
      <Row label="Wait for a command" hint="Longer-running commands continue in the background while progress is monitored.">
        <select
          value={settings.commandTimeoutSec}
          onChange={(e) => void onUpdate({ commandTimeoutSec: Number(e.target.value) })}
        >
          {[...new Set([30, 60, 120, 300, settings.commandTimeoutSec])]
            .sort((a, b) => a - b)
            .map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds < 120 ? `${seconds} seconds` : `${seconds / 60} minutes`}
              </option>
            ))}
        </select>
      </Row>

      </SettingsPart>
      {assistant}
      <SettingsPart name="Updates and improvements">
      {upkeep}

      </SettingsPart>
      <SettingsPart name="Backup">
      <Backup />

      </SettingsPart>
      <SettingsPart name="System">
      {children}
      </SettingsPart>
      {none && <p className="muted">No setting has these words. Try a shorter one.</p>}
      </div>
    </div>
    </PartContext.Provider>
  );
}
