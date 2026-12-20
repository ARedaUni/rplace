import "./style.css";
import * as PIXI from "pixi.js";
import { Viewport } from "pixi-viewport";

const SIZE = 2000, BUCKET_MS = 300_000, POLL_MS = 1000;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- canvas bytes -> pixels. Byte = palette index + 1; 0 = never placed (white). ----
const palette: string[] = await (await fetch("/palette")).json();
const rgb = [[255, 255, 255], ...palette.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)))];
const off = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
const octx = off.getContext("2d")!, img = octx.createImageData(SIZE, SIZE);
let bytes: Uint8Array = new Uint8Array(SIZE * SIZE);

// heat ramp: none = black, then dark red -> orange -> yellow -> white (sqrt so 1-2 placements still show)
const heatLut = Array.from({ length: 16 }, (_, n) => { const t = n / 15; // stored level 0..15 = sqrt-scaled count; top = 255+ placements in the 9x9 area over the last hour
  return [Math.min(255, t * 2.2 * 255), Math.max(0, Math.min(255, (t - 0.35) * 2.6 * 255)), Math.max(0, Math.min(255, (t - 0.8) * 5 * 255))]; });
function paint(b: Uint8Array, lut = rgb) {
  if (lut === rgb) bytes = b;
  const d = img.data;
  for (let i = 0; i < b.length; i++) { const c = lut[b[i]]; d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255; }
  octx.putImageData(img, 0, 0);
  tex.baseTexture.update();
}
const fetchBytes = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer());

// ---- Pixi: viewport (pan/zoom) holding the canvas texture + canvas texture ----
const stage = $("stage");
const app = new PIXI.Application({ resizeTo: stage, background: 0x1b1b1f, resolution: devicePixelRatio, autoDensity: true });
stage.append(app.view as HTMLCanvasElement);
const vp = new Viewport({ screenWidth: stage.clientWidth, screenHeight: stage.clientHeight, events: app.renderer.events, worldWidth: SIZE, worldHeight: SIZE });
app.stage.addChild(vp);
vp.drag().pinch().wheel({ trackpadPinch: true }).clampZoom({ minScale: 0.1, maxScale: 40 });
// trackpad pinch = ctrl+wheel; without this the browser zooms the whole page and the header/footer scroll away
addEventListener("wheel", (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
for (const g of ["gesturestart", "gesturechange"]) addEventListener(g, (e) => e.preventDefault());  // Safari pinch
const tex = PIXI.Texture.from(off, { scaleMode: PIXI.SCALE_MODES.NEAREST });
vp.addChild(new PIXI.Sprite(tex));
vp.fit(); vp.moveCenter(SIZE / 2, SIZE / 2);
addEventListener("resize", () => vp.resize(stage.clientWidth, stage.clientHeight));

// ---- modes: "live" polls /canvas; "scrub" shows a snapshot. Only the latest scrub position is ever loaded. ----
let mode: "live" | "scrub" = "live", bucket = 0;
let heatBytes = new Uint8Array(SIZE * SIZE);
const bucketIds: number[] = (await (await fetch("/state")).json()).bucketIds.map(Number);
const scrub = $<HTMLInputElement>("scrub");
scrub.max = String(bucketIds.length - 1);

const label = (b: number) => new Date(b * BUCKET_MS).toISOString().slice(0, 16).replace("T", " ") + " UTC";

async function showHeat() {
  if (mode !== "scrub") return;  // the canvas itself turns into the heatmap: same texture, colour ramp instead of palette
  const b = bucket, heatOn = $<HTMLInputElement>("heat").checked && mode === "scrub";
  const [snap, h] = await Promise.all([fetchBytes(`/snapshot?b=${b}`), heatOn ? fetch(`/heatpx?b=${b}`) : null]);
  bytes = snap;
  if (!h) return paint(snap);
  heatBytes = h.ok ? new Uint8Array(await h.arrayBuffer()) : new Uint8Array(SIZE * SIZE);
  paint(heatBytes, heatLut);
}

let wanted = -1, busy = false;
async function loadScrub() {  // coalesce: while loading, newer positions overwrite `wanted`; we only load the last
  if (busy) return;
  busy = true;
  while (wanted >= 0) {
    const i = wanted; wanted = -1;
    bucket = bucketIds[i];
    await showHeat();  // fetches what the current view needs and paints ONCE (painting colour then heat = flicker)
    $("when").textContent = label(bucket);
  }
  busy = false;
}
scrub.oninput = () => { mode = "scrub"; setMode(); wanted = +scrub.value; loadScrub(); };
$<HTMLInputElement>("heat").onchange = showHeat;

function setMode() {
  $("live").classList.toggle("on", mode === "live");
  if (mode === "live") { $("when").textContent = "live"; }
}
$("live").onclick = () => { mode = "live"; setMode(); poll(); };

// ---- live polling + play ----
async function poll() {
  if (mode !== "live") return;
  paint(await fetchBytes("/canvas"));
}
setInterval(poll, POLL_MS);

const playBtn = $("play");
playBtn.onclick = async () => { mode = "live"; setMode(); await fetch(`/play?speed=${$<HTMLSelectElement>("speed").value}`); };
setInterval(async () => {
  try {
    const s = await (await fetch("/status")).json();
    $("status").textContent = s.total ? `${s.playing ? "playing" : "idle"} · ${((s.sent / s.total) * 100).toFixed(1)}%` : "";
  } catch { $("status").textContent = "replayer offline"; }
}, 1000);

// ---- click -> side panel (slot for artwork biographies in release 2) ----
vp.on("clicked", ({ world }) => {
  const x = Math.floor(world.x), y = Math.floor(world.y);
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const idx = bytes[y * SIZE + x], hex = idx ? palette[idx - 1] : "#ffffff";
  const p = $("panel"); p.hidden = false;
  p.innerHTML = `<b>(${x}, ${y})</b><p><span class="sw" style="background:${hex}"></span> ${hex}</p>
    <p>${mode === "scrub" ? `~${Math.round((heatBytes[y * SIZE + x] / 15) ** 2 * 255)} placements within ~9px over the last hour` : ""}</p>
    <p style="color:#888">Artwork details will appear here.</p>`;
});

setMode();
await poll();
