import type { CubicNode, WidthPoint } from "rescrawl";
import { arcAt, nodeArcs, uAfter } from "./arcKeys.ts";
import { widthAt } from "./cut.ts";
import { clamp, lerp } from "./math.ts";
import type { Stroke, StrokeNode } from "./stroke.ts";

export type XY = { x: number; y: number };

// a cubic's weights at u
function bernstein(u: number): [number, number, number, number] {
  const v = 1 - u;
  return [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u];
}

// the segment from a to b at u
export function pointAt(a: StrokeNode, b: StrokeNode, u: number): XY {
  const [w0, w1, w2, w3] = bernstein(u);
  return {
    x: w0 * a.x + w1 * a.ox + w2 * b.ix + w3 * b.x,
    y: w0 * a.y + w1 * a.oy + w2 * b.iy + w3 * b.y,
  };
}

// points along the curve from node `from` to node `to`,
// at most `step` apart
export function flatten(ns: StrokeNode[], from: number, to: number, step: number): XY[] {
  const out: XY[] = [ns[from]];
  for (let k = from; k < to; k++) {
    const a = ns[k];
    const b = ns[k + 1];
    const polygon =
      Math.hypot(a.ox - a.x, a.oy - a.y) +
      Math.hypot(b.ix - a.ox, b.iy - a.oy) +
      Math.hypot(b.x - b.ix, b.y - b.iy);
    const n = Math.max(1, Math.ceil(polygon / step));
    for (let j = 1; j <= n; j++) out.push(pointAt(a, b, j / n));
  }
  return out;
}

// the u on segment k nearest p, to 1/64 of the segment
export function nearestU(ns: StrokeNode[], k: number, p: XY): number {
  const N = 64;
  let best = 0;
  let bestD = Infinity;
  for (let j = 0; j <= N; j++) {
    const q = pointAt(ns[k], ns[k + 1], j / N);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bestD) {
      best = j / N;
      bestD = d;
    }
  }
  return best;
}

// each node takes the handle into it from the
// segment before
export function fromCubics(ns: CubicNode[]): StrokeNode[] {
  const last = ns.length - 1;
  return ns.map((n, k) => ({
    x: n.x,
    y: n.y,
    t: n.tStart,
    dur: n.tEnd - n.tStart,
    ix: k > 0 ? ns[k - 1].c2x : n.x,
    iy: k > 0 ? ns[k - 1].c2y : n.y,
    ox: k < last ? n.c1x : n.x,
    oy: k < last ? n.c1y : n.y,
    corner: n.corner,
  }));
}

export function toCubics(ns: StrokeNode[]): CubicNode[] {
  return ns.map((n, k) => {
    // the last node's handles are on it
    const next = ns[k + 1];
    const end = next == null;
    return {
      x: n.x,
      y: n.y,
      tStart: n.t,
      tEnd: n.t + n.dur,
      corner: n.corner,
      c1x: end ? n.x : n.ox,
      c1y: end ? n.y : n.oy,
      c2x: end ? n.x : next.ix,
      c2y: end ? n.y : next.iy,
    };
  });
}

const shift = (n: StrokeNode, dx: number, dy: number): StrokeNode => ({
  ...n,
  x: n.x + dx,
  y: n.y + dy,
  ix: n.ix + dx,
  iy: n.iy + dy,
  ox: n.ox + dx,
  oy: n.oy + dy,
});

// the strokes at `indices`
export function moveStrokes(
  strokes: Stroke[],
  indices: number[],
  dx: number,
  dy: number,
): Stroke[] {
  const moved = new Set(indices);
  return strokes.map((s, i) =>
    moved.has(i)
      ? {
          ...s,
          nodes: s.nodes.map((n) => shift(n, dx, dy)),
        }
      : s,
  );
}

// the nodes' handles go with them
export function moveNodes(ns: StrokeNode[], ks: number[], dx: number, dy: number): StrokeNode[] {
  const moved = new Set(ks);
  return ns.map((n, k) => (moved.has(k) ? shift(n, dx, dy) : n));
}

