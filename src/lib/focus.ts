import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Arrow keys, Home and End move the keyboard between the items of a menu, a row of reactions or a radio group. */
export function moveBetween(event: ReactKeyboardEvent, items: HTMLElement[], keys: 'vertical' | 'horizontal' | 'both' = 'vertical'): HTMLElement | undefined {
  const back = keys === 'horizontal' ? ['ArrowLeft'] : keys === 'vertical' ? ['ArrowUp'] : ['ArrowUp', 'ArrowLeft'];
  const forward = keys === 'horizontal' ? ['ArrowRight'] : keys === 'vertical' ? ['ArrowDown'] : ['ArrowDown', 'ArrowRight'];
  if (!items.length) return;
  const at = items.indexOf(document.activeElement as HTMLElement);
  let next: number;
  if (forward.includes(event.key)) next = (at + 1) % items.length;
  else if (back.includes(event.key)) next = (at - 1 + items.length) % items.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = items.length - 1;
  else return;
  event.preventDefault();
  items[next]?.focus();
  return items[next];
}

/** In a radio group made of buttons, the arrows move to the next choice and pick it, as native radio buttons do. */
export function radioKeys(event: ReactKeyboardEvent<HTMLElement>) {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([disabled])')];
  moveBetween(event, items, 'both')?.click();
}

/** Tab and Shift Tab go round the dialog instead of leaving it. */
export function keepFocusIn(event: KeyboardEvent | ReactKeyboardEvent, box: HTMLElement | null) {
  if (event.key !== 'Tab' || !box) return;
  const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => item.offsetParent !== null || item === document.activeElement);
  if (!items.length) {
    event.preventDefault();
    box.focus();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const now = document.activeElement as HTMLElement | null;
  if (event.shiftKey && (now === first || !box.contains(now))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (now === last || !box.contains(now))) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * While `open`, remembers what had the keyboard; when it closes, gives the keyboard back,
 * unless something else has already taken it (such as a command that focuses the message box).
 */
export function useReturnFocus(open: boolean, box?: RefObject<HTMLElement | null>) {
  const before = useRef<HTMLElement | null>(null);
  const pending = useRef<number | undefined>(undefined);
  // Read during render, before the dialog's own autofocus moves the keyboard.
  if (open && !before.current) before.current = document.activeElement as HTMLElement | null;
  useEffect(() => {
    if (!open) return;
    window.clearTimeout(pending.current);
    return () => {
      // A moment later, so a remount (as in development) does not count as closing.
      pending.current = window.setTimeout(() => {
        const target = before.current;
        before.current = null;
        const now = document.activeElement;
        const lost = !now || now === document.body || Boolean(box?.current?.contains(now));
        if (lost && target?.isConnected) target.focus({ preventScroll: true });
      });
    };
  }, [open, box]);
}
