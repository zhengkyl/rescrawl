import type { OutlineNode } from "rescrawl";
import { clamp, dist, lerp, type XY } from "./math.ts";

// a cubic's start, its two handles and its end
export type Bezier = [XY, XY, XY, XY];

// from one of the library's nodes to the next
export const bezierOf = (a: OutlineNode, b: XY): Bezier => [
  a,
  { x: a.c1x, y: a.c1y },
  { x: a.c2x, y: a.c2y },
  b,
];

// the weights of its points at u
export function weights(u: number): [number, number, number, number] {
  const v = 1 - u;
  return [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u];
}

export function pointAt([a, b, c, d]: Bezier, u: number): XY {
  const [w0, w1, w2, w3] = weights(u);
  return {
    x: w0 * a.x + w1 * b.x + w2 * c.x + w3 * d.x,
    y: w0 * a.y + w1 * b.y + w2 * c.y + w3 * d.y,
  };
}

const mix = (p: XY, q: XY, u: number): XY => ({ x: lerp(p.x, q.x, u), y: lerp(p.y, q.y, u) });

// the parts before and after u
export function splitAt([a, b, c, d]: Bezier, u: number): [Bezier, Bezier] {
  const ab = mix(a, b, u);
  const bc = mix(b, c, u);
  const cd = mix(c, d, u);
  const abc = mix(ab, bc, u);
  const bcd = mix(bc, cd, u);
  const m = mix(abc, bcd, u);
  return [
    [a, ab, abc, m],
    [m, bcd, cd, d],
  ];
}

const polygonOf = ([a, b, c, d]: Bezier) => dist(a, b) + dist(b, c) + dist(c, d);

// arc length, between the chord and the polygon, split
// in half until they agree within 0.01
export function lengthOf(c: Bezier, depth = 0): number {
  const chord = dist(c[0], c[3]);
  const polygon = polygonOf(c);
  if (polygon - chord < 0.01 || depth > 16) return (chord + polygon) / 2;
  const [before, after] = splitAt(c, 0.5);
  return lengthOf(before, depth + 1) + lengthOf(after, depth + 1);
}

// the u with `length` of it before
export function uAfter(c: Bezier, length: number): number {
  let lo = 0;
  let hi = 1;
  for (let j = 0; j < 16; j++) {
    const u = (lo + hi) / 2;
    if (lengthOf(splitAt(c, u)[0]) < length) lo = u;
    else hi = u;
  }
  return (lo + hi) / 2;
}

// points from `start` along each of `cs`, at most `step`
// apart
export function polyline(start: XY, cs: Bezier[], step: number): XY[] {
  const out = [start];
  for (const c of cs) {
    const n = Math.max(1, Math.ceil(polygonOf(c) / step));
    for (let j = 1; j <= n; j++) out.push(pointAt(c, j / n));
  }
  return out;
}

// the u nearest p, to 1/64
export function nearestU(c: Bezier, p: XY): number {
  const N = 64;
  let best = 0;
  let bestD = Infinity;
  for (let j = 0; j <= N; j++) {
    const d = dist(pointAt(c, j / N), p);
    if (d < bestD) {
      best = j / N;
      bestD = d;
    }
  }
  return best;
}

// one axis at u, and its first two derivatives
function axis(a: number, b: number, c: number, d: number, u: number): [number, number, number] {
  const v = 1 - u;
  const [w0, w1, w2, w3] = weights(u);
  return [
    w0 * a + w1 * b + w2 * c + w3 * d,
    3 * (v * v * (b - a) + 2 * v * u * (c - b) + u * u * (d - c)),
    6 * (v * (c - 2 * b + a) + u * (d - 2 * c + b)),
  ];
}

// one Newton step from u toward the u nearest p
export function nearerU([a, b, c, d]: Bezier, p: XY, u: number): number {
  const [x, dx, ddx] = axis(a.x, b.x, c.x, d.x, u);
  const [y, dy, ddy] = axis(a.y, b.y, c.y, d.y, u);
  const ex = x - p.x;
  const ey = y - p.y;
  const f = ex * dx + ey * dy;
  const df = dx * dx + dy * dy + ex * ddx + ey * ddy;
  // past a turning point, a step can go the wrong way
  if (df <= 0) return u;
  return clamp(u - f / df, 0, 1);
}
