import { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { recordSpeech, type Recording } from '../lib/wake';

declare global {
  interface Window {
    /** The app starts and ends dictation through this. See electron/dictation.cjs. */
    u1Dictation?: { start(): Promise<void>; finish(): Promise<string>; say(text: string): void };
  }
}

const BARS = 22;

/** The strip that shows while U1 writes down what you say, for the app that you are in. */
export function Dictation() {
  const [stage, setStage] = useState<'opening' | 'listening' | 'writing' | 'said'>('opening');
  const [said, setSaid] = useState('');
  const bars = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    document.documentElement.classList.add('dictation-page');
    let recording: Recording | undefined;
    const levels = Array.from({ length: BARS }, () => 0);
    window.u1Dictation = {
      async start() {
        recording = await recordSpeech((level) => {
          levels.push(Math.min(1, level * 9));
          levels.shift();
          bars.current?.childNodes.forEach((bar, index) => (bar as HTMLElement).style.setProperty('--level', levels[index].toFixed(2)));
        });
        setStage('listening');
      },
      async finish() {
        setStage('writing');
        return (await recording?.finish()) ?? '';
      },
      say(text) {
        setSaid(text);
        setStage('said');
      },
    };
    return () => {
      recording?.stop();
      delete window.u1Dictation;
    };
  }, []);
  const tell = (what: 'finish' | 'cancel') => location.assign(`u1dictation:${what}`);
  return (
    <main className="dictation" data-stage={stage} role="status">
      {stage === 'said' ? <p>{said}</p> : <b>{{ opening: 'Opening the microphone', listening: 'Listening', writing: 'Writing it down' }[stage]}</b>}
      {stage !== 'said' && (
        <span className="dictation-bars" ref={bars} aria-hidden="true">
          {Array.from({ length: BARS }, (_, index) => (
            <i key={index} style={{ "--at": index * 40 } as React.CSSProperties} />
          ))}
        </span>
      )}
      {stage === 'listening' && (
        <button type="button" data-main aria-label="Finish and write it" title="Finish (Option+Shift+Space)" onClick={() => tell('finish')}>
          <Check />
        </button>
      )}
      <button type="button" aria-label="Close" title="Close (Escape)" onClick={() => tell('cancel')}>
        <X />
      </button>
    </main>
  );
}
