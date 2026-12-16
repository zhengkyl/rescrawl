import type { Outline, OutlineNode } from "rescrawl";
import { bezierOf, pointAt } from "./bezier.ts";
import type { XY } from "./math.ts";

// x0 <= x1, y0 <= y1
export type Box = { x0: number; y0: number; x1: number; y1: number };

// grows to hold p
function add(box: Box, { x, y }: XY) {
  if (x < box.x0) box.x0 = x;
  if (y < box.y0) box.y0 = y;
  if (x > box.x1) box.x1 = x;
  if (y > box.y1) box.y1 = y;
}

const empty = (): Box => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

export function boxAround(points: XY[]): Box {
  const box = empty();
  for (const p of points) add(box, p);
  return box;
}

export const union = (boxes: Box[]): Box =>
  boxAround(
    boxes.flatMap((b) => [
      { x: b.x0, y: b.y0 },
      { x: b.x1, y: b.y1 },
    ]),
  );

// out by `d` on each side
export const grow = ({ x0, y0, x1, y1 }: Box, d: number): Box => ({
  x0: x0 - d,
  y0: y0 - d,
  x1: x1 + d,
  y1: y1 + d,
});

// touching counts
export const overlaps = (a: Box, b: Box): boolean =>
  a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

// where a cubic turns back along one axis: its
// derivative, a quadratic, is 0
function turns(p0: number, p1: number, p2: number, p3: number): number[] {
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  if (a === 0) return b === 0 ? [] : [-c / b];
  const disc = b * b - 4 * a * c;
  if (disc < 0) return [];
  return [(-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a)];
}

function addSegment(box: Box, a: OutlineNode, b: XY) {
  add(box, a);
  add(box, b);
  const within = (x: number, y: number) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
  // it stays between its ends and handles
  if (within(a.c1x, a.c1y) && within(a.c2x, a.c2y)) return;
  const us = [...turns(a.x, a.c1x, a.c2x, b.x), ...turns(a.y, a.c1y, a.c2y, b.y)];
  for (const u of us) if (u > 0 && u < 1) add(box, pointAt(bezierOf(a, b), u));
}

// drawing px, exact: a brush's outline, or a pen's line
// out by half its size
export function inkBox(line: OutlineNode[], outline: Outline | undefined, size: number): Box {
  const box = empty();
  if (outline == null) {
    if (line.length === 1) add(box, line[0]);
    for (let k = 1; k < line.length; k++) addSegment(box, line[k - 1], line[k]);
    return grow(box, size / 2);
  }
  for (const { nodes: ns } of outline.shapes) {
    ns.forEach((a, k) => {
      const b = ns[(k + 1) % ns.length];
      // straight, as writeOutline draws it, when the
      // first handle is on a
      if (a.c1x === a.x && a.c1y === a.y) {
        add(box, a);
        add(box, b);
      } else addSegment(box, a, b);
    });
  }
  return box;
}
