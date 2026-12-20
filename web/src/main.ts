import "./style.css";
import * as PIXI from "pixi.js";
import { Viewport } from "pixi-viewport";
import { createViewer, type Frame, type View } from "./view.ts";
import { dequantise } from "../../src/heatmath.ts";

const SIZE = 2000, BUCKET_MS = 300_000, POLL_MS = 1000;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- canvas bytes -> pixels. Byte = palette index + 1; 0 = never placed (white). ----
const palette: string[] = await (await fetch("/palette")).json();
const rgb = [[255, 255, 255], ...palette.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)))];
const off = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
const octx = off.getContext("2d")!, img = octx.createImageData(SIZE, SIZE);

// heat ramp: none = black, then dark red -> orange -> yellow -> white (sqrt so 1-2 placements still show)
const heatLut = Array.from({ length: 16 }, (_, n) => { const t = n / 15; // stored level 0..15 = sqrt-scaled count; top = 255+ placements in the 9x9 area over the last hour
  return [Math.min(255, t * 2.2 * 255), Math.max(0, Math.min(255, (t - 0.35) * 2.6 * 255)), Math.max(0, Math.min(255, (t - 0.8) * 5 * 255))]; });
let frame: Frame = { colour: new Uint8Array(SIZE * SIZE) }; // what is on screen (the click panel reads it)
function paint(f: Frame) {
  frame = f;
  const [src, lut] = f.heat ? [f.heat, heatLut] : [f.colour, rgb]; // the canvas itself turns into the heatmap: same texture, ramp instead of palette
  const d = img.data;
  for (let i = 0; i < src.length; i++) { const c = lut[src[i]]; d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255; }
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

// ---- one value says what is on screen; controls replace it, the viewer paints it (see view.ts) ----
const viewer = createViewer({ fetchBytes, paint: (f) => { paint(f); $("when").textContent = view.kind === "live" ? "live" : label(view.bucket); } });
const bucketIds: number[] = (await (await fetch("/state")).json()).bucketIds.map(Number);
const scrub = $<HTMLInputElement>("scrub"), heatBox = $<HTMLInputElement>("heat");
scrub.max = String(bucketIds.length - 1);
const label = (b: number) => new Date(b * BUCKET_MS).toISOString().slice(0, 16).replace("T", " ") + " UTC";

const LIVE: View = { kind: "live" };
let view: View = LIVE;
const go = (v: View) => { view = v; $("live").classList.toggle("on", v.kind === "live"); return viewer.show(v); };
const scrubTo = () => go({ kind: "scrub", bucket: bucketIds[+scrub.value], heat: heatBox.checked });
scrub.oninput = scrubTo;
heatBox.onchange = () => { if (view.kind === "scrub") scrubTo(); };
$("live").onclick = () => go(LIVE);

// ---- live polling + play ----
function poll() { if (view.kind === "live") return go(LIVE); }
setInterval(poll, POLL_MS);

const playBtn = $("play");
playBtn.onclick = async () => { go(LIVE); await fetch(`/play?speed=${$<HTMLSelectElement>("speed").value}`); };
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
  const idx = frame.colour[y * SIZE + x], hex = idx ? palette[idx - 1] : "#ffffff";
  const p = $("panel"); p.hidden = false;
  p.innerHTML = `<b>(${x}, ${y})</b><p><span class="sw" style="background:${hex}"></span> ${hex}</p>
    <p>${frame.heat ? `~${dequantise(frame.heat[y * SIZE + x])} placements within ~9px over the last hour` : ""}</p>
    <p style="color:#888">Artwork details will appear here.</p>`;
});

await go(LIVE);
