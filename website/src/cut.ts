import { type CubicNode, finalWidth, type WidthPoint } from "rescrawl";
import { along, arcAt, type ArcKey, arcKeys, nodeArcs } from "./arcKeys.ts";
import { bezierOf, splitAt, uAfter } from "./bezier.ts";
import { clamp, lerp } from "./math.ts";

// a stroke's line and widths, to cut where the pen was
// `arcs`, `spots`: arc length to each node and width
// `times`: from arcKeys
export type Replay = {
  nodes: CubicNode[];
  widths?: WidthPoint[];
  arcs: number[];
  spots: number[];
  times: ArcKey[];
};

export function replayOf(nodes: CubicNode[], widths?: WidthPoint[]): Replay {
  const arcs = nodeArcs(nodes);
  const spots = widths?.map((p) => arcAt(nodes, arcs, p.at)) ?? [];
  return { nodes, widths, arcs, spots, times: arcKeys(nodes) };
}

// the finished width at arc length `s`
export function widthAt(widths: WidthPoint[], spots: number[], s: number): number {
  const i = spots.findIndex((spot) => spot >= s);
  if (i < 0) return finalWidth(widths[widths.length - 1]);
  const w = finalWidth(widths[i]);
  if (i === 0 || spots[i] === s) return w;
  return lerp(finalWidth(widths[i - 1]), w, (s - spots[i - 1]) / (spots[i] - spots[i - 1]));
}

// once the pen rested there `ms`
function widthAfter(p: WidthPoint, ms: number): number {
  let from = { t: 0, w: p.w };
  for (const to of p.grow ?? []) {
    if (ms < to.t) return lerp(from.w, to.w, clamp((ms - from.t) / (to.t - from.t), 0, 1));
    from = to;
  }
  return from.w;
}

// arc lengths this near are one place
const SAME = 1e-6;

// the stroke as far as the pen got by `time`, its last
// pool the size it was then
export function cutAt(r: Replay, time: number): { nodes: CubicNode[]; widths?: WidthPoint[] } {
  const { nodes: ns, arcs, times } = r;
  const total = arcs[arcs.length - 1];
  // a dot has no length
  const s = total === 0 ? 0 : along(times, "t", time);
  let k = 0;
  while (k + 2 < ns.length && arcs[k + 1] <= s) k++;
  const within = s - arcs[k];
  // on a node, an empty segment would have no tangent
  if (total === 0 || within <= 0) {
    const nodes = total === 0 ? ns : ns.slice(0, k + 1);
    return { nodes, widths: cutWidths(r, time, s, (at) => at, k) };
  }
  const segment = bezierOf(ns[k], ns[k + 1]);
  const u = uAfter(segment, within);
  const [[, c1, c2, { x, y }]] = splitAt(segment, u);
  const head = { ...ns[k], c1x: c1.x, c1y: c1.y, c2x: c2.x, c2y: c2.y };
  const tip = { x, y, tStart: time, tEnd: time, corner: false, c1x: x, c1y: y, c2x: x, c2y: y };
  const place = (at: number) => (at <= k ? at : Math.min(k + 1, k + (at - k) / u));
  return { nodes: [...ns.slice(0, k), head, tip], widths: cutWidths(r, time, s, place, k + 1) };
}

// the stroke from arc length `s` on, its pools full
// `s`: before its end
export function cutFrom(r: Replay, s: number): { nodes: CubicNode[]; widths?: WidthPoint[] } {
  const { nodes: ns, widths, arcs, spots } = r;
  let k = 0;
  while (k + 2 < ns.length && arcs[k + 1] <= s) k++;
  const segment = bezierOf(ns[k], ns[k + 1]);
  const u = uAfter(segment, s - arcs[k]);
  const [, [{ x, y }, c1, c2]] = splitAt(segment, u);
  const tail = { ...ns[k], x, y, corner: false, c1x: c1.x, c1y: c1.y, c2x: c2.x, c2y: c2.y };
  const place = (at: number) => (at < k + 1 ? Math.max(0, (at - k - u) / (1 - u)) : at - k);
  return {
    nodes: [tail, ...ns.slice(k + 1)],
    widths: widths && [
      { at: 0, w: widthAt(widths, spots, s) },
      ...widths.filter((_, i) => spots[i] > s + SAME).map((p) => ({ ...p, at: place(p.at) })),
    ],
  };
}

// the widths up to arc length `s`, at node `end` of the
// cut line
// `place`: from a place on the line to the cut one
function cutWidths(
  { widths, spots, times }: Replay,
  time: number,
  s: number,
  place: (at: number) => number,
  end: number,
): WidthPoint[] | undefined {
  if (widths == null) return undefined;
  const i = spots.findIndex((spot) => spot > s + SAME);
  const taken = widths.slice(0, i < 0 ? widths.length : i);
  const out = taken.map((p) => ({ ...p, at: place(p.at) }));
  const last = taken.length - 1;
  // one width before the first
  if (last < 0) return [{ at: 0, w: widths[0].w }];
  if (spots[last] > s - SAME) {
    const came = times.find((key) => key.s >= s - SAME)!.t;
    out[last] = { at: out[last].at, w: widthAfter(taken[last], time - came) };
  } else if (i > 0) {
    // on the way to the width the pen came to next with
    const f = (s - spots[last]) / (spots[i] - spots[last]);
    out.push({ at: end, w: lerp(finalWidth(taken[last]), widths[i].w, f) });
  }
  return out;
}
