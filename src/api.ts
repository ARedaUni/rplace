// Scrub-only server: serves precomputed timeline data. No Kafka, no aggregator (those live on in aggregator.ts / replayer.ts;
// the live version of this file is tagged live-mode-v1).
//   GET /palette   GET /state (bucket ids)   GET /heat?b=B   GET /snapshot?b=B   GET /heatpx?b=B
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { palette } from "./shared.ts";

const oracle: Record<string, { cells: Record<string, number> }> =
  JSON.parse(readFileSync("data/oracle.json", "utf8"));
const bucketIds = Object.keys(oracle);

// A bucket's files never change, so browsers and Caddy may keep them forever.
const IMMUTABLE = "public, max-age=31536000, immutable";
function sendGzFile(res: import("node:http").ServerResponse, file: string) {
  if (!existsSync(file)) { res.statusCode = 404; return res.end(); }
  res.setHeader("content-type", "application/octet-stream"); res.setHeader("content-encoding", "gzip");
  res.setHeader("cache-control", IMMUTABLE);
  return res.end(readFileSync(file));
}

createServer((req, res) => {
  const url = new URL(req.url!, "http://x");
  const b = Number(url.searchParams.get("b"));
  const json = (v: unknown) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(v)); };
  if (url.pathname === "/snapshot") return sendGzFile(res, `data/snapshots/${b}.bin.gz`);
  if (url.pathname === "/heatpx") return sendGzFile(res, `data/heat/${b}.bin.gz`);
  if (url.pathname === "/heat") return json(oracle[url.searchParams.get("b") ?? ""]?.cells ?? {});
  if (url.pathname === "/state") return json({ bucketIds });
  if (url.pathname === "/palette") return json(palette);
  res.setHeader("content-type", "text/html");
  res.end(readFileSync("public/index.html"));
}).listen(3000, () => console.log("api on http://localhost:3000"));
