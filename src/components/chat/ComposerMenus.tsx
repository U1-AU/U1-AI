import { AnimatePresence, motion } from 'framer-motion';
import { Bot, Brain, Code2, Eye, FileCode2, ImagePlus, Layers, type LucideIcon } from 'lucide-react';

export const SLASH_COMMANDS: Array<{ cmd: string; label: string; desc: string; icon: LucideIcon }> = [
  { cmd: '/canvas ', label: 'Interactive page', desc: 'Build a page or small app you can use', icon: Layers },
  { cmd: '/code ', label: 'Write code', desc: 'With a short explanation', icon: Code2 },
  { cmd: '/review ', label: 'Review code', desc: 'Find bugs and security problems', icon: Eye },
  { cmd: '/agent ', label: 'Task in this folder', desc: 'Read the files first, then suggest changes', icon: Bot },
  { cmd: '/image ', label: 'Picture', desc: 'Make a picture from a description', icon: ImagePlus },
  { cmd: '/explain ', label: 'Explain', desc: 'Step by step, with examples', icon: Brain },
];

export interface SlashItem {
  cmd: string;
  label: string;
  desc: string;
  icon: LucideIcon;
  skill?: string;
}

const rise = { initial: { opacity: 0, y: 8, scale: 0.98 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: 6, scale: 0.98 }, transition: { type: 'spring', stiffness: 520, damping: 36 } } as const;

/** The commands and skills that start with what was typed after a slash. */
export function SlashMenu({ items, index, onPick }: { items: SlashItem[]; index: number; onPick: (item: SlashItem) => void }) {
  return (
    <AnimatePresence>
      {items.length > 0 && (
        <motion.div className="chat-pop chat-suggest custom-scroll" role="listbox" aria-label="Commands" {...rise}>
          {items.map((item, idx) => {
            const Icon = item.icon;
            return (
              <button
                key={item.skill ?? item.cmd}
                ref={(node) => {
                  if (idx === index) node?.scrollIntoView({ block: 'nearest' });
                }}
                onClick={() => onPick(item)}
                type="button"
                role="option"
                aria-selected={idx === index}
              >
                <span className="chat-suggest-icon" aria-hidden="true">
                  <Icon />
                </span>
                <span className="chat-suggest-text">
                  <b>{item.label}</b>
                  <small>{item.desc}</small>
                </span>
                <code>{item.cmd.trim()}</code>
              </button>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Files of the project whose names match the word after @. */
export function FileMenu({ files, index, onPick }: { files: string[]; index: number; onPick: (file: string) => void }) {
  return (
    <AnimatePresence>
      {files.length > 0 && (
        <motion.div className="chat-pop chat-suggest custom-scroll" role="listbox" aria-label="Files" {...rise}>
          {files.map((file, idx) => (
            <button key={file} type="button" role="option" aria-selected={idx === index} onMouseDown={(event) => event.preventDefault()} onClick={() => onPick(file)}>
              <span className="chat-suggest-icon" aria-hidden="true">
                <FileCode2 />
              </span>
              <span className="chat-suggest-text">
                <b>{file.slice(file.lastIndexOf('/') + 1)}</b>
                <small>{file.slice(0, Math.max(0, file.lastIndexOf('/')))}</small>
              </span>
            </button>
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
