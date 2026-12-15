import type { CubicNode } from "../fit/cubics.ts";
import type { Curve } from "../fit/curve.ts";
import { chordRule, clamp, derivative, dist, point } from "../math.ts";
import { type OutlineOptions, resolveOutlineOptions, type SpeedOptions } from "../options.ts";
import { type Knot, makeWidths, radiusAlong, type Width, type WidthPoint } from "./width.ts";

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

export type Outline = { shapes: OutlineShape[]; tolerance: number };

// a finished stroke: its line and the width along it
// `tolerance`: drawing px its outline may be off
export type Ink = { nodes: CubicNode[]; widths: WidthPoint[]; tolerance: number };

// `cutWidth`: see outlineInk
export type OutlineCurve = (curve: Curve, cutWidth?: number) => Outline;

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

// the curve, its radius, how near the outline keeps
// to the discs, drawing px, and the joints: knots where
// the contact swings round the disc more than that,
// at each node or inside each segment
type Line = {
  ns: CubicNode[];
  w: Width;
  tolerance: number;
  atNode: (Knot | undefined)[];
  inside: Knot[][];
};

// the curve at node k + u: its point and unit tangent,
// the radius there and dr/ds
type Frame = { x: number; y: number; dx: number; dy: number; r: number; rs: number };