// a smooth node's other handle turns to stay opposite,
// keeping its length
// `free`: the node becomes a corner, so the other stays
export function moveHandle(
  ns: StrokeNode[],
  k: number,
  side: "in" | "out",
  to: XY,
  free = false,
): StrokeNode[] {
  const n = { ...ns[k] };
  const inner = k > 0 && k < ns.length - 1;
  if (inner && free) n.corner = true;
  // the other handle, from the node
  let ox = side === "in" ? n.ox - n.x : n.ix - n.x;
  let oy = side === "in" ? n.oy - n.y : n.iy - n.y;
  const dx = to.x - n.x;
  const dy = to.y - n.y;
  const reach = Math.hypot(dx, dy);
  if (inner && !n.corner && reach > 0) {
    const keep = Math.hypot(ox, oy);
    ox = (-dx / reach) * keep;
    oy = (-dy / reach) * keep;
  }
  if (side === "in") Object.assign(n, { ix: to.x, iy: to.y, ox: n.x + ox, oy: n.y + oy });
  else Object.assign(n, { ox: to.x, oy: to.y, ix: n.x + ox, iy: n.y + oy });
  return ns.map((m, j) => (j === k ? n : m));
}

// a smooth node's handles line up along the way from
// the handle in to the handle out, or from neighbor to
// neighbor, and a handle on its node reaches a third
// of the way to its neighbor
export function setCorner(ns: StrokeNode[], k: number, corner: boolean): StrokeNode[] {
  const n = { ...ns[k], corner };
  const prev = ns[k - 1];
  const next = ns[k + 1];
  if (!corner && prev != null && next != null) {
    const dir = unit(n.ox - n.ix, n.oy - n.iy) ?? unit(next.x - prev.x, next.y - prev.y);
    if (dir != null) {
      const reachIn =
        Math.hypot(n.ix - n.x, n.iy - n.y) || Math.hypot(prev.x - n.x, prev.y - n.y) / 3;
      const reachOut =
        Math.hypot(n.ox - n.x, n.oy - n.y) || Math.hypot(next.x - n.x, next.y - n.y) / 3;
      n.ix = n.x - dir.x * reachIn;
      n.iy = n.y - dir.y * reachIn;
      n.ox = n.x + dir.x * reachOut;
      n.oy = n.y + dir.y * reachOut;
    }
  }
  return ns.map((m, j) => (j === k ? n : m));
}

// how near an end a drag bends as it does at the end
const BEND_END = 0.15;

// segment k's point at u follows a drag by dx, dy, the
// handles moving least. Nearer an end than BEND_END,
// they move as for there, so the point lags.
// A smooth end's other handle turns to stay opposite
export function bend(ns: StrokeNode[], k: number, u: number, dx: number, dy: number): StrokeNode[] {
  const [, b1, b2] = bernstein(clamp(u, BEND_END, 1 - BEND_END));
  const sum = b1 * b1 + b2 * b2;
  const a = ns[k];
  const b = ns[k + 1];
  const out = { x: a.ox + (b1 * dx) / sum, y: a.oy + (b1 * dy) / sum };
  const into = { x: b.ix + (b2 * dx) / sum, y: b.iy + (b2 * dy) / sum };
  return moveHandle(moveHandle(ns, k, "out", out), k + 1, "in", into);
}

// splits segment k at u, without changing its shape
export function split(stroke: Stroke, k: number, u: number): Stroke {
  const ns = stroke.nodes;
  const a = ns[k];
  const b = ns[k + 1];
  const mix = (p: XY, q: XY): XY => ({ x: lerp(p.x, q.x, u), y: lerp(p.y, q.y, u) });
  const p01 = mix(a, { x: a.ox, y: a.oy });
  const p12 = mix({ x: a.ox, y: a.oy }, { x: b.ix, y: b.iy });
  const p23 = mix({ x: b.ix, y: b.iy }, b);
  const p012 = mix(p01, p12);
  const p123 = mix(p12, p23);
  const m = mix(p012, p123);
  const added: StrokeNode = {
    x: m.x,
    y: m.y,
    // the rest can end after the next node's time
    t: lerp(Math.min(a.t + a.dur, b.t), b.t, u),
    dur: 0,
    ix: p012.x,
    iy: p012.y,
    ox: p123.x,
    oy: p123.y,
    corner: false,
  };
  const place = (at: number) => {
    if (at <= k) return at;
    if (at >= k + 1) return at + 1;
    const v = at - k;
    return v <= u ? k + v / u : k + 1 + (v - u) / (1 - u);
  };
  return {
    ...stroke,
    nodes: [
      ...ns.slice(0, k),
      { ...a, ox: p01.x, oy: p01.y },
      added,
      { ...b, ix: p23.x, iy: p23.y },
      ...ns.slice(k + 2),
    ],
    widths: stroke.widths?.map((p) => ({ ...p, at: place(p.at) })),
  };
}

