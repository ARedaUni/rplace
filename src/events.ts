// Reads data/events.parquet (built by etl/merge_events.py) as a stream of Kafka-ready events.
import { DuckDBInstance } from "@duckdb/node-api";
import { cellOf } from "./shared.ts";

export const EVENTS_FILE = "data/events.parquet";

// key = grid cell (partition key); value = "tsMs,uid,x,y,color", the field order the aggregator parses
export type PixelEvent = { tsMs: number; key: string; value: string };

const open = async () => (await DuckDBInstance.create(":memory:")).connect();

export async function countEvents(): Promise<number> {
  const rows = await (await (await open()).runAndReadAll(`select count(*) from read_parquet('${EVENTS_FILE}')`)).getRows();
  return Number(rows[0][0]);
}

// ponytail: relies on the file already being sorted by time (merge_events.py guarantees it) -- an ORDER BY here
// would sort 160M rows on every play. Add one only if the file ever stops being sorted.
export async function* readEvents(fromMs = 0): AsyncGenerator<PixelEvent> {
  const result = await (await open()).stream(
    `select epoch_ms(ts), uid, x, y, color from read_parquet('${EVENTS_FILE}') where ts > epoch_ms(${fromMs})`);
  for await (const rows of result.yieldRows()) {
    for (const [ts, uid, x, y, color] of rows) {
      yield { tsMs: Number(ts), key: String(cellOf(Number(x), Number(y))), value: `${ts},${uid},${x},${y},${color}` };
    }
  }
}
