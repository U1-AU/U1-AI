import { useEffect, useRef, useState } from 'react';

const words = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/**
 * Leaves on the page only the rows that hold every word of the search, and counts what each part still shows.
 * A part whose name fits stays whole, and so does a card whose title fits.
 */
export function useSettingsSearch(query: string) {
  const list = useRef<HTMLDivElement>(null);
  const [none, setNone] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    const wanted = words(query);
    const fits = (text: string | null | undefined) => wanted.every((word) => (text ?? '').toLowerCase().includes(word));
    const look = () => {
      const found: Record<string, number> = {};
      for (const part of list.current?.querySelectorAll<HTMLElement>('.st-part') ?? []) {
        const name = part.dataset.part ?? '';
        const whole = !wanted.length || fits(name) || fits(part.dataset.about);
        let shown = 0;
        for (const card of part.querySelectorAll<HTMLElement>('.st-card')) {
          const head = card.querySelector(':scope > .ui-panel-head');
          const cardWhole = whole || fits(head?.textContent);
          let rows = 0;
          for (const row of card.children) {
            if (row === head) continue;
            const show = cardWhole || fits(row.textContent);
            row.toggleAttribute('data-miss', !show);
            if (show) rows += 1;
          }
          card.toggleAttribute('data-miss', !rows);
          shown += rows;
        }
        part.toggleAttribute('data-miss', !whole && !shown);
        part.toggleAttribute('data-whole', whole);
        if (whole || shown) found[name] = shown || 1;
      }
      setCounts((previous) => (JSON.stringify(previous) === JSON.stringify(found) ? previous : found));
      setNone(wanted.length > 0 && !Object.keys(found).length);
    };
    look();
    if (!wanted.length || !list.current) return;
    // Some parts load what they show after they appear.
    const watch = new MutationObserver(look);
    watch.observe(list.current, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [query]);
  return { list, none, counts };
}
