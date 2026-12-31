import { motion } from 'framer-motion';
import { ChartNoAxesCombined, Code2, Lightbulb, PenLine, Telescope, type LucideIcon } from 'lucide-react';

const STARTERS: Array<[LucideIcon, string, string]> = [
  [Code2, 'Build something', 'Help me build '],
  [PenLine, 'Write a draft', 'Help me draft '],
  [Lightbulb, 'Brainstorm', 'Brainstorm ideas for '],
  [ChartNoAxesCombined, 'Find patterns', 'Analyze the following and identify key patterns: '],
  [Telescope, 'Look into it', 'Research the following question and identify gaps in the evidence: '],
];

/** Ways to begin, under an empty message box. Each one starts the sentence for you. */
export function Starters({ onStart }: { onStart: (prefix: string) => void }) {
  return (
    <div className="chat-starters">
      {STARTERS.map(([Icon, label, prefix], index) => (
        <motion.button
          key={label}
          type="button"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.18 + index * 0.045, type: 'spring', stiffness: 420, damping: 32 }}
          whileTap={{ scale: 0.96 }}
          onClick={() => onStart(prefix)}
        >
          <Icon aria-hidden="true" />
          {label}
        </motion.button>
      ))}
    </div>
  );
}