// handles a third of the way along the chord, and a
// smooth end's other handle turned to line up with it
export function straighten(ns: StrokeNode[], k: number): StrokeNode[] {
  const a = ns[k];
  const b = ns[k + 1];
  const dx = (b.x - a.x) / 3;
  const dy = (b.y - a.y) / 3;
  const out = moveHandle(ns, k, "out", { x: a.x + dx, y: a.y + dy });
  return moveHandle(out, k + 1, "in", { x: b.x - dx, y: b.y - dy });
}

// each run of removed nodes between two kept ones
// becomes one segment, its handles keeping their
// directions and fit to the old shape. Past the first or
// last kept node, it becomes the end.
// Leaves at least two nodes
export function remove(stroke: Stroke, ks: number[]): Stroke {
  const ns = stroke.nodes;
  const gone = new Set(ks);
  const kept = ns.flatMap((_, k) => (gone.has(k) ? [] : [k]));
  if (kept.length < 2 || kept.length === ns.length) return stroke;
  const last = kept.length - 1;
  const out = kept.map((k) => ns[k]);
  if (kept[0] > 0) out[0] = { ...out[0], ix: out[0].x, iy: out[0].y };
  if (kept[last] < ns.length - 1) {
    out[last] = { ...out[last], ox: out[last].x, oy: out[last].y };
  }
  for (let j = 0; j < last; j++) {
    const ka = kept[j];
    const kb = kept[j + 1];
    if (kb === ka + 1) continue;
    const a = out[j];
    const b = out[j + 1];
    const chord = unit(b.x - a.x, b.y - a.y) ?? { x: 1, y: 0 };
    const first = ns[ka + 1];
    const end = ns[kb - 1];
    const ta = unit(a.ox - a.x, a.oy - a.y) ?? unit(first.x - a.x, first.y - a.y) ?? chord;
    const tb = unit(b.x - b.ix, b.y - b.iy) ?? unit(b.x - end.x, b.y - end.y) ?? chord;
    const { inLen, outLen } = fitHandles(a, b, ta, tb, flatten(ns, ka, kb, 1));
    out[j] = { ...a, ox: a.x + ta.x * outLen, oy: a.y + ta.y * outLen };
    out[j + 1] = { ...b, ix: b.x - tb.x * inLen, iy: b.y - tb.y * inLen };
  }
  return { ...stroke, nodes: out, widths: stroke.widths && keepWidths(stroke, kept, out) };
}

// the widths of the nodes `kept`, as far along each
// joined segment as they were along the old ones, and
// the width at each new end
// `joined`: the kept nodes, their handles fit
function keepWidths({ nodes, widths }: Stroke, kept: number[], joined: StrokeNode[]): WidthPoint[] {
  const cubics = toCubics(nodes);
  const arcs = nodeArcs(cubics);
  const spots = widths!.map((p) => arcAt(cubics, arcs, p.at));
  const after = toCubics(joined);
  const afterArcs = nodeArcs(after);
  const first = kept[0];
  const end = kept[kept.length - 1];
  const out: WidthPoint[] = [];
  let j = 0;
  widths!.forEach((p, i) => {
    if (p.at < first || p.at > end) return;
    while (j + 2 < kept.length && kept[j + 1] <= p.at) j++;
    const a = kept[j];
    const b = kept[j + 1];
    const length = arcs[b] - arcs[a];
    let u = p.at - a;
    if (b > a + 1) {
      const part = length > 0 ? (spots[i] - arcs[a]) / length : 0;
      u = uAfter(after[j], after[j + 1], part * (afterArcs[j + 1] - afterArcs[j]));
    }
    out.push({ ...p, at: j + u });
  });
  const at = (k: number) => widthAt(widths!, spots, arcs[k]);
  if (out[0]?.at !== 0) out.unshift({ at: 0, w: at(first) });
  const last = kept.length - 1;
  if (out[out.length - 1].at !== last) out.push({ at: last, w: at(end) });
  return out;
}

