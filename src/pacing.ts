// Turns a time-ordered stream of events into batches released on a schedule: event time / speed.
export type Clock = { now(): number; sleep(ms: number): Promise<void> };
export const realClock: Clock = { now: Date.now, sleep: (ms) => new Promise((done) => setTimeout(done, ms)) };

// setTimeout can't wake us more than once per ms, so anything due sooner than this rides in the current batch.
// This is what lets high speeds work: per-event sleeps would cap the replay at ~1000 events/s.
const MIN_SLEEP_MS = 1;

export async function* paced<E extends { tsMs: number }>(
  events: AsyncIterable<E>, speed: number, clock: Clock, maxBatch = 5_000,
): AsyncGenerator<E[]> {
  // the schedule is anchored to the first event, so a slow consumer catches up instead of drifting
  let start: { tsMs: number; wallMs: number } | undefined;
  let batch: E[] = [];
  for await (const e of events) {
    start ??= { tsMs: e.tsMs, wallMs: clock.now() };
    const dueAt = start.wallMs + (e.tsMs - start.tsMs) / speed;
    if (dueAt - clock.now() >= MIN_SLEEP_MS && batch.length) { yield batch; batch = []; }
    const wait = dueAt - clock.now();
    if (wait >= MIN_SLEEP_MS) await clock.sleep(wait);
    batch.push(e);
    if (batch.length >= maxBatch) { yield batch; batch = []; }
  }
  if (batch.length) yield batch;
}
