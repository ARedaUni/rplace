import { Kafka } from "kafkajs";
import { readFileSync } from "node:fs";

export const TOPIC = "pixels";
export const PARTITIONS = 4;
export const BUCKET_MS = 300_000;
export const GRID = 40;
export const CELL = 50;

export const kafka = new Kafka({ clientId: "rplace", brokers: [process.env.KAFKA_BROKER ?? "localhost:19092"], logLevel: 1 });

export const cellOf = (x: number, y: number) => Math.floor(y / CELL) * GRID + Math.floor(x / CELL);
export const bucketOf = (tsMs: number) => Math.floor(tsMs / BUCKET_MS);

export const SIZE = 2000;
// palette index = position + 1; 0 means "never placed" (drawn white)
export const palette: string[] = JSON.parse(readFileSync("data/palette.json", "utf8"));
export const colorIndex = new Map(palette.map((c, i) => [c, i + 1]));