// `slope`: on one side of a joint
function frame({ ns, w }: Line, k: number, u: number, slope?: number): Frame {
  const a = ns[k];
  const b = ns[k + 1];
  const { x, y } = point(a, b, u);
  let { x: dx, y: dy } = derivative(a, b, u);
  const speed = Math.sqrt(dx * dx + dy * dy);
  if (speed > 0) {
    dx /= speed;
    dy /= speed;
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
  const at = w.at(k, u);
  return { x, y, dx, dy, r: at.r, rs: clamp(slope ?? at.slope, -1, 1) };
}

// out from the curve along unit (ex, ey), the
// outline running a quarter turn left of it
function offset(f: Frame, ex: number, ey: number): Contact {
  return { x: f.x + f.r * ex, y: f.y + f.r * ey, tx: -ey, ty: ex };
}

// where side s touches the disc
function touch(f: Frame, s: 1 | -1): Contact {
  const across = s * Math.sqrt(1 - f.rs * f.rs);
  return offset(f, -f.rs * f.dx - across * f.dy, -f.rs * f.dy + across * f.dx);
}

function contact(line: Line, k: number, s: 1 | -1, u: number, slope?: number): Contact {
  return touch(frame(line, k, u, slope), s);
}

function cap(line: Line, k: number, u: 0 | 1, slope?: number): OutlineNode[] {
  const f = frame(line, k, u, slope);
  const ahead = u === 1 ? 1 : -1;
  const tip = offset(f, ahead * f.dx, ahead * f.dy);
  const from = touch(f, u === 1 ? -1 : 1);
  const to = touch(f, u === 1 ? 1 : -1);
  return [bezier(from, tip), bezier(tip, to)];
}

function dot(p: CubicNode, r: number): OutlineNode[] {
  const at = (ex: number, ey: number) => ({ x: p.x + r * ex, y: p.y + r * ey, tx: -ey, ty: ex });
  const rim = [at(1, 0), at(0, 1), at(-1, 0), at(0, -1)];
  return rim.map((A, i) => bezier(A, rim[(i + 1) % 4]));
}

// most turn across half a cubic: cos 20°
const MAX_TURN = Math.cos(Math.PI / 9);
const MAX_DEPTH = 4;

function span(
  out: OutlineNode[],
  line: Line,
  k: number,
  s: 1 | -1,
  u0: number,
  u1: number,
  A: Contact,
  B: Contact,
  depth: number,
) {
  const um = (u0 + u1) / 2;
  const M = contact(line, k, s, um);
  const c = bezier(A, B);
  const off = dist(M, {
    x: (A.x + 3 * (c.c1x + c.c2x) + B.x) / 8,
    y: (A.y + 3 * (c.c1y + c.c2y) + B.y) / 8,
  });
  const turn = Math.min(A.tx * M.tx + A.ty * M.ty, M.tx * B.tx + M.ty * B.ty);
  if (turn >= MAX_TURN && off <= line.tolerance) {
    out.push(c);
  } else if (depth === MAX_DEPTH) {
    out.push(straight(A, B));
  } else {
    span(out, line, k, s, u0, um, A, M, depth + 1);
    span(out, line, k, s, um, u1, M, B, depth + 1);
  }
}

// a node or a joint
type Stop = { k: number; u: number; joint?: Knot };

// Between stops, the radius's slope is the one after
// the lower stop and before the upper.
function side(out: OutlineNode[], line: Line, lo: number, hi: number, s: 1 | -1) {
  const stops: Stop[] = [];
  for (let k = lo; k < hi; k++) {
    stops.push({ k, u: 0, joint: line.atNode[k] });
    for (const joint of line.inside[k]) stops.push({ k, u: joint.u, joint });
  }
  stops.push({ k: hi - 1, u: 1, joint: line.atNode[hi] });
  const forward = s === -1;
  if (!forward) stops.reverse();
  let last: Contact | undefined;
  for (let i = 0; i + 1 < stops.length; i++) {
    const lower = forward ? stops[i] : stops[i + 1];
    const upper = forward ? stops[i + 1] : stops[i];
    const k = lower.k;
    const uUpper = upper.k === k ? upper.u : 1;
    const P = contact(line, k, s, lower.u, lower.joint?.after);
    const Q = contact(line, k, s, uUpper, upper.joint?.before);
    const A = forward ? P : Q;
    const B = forward ? Q : P;
    // Across a joint, round its disc where the sides part.
    // Where they fold, straight across, inside the ink.
    if (last != null && stops[i].joint != null) {
      const turn = last.tx * A.ty - last.ty * A.tx;
      out.push(turn > 0 ? bezier(last, A) : straight(last, A));
    }
    span(out, line, k, s, forward ? lower.u : uUpper, forward ? uUpper : lower.u, A, B, 0);
    last = B;
  }
}

function piece(line: Line, lo: number, hi: number): OutlineNode[] {
  const out: OutlineNode[] = [];
  side(out, line, lo, hi, -1);
  out.push(...cap(line, hi - 1, 1, line.atNode[hi]?.before));
  side(out, line, lo, hi, 1);
  out.push(...cap(line, lo, 0, line.atNode[lo]?.after));
  return out;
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
    const { x, y } = point(a, b, j / m);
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
export function outlineInk(ink: Ink, size: number, cutWidth?: number): Outline {
  const ns = ink.nodes;
  const n = ns.length;
  const shapes: OutlineShape[] = [];
  const outline = { shapes, tolerance: ink.tolerance };
  if (n === 0) return outline;
  const w = radiusAlong(ns, ink.widths, size);
  const line: Line = {
    ns,
    w,
    tolerance: ink.tolerance,
    atNode: ns.map(() => undefined),
    inside: ns.map(() => []),
  };
  for (const knot of w.knots) {
    // how far the contact swings round the disc
    const lean = Math.asin(clamp(knot.after, -1, 1)) - Math.asin(clamp(knot.before, -1, 1));
    if (knot.r * Math.abs(lean) <= ink.tolerance) continue;
    if (knot.u === 0) line.atNode[knot.k] = knot;
    else if (knot.u === 1) line.atNode[knot.k + 1] = knot;
    else line.inside[knot.k].push(knot);
  }
  if (n === 1) {
    shapes.push({ nodes: dot(ns[0], w.at(0, 0).r), from: 0, to: 0 });
    return outline;
  }

  let lo = 0;
  let runs: Run[] = [];
  let s = 0;
  for (let k = 0; k < n - 1; k++) {
    let cut = k > lo && ns[k].corner;
    if (cutWidth != null) {
      const next = run(ns[k], ns[k + 1], cutWidth / 2, s);
      if (k > lo && !cut) cut = comesBack(runs, next, cutWidth);
      if (cut) runs = [];
      runs.push(next);
      s = next.marks[next.marks.length - 1].s;
    }
    if (cut) {
      shapes.push({ nodes: piece(line, lo, k), from: lo, to: k });
      lo = k;
    }
  }
  shapes.push({ nodes: piece(line, lo, n - 1), from: lo, to: n - 1 });
  return outline;
}

// `speed`: pressure from speed, else the points' own
export function makeOutlineCurve(
  options: Partial<OutlineOptions> = {},
  speed?: Partial<SpeedOptions>,
): OutlineCurve {
  const { maxSize } = resolveOutlineOptions(options);
  const widths = makeWidths(options, speed);
  return (curve, cutWidth) => outlineInk({ ...curve, widths: widths(curve) }, maxSize, cutWidth);
}
