import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';

/** Every place in the shown chat that has these words, also when they run over bold text or links. */
function findRanges(wanted: string): Range[] {
  const ranges: Range[] = [];
  if (!wanted) return ranges;
  for (const turn of document.querySelectorAll('main .turn')) {
    const walker = document.createTreeWalker(turn, NodeFilter.SHOW_TEXT, (node) => (node.parentElement?.closest('button, select, .sr-only') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    const nodes: Array<{ node: Text; start: number }> = [];
    let text = '';
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      nodes.push({ node, start: text.length });
      // Lower case can change the length of a few letters, and then the places would be wrong.
      const lower = node.data.toLowerCase();
      text += lower.length === node.data.length ? lower : node.data;
    }
    const place = (at: number, end: boolean) => {
      const item = nodes.findLast(({ start }) => (end ? start < at : start <= at))!;
      return [item.node, at - item.start] as const;
    };
    for (let at = text.indexOf(wanted); at >= 0 && ranges.length < 2000; at = text.indexOf(wanted, at + wanted.length)) {
      const range = document.createRange();
      range.setStart(...place(at, false));
      range.setEnd(...place(at + wanted.length, true));
      ranges.push(range);
    }
  }
  return ranges;
}

/** Finds words in the open chat and marks them. */
export function FindInChat({ version, onClose }: { version: unknown; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Range[]>([]);
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const wanted = query.toLowerCase();
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = findRanges(wanted);
      setFound(next);
      setIndex((old) => Math.min(old, Math.max(0, next.length - 1)));
    }, 80);
    return () => window.clearTimeout(timer);
  }, [wanted, version]);
  useEffect(() => {
    if (!('highlights' in CSS)) return;
    CSS.highlights.set('found', new Highlight(...found));
    if (found[index]) CSS.highlights.set('found-here', new Highlight(found[index]));
    else CSS.highlights.delete('found-here');
    return () => {
      CSS.highlights.delete('found');
      CSS.highlights.delete('found-here');
    };
  }, [found, index]);
  const show = (range?: Range) => range?.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  // Goes to the first place when the words change, not each time an answer grows.
  const shownFor = useRef('');
  useEffect(() => {
    if (!found.length || shownFor.current === wanted) return;
    shownFor.current = wanted;
    show(found[0]);
  }, [found, wanted]);
  const step = (by: number) => {
    if (!found.length) return;
    const next = (index + by + found.length) % found.length;
    setIndex(next);
    show(found[next]);
  };
  useEffect(() => {
    const again = () => input.current?.select();
    window.addEventListener('u1:find', again);
    return () => window.removeEventListener('u1:find', again);
  }, []);
  return (
    <motion.form
      className="chat-find"
      role="search"
      initial={{ opacity: 0, y: -8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 520, damping: 36 }}
      onSubmit={(event) => {
        event.preventDefault();
        step(1);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
        if (event.key === 'Enter' && event.shiftKey) {
          event.preventDefault();
          step(-1);
        }
      }}
    >
      <Search aria-hidden="true" />
      <input
        ref={input}
        autoFocus
        aria-label="Find in this chat"
        placeholder="Find in this chat"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setIndex(0);
        }}
      />
      <small role="status" className="num">{query && (found.length ? `${index + 1} of ${found.length}` : 'Nothing')}</small>
      <button type="button" aria-label="Previous" title="Previous (⇧⏎)" disabled={!found.length} onClick={() => step(-1)}>
        <ChevronUp />
      </button>
      <button type="submit" aria-label="Next" title="Next (⏎)" disabled={!found.length}>
        <ChevronDown />
      </button>
      <button type="button" aria-label="Close" title="Close (esc)" onClick={onClose}>
        <X />
      </button>
    </motion.form>
  );
}