function unit(dx: number, dy: number): XY | null {
  const len = Math.hypot(dx, dy);
  return len > 0 ? { x: dx / len, y: dy / len } : null;
}

// Up to this many solves in fitHandles. After each,
// the points' u step toward their nearest on the curve.
const FIT_ITERATIONS = 9;

// least squares for the handle lengths along ta and tb,
// the points spaced by chord length at first
// (Schneider's method)
function fitHandles(a: XY, b: XY, ta: XY, tb: XY, ps: XY[]): { inLen: number; outLen: number } {
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  let fit = { inLen: chord / 3, outLen: chord / 3 };
  const s = [0];
  for (let i = 1; i < ps.length; i++) {
    s.push(s[i - 1] + Math.hypot(ps[i].x - ps[i - 1].x, ps[i].y - ps[i - 1].y));
  }
  const total = s[s.length - 1];
  if (total === 0) return fit;
  const us = s.map((v) => v / total);
  for (let round = 0; round < FIT_ITERATIONS; round++) {
    let c00 = 0;
    let c01 = 0;
    let c11 = 0;
    let x0 = 0;
    let x1 = 0;
    for (let i = 0; i < ps.length; i++) {
      const [b0, b1, b2, b3] = bernstein(us[i]);
      // the curve is base + b1 * outLen * ta - b2 * inLen * tb
      const A0 = { x: ta.x * b1, y: ta.y * b1 };
      const A1 = { x: -tb.x * b2, y: -tb.y * b2 };
      const rx = ps[i].x - (b0 + b1) * a.x - (b2 + b3) * b.x;
      const ry = ps[i].y - (b0 + b1) * a.y - (b2 + b3) * b.y;
      c00 += A0.x * A0.x + A0.y * A0.y;
      c01 += A0.x * A1.x + A0.y * A1.y;
      c11 += A1.x * A1.x + A1.y * A1.y;
      x0 += A0.x * rx + A0.y * ry;
      x1 += A1.x * rx + A1.y * ry;
    }
    const det = c00 * c11 - c01 * c01;
    if (det === 0) break;
    const outLen = (x0 * c11 - x1 * c01) / det;
    const inLen = (c00 * x1 - c01 * x0) / det;
    // handles pointing backward fold the segment
    if (outLen <= 0 || inLen <= 0) break;
    fit = { inLen, outLen };
    const c = [
      a,
      { x: a.x + ta.x * outLen, y: a.y + ta.y * outLen },
      { x: b.x - tb.x * inLen, y: b.y - tb.y * inLen },
      b,
    ];
    for (let i = 0; i < ps.length; i++) us[i] = newton(c, ps[i], us[i]);
  }
  return fit;
}

// one axis of a cubic at u, and its first two derivatives
function axis(a: number, b: number, c: number, d: number, u: number): [number, number, number] {
  const v = 1 - u;
  const [w0, w1, w2, w3] = bernstein(u);
  return [
    w0 * a + w1 * b + w2 * c + w3 * d,
    3 * (v * v * (b - a) + 2 * v * u * (c - b) + u * u * (d - c)),
    6 * (v * (c - 2 * b + a) + u * (d - 2 * c + b)),
  ];
}

// one Newton step toward the u on cubic c nearest p
function newton(c: XY[], p: XY, u: number): number {
  const [x, dx, ddx] = axis(c[0].x, c[1].x, c[2].x, c[3].x, u);
  const [y, dy, ddy] = axis(c[0].y, c[1].y, c[2].y, c[3].y, u);
  const ex = x - p.x;
  const ey = y - p.y;
  const f = ex * dx + ey * dy;
  const df = dx * dx + dy * dy + ex * ddx + ey * ddy;
  // past a turning point, a step can go the wrong way
  if (df <= 0) return u;
  return clamp(u - f / df, 0, 1);
}
