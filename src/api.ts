// Runs the aggregator in-process and serves:
//   GET /            page            GET /canvas   canvas bytes        GET /palette
//   GET /state?bucket=B   progress + cells + top-20 for one bucket
//   GET /verify      exact comparison with the DuckDB oracle files
//   POST /reset      called by the replayer at the start of a play
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { SIZE, palette } from "./shared.ts";
import { buckets, canvas, progress, reset, startAggregator } from "./aggregator.ts";

const oracle: Record<string, { cells: Record<string, number>; top: [string, number][] }> =
  JSON.parse(readFileSync("data/oracle.json", "utf8"));
const oracleCanvas = readFileSync("data/canvas.bin");
const bucketIds = Object.keys(oracle);

// ties are the norm (5-min cooldown), so the tie-break is part of the contract: count desc, user asc
const cmp = (a: [string, number], b: [string, number]) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1);
const topOf = (b: string) => [...(buckets.get(+b)?.users ?? [])].sort(cmp).slice(0, 20);

async function replayerStatus(): Promise<{ sent: number; total: number }> {
  try { return await (await fetch("http://localhost:3001/status")).json(); } catch { return { sent: 0, total: 0 }; }
}

async function state(bucket: string) {
  return {
    ...(await replayerStatus()), processed: progress.processed, bucketIds,
    cells: Object.fromEntries(buckets.get(+bucket)?.cells ?? []), top: topOf(bucket),
  };
}

async function verify() {
  const { total } = await replayerStatus();
  let pixelDiffs = 0, cellDiffs = 0, topDiffs = 0;
  for (let i = 0; i < SIZE * SIZE; i++) if (canvas[i] !== oracleCanvas[i]) pixelDiffs++;
  for (const [b, want] of Object.entries(oracle)) {
    const have = buckets.get(+b)?.cells ?? new Map<number, number>();
    for (const k of new Set([...have.keys(), ...Object.keys(want.cells).map(Number)]))
      if ((have.get(k) ?? 0) !== (want.cells[k] ?? 0)) cellDiffs++;
    if (JSON.stringify(topOf(b)) !== JSON.stringify(want.top)) topDiffs++;
  }
  return { processed: progress.processed, total, complete: total > 0 && progress.processed === total,
    ok: pixelDiffs + cellDiffs + topDiffs === 0, pixelDiffs, cellDiffs, topDiffs };
}

await startAggregator();

createServer(async (req, res) => {
  const url = new URL(req.url!, "http://x");
  const json = (v: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(v)); };
  if (url.pathname === "/reset") { reset(); return json({ ok: true }); }
  if (url.pathname === "/state") return json(await state(url.searchParams.get("bucket") ?? bucketIds[0]));
  if (url.pathname === "/verify") return json(await verify());
  if (url.pathname === "/palette") return json(palette);
  if (url.pathname === "/canvas") { res.setHeader("content-type", "application/octet-stream"); return res.end(canvas); }
  res.setHeader("content-type", "text/html");
  res.end(readFileSync("public/index.html"));
}).listen(3000, () => console.log("api + aggregator on http://localhost:3000"));
