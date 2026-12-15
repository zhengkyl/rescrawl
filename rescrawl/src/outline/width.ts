import type { CubicNode } from "../fit/cubics.ts";
import type { Curve } from "../fit/curve.ts";
import { clamp, derivative, dist, lerp, point, type XY } from "../math.ts";
import { type OutlineOptions, resolveOutlineOptions, type SpeedOptions } from "../options.ts";
import { makeSpeedPressure } from "./speed.ts";

const MAX_SLOPE = 0.5; // radius/arc length

const STEPS = 16; // chords a segment, to measure arc length
const POOL_DELAY_MS = 50; // a still pen pools nothing before

// A width along a line: `w`, 0 to 1 of the size, as the
// pen came to `at`, the node index + u. While the pen
// rested there, it grew to each of `grow` in turn, `t` ms
// after it came.
export type WidthPoint = { at: number; w: number; grow?: { t: number; w: number }[] };

// as the pen left
export const finalWidth = (p: WidthPoint) => (p.grow == null ? p.w : p.grow[p.grow.length - 1].w);

export type Radius = { r: number; slope: number };

// a width point's place on the curve, at node k + u,
// where the radius bends: its slope before and after
export type Knot = { k: number; u: number; r: number; before: number; after: number };

// the radius along a curve, at node k + u, straight
// between knots
export type Width = { at(k: number, u: number): Radius; knots: Knot[] };

// arc length from the start at node k + u, by chords
class Lengths {
  private table: Float64Array;
  constructor(ns: CubicNode[]) {
    this.table = new Float64Array(Math.max(0, ns.length - 1) * (STEPS + 1));
    let s = 0;
    for (let k = 0; k + 1 < ns.length; k++) {
      let prev: XY = ns[k];
      for (let j = 0; j <= STEPS; j++) {
        const p = point(ns[k], ns[k + 1], j / STEPS);
        s += dist(prev, p);
        this.table[k * (STEPS + 1) + j] = s;
        prev = p;
      }
    }
  }
  at(k: number, u: number): number {
    if (this.table.length === 0) return 0;
    const f = u * STEPS;
    const j = Math.min(STEPS - 1, Math.floor(f));
    const a = this.table[k * (STEPS + 1) + j];
    const b = this.table[k * (STEPS + 1) + j + 1];
    return a + (b - a) * (f - j);
  }
}

function nearest(a: CubicNode, b: CubicNode, p: XY): number {
  let best = 0;
  let bestD = Infinity;
  for (let j = 0; j <= 8; j++) {
    const d = dist(point(a, b, j / 8), p);
    if (d < bestD) {
      bestD = d;
      best = j / 8;
    }
  }
  let u = best;
  for (let step = 0; step < 3; step++) {
    const v = 1 - u;
    const q = point(a, b, u);
    const { x: dx, y: dy } = derivative(a, b, u);
    const ddx = 6 * (v * (a.c2x - 2 * a.c1x + a.x) + u * (b.x - 2 * a.c2x + a.c1x));
    const ddy = 6 * (v * (a.c2y - 2 * a.c1y + a.y) + u * (b.y - 2 * a.c2y + a.c1y));
    const f = (q.x - p.x) * dx + (q.y - p.y) * dy;
    const fp = dx * dx + dy * dy + (q.x - p.x) * ddx + (q.y - p.y) * ddy;
    if (fp <= 0) break;
    u = clamp(u - f / fp, 0, 1);
  }
  return u;
}

// Each sample's width. Moving eases it toward the
// pressure's size, by 1 − 1/e every `lag`, so the width
// trails the pressure by `lag` on average. Staying pools
// ink, up to maxSize.
// `speed`: pressure from speed, else the points' own
// `tolerance`: drawing px the width may be off, to keep
// fewer points
export function makeWidths(
  options: Partial<OutlineOptions> = {},
  speed?: Partial<SpeedOptions>,
): (curve: Curve, tolerance?: number) => WidthPoint[] {
  const o = resolveOutlineOptions(options);
  const pressure = speed == null ? (x: Curve) => x : makeSpeedPressure(speed);
  const widthOf = (p: number) => lerp(o.minSize, o.maxSize, o.sizeCurve(p)) / o.maxSize;
  const lag = o.taper * o.maxSize;
  const rate = o.pooling / 1000;
  return (curve, tolerance = 0) => {
    const ns = curve.nodes;
    const { samples } = pressure(curve);
    const lengths = new Lengths(ns);
    const points: WidthPoint[] = [];
    // arc length at each point
    const S: number[] = [];
    let came = 0;
    let w = 0;
    let seg = 0;
    samples.forEach((sample, i) => {
      const target = widthOf(sample.p);
      if (i === 0 || lag === 0) w = target;
      else w += (target - w) * (1 - Math.exp(-(sample.s - samples[i - 1].s) / lag));

      let k = 0;
      let u = 0;
      if (ns.length > 1) {
        while (seg + 2 < ns.length && ns[seg + 1].tStart <= sample.t) seg++;
        k = seg;
        u = nearest(ns[k], ns[k + 1], sample);
      }
      const s = lengths.at(k, u);
      // else the pen got no further, so it still rests
      // at the last point
      if (points.length === 0 || s > S[S.length - 1]) {
        points.push({ at: k + u, w });
        S.push(s);
        came = sample.t;
      }
      const point = points[points.length - 1];
      const grow = (since: number, t: number) => {
        const before = finalWidth(point);
        if (w > before) (point.grow ??= []).push({ t: since, w: before }, { t, w });
      };
      const since = sample.t - came;
      grow(since, since);
      const still = sample.stay - POOL_DELAY_MS;
      if (still > 0 && w < 1 && rate > 0) {
        const growing = Math.min(still, (1 - w) / rate);
        w = Math.min(1, w + rate * still);
        grow(since + POOL_DELAY_MS, since + POOL_DELAY_MS + growing);
      }
    });
    if (points.length === 0) return [{ at: 0, w: widthOf(0.5) }];
    return tolerance > 0 ? thin(points, S, o.maxSize, tolerance) : points;
  };
}

