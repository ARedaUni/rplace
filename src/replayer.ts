// Idle until GET /play?speed=N, then replays data/events.parquet into Kafka, paced by event time / speed.
// GET /status (or any other path) reports { playing, sent, total }.
import { createServer } from "node:http";
import { kafka, TOPIC, PARTITIONS } from "./shared.ts";
import { countEvents, readEvents } from "./events.ts";
import { paced, realClock } from "./pacing.ts";

const API_RESET_URL = `${process.env.API_URL ?? "http://localhost:3000"}/reset`;
const DEFAULT_SPEED = 60;

const producer = kafka.producer();
const status = { playing: false, sent: 0, total: 0 };

async function ensureTopic() {
  const admin = kafka.admin();
  await admin.connect();
  await admin.createTopics({ topics: [{ topic: TOPIC, numPartitions: PARTITIONS }] });
  await admin.disconnect();
}

const resetAggregator = (from: number) => fetch(`${API_RESET_URL}?at=${from}`, { method: "POST" });

async function play(speed: number, from: number) {
  await resetAggregator(from);
  status.sent = 0;
  status.total = await countEvents();
  for await (const batch of paced(readEvents(from), speed, realClock)) {
    await producer.send({ topic: TOPIC, messages: batch.map(({ key, value }) => ({ key, value })) });
    status.sent += batch.length;
  }
}

function startPlay(speed: number, from: number) {
  status.playing = true;
  play(speed, from).catch(console.error).finally(() => (status.playing = false));
}

const speedFrom = (param: string | null) => (Number(param) > 0 ? Number(param) : DEFAULT_SPEED);

await ensureTopic();
await producer.connect();

createServer((req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  const url = new URL(req.url!, "http://x");
  if (url.pathname === "/play" && !status.playing) startPlay(speedFrom(url.searchParams.get("speed")), Number(url.searchParams.get("from")) || 0);
  res.end(JSON.stringify(status));
}).listen(3001, () => console.log("replayer idle on :3001"));
