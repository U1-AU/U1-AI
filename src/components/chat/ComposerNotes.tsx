import { AnimatePresence, motion } from 'framer-motion';
import { Eye, Thermometer, X, Zap } from 'lucide-react';

const slide = { initial: { opacity: 0, height: 0 }, animate: { opacity: 1, height: 'auto' }, exit: { opacity: 0, height: 0 }, transition: { type: 'spring', stiffness: 420, damping: 36 } } as const;

/** A picture is attached, but the chosen model can't see pictures. */
export function VisionNote({ show, model, alternative, onSwitch }: { show: boolean; model: string; alternative?: string; onSwitch?: (model: string) => void }) {
  return (
    <AnimatePresence>
      {show && alternative && (
        <motion.div className="chat-hint" data-tone="ember" {...slide}>
          <div>
            <Eye aria-hidden="true" />
            <span>
              <b>{model}</b> reads only text. Switch to <b>{alternative}</b> so it can see this picture.
            </span>
            {onSwitch && (
              <button type="button" className="btn" onClick={() => onSwitch(alternative)}>
                Switch
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** A large model on battery or a slowed processor may take a while to start. */
export function ThermalNote({ show, model, battery, cpuSpeedLimit, smaller, onSwitch }: { show: boolean; model: string; battery: boolean; cpuSpeedLimit?: number; smaller?: string; onSwitch?: (model: string) => void }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div className="chat-hint" data-tone="ember" {...slide}>
          <div>
            <Thermometer aria-hidden="true" />
            <span>
              <b>{model}</b> may load slowly {battery ? 'on battery' : 'while the computer is slowed down'}
              {cpuSpeedLimit !== undefined && `, with the processor at ${cpuSpeedLimit}%`}.
            </span>
            {onSwitch && smaller && (
              <button type="button" className="btn" onClick={() => onSwitch(smaller)}>
                Use a smaller model
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** The way of working that is on for the next message. */
export function SkillBadge({ skill, onOff }: { skill?: { label: string; shortDesc: string }; onOff: () => void }) {
  return (
    <AnimatePresence>
      {skill && (
        <motion.div className="chat-skill" {...slide}>
          <span>
            <Zap aria-hidden="true" />
            <b>{skill.label}</b>
            <small>{skill.shortDesc}</small>
            <button type="button" onClick={onOff} title="Go back to normal" aria-label={`Turn off ${skill.label}`}>
              <X />
            </button>
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
