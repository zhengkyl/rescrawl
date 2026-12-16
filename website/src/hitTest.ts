import { bezierOf, polyline } from "./bezier";
import { type Box, boxAround, grow, overlaps, union } from "./box";
import { cached } from "./cached";
import { boxOf, lineOf, outlineOf } from "./ink";
import { clamp, dist, type XY } from "./math";
import type { Stroke } from "./stroke";

// the stroke's line as points
const flatOf = cached((s: Stroke): XY[] => {
  const { nodes: ns } = lineOf(s);
  const segments = ns.slice(1).map((b, k) => bezierOf(ns[k], b));
  return polyline(ns[0], segments, 1);
});

const flatBoxOf = cached((s: Stroke) => boxAround(flatOf(s)));

// a brush's outline, filled nonzero, none for the pen
// each shape goes back to its start
const ringsOf = cached((s: Stroke) =>
  outlineOf(s)?.shapes.map(({ nodes: ns }) => {
    const segments = ns.map((a, k) => bezierOf(a, ns[(k + 1) % ns.length]));
    return polyline(ns[0], segments, 1);
  }),
);

function distToSegment(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const f = len2 === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
  return dist(p, { x: a.x + f * dx, y: a.y + f * dy });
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

// the line's box out by half the size, which holds a
// brush's outline too, without building it
const roughBox = (s: Stroke) => grow(flatBoxOf(s), s.size / 2);

// from the segment ab to the ink, 0 inside it
// Infinity when it's further than `reach` from the
// rough box
function gapToInk(s: Stroke, a: XY, b: XY, reach: number): number {
  if (!overlaps(roughBox(s), grow(boxAround([a, b]), reach))) return Infinity;
  const rings = ringsOf(s);
  if (rings != null) {
    if (inside(rings, a) || inside(rings, b)) return 0;
    return Math.min(...rings.map((r) => gapToLine(r, a, b)));
  }
  return Math.max(0, gapToLine(flatOf(s), a, b) - s.size / 2);
}

function gapToLine(line: XY[], a: XY, b: XY): number {
  if (line.length === 1) return distToSegment(line[0], a, b);
  let best = Infinity;
  for (let i = 1; i < line.length; i++)
    best = Math.min(best, segmentGap(a, b, line[i - 1], line[i]));
  return best;
}

// the latest drawn wins
export function pickStroke(strokes: Stroke[], p: XY, reach: number): Stroke | null {
  let best: Stroke | null = null;
  let bestD = reach;
  for (const s of strokes) {
    const d = gapToInk(s, p, p, bestD);
    if (d > bestD) continue;
    best = s;
    bestD = d;
  }
  return best;
}

// the strokes within `reach` of the segment ab
export const strokesTouched = (strokes: Stroke[], a: XY, b: XY, reach: number): Stroke[] =>
  strokes.filter((s) => gapToInk(s, a, b, reach) <= reach);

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
export const strokesInBox = (strokes: Stroke[], box: Box): Stroke[] =>
  strokes.filter((s) => {
    if (!overlaps(roughBox(s), box)) return false;
    const rings = ringsOf(s);
    return rings == null
      ? lineInBox(flatOf(s), grow(box, s.size / 2))
      : rings.some((r) => lineInBox(r, box)) || inside(rings, { x: box.x0, y: box.y0 });
  });

// the drawn ink's box
export function inkBounds(strokes: Stroke[]): Box {
  return union(strokes.map(boxOf));
}
