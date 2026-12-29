/** One authenticated startup attempt at a time. Optional services are not part of this gate. */
function createStartupGate({ check, start, stopping = () => false, alive = () => true, wait = (ms) => new Promise((done) => setTimeout(done, ms)), attempts = 45, interval = 350 }) {
  let pending;
  async function run() {
    if (stopping()) return 'stopped';
    const initial = await check();
    if (stopping()) return 'stopped';
    if (initial === 'ours') return 'ready';
    if (initial !== 'none') return 'occupied';
    if (!(await start())) return 'unavailable';
    for (let count = 0; count < attempts; count += 1) {
      if (stopping()) return 'stopped';
      const status = await check();
      if (stopping()) return 'stopped';
      if (status === 'ours') return 'ready';
      if (status !== 'none') return 'occupied';
      if (!alive()) return 'unavailable';
      if (count + 1 < attempts) await wait(interval);
    }
    return 'timeout';
  }
  return () => {
    if (!pending) pending = run().catch(() => 'unavailable').finally(() => { pending = undefined; });
    return pending;
  };
}
module.exports = { createStartupGate };
