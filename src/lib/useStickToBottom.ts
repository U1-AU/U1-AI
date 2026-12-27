import { useCallback, useEffect, useRef } from 'react';

const NEAR = 130;

/**
 * Keeps the end of a chat in view while it grows, unless the person scrolled up. It also holds when
 * the space gets smaller, such as when the message box grows with a suggestion.
 */
export function useStickToBottom(...changes: unknown[]) {
  const element = useRef<HTMLDivElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const stick = useRef(true);
  const settle = useCallback(() => {
    if (stick.current && element.current) element.current.scrollTop = element.current.scrollHeight;
  }, []);
  const ref = useCallback(
    (node: HTMLDivElement | null) => {
      observer.current?.disconnect();
      element.current = node;
      if (!node) return;
      observer.current = new ResizeObserver(settle);
      observer.current.observe(node);
    },
    [settle],
  );
  useEffect(settle, changes); // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => {
    const node = element.current;
    if (node) stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < NEAR;
  };
  return { ref, onScroll, stick };
}
