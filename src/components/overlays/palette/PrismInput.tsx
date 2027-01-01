import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, type InputHTMLAttributes } from 'react';

/**
 * A text field whose caret is a small bar of prism light. The page's own caret is hidden and this one is drawn
 * where the selection starts; it rests solid while you type and blinks when you stop.
 */
export const PrismInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { value: string }>(function PrismInput({ className, ...props }, ref) {
  const input = useRef<HTMLInputElement>(null);
  const mirror = useRef<HTMLSpanElement>(null);
  const caret = useRef<HTMLSpanElement>(null);
  const rest = useRef<number | undefined>(undefined);
  useImperativeHandle(ref, () => input.current!);

  const place = useCallback(() => {
    const field = input.current;
    const bar = caret.current;
    if (!field || !mirror.current || !bar) return;
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    mirror.current.textContent = field.value.slice(0, start);
    const x = Math.min(field.clientWidth, Math.max(0, mirror.current.offsetWidth - field.scrollLeft));
    bar.style.setProperty('--x', `${x}px`);
    bar.dataset.shown = String(start === end && document.activeElement === field);
    // Solid while it moves, blinking again a moment after.
    bar.dataset.moving = 'true';
    window.clearTimeout(rest.current);
    rest.current = window.setTimeout(() => bar && (bar.dataset.moving = 'false'), 520);
  }, []);

  useLayoutEffect(place, [props.value, place]);
  useEffect(() => {
    document.addEventListener('selectionchange', place);
    return () => {
      document.removeEventListener('selectionchange', place);
      window.clearTimeout(rest.current);
    };
  }, [place]);

  return (
    <span className={['ov-prism-input', className].filter(Boolean).join(' ')}>
      <input ref={input} {...props} onFocus={(event) => (props.onFocus?.(event), place())} onBlur={(event) => (props.onBlur?.(event), place())} onScroll={place} />
      <span className="ov-prism-mirror" ref={mirror} aria-hidden="true" />
      <span className="ov-prism-caret" ref={caret} aria-hidden="true" data-shown="false" />
    </span>
  );
});