// The widths as `radiusAlong` draws them, where each
// point widens those near it
function spread(S: number[], R: number[]): number[] {
  const out = [...R];
  const n = S.length;
  for (let j = 1; j < n; j++) out[j] = Math.max(out[j], out[j - 1] - MAX_SLOPE * (S[j] - S[j - 1]));
  for (let j = n - 2; j >= 0; j--)
    out[j] = Math.max(out[j], out[j + 1] - MAX_SLOPE * (S[j + 1] - S[j]));
  return out;
}

// the points that keep the width within `tolerance`,
// straight between them
function thin(points: WidthPoint[], S: number[], size: number, tolerance: number): WidthPoint[] {
  const n = points.length;
  const W = points.map((p) => finalWidth(p) * size);
  const keep = points.map(
    (p, i) => i === 0 || i === n - 1 || (p.grow != null && W[i] - p.w * size > tolerance),
  );
  // the widest gap from `want` to the line from a to b,
  // or undefined within tolerance
  const worst = (want: number[], a: number, b: number, wa: number, wb: number) => {
    let at: number | undefined;
    let most = tolerance;
    for (let i = a + 1; i < b; i++) {
      const gap = Math.abs(want[i] - lerp(wa, wb, (S[i] - S[a]) / (S[b] - S[a])));
      if (gap <= most) continue;
      most = gap;
      at = i;
    }
    return at;
  };
  const split = (a: number, b: number) => {
    const i = worst(W, a, b, W[a], W[b]);
    if (i == null) return;
    keep[i] = true;
    split(a, i);
    split(i, b);
  };
  const kept = () => points.flatMap((_, i) => (keep[i] ? [i] : []));
  const stops = kept();
  for (let j = 0; j + 1 < stops.length; j++) split(stops[j], stops[j + 1]);

  // the same once spread, half the size each side
  const full = spread(
    S,
    W.map((w) => w / 2),
  ).map((r) => 2 * r);
  for (let added = true; added;) {
    added = false;
    const ks = kept();
    const some = spread(
      ks.map((k) => S[k]),
      ks.map((k) => W[k] / 2),
    );
    for (let j = 0; j + 1 < ks.length; j++) {
      const i = worst(full, ks[j], ks[j + 1], 2 * some[j], 2 * some[j + 1]);
      if (i == null) continue;
      keep[i] = true;
      added = true;
    }
  }
  return points.filter((_, i) => keep[i]);
}

// the radius of a line with `widths`, at `size`
export function radiusAlong(ns: CubicNode[], widths: WidthPoint[], size: number): Width {
  const lengths = new Lengths(ns);
  const places: { k: number; u: number }[] = [];
  const S: number[] = [];
  let R: number[] = [];
  for (const p of widths) {
    const k = Math.max(0, Math.min(ns.length - 2, Math.floor(p.at)));
    const u = p.at - k;
    const s = lengths.at(k, u);
    const r = (finalWidth(p) * size) / 2;
    const last = S.length - 1;
    if (last >= 0 && s <= S[last]) {
      R[last] = Math.max(R[last], r);
      continue;
    }
    // a knot on a node is at the start of the segment
    // after it, except at the last node
    places.push({ k, u });
    S.push(s);
    R.push(r);
  }
  R = spread(S, R);

  const n = S.length;
  const slope: number[] = [];
  for (let j = 0; j + 1 < n; j++) slope.push((R[j + 1] - R[j]) / (S[j + 1] - S[j]));
  const knots = places.map(({ k, u }, j) => ({
    k,
    u,
    r: R[j],
    before: j === 0 ? 0 : slope[j - 1],
    after: j === n - 1 ? 0 : slope[j],
  }));

  // `coming`: on a knot, the slope into it
  const radiusAt = (s: number, coming: boolean): Radius => {
    if (n === 1 || s < S[0]) return { r: R[0], slope: 0 };
    if (s > S[n - 1]) return { r: R[n - 1], slope: 0 };
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (coming ? S[mid] < s : S[mid] <= s) lo = mid;
      else hi = mid;
    }
    return { r: R[lo] + slope[lo] * (s - S[lo]), slope: slope[lo] };
  };

  // A segment's end takes the slope coming in. The slope
  // going out tilts the edge before the node.
  return {
    at(k, u) {
      if (k >= ns.length - 1) return radiusAt(lengths.at(ns.length - 2, 1), true);
      return radiusAt(lengths.at(k, u), u === 1);
    },
    knots,
  };
}
