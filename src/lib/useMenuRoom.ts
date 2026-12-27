import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

/** Opens a menu on the side with the most room, and keeps all of it on the screen. */
export function useMenuRoom(open: boolean) {
  const anchor = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const place = () => {
      const box = anchor.current!.getBoundingClientRect();
      const limits = anchor.current!.closest('main')?.getBoundingClientRect() ?? document.documentElement.getBoundingClientRect();
      const above = box.top - limits.top - 16;
      const below = window.innerHeight - box.bottom - 16;
      const up = above > 420 || above >= below;
      setStyle({ maxHeight: Math.min(560, up ? above : below), ...(up ? { bottom: box.height + 6, top: 'auto' } : { top: box.height + 6, bottom: 'auto' }) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);
  return { anchor, style };
}
