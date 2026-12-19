import { test } from "node:test";
import assert from "node:assert/strict";
import { paced, type Clock } from "./pacing.ts";

// A clock that only moves when someone sleeps, so tests are instant and exact.
const fakeClock = (): Clock & { slept: number[] } => {
  let t = 1_000_000;
  const slept: number[] = [];
  return { slept, now: () => t, sleep: async (ms) => { slept.push(ms); t += ms; } };
};

async function* from<E>(...xs: E[]) { yield* xs; }
const collect = async <E>(it: AsyncIterable<E[]>) => { const out: E[][] = []; for await (const b of it) out.push(b); return out; };
const ev = (tsMs: number) => ({ tsMs });

test("sends the first event immediately, without waiting", async () => {
  const clock = fakeClock();
  const batches = await collect(paced(from(ev(5_000)), 60, clock));
  assert.deepEqual(batches, [[ev(5_000)]]);
  assert.deepEqual(clock.slept, []);
});

test("at 60x, events one event-minute apart are one real second apart", async () => {
  const clock = fakeClock();
  const batches = await collect(paced(from(ev(0), ev(60_000), ev(120_000)), 60, clock));
  assert.deepEqual(batches, [[ev(0)], [ev(60_000)], [ev(120_000)]]);
  assert.deepEqual(clock.slept, [1000, 1000]);
});

test("events due at the same moment travel together", async () => {
  const batches = await collect(paced(from(ev(0), ev(0), ev(0), ev(60_000)), 60, fakeClock()));
  assert.deepEqual(batches.map((b) => b.length), [3, 1]);
});

test("at high speed, events less than a millisecond apart in real time are batched, not slept on one by one", async () => {
  const clock = fakeClock();
  const batches = await collect(paced(from(...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(ev)), 1000, clock));
  assert.deepEqual(batches.map((b) => b.length), [10]);
  assert.deepEqual(clock.slept, []);
});

test("a batch never exceeds the cap, even when everything is due", async () => {
  const batches = await collect(paced(from(...Array.from({ length: 7 }, () => ev(0))), 60, fakeClock(), 3));
  assert.deepEqual(batches.map((b) => b.length), [3, 3, 1]);
});

test("an empty stream sends nothing", async () => {
  assert.deepEqual(await collect(paced(from<{ tsMs: number }>(), 60, fakeClock())), []);
});

test("a slow consumer does not make later events late: the schedule is anchored to the start", async () => {
  const clock = fakeClock();
  const seen: number[] = [];
  for await (const b of paced(from(ev(0), ev(60_000), ev(120_000)), 60, clock)) {
    seen.push(clock.now());
    await clock.sleep(400); // pretend producer.send took 400 ms
  }
  // due at +0, +1000, +2000 from the start; sending time is absorbed, not added
  assert.deepEqual(seen.map((t) => t - 1_000_000), [0, 1000, 2000]);
});
