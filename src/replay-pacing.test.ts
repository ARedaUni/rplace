import { describe, expect, test } from "vitest";
import { paced, type Clock } from "./pacing.ts";

// Why this exists: the replayer must release 160M historical events on the schedule "event time / speed".
// Pacing is the one place the replay can silently go wrong (drift, stalls, or capping at ~1000 events/s at high
// speed), and it is awkward to eyeball. A fake clock lets these tests check timing exactly and run instantly.

// A clock that only moves when someone sleeps, so tests are instant and exact.
const fakeClock = (): Clock & { slept: number[] } => {
  let t = 1_000_000;
  const slept: number[] = [];
  return { slept, now: () => t, sleep: async (ms) => { slept.push(ms); t += ms; } };
};

async function* from<E>(...xs: E[]) { yield* xs; }
const collect = async <E>(it: AsyncIterable<E[]>) => { const out: E[][] = []; for await (const b of it) out.push(b); return out; };
const ev = (tsMs: number) => ({ tsMs });

describe("paced(): release events on the schedule eventTime / speed", () => {
test("sends the first event immediately, without waiting", async () => {
  const clock = fakeClock();
  const batches = await collect(paced(from(ev(5_000)), 60, clock));
  expect(batches).toEqual([[ev(5_000)]]);
  expect(clock.slept).toEqual([]);
});

test("at 60x, events one event-minute apart are one real second apart", async () => {
  const clock = fakeClock();
  const batches = await collect(paced(from(ev(0), ev(60_000), ev(120_000)), 60, clock));
  expect(batches).toEqual([[ev(0)], [ev(60_000)], [ev(120_000)]]);
  expect(clock.slept).toEqual([1000, 1000]);
});

test("events due at the same moment travel together", async () => {
  const batches = await collect(paced(from(ev(0), ev(0), ev(0), ev(60_000)), 60, fakeClock()));
  expect(batches.map((b) => b.length)).toEqual([3, 1]);
});

test("at high speed, events less than a millisecond apart in real time are batched, not slept on one by one", async () => {
  const clock = fakeClock();
  const batches = await collect(paced(from(...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(ev)), 1000, clock));
  expect(batches.map((b) => b.length)).toEqual([10]);
  expect(clock.slept).toEqual([]);
});

test("a batch never exceeds the cap, even when everything is due", async () => {
  const batches = await collect(paced(from(...Array.from({ length: 7 }, () => ev(0))), 60, fakeClock(), 3));
  expect(batches.map((b) => b.length)).toEqual([3, 3, 1]);
});

test("an empty stream sends nothing", async () => {
  expect(await collect(paced(from<{ tsMs: number }>(), 60, fakeClock()))).toEqual([]);
});

test("a slow consumer does not make later events late: the schedule is anchored to the start", async () => {
  const clock = fakeClock();
  const seen: number[] = [];
  for await (const b of paced(from(ev(0), ev(60_000), ev(120_000)), 60, clock)) {
    seen.push(clock.now());
    await clock.sleep(400); // pretend producer.send took 400 ms
  }
  // due at +0, +1000, +2000 from the start; sending time is absorbed, not added
  expect(seen.map((t) => t - 1_000_000)).toEqual([0, 1000, 2000]);
});
});
