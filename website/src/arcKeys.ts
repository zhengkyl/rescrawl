import type { CubicNode } from "rescrawl";

type P = [number, number];

const dist = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

// between the chord and the control polygon
// split in half until they agree within 0.01
export function cubicLength(a: P, b: P, c: P, d: P, depth = 0): number {
  const chord = dist(a, d);
  const polygon = dist(a, b) + dist(b, c) + dist(c, d);
  if (polygon - chord < 0.01 || depth > 16) return (chord + polygon) / 2;
  const ab = mid(a, b);
  const bc = mid(b, c);
  const cd = mid(c, d);
  const abc = mid(ab, bc);
  const bcd = mid(bc, cd);
  const m = mid(abc, bcd);
  return cubicLength(a, ab, abc, m, depth + 1) + cubicLength(m, bcd, cd, d, depth + 1);
}

// arc length from the start to each node
export function nodeArcs(ns: CubicNode[]): number[] {
  const at = ns.length > 0 ? [0] : [];
  for (let i = 1; i < ns.length; i++) {
    const a = ns[i - 1];
    const b = ns[i];
    at.push(at[i - 1] + cubicLength([a.x, a.y], [a.c1x, a.c1y], [a.c2x, a.c2y], [b.x, b.y]));
  }
  return at;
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
