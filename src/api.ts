// Runs the aggregator in-process and serves:
//   GET /            page            GET /canvas   canvas bytes        GET /palette
//   GET /state   progress   GET /heat?b=B   cell counts for a bucket   GET /snapshot?b=B   canvas at start of B
//   GET /verify      exact comparison with the DuckDB oracle files
//   POST /reset      called by the replayer at the start of a play
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { BUCKET_MS, SIZE, palette } from "./shared.ts";
import { buckets, canvas, progress, reset, startAggregator } from "./aggregator.ts";

const oracle: Record<string, { cells: Record<string, number> }> =
  JSON.parse(readFileSync("data/oracle.json", "utf8"));
const oracleCanvas = readFileSync("data/canvas.bin");
const bucketIds = Object.keys(oracle);

const snapshotFile = (bucket: number) => `data/snapshots/${bucket}.bin.gz`;

async function replayerStatus(): Promise<{ sent: number; total: number }> {
  try { return await (await fetch(`${process.env.REPLAYER_URL ?? "http://localhost:3001"}/status`)).json(); } catch { return { sent: 0, total: 0 }; }
}

async function state(bucket: string) {
  return {
    ...(await replayerStatus()), processed: progress.processed, bucketIds,
    cells: Object.fromEntries(buckets.get(+bucket)?.cells ?? []), top: [], // top-20 parked; UI renders an empty list
  };
}

async function verify() {
  const { total } = await replayerStatus();
  let pixelDiffs = 0, cellDiffs = 0;
  for (let i = 0; i < SIZE * SIZE; i++) if (canvas[i] !== oracleCanvas[i]) pixelDiffs++;
  for (const [b, want] of Object.entries(oracle)) {
    const have = buckets.get(+b)?.cells ?? new Map<number, number>();
    for (const k of new Set([...have.keys(), ...Object.keys(want.cells).map(Number)]))
      if ((have.get(k) ?? 0) !== (want.cells[k] ?? 0)) cellDiffs++;
  }
  return { processed: progress.processed, total, complete: total > 0 && progress.processed === total,
    ok: pixelDiffs + cellDiffs === 0, pixelDiffs, cellDiffs };
}

await startAggregator();

createServer(async (req, res) => {
  const url = new URL(req.url!, "http://x");
  const json = (v: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(v)); };
  if (url.pathname === "/reset") {
    reset();
    const file = snapshotFile(Math.floor((Number(url.searchParams.get("at")) + 1) / BUCKET_MS)); // seek: start from that bucket's snapshot
    if (existsSync(file)) canvas.set(gunzipSync(readFileSync(file)));
    return json({ ok: true });
  }
  if (url.pathname === "/snapshot") { // timeline seek: a precomputed, gzipped canvas, served as-is
    const file = snapshotFile(Number(url.searchParams.get("b")));
    if (!existsSync(file)) { res.statusCode = 404; return res.end(); }
    res.setHeader("content-type", "application/octet-stream"); res.setHeader("content-encoding", "gzip");
    return res.end(readFileSync(file));
  }
  if (url.pathname === "/heatpx") { // per-pixel placements during bucket B (offline: src/heatmaps.ts), gzipped, served as-is
    const file = `data/heat/${Number(url.searchParams.get("b"))}.bin.gz`;
    if (!existsSync(file)) { res.statusCode = 404; return res.end(); }
    res.setHeader("content-type", "application/octet-stream"); res.setHeader("content-encoding", "gzip");
    return res.end(readFileSync(file));
  }
  if (url.pathname === "/heat") return json(oracle[url.searchParams.get("b") ?? ""]?.cells ?? {}); // precomputed counts, any bucket
  if (url.pathname === "/state") return json(await state(url.searchParams.get("bucket") ?? bucketIds[0]));
  if (url.pathname === "/verify") return json(await verify());
  if (url.pathname === "/palette") return json(palette);
  if (url.pathname === "/canvas") { res.setHeader("content-type", "application/octet-stream"); return res.end(canvas); }
  res.setHeader("content-type", "text/html");
  res.end(readFileSync("public/index.html"));
}).listen(3000, () => console.log("api + aggregator on http://localhost:3000"));
