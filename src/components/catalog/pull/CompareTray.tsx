import { AnimatePresence, motion } from 'framer-motion';
import { Scale, X } from 'lucide-react';
import { LogoTile } from '../parts';

/** The models picked for a comparison, waiting at the foot of the list until the person compares them. */
export function CompareTray({ picked, onRemove, onClear, onCompare }: { picked: Array<{ id: string; name: string; provider?: string }>; onRemove: (id: string) => void; onClear: () => void; onCompare: () => void }) {
  return (
    <AnimatePresence>
      {picked.length > 0 && (
        <motion.div
          className="cat-tray"
          role="region"
          aria-label="Models to compare"
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 460, damping: 34 }}
        >
          <span className="cat-tray-title">
            <Scale aria-hidden="true" />
            <span>
              Compare <span className="num">{picked.length}</span> of 4
            </span>
          </span>
          <ul className="cat-tray-list">
            <AnimatePresence initial={false}>
              {picked.map(({ id, name, provider }) => (
                <motion.li key={id} layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}>
                  <LogoTile of={[provider, id, name]} size="s" />
                  <span>{name}</span>
                  <button type="button" aria-label={`Remove ${name} from comparison`} onClick={() => onRemove(id)}>
                    <X />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <span className="cat-tray-actions">
            <button type="button" className="btn quiet" onClick={onClear}>
              Clear
            </button>
            <button type="button" className="btn primary" disabled={picked.length < 2} onClick={onCompare}>
              {picked.length < 2 ? 'Pick one more' : 'Compare them'}
            </button>
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
