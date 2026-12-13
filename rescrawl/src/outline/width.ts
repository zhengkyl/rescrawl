import type { CubicNode } from "../fit/cubics.ts";
import type { Curve } from "../fit/curve.ts";
import { derivative, dist, lerp, point, type XY } from "../math.ts";
import { type OutlineOptions, resolveOutlineOptions } from "../options.ts";

const MAX_SLOPE = 0.5; // radius/arc length

const STEPS = 16; // chords a segment, to measure arc length
// A still pen pools nothing for the first 50 ms, then
// `pooling` of the way left to maxSize every 100 ms.
const POOL_DELAY_MS = 50;
const POOL_STEP_MS = 100;

export type Radius = { r: number; slope: number };

// a sample's place on the curve, at node k + u, where
// the radius bends: its slope before and after
export type Knot = { k: number; u: number; r: number; before: number; after: number };

// the radius along a curve, at node k + u, straight
// between knots
export type Width = { at(k: number, u: number): Radius; knots: Knot[] };

// Each sample's radius as the pen leaves it. Moving
// spreads the ink toward the pressure's size, staying
// pools it toward maxSize. The spread eases by 1 − 1/e
// every `lag`, so the width trails the pressure by `lag`
// on average.
function sampleRadii(
  { samples }: Curve,
  o: OutlineOptions,
  radius: (p: number) => number,
): number[] {
  const hi = o.maxSize / 2;
  const lag = o.spread * o.maxSize;
  let r = 0;
  return samples.map((s, i) => {
    const target = radius(s.p);
    if (i === 0 || lag === 0) r = target;
    else r += (target - r) * (1 - Math.exp(-(s.s - samples[i - 1].s) / lag));
    const still = s.stay - POOL_DELAY_MS;
    if (still > 0) r += (hi - r) * (1 - (1 - o.pooling) ** (still / POOL_STEP_MS));
    return r;
  });
}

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
    u = Math.max(0, Math.min(1, u - f / fp));
  }
  return u;
}

// `s`: arc length
type Place = { k: number; u: number; s: number };

export function strokeWidth(options: Partial<OutlineOptions> = {}): (curve: Curve) => Width {
  const o = resolveOutlineOptions(options);
  const radius = (p: number) => lerp(o.minSize, o.maxSize, o.sizeCurve(p)) / 2;
  return (curve) => {
    const ns = curve.nodes;
    const lengths = new Lengths(ns);
    const radii = sampleRadii(curve, o, radius);

    const places: Place[] = [];
    const R: number[] = [];
    let seg = 0;
    curve.samples.forEach((sample, i) => {
      let at = { k: 0, u: 0, s: 0 };
      if (ns.length > 1) {
        while (seg + 2 < ns.length && ns[seg + 1].tStart <= sample.t) seg++;
        const u = nearest(ns[seg], ns[seg + 1], sample);
        at = { k: seg, u, s: lengths.at(seg, u) };
      }
      const last = places.length - 1;
      if (last >= 0 && at.s <= places[last].s) {
        R[last] = Math.max(R[last], radii[i]);
      } else {
        places.push(at);
        R.push(radii[i]);
      }
    });
    if (places.length === 0) {
      places.push({ k: 0, u: 0, s: 0 });
      R.push(radius(0.5));
    }
    const S = places.map((at) => at.s);
    const n = S.length;

    for (let j = 1; j < n; j++) R[j] = Math.max(R[j], R[j - 1] - MAX_SLOPE * (S[j] - S[j - 1]));
    for (let j = n - 2; j >= 0; j--)
      R[j] = Math.max(R[j], R[j + 1] - MAX_SLOPE * (S[j + 1] - S[j]));

    const slope: number[] = [];
    for (let j = 0; j + 1 < n; j++) slope.push((R[j + 1] - R[j]) / (S[j + 1] - S[j]));
    // a knot on a node is at the start of the segment after it,
    // except at the last node
    const knots = places.map(({ k, u }, j) => {
      const next = u === 1 && k + 2 < ns.length;
      return {
        k: next ? k + 1 : k,
        u: next ? 0 : u,
        r: R[j],
        before: j === 0 ? 0 : slope[j - 1],
        after: j === n - 1 ? 0 : slope[j],
      };
    });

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

    // Every node has a knot, so a segment's end takes
    // the slope coming in. The slope going out tilts
    // the edge before the node.
    return {
      at(k, u) {
        if (k >= ns.length - 1) return radiusAt(lengths.at(ns.length - 2, 1), true);
        return radiusAt(lengths.at(k, u), u === 1);
      },
      knots,
    };
  };
}
