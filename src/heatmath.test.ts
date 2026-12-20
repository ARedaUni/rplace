import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { LEVELS, TrailingSum, boxSum, dequantise, quantise } from "./heatmath.ts";

describe("quantise", () => {
  it("maps nothing to 0 and 255+ placements to the top level", () => {
    expect(quantise(0)).toBe(0);
    expect(quantise(255)).toBe(LEVELS);
    expect(quantise(100_000)).toBe(LEVELS);
  });
  it("is monotonic and stays within 0..LEVELS", () =>
    fc.assert(fc.property(fc.nat(2000), fc.nat(2000), (a, b) => {
      const [lo, hi] = a < b ? [a, b] : [b, a];
      expect(quantise(lo)).toBeLessThanOrEqual(quantise(hi));
      expect(quantise(hi)).toBeLessThanOrEqual(LEVELS);
    })));
  it("dequantise inverts quantise at every level", () => {
    for (let l = 0; l <= LEVELS; l++) expect(quantise(dequantise(l))).toBe(l);
  });
});

describe("boxSum", () => {
  const naive = (src: number[], size: number, r: number) =>
    src.map((_, i) => {
      const x = i % size, y = Math.floor(i / size); let s = 0;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < size && yy < size) s += src[yy * size + xx];
      }
      return s;
    });
  it("equals the naive (2r+1)² sum, including at the edges and when r exceeds the grid", () =>
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 9 }), fc.integer({ min: 0, max: 12 }),
      fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 81, maxLength: 81 }),
      (size, r, values) => {
        const src = values.slice(0, size * size);
        expect(Array.from(boxSum(src, size, r))).toEqual(naive(src, size, r));
      })));
});

describe("TrailingSum", () => {
  // events: bucket ids never go backwards (the file is time-sorted), with gaps; positions in a tiny grid
  const events = fc.array(fc.record({ gap: fc.integer({ min: 0, max: 4 }), pos: fc.integer({ min: 0, max: 3 }) }), { maxLength: 60 })
    .map((es) => { let b = 100; return es.map(({ gap, pos }) => ({ bucket: (b += gap), pos })); });

  it("at the end of each bucket, sum = placements in the last `window` buckets; every bucket reported once, in order", () =>
    fc.assert(fc.property(events, fc.integer({ min: 1, max: 5 }), (evs, window) => {
      if (evs.length === 0) return;
      const t = new TrailingSum(4, window), done: number[] = [];
      const check = (id: number) => {
        done.push(id);
        const want = [0, 0, 0, 0];
        for (const e of evs) if (e.bucket <= id && e.bucket > id - window) want[e.pos]++;
        expect(Array.from(t.sum)).toEqual(want);
      };
      let cur = -1;
      for (const e of evs) { if (e.bucket !== cur) { t.advance(e.bucket, check); cur = e.bucket; } t.add(e.pos); }
      check(cur);
      const first = evs[0].bucket, last = evs[evs.length - 1].bucket;
      expect(done).toEqual(Array.from({ length: last - first + 1 }, (_, i) => first + i));
    })));
});
