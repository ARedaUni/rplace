// Idle until POST /play?speed=N. Streams data/window.csv into Kafka, paced by event time / speed.
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { createServer } from "node:http";
import { kafka, TOPIC, PARTITIONS, cellOf } from "./shared.ts";

const producer = kafka.producer();
const admin = kafka.admin();
await admin.connect();
await admin.createTopics({ topics: [{ topic: TOPIC, numPartitions: PARTITIONS }] });
await admin.disconnect();
await producer.connect();

let playing = false;
const status = { sent: 0, total: 0 };

async function play(speed: number) {
  await fetch("http://localhost:3000/reset", { method: "POST" });
  status.sent = 0;

  const rows: { ts: number; key: string; value: string }[] = [];
  for await (const line of createInterface({ input: createReadStream("data/window.csv") })) {
    const [ts, , x, y] = line.split(",");
    rows.push({ ts: +ts, key: String(cellOf(+x, +y)), value: line });
  }
  status.total = rows.length;

  const t0 = rows[0].ts, wall0 = Date.now();
  let i = 0;
  while (i < rows.length) {
    // ponytail: batch everything now due and sleep to the next event; per-event sleeps can't hit 1000x
    const due = t0 + (Date.now() - wall0) * speed;
    const start = i;
    while (i < rows.length && rows[i].ts <= due) i++;
    if (i > start) {
      await producer.send({ topic: TOPIC, messages: rows.slice(start, i) });
      status.sent += i - start;
    } else {
      await new Promise((res) => setTimeout(res, Math.min(50, (rows[i].ts - due) / speed)));
    }
  }
}

createServer((req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  const url = new URL(req.url!, "http://x");
  if (url.pathname === "/play" && !playing) {
    playing = true;
    play(Number(url.searchParams.get("speed") ?? 60))
      .catch(console.error)
      .finally(() => (playing = false));
  }
  res.end(JSON.stringify({ playing, ...status }));
}).listen(3001, () => console.log("replayer idle on :3001"));
