import type { OutlineNode } from "rescrawl";
import { type Box, inkBox, union } from "./bounds";
import { flatten, type XY } from "./edit";
import {
  type CurveKnobs,
  curveKnobs,
  nodesOf,
  type OutlineKnobs,
  outlineKnobs,
  outlinerFor,
  strokeCurve,
} from "./ink";
import type { Stroke } from "./stroke";
import { clamp } from "./math";

const lines = new WeakMap<Stroke, { options: CurveKnobs; line: XY[] }>();

// the curve as drawn, since smoothing and edits move it
// off the points
function lineOf(s: Stroke): XY[] {
  const options = curveKnobs.value;
  const kept = lines.get(s);
  if (kept != null && kept.options === options) return kept.line;
  const ns = nodesOf(s, options);
  const line = flatten(ns, 0, ns.length - 1, 1);
  lines.set(s, { options, line });
  return line;
}

const boxes = new WeakMap<XY[], Box>();

function boxOf(line: XY[]): Box {
  let box = boxes.get(line);
  if (box == null) {
    box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const p of line) {
      box.x0 = Math.min(box.x0, p.x);
      box.y0 = Math.min(box.y0, p.y);
      box.x1 = Math.max(box.x1, p.x);
      box.y1 = Math.max(box.y1, p.y);
    }
    boxes.set(line, box);
  }
  return box;
}

// `rings`: a brush's outline, filled nonzero, none for
// the pen
type Drawn = { rings: XY[][] | null; box: Box };

const drawn = new WeakMap<Stroke, { curve: CurveKnobs; outline: OutlineKnobs; drawn: Drawn }>();

function drawnOf(s: Stroke): Drawn {
  const curveOptions = curveKnobs.value;
  const outlineOptions = outlineKnobs.value;
  const kept = drawn.get(s);
  if (kept != null && kept.curve === curveOptions && kept.outline === outlineOptions) {
    return kept.drawn;
  }
  const curve = strokeCurve(s, curveOptions);
  const outline = outlinerFor(s, outlineOptions)?.(curve);
  const d = {
    rings: outline?.shapes.map((shape) => ring(shape.nodes)) ?? null,
    box: inkBox(curve, outline, s.size),
  };
  drawn.set(s, { curve: curveOptions, outline: outlineOptions, drawn: d });
  return d;
}

// a closed shape as a polyline, back to its start
function ring(ns: OutlineNode[]): XY[] {
  const out: XY[] = [];
  ns.forEach((a, i) => {
    const b = ns[(i + 1) % ns.length];
    const polygon =
      Math.hypot(a.c1x - a.x, a.c1y - a.y) +
      Math.hypot(a.c2x - a.c1x, a.c2y - a.c1y) +
      Math.hypot(b.x - a.c2x, b.y - a.c2y);
    const n = Math.max(1, Math.ceil(polygon));
    for (let j = 0; j < n; j++) {
      const u = j / n;
      const v = 1 - u;
      const w0 = v * v * v;
      const w1 = 3 * v * v * u;
      const w2 = 3 * v * u * u;
      const w3 = u * u * u;
      out.push({
        x: w0 * a.x + w1 * a.c1x + w2 * a.c2x + w3 * b.x,
        y: w0 * a.y + w1 * a.c1y + w2 * a.c2y + w3 * b.y,
      });
    }
  });
  if (out.length > 0) out.push(out[0]);
  return out;
}

function distToSegment(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const f = len2 === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
  return Math.hypot(a.x + f * dx - p.x, a.y + f * dy - p.y);
}

// which side of ab p is on
const cross = (a: XY, b: XY, p: XY) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

function segmentGap(a: XY, b: XY, c: XY, d: XY): number {
  // each straddles the other
  if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return 0;
  return Math.min(
    distToSegment(a, c, d),
    distToSegment(b, c, d),
    distToSegment(c, a, b),
    distToSegment(d, a, b),
  );
}

