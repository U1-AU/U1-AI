import { useEffect, useState } from 'react';

/** Approved transparent Aerospace mark. All recurring header/assistant marks are static.
 * Only the welcome mark may play one compact local 30fps animation; it stops
 * immediately when the app is hidden, calm or reduced-motion, and never loops. */
export function U1Logo({ size = 34, ready = true, animateWelcome = false }: { size?: number; ready?: boolean; animateWelcome?: boolean }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!animateWelcome) { setPlaying(false); return; }
    const root = document.documentElement;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const blocked = () => motion.matches || document.hidden || root.dataset.reducedMotion === 'true' ||
      root.dataset.calm === 'true' || root.dataset.documentHidden === 'true';
    if (blocked()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => { if (timer) clearTimeout(timer); setPlaying(false); };
    const reconsider = () => { if (blocked()) stop(); };
    const observer = new MutationObserver(reconsider);
    observer.observe(root, { attributes: true, attributeFilter: ['data-reduced-motion','data-calm','data-document-hidden'] });
    motion.addEventListener('change', reconsider);
    document.addEventListener('visibilitychange', reconsider);
    setPlaying(true);
    timer = setTimeout(stop, 3450);
    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
      motion.removeEventListener('change', reconsider);
      document.removeEventListener('visibilitychange', reconsider);
    };
  }, [animateWelcome]);

  return <img
    className={`u1-logo${ready ? ' is-ready' : ' is-loading'}`}
    src={playing ? '/brand/u1-welcome-motion.webp' : size <= 32 ? '/brand/u1-mark-64.png' : '/brand/u1-mark-128.png'}
    width={size} height={size} alt="U1 AI" draggable={false}
    onError={playing ? () => setPlaying(false) : undefined}
  />;
}
