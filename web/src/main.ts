import "./style.css";
import * as PIXI from "pixi.js";
import { Viewport } from "pixi-viewport";

const SIZE = 2000, GRID = 40, CELL = 50, BUCKET_MS = 300_000, POLL_MS = 1000;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- canvas bytes -> pixels. Byte = palette index + 1; 0 = never placed (white). ----
const palette: string[] = await (await fetch("/palette")).json();
const rgb = [[255, 255, 255], ...palette.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)))];
const off = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
const octx = off.getContext("2d")!, img = octx.createImageData(SIZE, SIZE);
let bytes: Uint8Array = new Uint8Array(SIZE * SIZE);

function paint(b: Uint8Array) {
  bytes = b;
  const d = img.data;
  for (let i = 0; i < b.length; i++) { const c = rgb[b[i]]; d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255; }
  octx.putImageData(img, 0, 0);
  tex.baseTexture.update();
}
const fetchBytes = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer());

// ---- Pixi: viewport (pan/zoom) holding the canvas texture + heat overlay ----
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

const heatCanvas = Object.assign(document.createElement("canvas"), { width: GRID, height: GRID });
const heatTex = PIXI.Texture.from(heatCanvas, { scaleMode: PIXI.SCALE_MODES.NEAREST });
const heat = new PIXI.Sprite(heatTex);
heat.scale.set(CELL); heat.visible = false;
vp.addChild(heat);

// ---- modes: "live" polls /canvas; "scrub" shows a snapshot. Only the latest scrub position is ever loaded. ----
let mode: "live" | "scrub" = "live", bucket = 0;
let heatCounts: Record<string, number> = {};
const bucketIds: number[] = (await (await fetch("/state")).json()).bucketIds.map(Number);
const scrub = $<HTMLInputElement>("scrub");
scrub.max = String(bucketIds.length - 1);

const label = (b: number) => new Date(b * BUCKET_MS).toISOString().slice(0, 16).replace("T", " ") + " UTC";

async function showHeat() {
  heat.visible = $<HTMLInputElement>("heat").checked && mode === "scrub";
  if (!heat.visible) return;
  heatCounts = await (await fetch(`/heat?b=${bucket}`)).json();
  const max = Math.max(1, ...Object.values(heatCounts));
  const ctx = heatCanvas.getContext("2d")!, im = ctx.createImageData(GRID, GRID);
  for (const [cell, n] of Object.entries(heatCounts)) {
    const o = +cell * 4; im.data[o] = 255; im.data[o + 1] = 69; im.data[o + 3] = Math.round((n / max) * 200);
  }
  ctx.putImageData(im, 0, 0); heatTex.baseTexture.update();
}

let wanted = -1, busy = false;
async function loadScrub() {  // coalesce: while loading, newer positions overwrite `wanted`; we only load the last
  if (busy) return;
  busy = true;
  while (wanted >= 0) {
    const i = wanted; wanted = -1;
    bucket = bucketIds[i];
    paint(await fetchBytes(`/snapshot?b=${bucket}`));
    $("when").textContent = label(bucket);
    await showHeat();
  }
  busy = false;
}
scrub.oninput = () => { mode = "scrub"; setMode(); wanted = +scrub.value; loadScrub(); };
$<HTMLInputElement>("heat").onchange = showHeat;

function setMode() {
  $("live").classList.toggle("on", mode === "live");
  if (mode === "live") { heat.visible = false; $("when").textContent = "live"; }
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
  const cell = Math.floor(y / CELL) * GRID + Math.floor(x / CELL);
  const p = $("panel"); p.hidden = false;
  p.innerHTML = `<b>(${x}, ${y})</b><p><span class="sw" style="background:${hex}"></span> ${hex}</p>
    <p>cell ${cell}${mode === "scrub" ? ` · ${heatCounts[cell] ?? 0} placements in this 5 min` : ""}</p>
    <p style="color:#888">Artwork details will appear here.</p>`;
});

setMode();
await poll();
