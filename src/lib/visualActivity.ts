import { visualMode, type VisualMode } from './appearancePolicy';
import { APPEARANCE_EVENT, reducedMotion } from './theme';

/** Shared lifecycle: no polling loop or frame requests when offscreen, hidden, or static. */
export function observeVisualActivity(element: Element, update: (mode: VisualMode) => void) {
  let intersecting = typeof IntersectionObserver === 'undefined';
  let previous: VisualMode | undefined;
  const sync = () => {
    const next = visualMode(!document.hidden, intersecting, reducedMotion());
    if (next !== previous) { previous = next; update(next); }
  };
  const observer = typeof IntersectionObserver === 'undefined' ? undefined : new IntersectionObserver((entries) => {
    intersecting = entries.some((entry) => entry.isIntersecting && entry.intersectionRatio > 0);
    sync();
  });
  observer?.observe(element);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener(APPEARANCE_EVENT, sync);
  sync();
  return () => {
    observer?.disconnect();
    document.removeEventListener('visibilitychange', sync);
    window.removeEventListener(APPEARANCE_EVENT, sync);
  };
}
