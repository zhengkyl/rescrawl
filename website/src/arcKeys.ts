import type { CubicNode } from "rescrawl";
import { bezierOf, lengthOf, splitAt } from "./bezier.ts";

// arc length from the start to each node
export function nodeArcs(ns: CubicNode[]): number[] {
  const at = ns.length > 0 ? [0] : [];
  for (let i = 1; i < ns.length; i++) at.push(at[i - 1] + lengthOf(bezierOf(ns[i - 1], ns[i])));
  return at;
}

// arc length from the start to a node index + u
// `arcs`: from nodeArcs
export function arcAt(ns: CubicNode[], arcs: number[], at: number): number {
  const k = Math.floor(at);
  if (k === at) return arcs[k];
  return arcs[k] + lengthOf(splitAt(bezierOf(ns[k], ns[k + 1]), at - k)[0]);
}

// `t`: ms, `s`: arc length drawn by then
export type ArcKey = { t: number; s: number };

// a key where the pen reached each node
// and another where it left, after a dwell
// neighbors' times can overlap, so keep them in order
export function arcKeys(ns: CubicNode[]): ArcKey[] {
  const arcs = nodeArcs(ns);
  const keys: ArcKey[] = [];
  let t = -Infinity;
  ns.forEach((n, i) => {
    t = Math.max(t, n.tStart);
    keys.push({ t, s: arcs[i] });
    if (n.tEnd > t) {
      t = n.tEnd;
      keys.push({ t, s: arcs[i] });
    }
  });
  return keys;
}

// `keys` in order of `by`, the other value at `at`
// where `by` repeats, the last key's
export function along(keys: ArcKey[], by: "t" | "s", at: number): number {
  const other = by === "t" ? "s" : "t";
  let j = 0;
  while (j + 1 < keys.length && keys[j + 1][by] <= at) j++;
  const a = keys[j];
  const b = keys[j + 1];
  if (b == null || b[by] === a[by]) return a[other];
  return a[other] + ((at - a[by]) / (b[by] - a[by])) * (b[other] - a[other]);
}

// Douglas-Peucker, errors in ms
// an Infinity tolerance keeps the two end keys
// which plays the stroke at constant speed
export function simplifyArcKeys(keys: ArcKey[], tolerance: number): ArcKey[] {
  if (keys.length <= 2) return keys;
  const keep = new Array<boolean>(keys.length).fill(false);
  keep[0] = true;
  keep[keys.length - 1] = true;
  const split = (from: number, to: number) => {
    const a = keys[from];
    const b = keys[to];
    let worst = -1;
    let worstError = tolerance;
    for (let i = from + 1; i < to; i++) {
      const k = keys[i];
      const t = b.s > a.s ? a.t + ((k.s - a.s) / (b.s - a.s)) * (b.t - a.t) : k.t;
      const error = Math.abs(k.t - t);
      if (error > worstError) {
        worst = i;
        worstError = error;
      }
    }
    if (worst < 0) return;
    keep[worst] = true;
    split(from, worst);
    split(worst, to);
  };
  split(0, keys.length - 1);
  return keys.filter((_, i) => keep[i]);
}
