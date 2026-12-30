/** A renderer poll may finish late. Do not overlap requests or publish after disposal. */
export function exclusivePoll<T>(request: () => Promise<T>, publish: (value: T) => void) {
  let active = true;
  let inFlight = false;
  return {
    async run(): Promise<void> {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const result = await request();
        if (active) publish(result);
      } catch { /* transient local-server failures can recover on the next tick */ }
      finally { inFlight = false; }
    },
    stop() { active = false; },
  };
}
