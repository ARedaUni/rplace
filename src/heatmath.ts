// Pure maths behind the heatmaps (no I/O): trailing-window sum, box sum, quantise. Used by heatmaps.ts and the UI.

export const LEVELS = 15; // stored heat value is 0..LEVELS

// counts -> level 0..15 on a sqrt scale (faint activity survives); 255+ counts = top level
export const quantise = (count: number) => Math.round(Math.sqrt(Math.min(255, count) / 255) * LEVELS);
// level -> approximate count (inverse of quantise, for display)
export const dequantise = (level: number) => Math.round((level / LEVELS) ** 2 * 255);

// Sum over the last `window` buckets, kept incrementally: O(1) per event and per bucket step.
export class TrailingSum {
  readonly sum: Uint16Array;
  private readonly ring: Uint8Array[];
  private readonly window: number;
  private current = -1;
  constructor(length: number, window: number) {
    this.window = window;
    this.sum = new Uint16Array(length);
    this.ring = Array.from({ length: window }, () => new Uint8Array(length));
  }
  /** Move to bucket b, calling onDone(id) for every bucket finished on the way (empty ones included). */
  advance(b: number, onDone: (id: number) => void) {
    if (this.current >= 0) onDone(this.current);
    for (let id = this.current < 0 ? b : this.current + 1; id <= b; id++) {
      const s = this.ring[id % this.window]; // this slot held bucket id - window: drop it from the sum
      for (let i = 0; i < s.length; i++) if (s[i]) { this.sum[i] -= s[i]; s[i] = 0; }
      if (id < b) onDone(id);
    }
    this.current = b;
  }
  /** Count one placement at `pos` in the current bucket (per-bucket count saturates at 255). */
  add(pos: number) {
    const s = this.ring[this.current % this.window];
    if (s[pos] < 255) { s[pos]++; this.sum[pos]++; }
  }
}

// Sum of the (2r+1)x(2r+1) box around every pixel (clipped at edges), via two sliding passes: O(1) per pixel for any r.
export function boxSum(src: ArrayLike<number>, size: number, r: number): Uint32Array {
  const tmp = new Uint32Array(size * size), out = new Uint32Array(size * size);
  for (let y = 0; y < size; y++) {
    const row = y * size; let acc = 0;
    for (let x = 0; x < r && x < size; x++) acc += src[row + x];
    for (let x = 0; x < size; x++) {
      if (x + r < size) acc += src[row + x + r];
      if (x - r - 1 >= 0) acc -= src[row + x - r - 1];
      tmp[row + x] = acc;
    }
  }
  for (let x = 0; x < size; x++) {
    let acc = 0;
    for (let y = 0; y < r && y < size; y++) acc += tmp[y * size + x];
    for (let y = 0; y < size; y++) {
      if (y + r < size) acc += tmp[(y + r) * size + x];
      if (y - r - 1 >= 0) acc -= tmp[(y - r - 1) * size + x];
      out[y * size + x] = acc;
    }
  }
  return out;
}
