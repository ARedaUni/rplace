// One pass over events.parquet: write data/heat/<bucket>.bin.gz = a SMOOTHED activity map per bucket.
// value = placements in the trailing WINDOW buckets (1 h), summed over a (2R+1)² box, quantised to 0..15 (sqrt scale, full = 255+).
// Smoothing in time + space stops the scrubber flickering (sparse 5-min dots are noise). Run once: node src/heatmaps.ts
import { DuckDBInstance } from "@duckdb/node-api";
import { gzipSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { BUCKET_MS, SIZE } from "./shared.ts";
import { EVENTS_FILE } from "./events.ts";

const OUT = "data/heat", WINDOW = 12, R = 4, LEVELS = 15; // stored value 0..15 (see boxSum)
mkdirSync(OUT, { recursive: true });

const result = await (await (await DuckDBInstance.create(":memory:")).connect()).stream(
  `select (epoch_ms(ts) // ${BUCKET_MS})::INTEGER, x::INTEGER + y::INTEGER * ${SIZE}
   from read_parquet('${EVENTS_FILE}')`); // time-sorted: a bucket's events are contiguous

const N = SIZE * SIZE;
const ring = Array.from({ length: WINDOW }, () => new Uint8Array(N)); // last WINDOW buckets' raw counts
const sum = new Uint16Array(N);                                       // running total of the ring
const tmp = new Uint32Array(N);
const slot = (b: number) => ring[b % WINDOW];

function boxSum(src: Uint16Array): Uint8Array { // separable box sum via sliding window: O(1) per pixel, any R
  for (let y = 0; y < SIZE; y++) {               // horizontal pass
    const row = y * SIZE; let acc = 0;
    for (let x = 0; x < R; x++) acc += src[row + x];
    for (let x = 0; x < SIZE; x++) {
      if (x + R < SIZE) acc += src[row + x + R];
      if (x - R - 1 >= 0) acc -= src[row + x - R - 1];
      tmp[row + x] = acc;
    }
  }
  const out = new Uint8Array(N);
  for (let x = 0; x < SIZE; x++) {               // vertical pass
    let acc = 0;
    for (let y = 0; y < R; y++) acc += tmp[y * SIZE + x];
    for (let y = 0; y < SIZE; y++) {
      if (y + R < SIZE) acc += tmp[(y + R) * SIZE + x];
      if (y - R - 1 >= 0) acc -= tmp[(y - R - 1) * SIZE + x];
      out[y * SIZE + x] = Math.round(Math.sqrt(Math.min(255, acc) / 255) * LEVELS); // 16 levels in sqrt space: faint activity survives, gzip loves the runs
    }
  }
  return out;
}

let current = -1, files = 0, rows = 0;
const emit = (b: number) => { writeFileSync(`${OUT}/${b}.bin.gz`, gzipSync(boxSum(sum), { level: 1 })); files++; };
const advance = (b: number) => { // finish `current`, then open b (stepping through empty buckets so the window stays in time)
  if (current >= 0) emit(current);
  for (let id = current < 0 ? b : current + 1; id <= b; id++) {
    const s = slot(id); for (let i = 0; i < N; i++) if (s[i]) { sum[i] -= s[i]; s[i] = 0; } // drop the bucket leaving the window
    if (id < b) emit(id);
  }
  current = b;
};
for await (const chunk of result.yieldRows()) {
  for (const [bb, pos] of chunk) {
    const b = Number(bb);
    if (b !== current) advance(b);
    const p = Number(pos), s = slot(b);
    if (s[p] < 255) { s[p]++; sum[p]++; }
  }
  rows += chunk.length;
  if (rows % 10_000_000 < chunk.length) console.log(`${rows} rows, ${files} files`);
}
emit(current);
console.log(`done: ${rows} rows, ${files + 0} files`);
