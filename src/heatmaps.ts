// One pass over events.parquet: write data/heat/<bucket>.bin.gz = a SMOOTHED activity map per bucket.
// value = placements in the trailing WINDOW buckets (1 h), summed over a (2R+1)² box, quantised to 0..15 (sqrt scale, full = 255+).
// Smoothing in time + space stops the scrubber flickering (sparse 5-min dots are noise). Run once: node src/heatmaps.ts
import { DuckDBInstance } from "@duckdb/node-api";
import { gzipSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { BUCKET_MS, SIZE } from "./shared.ts";
import { TrailingSum, boxSum, quantise } from "./heatmath.ts";
import { EVENTS_FILE } from "./events.ts";

const OUT = "data/heat", WINDOW = 12, R = 4;
mkdirSync(OUT, { recursive: true });

const result = await (await (await DuckDBInstance.create(":memory:")).connect()).stream(
  `select (epoch_ms(ts) // ${BUCKET_MS})::INTEGER, x::INTEGER + y::INTEGER * ${SIZE}
   from read_parquet('${EVENTS_FILE}')`); // time-sorted: a bucket's events are contiguous

const win = new TrailingSum(SIZE * SIZE, WINDOW);
let files = 0, rows = 0;
const emit = (b: number) => {
  const level = Uint8Array.from(boxSum(win.sum, SIZE, R), quantise);
  writeFileSync(`${OUT}/${b}.bin.gz`, gzipSync(level, { level: 1 })); files++;
};
let current = -1;
for await (const chunk of result.yieldRows()) {
  for (const [bb, pos] of chunk) {
    const b = Number(bb);
    if (b !== current) { win.advance(b, emit); current = b; }
    win.add(Number(pos));
  }
  rows += chunk.length;
  if (rows % 10_000_000 < chunk.length) console.log(`${rows} rows, ${files} files`);
}
emit(current);
console.log(`done: ${rows} rows, ${files} files`);
