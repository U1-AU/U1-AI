import { createContext, useContext, type ReactNode } from 'react';
import {
  Archive,
  BookMarked,
  BrainCircuit,
  Globe,
  HardDrive,
  type LucideIcon,
  MessageSquareText,
  Newspaper,
  Palette,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';

/** The parts of Settings. Other screens open one by name with showSettingsPart(), so these names stay. */
export const PARTS = ['Appearance', 'Brain', 'Permissions', 'Outside connections', 'Phone', 'Answers', 'Memory & Context', 'Models and news', 'Updates and improvements', 'Backup', 'System'] as const;
export type Part = (typeof PARTS)[number];

/** How each part shows in the list on the left: its icon, the line under its title, and the group it sits in. */
export const PART_INFO: Record<Part, { icon: LucideIcon; about: string; group: string }> = {
  Appearance: { icon: Palette, about: 'Theme, colour, motion, notifications and sounds.', group: 'General' },
  Brain: { icon: BrainCircuit, about: 'Profiles that set how U1 thinks, builds and remembers.', group: 'General' },
  Answers: { icon: MessageSquareText, about: 'How models think, and how long U1 waits for them.', group: 'General' },
  'Memory & Context': { icon: BookMarked, about: 'What U1 remembers, your documents, instructions and saved prompts.', group: 'Knowledge' },
  'Models and news': { icon: Newspaper, about: 'Where answers come from, and news about new models.', group: 'Knowledge' },
  Permissions: { icon: ShieldCheck, about: 'What U1 may read, run and control on this computer.', group: 'Privacy' },
  'Outside connections': { icon: Globe, about: 'Web search, downloads, cloud models and every connection U1 made.', group: 'Privacy' },
  Backup: { icon: Archive, about: 'An encrypted copy of your chats and settings.', group: 'Privacy' },
  Phone: { icon: Smartphone, about: 'Use U1 from your phone on the same network.', group: 'Devices' },
  System: { icon: HardDrive, about: 'Memory, processor, workload and protections.', group: 'Devices' },
  'Updates and improvements': { icon: RefreshCw, about: 'Updates, repairs and improvements to U1 itself.', group: 'U1' },
};
export const PART_GROUPS = ['General', 'Knowledge', 'Privacy', 'Devices', 'U1'] as const;

let wanted: Part | undefined;
const EVENT = 'u1:settings-part';
/** Shows this part, now or as soon as Settings opens. */
export function showSettingsPart(part: Part) {
  wanted = part;
  window.dispatchEvent(new Event(EVENT));
}
export function onWantedPart(show: (part: Part) => void): () => void {
  const look = () => {
    if (!wanted) return;
    show(wanted);
    wanted = undefined;
  };
  look();
  window.addEventListener(EVENT, look);
  return () => window.removeEventListener(EVENT, look);
}

export const PartContext = createContext<{ part: Part; searching: boolean }>({ part: 'Appearance', searching: false });

/** One part of Settings: a calm page with a title, one line about it, and its cards. Only the chosen one shows, or all of them during a search. */
export function SettingsPart({ name, children }: { name: Part; children: ReactNode }) {
  const { part, searching } = useContext(PartContext);
  if (!searching && part !== name) return null;
  const { icon: Icon, about } = PART_INFO[name];
  return (
    <section className="st-part" data-part={name} data-about={about} aria-labelledby={`st-part-${PARTS.indexOf(name)}`}>
      <header className="st-part-head">
        <span className="st-part-icon" aria-hidden="true">
          <Icon />
        </span>
        <div>
          <h2 id={`st-part-${PARTS.indexOf(name)}`} className="display">
            {name}
          </h2>
          <p>{about}</p>
        </div>
      </header>
      <div className="st-part-body">{children}</div>
    </section>
  );
}
