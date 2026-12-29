import { createContext, useContext, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import {
  Archive,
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
  BookMarked,
} from 'lucide-react';

export const PARTS = ['Appearance', 'Brain', 'Permissions', 'Outside connections', 'Phone', 'Answers', 'What U1 knows', 'Models and news', 'Updates and improvements', 'Backup', 'This computer'] as const;
export type Part = (typeof PARTS)[number];

/** How each part shows in the list on the left: its icon, a line under its title, and the group it sits in. */
export const PART_INFO: Record<Part, { icon: LucideIcon; about: string; group: string }> = {
  Appearance: { icon: Palette, about: 'Theme, colour, motion, notifications and sounds.', group: 'General' },
  Answers: { icon: MessageSquareText, about: 'How models think and how long U1 waits.', group: 'General' },
  Brain: { icon: BrainCircuit, about: 'Profiles that set how U1 thinks, builds and remembers.', group: 'General' },
  'What U1 knows': { icon: BookMarked, about: 'Memory, documents, instructions and the engine.', group: 'Capabilities' },
  'Models and news': { icon: Newspaper, about: 'Which models U1 suggests, and news about them.', group: 'Capabilities' },
  Permissions: { icon: ShieldCheck, about: 'What U1 may read, run and control on this computer.', group: 'Privacy' },
  'Outside connections': { icon: Globe, about: 'Web search, downloads, cloud models and every connection U1 made.', group: 'Privacy' },
  Backup: { icon: Archive, about: 'An encrypted copy of your chats and settings.', group: 'Privacy' },
  Phone: { icon: Smartphone, about: 'Use U1 from your phone on the same network.', group: 'Devices' },
  'This computer': { icon: HardDrive, about: 'Memory, processor, workload and protections.', group: 'Devices' },
  'Updates and improvements': { icon: RefreshCw, about: 'Updates, repairs and improvements to U1 itself.', group: 'U1 AI' },
};
export const PART_GROUPS = ['General', 'Capabilities', 'Privacy', 'Devices', 'U1 AI'] as const;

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

/** One part of Settings. Only the chosen one is on the page, or all of them during a search. */
export function SettingsPart({ name, children }: { name: Part; children: ReactNode }) {
  const { part, searching } = useContext(PartContext);
  if (!searching && part !== name) return null;
  const { icon: Icon, about } = PART_INFO[name];
  return (
    <motion.section
      className="settings-part"
      data-part={name}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 34 }}
    >
      <header className="settings-part-head">
        <span className="settings-part-icon" aria-hidden="true"><Icon /></span>
        <span>
          <h3>{name}</h3>
          <p>{about}</p>
        </span>
      </header>
      <div className="settings-group">{children}</div>
    </motion.section>
  );
}
