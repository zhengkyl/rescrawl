import { flatten, type XY } from "./edit";
import { type CurveKnobs, curveKnobs, nodesOf } from "./ink";
import type { Stroke } from "./stroke";

// x0 <= x1, y0 <= y1
export type Box = { x0: number; y0: number; x1: number; y1: number };

const lines = new WeakMap<Stroke, { options: CurveKnobs; line: XY[] }>();

// the curve as drawn, since smoothing and edits move it
// off the points
function lineOf(s: Stroke): XY[] {
  const options = curveKnobs.value;
  const kept = lines.get(s);
  if (kept !== undefined && kept.options === options) return kept.line;
  const ns = nodesOf(s, options);
  const line = flatten(ns, 0, ns.length - 1, 1);
  lines.set(s, { options, line });
  return line;
}

const boxes = new WeakMap<XY[], Box>();

function boxOf(line: XY[]): Box {
  let box = boxes.get(line);
  if (box === undefined) {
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

function distToPath(points: XY[], x: number, y: number): number {
  let best = Math.hypot(points[0].x - x, points[0].y - y);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const f = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
    best = Math.min(best, Math.hypot(a.x + f * dx - x, a.y + f * dy - y));
  }
  return best;
}

// the latest drawn wins
// strokes whose box is out of reach are skipped, so it's
// quick enough to run as the pointer moves
export function pickStroke(strokes: Stroke[], x: number, y: number, reach: number): number | null {
  let best: number | null = null;
  let bestD = reach;
  strokes.forEach((s, i) => {
    const half = s.size / 2;
    const line = lineOf(s);
    const b = boxOf(line);
    const out = Math.max(b.x0 - x, x - b.x1, b.y0 - y, y - b.y1);
    if (out - half > bestD) return;
    const d = distToPath(line, x, y) - half;
    if (d <= bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

// sample every half reach
// so fast drags don't skip thin strokes
export function strokesTouched(
  strokes: Stroke[],
  a: { x: number; y: number },
  b: { x: number; y: number },
  reach: number,
): Set<number> {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (reach / 2)));
  const hits = new Set<number>();
  strokes.forEach((s, i) => {
    for (let k = 0; k <= steps; k++) {
      const x = a.x + ((b.x - a.x) * k) / steps;
      const y = a.y + ((b.y - a.y) * k) / steps;
      if (distToPath(lineOf(s), x, y) - s.size / 2 <= reach) {
        hits.add(i);
        return;
      }
    }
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

export function strokesInBox(strokes: Stroke[], box: Box): number[] {
  const hits: number[] = [];
  strokes.forEach((s, i) => {
    const ps = lineOf(s);
    for (let j = 0; j < ps.length; j++) {
      if (segmentInBox(ps[j], ps[Math.min(j + 1, ps.length - 1)], box)) {
        hits.push(i);
        return;
      }
    }
  });
  return hits;
}

// the line's box, out by half the width
export function inkBounds(strokes: Stroke[]): Box {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const s of strokes) {
    const half = s.size / 2;
    const b = boxOf(lineOf(s));
    box.x0 = Math.min(box.x0, b.x0 - half);
    box.y0 = Math.min(box.y0, b.y0 - half);
    box.x1 = Math.max(box.x1, b.x1 + half);
    box.y1 = Math.max(box.y1, b.y1 + half);
  }
  return box;
}
