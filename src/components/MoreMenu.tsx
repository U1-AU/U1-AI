import { useEffect, useRef, useState } from 'react';
import { Ellipsis, type LucideIcon } from 'lucide-react';

export interface MenuItem {
  icon: LucideIcon;
  label: string;
  run: () => void;
}

/** Less common actions behind three dots. */
export function MoreMenu({ items, label = 'More' }: { items: MenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const away = (event: PointerEvent) => !box.current?.contains(event.target as Node) && setOpen(false);
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  if (!items.length) return null;
  const close = () => {
    setOpen(false);
    box.current?.querySelector<HTMLElement>('button')?.focus();
  };
  return (
    <span
      ref={box}
      className="chat-more"
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === 'Escape') {
          event.stopPropagation();
          close();
        }
        const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        event.preventDefault();
        const all = [...box.current!.querySelectorAll<HTMLElement>('[role=menuitem]')];
        all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length].focus();
      }}
    >
      <button
        type="button"
        className="chat-act"
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          setUp(window.innerHeight - event.currentTarget.getBoundingClientRect().bottom < items.length * 38 + 150);
          setOpen(!open);
        }}
      >
        <Ellipsis />
      </button>
      {open && (
        <span role="menu" className="chat-pop" data-up={up}>
          {items.map(({ icon: Icon, label: name, run }) => (
            <button
              key={name}
              type="button"
              role="menuitem"
              onClick={() => {
                close();
                run();
              }}
            >
              <Icon /> {name}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
