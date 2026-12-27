import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Ear, MonitorUp, X } from 'lucide-react';
import { sounds } from '../lib/sounds';
import { listenForWakeWords } from '../lib/wake';

/** Always on screen while U1 can hear or see something, with a way to stop it. */
export function Senses({
  listen,
  paused,
  screen,
  onWake,
  onStopListening,
  onStopScreen,
  onProblem,
}: {
  listen: boolean;
  /** Something else uses the microphone */
  paused: boolean;
  screen: boolean;
  onWake: (words: string) => void;
  onStopListening: () => void;
  onStopScreen: () => void;
  onProblem: (text: string) => void;
}) {
  const [hearing, setHearing] = useState(false);
  const latest = useRef({ onWake, onStopListening, onProblem });
  latest.current = { onWake, onStopListening, onProblem };
  const active = listen && !paused;
  useEffect(() => {
    if (!active) return;
    let closed = false;
    let stop: (() => void) | undefined;
    listenForWakeWords((words) => {
      sounds.voiceStart();
      latest.current.onWake(words);
    }).then(
      (end) => {
        if (closed) return end();
        stop = end;
        setHearing(true);
      },
      (error: Error) => {
        if (closed) return;
        latest.current.onProblem(error.message);
        latest.current.onStopListening();
      },
    );
    return () => {
      closed = true;
      stop?.();
      setHearing(false);
    };
  }, [active]);
  const signs = [
    ...(hearing ? [{ id: 'ear', text: 'Listening for “Hey U1”', Icon: Ear, stop: onStopListening }] : []),
    ...(screen ? [{ id: 'screen', text: 'U1 sees your screen when you send', Icon: MonitorUp, stop: onStopScreen }] : []),
  ];
  return (
    <div className="senses" role="status">
      <AnimatePresence>
        {signs.map(({ id, text, Icon, stop }) => (
          <motion.span key={id} initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
            <Icon />
            <i />
            {text}
            <button type="button" aria-label={`Stop: ${text}`} title="Stop" onClick={stop}>
              <X />
            </button>
          </motion.span>
        ))}
      </AnimatePresence>
    </div>
  );
}
