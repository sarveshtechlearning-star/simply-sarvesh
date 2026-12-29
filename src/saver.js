// Saves one day at a time, newest value wins, and never runs two writes for a
// day at once. A failed write stays pending so it can be retried.
export function createSaver(write, onStatus, delay = 600) {
  const pending = new Map(), timers = new Map(), busy = new Set(), failed = new Set();
  const report = () => onStatus(failed.size ? "error" : pending.size || busy.size ? "saving" : "saved");
  async function flush(day) {
    clearTimeout(timers.get(day));
    timers.delete(day);
    if (busy.has(day)) return;
    busy.add(day);
    while (pending.has(day)) {
      const value = pending.get(day);
      pending.delete(day);
      try {
        await write(day, value);
        failed.delete(day);
      } catch {
        if (!pending.has(day)) pending.set(day, value);
        failed.add(day);
        break;
      }
    }
    busy.delete(day);
    report();
  }
  return {
    push(day, value) {
      pending.set(day, value);
      clearTimeout(timers.get(day));
      timers.set(day, setTimeout(() => flush(day), delay));
      report();
    },
    flushAll: () => Promise.all([...pending.keys()].map(flush)),
    isDirty: () => pending.size > 0 || busy.size > 0,
  };
}
