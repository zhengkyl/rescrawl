import type { CubicNode } from "../fit/cubics.ts";
import type { Curve } from "../fit/curve.ts";
import { chordRule, clamp11, dist, lerp } from "../math.ts";
import { type OutlineOptions, OUTLINE_DEFAULTS, withDefaults } from "../options.ts";
import { sampleRadii } from "./width.ts";

export type OutlineNode = {
  x: number;
  y: number;
  c1x: number;
  c1y: number;
  c2x: number;
  c2y: number;
};

// one closed shape per run between cuts
// `from`, `to`: the curve nodes it covers
export type OutlineShape = { nodes: OutlineNode[]; from: number; to: number };

// `tolerance`: the curve's, for writeOutline
export type Outline = { shapes: OutlineShape[]; tolerance: number };

type Contact = { x: number; y: number; tx: number; ty: number };

function bezier(A: Contact, B: Contact): OutlineNode {
  const m = chordRule(dist(A, B), A.tx, A.ty, B.tx, B.ty) / 3;
  return {
    x: A.x,
    y: A.y,
    c1x: A.x + A.tx * m,
    c1y: A.y + A.ty * m,
    c2x: B.x - B.tx * m,
    c2y: B.y - B.ty * m,
  };
}

function straight(A: Contact, B: Contact): OutlineNode {
  return { x: A.x, y: A.y, c1x: A.x, c1y: A.y, c2x: B.x, c2y: B.y };
}

// radius is a smoothstep between the two nodes'
function contact(ns: CubicNode[], r: number[], k: number, s: 1 | -1, u: number): Contact {
  const a = ns[k];
  const b = ns[k + 1];
  const v = 1 - u;
  const x = v * v * v * a.x + 3 * v * v * u * a.c1x + 3 * v * u * u * a.c2x + u * u * u * b.x;
  const y = v * v * v * a.y + 3 * v * v * u * a.c1y + 3 * v * u * u * a.c2y + u * u * u * b.y;
  let dx = 3 * (v * v * (a.c1x - a.x) + 2 * v * u * (a.c2x - a.c1x) + u * u * (b.x - a.c2x));
  let dy = 3 * (v * v * (a.c1y - a.y) + 2 * v * u * (a.c2y - a.c1y) + u * u * (b.y - a.c2y));
  const speed = Math.sqrt(dx * dx + dy * dy);
  const ra = r[k];
  const rb = r[k + 1];
  const rad = rb + (ra - rb) * ((2 * u - 3) * u * u + 1);
  // dr/ds
  let rs = 0;
  if (speed > 0) {
    dx /= speed;
    dy /= speed;
    rs = clamp11(((ra - rb) * 6 * u * (u - 1)) / speed);
  } else {
    // stalled handle: use the chord
    const L = dist(a, b);
    if (L === 0) {
      // both nodes on one spot
      dx = 1;
      dy = 0;
    } else {
      dx = (b.x - a.x) / L;
      dy = (b.y - a.y) / L;
    }
  }
  const w = s * Math.sqrt(1 - rs * rs);
  const ex = -rs * dx - w * dy;
  const ey = -rs * dy + w * dx;
  return { x: x + rad * ex, y: y + rad * ey, tx: -ey, ty: ex };
}

function dot(p: CubicNode, r: number): OutlineNode[] {
  const right = { x: p.x + r, y: p.y, tx: 0, ty: 1 };
  const left = { x: p.x - r, y: p.y, tx: 0, ty: -1 };
  return [bezier(right, left), bezier(left, right)];
}

// most turn across half a cubic: cos 20°
const MAX_TURN = Math.cos(Math.PI / 9);
const MAX_DEPTH = 4;

function span(
  out: OutlineNode[],
  ns: CubicNode[],
  r: number[],
  k: number,
  s: 1 | -1,
  u0: number,
  u1: number,
  A: Contact,
  B: Contact,
  depth: number,
) {
  const um = (u0 + u1) / 2;
  const M = contact(ns, r, k, s, um);
  if (A.tx * M.tx + A.ty * M.ty >= MAX_TURN && M.tx * B.tx + M.ty * B.ty >= MAX_TURN) {
    out.push(bezier(A, B));
  } else if (depth === MAX_DEPTH) {
    out.push(straight(A, B));
  } else {
    span(out, ns, r, k, s, u0, um, A, M, depth + 1);
    span(out, ns, r, k, s, um, u1, M, B, depth + 1);
  }
}

function side(out: OutlineNode[], ns: CubicNode[], r: number[], k: number, s: 1 | -1) {
  const u0 = s === -1 ? 0 : 1;
  const u1 = 1 - u0;
  span(out, ns, r, k, s, u0, u1, contact(ns, r, k, s, u0), contact(ns, r, k, s, u1), 0);
}

