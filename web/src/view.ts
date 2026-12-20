// What is on screen is ONE value: a View. Controls replace it; nothing else holds state.
// The viewer fetches what a view needs, paints once, and drops the result if a newer view was requested meanwhile.
export type View = { kind: "live" } | { kind: "scrub"; bucket: number; heat: boolean };
export type Frame = { colour: Uint8Array; heat?: Uint8Array };

export const urlsFor = (v: View): { colour: string; heat?: string } =>
  v.kind === "live" ? { colour: "/canvas" }
    : { colour: `/snapshot?b=${v.bucket}`, ...(v.heat && { heat: `/heatpx?b=${v.bucket}` }) };

type Deps = { fetchBytes: (url: string) => Promise<Uint8Array>; paint: (f: Frame) => void };

export function createViewer({ fetchBytes, paint }: Deps) {
  let latest: View | undefined;
  return {
    async show(view: View) {
      latest = view;
      const urls = urlsFor(view);
      const [colour, heat] = await Promise.all([fetchBytes(urls.colour), urls.heat ? fetchBytes(urls.heat) : undefined]);
      if (latest !== view) return; // a newer view was requested while we waited: this result is stale
      paint({ colour, heat: heat && (heat.length ? heat : new Uint8Array(colour.length)) }); // missing heat file = no activity
    },
  };
}