// nonzero, as the outline fills
function inside(lines: XY[][], p: XY): boolean {
  let winding = 0;
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      if (a.y <= p.y) {
        if (b.y > p.y && cross(a, b, p) > 0) winding++;
      } else if (b.y <= p.y && cross(a, b, p) < 0) winding--;
    }
  }
  return winding !== 0;
}

const grow = (b: Box, d: number): Box => ({
  x0: b.x0 - d,
  y0: b.y0 - d,
  x1: b.x1 + d,
  y1: b.y1 + d,
});

const overlaps = (a: Box, b: Box) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

// the line's box out by half the size, which holds a
// brush's outline too, without building it
const roughBox = (s: Stroke) => grow(boxOf(lineOf(s)), s.size / 2);

// from the segment ab to the ink, 0 inside it
// Infinity when it's further than `reach` from the
// rough box
function gapToInk(s: Stroke, a: XY, b: XY, reach: number): number {
  const ab = union([
    { x0: a.x, y0: a.y, x1: a.x, y1: a.y },
    { x0: b.x, y0: b.y, x1: b.x, y1: b.y },
  ]);
  if (!overlaps(roughBox(s), grow(ab, reach))) return Infinity;
  const { rings } = drawnOf(s);
  if (rings != null) {
    if (inside(rings, a) || inside(rings, b)) return 0;
    return Math.min(...rings.map((r) => gapToLine(r, a, b)));
  }
  return Math.max(0, gapToLine(lineOf(s), a, b) - s.size / 2);
}

function gapToLine(line: XY[], a: XY, b: XY): number {
  if (line.length === 1) return distToSegment(line[0], a, b);
  let best = Infinity;
  for (let i = 1; i < line.length; i++)
    best = Math.min(best, segmentGap(a, b, line[i - 1], line[i]));
  return best;
}

// the latest drawn wins
export function pickStroke(strokes: Stroke[], x: number, y: number, reach: number): number | null {
  const p = { x, y };
  let best: number | null = null;
  let bestD = reach;
  strokes.forEach((s, i) => {
    const d = gapToInk(s, p, p, bestD);
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

// the strokes within `reach` of the segment ab
export function strokesTouched(strokes: Stroke[], a: XY, b: XY, reach: number): Set<number> {
  const hits = new Set<number>();
  strokes.forEach((s, i) => {
    if (gapToInk(s, a, b, reach) <= reach) hits.add(i);
  });
  return hits;
}

// Liang-Barsky
function segmentInBox(a: XY, b: XY, box: Box): boolean {
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      t0 = Math.max(t0, r);
    } else {
      if (r < t0) return false;
      t1 = Math.min(t1, r);
    }
    return true;
  };
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return (
    clip(-dx, a.x - box.x0) &&
    clip(dx, box.x1 - a.x) &&
    clip(-dy, a.y - box.y0) &&
    clip(dy, box.y1 - a.y)
  );
}

function lineInBox(ps: XY[], box: Box): boolean {
  return ps.some((p, j) => segmentInBox(p, ps[Math.min(j + 1, ps.length - 1)], box));
}

// any of the ink in the box: a brush's outline, or a
// pen's line with the box out by half its size
export function strokesInBox(strokes: Stroke[], box: Box): number[] {
  const hits: number[] = [];
  strokes.forEach((s, i) => {
    if (!overlaps(roughBox(s), box)) return;
    const { rings } = drawnOf(s);
    const hit =
      rings == null
        ? lineInBox(lineOf(s), grow(box, s.size / 2))
        : rings.some((r) => lineInBox(r, box)) || inside(rings, { x: box.x0, y: box.y0 });
    if (hit) hits.push(i);
  });
  return hits;
}

// the drawn ink's box
export function inkBounds(strokes: Stroke[]): Box {
  return union(strokes.map((s) => drawnOf(s).box));
}
