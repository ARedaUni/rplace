import { describe, expect, it } from "vitest";
import { createViewer, urlsFor, type Frame, type View } from "./view.ts";

const SIZE = 4;
const bytes = (n: number) => new Uint8Array(SIZE).fill(n);

// A fake network where the test decides when (and in what order) each request answers.
function fakeNet() {
  const pending: { url: string; answer: (b: Uint8Array) => void }[] = [];
  const fetchBytes = (url: string) => new Promise<Uint8Array>((answer) => pending.push({ url, answer }));
  const answer = (url: string, b: Uint8Array) => pending.filter((p) => p.url === url).forEach((p) => p.answer(b));
  return { fetchBytes, answer };
}
const setup = () => {
  const net = fakeNet(), painted: Frame[] = [];
  const viewer = createViewer({ fetchBytes: net.fetchBytes, paint: (f) => painted.push(f) });
  return { net, painted, viewer };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("urlsFor", () => {
  it("live needs only the live canvas", () => expect(urlsFor({ kind: "live" })).toEqual({ colour: "/canvas" }));
  it("scrub needs the snapshot", () =>
    expect(urlsFor({ kind: "scrub", bucket: 7, heat: false })).toEqual({ colour: "/snapshot?b=7" }));
  it("scrub with heat also needs the heat map", () =>
    expect(urlsFor({ kind: "scrub", bucket: 7, heat: true })).toEqual({ colour: "/snapshot?b=7", heat: "/heatpx?b=7" }));
});

describe("viewer", () => {
  it("paints once per view, with heat included, never colour-then-heat (the flicker bug)", async () => {
    const { net, painted, viewer } = setup();
    const done = viewer.show({ kind: "scrub", bucket: 1, heat: true });
    net.answer("/snapshot?b=1", bytes(1));
    await tick(); expect(painted).toHaveLength(0); // heat has not arrived: no half-painted frame
    net.answer("/heatpx?b=1", bytes(9));
    await done;
    expect(painted).toEqual([{ colour: bytes(1), heat: bytes(9) }]);
  });

  it("without heat, paints the snapshot alone", async () => {
    const { net, painted, viewer } = setup();
    const done = viewer.show({ kind: "scrub", bucket: 1, heat: false });
    net.answer("/snapshot?b=1", bytes(1));
    await done;
    expect(painted).toEqual([{ colour: bytes(1), heat: undefined }]);
  });

  it("latest wins: a slow earlier request that answers last is dropped", async () => {
    const { net, painted, viewer } = setup();
    const first = viewer.show({ kind: "scrub", bucket: 1, heat: false });
    const second = viewer.show({ kind: "scrub", bucket: 2, heat: false });
    net.answer("/snapshot?b=2", bytes(2));
    await second;
    net.answer("/snapshot?b=1", bytes(1)); // arrives late
    await first;
    expect(painted).toEqual([{ colour: bytes(2), heat: undefined }]);
  });

  it("ten rapid scrub steps paint only the last one", async () => {
    const { net, painted, viewer } = setup();
    const all = Array.from({ length: 10 }, (_, i) => viewer.show({ kind: "scrub", bucket: i, heat: false }));
    for (let i = 0; i < 10; i++) net.answer(`/snapshot?b=${i}`, bytes(i));
    await Promise.all(all);
    expect(painted).toEqual([{ colour: bytes(9), heat: undefined }]);
  });

  it("switching to live drops a scrub still in flight", async () => {
    const { net, painted, viewer } = setup();
    const scrub = viewer.show({ kind: "scrub", bucket: 5, heat: false });
    const live = viewer.show({ kind: "live" });
    net.answer("/canvas", bytes(3));
    net.answer("/snapshot?b=5", bytes(5));
    await Promise.all([scrub, live]);
    expect(painted).toEqual([{ colour: bytes(3), heat: undefined }]);
  });

  it("a bucket with no heat file shows as no activity, not an error", async () => {
    const { net, painted, viewer } = setup();
    const done = viewer.show({ kind: "scrub", bucket: 1, heat: true });
    net.answer("/snapshot?b=1", bytes(1));
    net.answer("/heatpx?b=1", new Uint8Array(0)); // 404 body
    await done;
    expect(painted).toEqual([{ colour: bytes(1), heat: bytes(0) }]);
  });

  it("polling the same live view repeatedly keeps painting", async () => {
    const { net, painted, viewer } = setup();
    const live: View = { kind: "live" };
    const a = viewer.show(live); net.answer("/canvas", bytes(1)); await a;
    const b = viewer.show(live); net.answer("/canvas", bytes(2)); await b;
    expect(painted.map((f) => f.colour[0])).toEqual([1, 2]);
  });
});
