import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCheck, Globe, Image, Lightbulb, Monitor, Paperclip, Plus, Settings2, Telescope, Volume2, X, type LucideIcon } from 'lucide-react';
import type { ContextLimit, Skill } from '../../shared/types';
import { useMenuRoom } from '../lib/useMenuRoom';
import { getSuperpower, SUPERPOWERS, type SuperpowerGroup } from '../lib/superpowers';

const LENGTHS: Array<[ContextLimit, string]> = [
  [0, 'Best fit for this computer'],
  [4096, 'About 3,000 words, fastest'],
  [8192, 'About 6,000 words'],
  [16384, 'About 12,000 words'],
  [32768, 'About 24,000 words, slower'],
  [65536, 'About 48,000 words, needs a lot of memory'],
  [131072, 'About 96,000 words, needs the most memory'],
];
const GROUPS: Array<[SuperpowerGroup, string]> = [
  ['everyday', 'Everyday'],
  ['core', 'Think and build'],
  ['engineering', 'Code'],
  ['creative', 'Creative'],
  ['research', 'Documents and routines'],
];

export interface ComposerOptionsProps {
  /** With a short name, it also shows in the message box while it is on */
  toggles: Array<{ label: string; short?: string; hint: string; on: boolean; onToggle: () => void }>;
  skill: string | null;
  onSkill: (id: string | null) => void;
  /** Skills that the person made */
  ownSkills: Skill[];
  contextLimit: ContextLimit;
  /** The model's own limit when it runs in the cloud. Null when the company doesn't say */
  cloudLimit?: number | null;
  /** The size that the last answer used, when U1 picks it */
  usedLimit?: number;
  contextUsed: number;
  onContextLimit: (limit: ContextLimit) => void;
  /** Missing while the chat is too short to shorten */
  onShorten?: () => void;
  shortening: boolean;
}

/** An icon for each switch, found by its first word, so the menu reads at a glance */
const ICONS: Array<[RegExp, LucideIcon]> = [
  [/search the web/i, Globe],
  [/research/i, Telescope],
  [/picture/i, Image],
  [/twice|check/i, CheckCheck],
  [/next step|suggest/i, Lightbulb],
  [/aloud|read/i, Volume2],
  [/screen/i, Monitor],
];
const iconFor = (label: string) => ICONS.find(([pattern]) => pattern.test(label))?.[1] ?? Settings2;

/** Everything that changes how the next answer is made, in one menu beside the model. */
export function ComposerOptions({ onAttach, children, ...props }: ComposerOptionsProps & { onAttach: () => void; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const plus = useRef<HTMLButtonElement>(null);
  const { anchor, style } = useMenuRoom(open);
  const cloud = props.cloudLimit !== undefined;
  const limit = cloud ? props.cloudLimit : props.contextLimit || props.usedLimit;
  const left = limit ? Math.max(0, 100 - Math.round((props.contextUsed / limit) * 100)) : null;
  // The ring fills by a custom property, so the look stays in the sheet.
  const meter = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    meter.current?.style.setProperty('--p', String(left ?? 0));
  }, [left]);
  return (
    <>
    <div ref={anchor} className="chat-opts" onKeyDown={(event) => {
      if (event.key !== 'Escape' || !open) return;
      // The keyboard goes back to the button that opened the menu.
      plus.current?.focus();
      setOpen(false);
    }}>
      <motion.button ref={plus} type="button" className="chat-plus" data-open={open || undefined} whileTap={{ scale: 0.88 }} transition={{ type: 'spring', stiffness: 520, damping: 26 }} aria-expanded={open} aria-label="Add files and choose options" title="Add files and choose options" onClick={() => setOpen(!open)}>
        <Plus />
      </motion.button>
      {open && (
        <>
          <button type="button" className="chat-shade" aria-label="Close menu" onClick={() => setOpen(false)} />
          <motion.div className="chat-pop chat-opts-menu custom-scroll" style={style} initial={{ opacity: 0, y: 8, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 520, damping: 36 }}>
            <button
              type="button"
              className="chat-opts-attach"
              onClick={() => {
                setOpen(false);
                onAttach();
              }}
            >
              <span className="chat-opts-icon" aria-hidden="true"><Paperclip /></span>
              <span>
                Add pictures and files
                <small>Up to six at a time</small>
              </span>
            </button>
            {props.toggles.map((item) => (
              <label key={item.label} className="chat-opts-row" title={item.hint}>
                <span className="chat-opts-icon" aria-hidden="true">{(() => { const Icon = iconFor(item.label); return <Icon />; })()}</span>
                <span>
                  {item.label}
                  <small>{item.hint}</small>
                </span>
                <input type="checkbox" role="switch" checked={item.on} onChange={item.onToggle} />
              </label>
            ))}
            <label className="chat-opts-field">
              <span>Way of working</span>
              <select value={props.skill ?? ''} onChange={(event) => props.onSkill(event.target.value || null)}>
                <option value="">Normal</option>
                {props.ownSkills.length > 0 && (
                  <optgroup label="Yours">
                    {props.ownSkills.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {GROUPS.map(([group, label]) => (
                  <optgroup key={group} label={label}>
                    {SUPERPOWERS.filter((item) => item.group === group).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              {props.skill && <small>{getSuperpower(props.skill, props.ownSkills)?.shortDesc}</small>}
            </label>
            {!cloud && <label className="chat-opts-field">
              <span>How much the model can see at once</span>
              <select value={props.contextLimit} onChange={(event) => props.onContextLimit(Number(event.target.value) as ContextLimit)}>
                {LENGTHS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>}
            {props.onShorten && (
              <button type="button" className="btn chat-opts-shorten" disabled={props.shortening} onClick={props.onShorten}>
                {props.shortening ? 'Shortening…' : 'Replace older messages with a summary'}
              </button>
            )}
          </motion.div>
        </>
      )}
    </div>
    {children}
    <AnimatePresence initial={false}>
      {props.toggles
        .filter((item) => item.on && item.short)
        .map((item) => (
          <motion.button key={item.label} type="button" className="stays chat-chip" aria-label={`${item.short} is on. Turn it off`} title={`Turn off: ${item.label}`} onClick={item.onToggle} initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.85 }} transition={{ duration: 0.16 }}>
            {item.short} <X />
          </motion.button>
        ))}
    </AnimatePresence>
    {left !== null && props.contextUsed > 0 && (
      <button
        ref={meter}
        type="button"
        className="chat-context"
        data-tone={left <= 15 ? 'bad' : left <= 40 ? 'ember' : undefined}
        title={`${props.contextUsed.toLocaleString()} of ${limit!.toLocaleString()} tokens used. When none are left, the model stops seeing the oldest messages.`}
        onClick={() => setOpen(true)}
      >
        <i aria-hidden="true" /> <span className="num">{left}%</span> left
      </button>
    )}
    </>
  );
}