function piece(ns: CubicNode[], r: number[], lo: number, hi: number): OutlineNode[] {
  const out: OutlineNode[] = [];
  for (let k = lo; k < hi; k++) side(out, ns, r, k, -1);
  out.push(bezier(contact(ns, r, hi - 1, -1, 1), contact(ns, r, hi - 1, 1, 1)));
  for (let k = hi - 1; k >= lo; k--) side(out, ns, r, k, 1);
  out.push(bezier(contact(ns, r, lo, 1, 0), contact(ns, r, lo, -1, 0)));
  return out;
}

// a node's radius is the first sample's at its time,
// or between the samples either side, so nodes
// edited by hand get one too
export function nodeRadii(curve: Curve, options: Partial<OutlineOptions>): number[] {
  const o = withDefaults(OUTLINE_DEFAULTS, options);
  o.thinSpeed /= curve.zoom;
  const ss = curve.samples;
  const radii = sampleRadii(ss, o);
  const r: number[] = [];
  let i = 0;
  for (const { tStart: t } of curve.nodes) {
    while (i + 1 < ss.length && ss[i].t < t) i++;
    // at it, past the end, or before the start
    if (ss[i].t <= t || i === 0) r.push(radii[i]);
    else r.push(lerp(radii[i - 1], radii[i], (t - ss[i - 1].t) / (ss[i].t - ss[i - 1].t)));
  }
  return r;
}

type Mark = { x: number; y: number; s: number };

// points along a segment, at most `step` apart,
// and their bounds
// `s`: arc length, carried on from `s0`
type Run = { marks: Mark[]; x0: number; y0: number; x1: number; y1: number };

function run(a: CubicNode, b: CubicNode, step: number, s0: number): Run {
  const polygon =
    Math.hypot(a.c1x - a.x, a.c1y - a.y) +
    Math.hypot(a.c2x - a.c1x, a.c2y - a.c1y) +
    Math.hypot(b.x - a.c2x, b.y - a.c2y);
  const m = Math.max(1, Math.ceil(polygon / step));
  const out: Run = { marks: [], x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  let s = s0;
  for (let j = 0; j <= m; j++) {
    const u = j / m;
    const v = 1 - u;
    const x = v * v * v * a.x + 3 * v * v * u * a.c1x + 3 * v * u * u * a.c2x + u * u * u * b.x;
    const y = v * v * v * a.y + 3 * v * v * u * a.c1y + 3 * v * u * u * a.c2y + u * u * u * b.y;
    if (j > 0) s += dist(out.marks[j - 1], { x, y });
    out.marks.push({ x, y, s });
    out.x0 = Math.min(out.x0, x);
    out.y0 = Math.min(out.y0, y);
    out.x1 = Math.max(out.x1, x);
    out.y1 = Math.max(out.y1, y);
  }
  return out;
}

// within a width of an earlier run's mark
// that's more than a width back
function comesBack(earlier: Run[], next: Run, width: number): boolean {
  for (const r of earlier) {
    if (r.x0 - next.x1 > width || next.x0 - r.x1 > width) continue;
    if (r.y0 - next.y1 > width || next.y0 - r.y1 > width) continue;
    for (const q of next.marks) {
      for (const p of r.marks) {
        if (q.s - p.s > width && dist(p, q) < width) return true;
      }
    }
  }
  return false;
}

// cut at corners, and with `cutWidth`, also where
// the line comes back within it of the piece's
// earlier line, more than it further along
// so a mask along each piece's line, `cutWidth`
// wide, uncovers only that piece as it's drawn
// cuts are at nodes, so a loop inside one
// segment stays
export function buildOutline(
  curve: Curve,
  options: Partial<OutlineOptions> = {},
  cutWidth?: number,
): Outline {
  const ns = curve.nodes;
  const n = ns.length;
  const shapes: OutlineShape[] = [];
  const outline = { shapes, tolerance: curve.tolerance };
  if (n === 0) return outline;
  const r = nodeRadii(curve, options);
  if (n === 1) {
    shapes.push({ nodes: dot(ns[0], r[0]), from: 0, to: 0 });
    return outline;
  }

  let lo = 0;
  let runs: Run[] = [];
  let s = 0;
  for (let k = 0; k < n - 1; k++) {
    let cut = k > lo && ns[k].corner;
    if (cutWidth !== undefined) {
      const next = run(ns[k], ns[k + 1], cutWidth / 2, s);
      if (k > lo && !cut) cut = comesBack(runs, next, cutWidth);
      if (cut) runs = [];
      runs.push(next);
      s = next.marks[next.marks.length - 1].s;
    }
    if (cut) {
      shapes.push({ nodes: piece(ns, r, lo, k), from: lo, to: k });
      lo = k;
    }
  }
  shapes.push({ nodes: piece(ns, r, lo, n - 1), from: lo, to: n - 1 });
  return outline;
}
