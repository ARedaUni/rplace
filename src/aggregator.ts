// Consumer group member that folds events into in-memory state: counts per cell, per user, and the canvas.
// ponytail: state lives in this process (runs inside the API), so it's lost on restart and can't be shared
// across several aggregators. Redis comes back when we need either.
import { kafka, TOPIC, SIZE, bucketOf, cellOf, colorIndex } from "./shared.ts";

// per-user counts (top-20) are parked: 10M users x 1000 buckets would not fit in memory. uid stays in the events.
type Bucket = { cells: Map<number, number> };
export const buckets = new Map<number, Bucket>();
export const canvas = Buffer.alloc(SIZE * SIZE);
export const progress = { processed: 0 };

export function reset() {
  buckets.clear();
  canvas.fill(0);
  progress.processed = 0;
}

const bump = <K>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);

export async function startAggregator() {
  // fresh group + latest: this process only counts what is sent after it starts (a restart means empty state)
  const consumer = kafka.consumer({ groupId: `aggregator-${Date.now()}` });
  await consumer.connect();
  await consumer.subscribe({ topic: TOPIC, fromBeginning: false });
  // ponytail: not idempotent -- a redelivered batch double-counts. Fix: store offsets atomically with the state (D-4).
  await consumer.run({
    eachBatch: async ({ batch, heartbeat }) => {
      for (const m of batch.messages) {
        const [ts, , x, y, color] = m.value!.toString().split(",");
        const b = bucketOf(+ts);
        const bucket = buckets.get(b) ?? { cells: new Map() };
        buckets.set(b, bucket);
        bump(bucket.cells, cellOf(+x, +y));
        // last write wins; same pixel => same cell => same partition, so order is preserved
        canvas[+y * SIZE + +x] = colorIndex.get(color)!;
        progress.processed++;
      }
      await heartbeat();
    },
  });
}
