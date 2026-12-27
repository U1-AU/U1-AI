/** Repeats work while the window can be seen, and catches up when it is shown again. Returns what stops it. */
export function every(run: () => unknown, ms: number): () => void {
  let timer: number | undefined;
  let last = Date.now();
  const tick = () => {
    last = Date.now();
    void run();
  };
  const sync = () => {
    window.clearInterval(timer);
    if (document.hidden) return;
    if (Date.now() - last >= ms) tick();
    timer = window.setInterval(tick, ms);
  };
  document.addEventListener('visibilitychange', sync);
  sync();
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', sync);
  };
}
