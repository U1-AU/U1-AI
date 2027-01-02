import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Orbit, type Body } from './Orbit';
import { U1Logo } from './U1Logo';

/** New Chat reuses the real model system from Home, with a finite, replayable entrance. */
export function NewChatOrbit({ bodies: inventory, onUseModel, onModels }: {
  bodies: Body[];
  onUseModel: (name: string) => void;
  onModels: (tab?: 'suggested' | 'cloud') => void;
}) {
  const [replay, setReplay] = useState(0);
  const bodies = inventory.slice(0, 7);
  return <section className="new-chat-universe" aria-label="Model universe">
    <div className="universe-sky" key={replay}>
      <div className="universe-stars" aria-hidden="true" />
      <div className="universe-globe" aria-hidden="true">
        <div className="universe-meridian" />
        <div className="universe-equator" />
        <U1Logo size={42} />
      </div>
      <Orbit bodies={bodies} animationMs={bodies.length ? 8000 : 0} onPick={body => {
        if (body.percent !== undefined) onModels();
        else if (body.id.startsWith('company:')) onModels('cloud');
        else onUseModel(body.id);
      }} />
    </div>
    <div className="universe-caption">
      <span>{bodies.length ? 'Your model universe' : 'Your AI workspace'}</span>
      <button type="button" className="universe-control" onClick={() => onModels()}>{bodies.length ? 'All models' : 'Choose models'}</button>
      <button type="button" className="universe-control" aria-label="Replay model orbit" onClick={() => setReplay(value => value + 1)}><RotateCcw size={14} /></button>
    </div>
  </section>;
}
