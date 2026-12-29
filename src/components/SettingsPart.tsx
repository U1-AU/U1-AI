import { createContext, useContext, type ReactNode } from 'react';

export const PARTS = ['Appearance', 'Brain', 'Permissions', 'Outside connections', 'Phone', 'Answers', 'What U1 knows', 'Models and news', 'Updates and improvements', 'Backup', 'This computer'] as const;
export type Part = (typeof PARTS)[number];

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
  return (
    <section className="settings-part" data-part={name}>
      <h3>{name}</h3>
      {children}
    </section>
  );
}
