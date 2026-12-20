// One pass over events.parquet: write data/snapshots/<bucket>.bin.gz = the canvas as it was at the START of that bucket.
// Run once (node src/snapshots.ts); the API serves these files so a timeline seek is a file read, not a query.
import { DuckDBInstance } from "@duckdb/node-api";
import { gzipSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { BUCKET_MS, SIZE, palette } from "./shared.ts";
import { EVENTS_FILE } from "./events.ts";

const OUT = "data/snapshots";
mkdirSync(OUT, { recursive: true });
const wanted = Object.keys(JSON.parse(readFileSync("data/oracle.json", "utf8"))).map(Number).sort((a, b) => a - b);

const list = `[${palette.map((c) => `'${c}'`).join(",")}]`;
const result = await (await (await DuckDBInstance.create(":memory:")).connect()).stream(
  `select (epoch_ms(ts) // ${BUCKET_MS})::INTEGER, x::INTEGER + y::INTEGER * ${SIZE}, list_position(${list}, color)::INTEGER
   from read_parquet('${EVENTS_FILE}')`); // file is time-sorted; no ORDER BY (see events.ts)

const canvas = Buffer.alloc(SIZE * SIZE);
let next = 0, rows = 0;
const emit = () => { writeFileSync(`${OUT}/${wanted[next]}.bin.gz`, gzipSync(canvas, { level: 1 })); next++; };
for await (const chunk of result.yieldRows()) {
  for (const [b, pos, idx] of chunk) {
    while (next < wanted.length && wanted[next] <= Number(b)) emit(); // state before this bucket's first event
    canvas[Number(pos)] = Number(idx); // last write wins
  }
  rows += chunk.length;
  if (rows % 10_000_000 < chunk.length) console.log(`${rows} rows, ${next}/${wanted.length} snapshots`);
}
console.log(`done: ${rows} rows, ${next}/${wanted.length} snapshots`);
// the final canvas must equal the oracle's canvas.bin, or the whole pass is wrong
console.log("final canvas matches oracle:", canvas.equals(readFileSync("data/canvas.bin")));
