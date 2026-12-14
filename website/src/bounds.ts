import type { Curve, Outline, OutlineNode } from "rescrawl";

// x0 <= x1, y0 <= y1
export type Box = { x0: number; y0: number; x1: number; y1: number };

export function union(boxes: Box[]): Box {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const b of boxes) {
    box.x0 = Math.min(box.x0, b.x0);
    box.y0 = Math.min(box.y0, b.y0);
    box.x1 = Math.max(box.x1, b.x1);
    box.y1 = Math.max(box.y1, b.y1);
  }
  return box;
}

// the values a cubic takes along one axis: its ends
// and where its derivative, a quadratic, is 0
function cubicRange(p0: number, p1: number, p2: number, p3: number): [number, number] {
  let lo = Math.min(p0, p3);
  let hi = Math.max(p0, p3);
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  const disc = b * b - 4 * a * c;
  const roots =
    a === 0
      ? b === 0
        ? []
        : [-c / b]
      : disc < 0
        ? []
        : [(-b + Math.sqrt(disc)) / (2 * a), (-b - Math.sqrt(disc)) / (2 * a)];
  for (const t of roots) {
    if (t <= 0 || t >= 1) continue;
    const u = 1 - t;
    const v = u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return [lo, hi];
}

// a pen's curve nodes have the same handles
function segmentBox(a: OutlineNode, b: OutlineNode): Box {
  const [x0, x1] = cubicRange(a.x, a.c1x, a.c2x, b.x);
  const [y0, y1] = cubicRange(a.y, a.c1y, a.c2y, b.y);
  return { x0, y0, x1, y1 };
}

// drawing px, exact: a brush's outline, or a pen's
// curve out by half its size
export function inkBox(
  curve: Pick<Curve, "nodes">,
  outline: Outline | undefined,
  size: number,
): Box {
  if (outline == null) {
    const ns = curve.nodes;
    const half = size / 2;
    const line =
      ns.length === 1
        ? { x0: ns[0].x, y0: ns[0].y, x1: ns[0].x, y1: ns[0].y }
        : union(ns.slice(1).map((b, k) => segmentBox(ns[k], b)));
    return { x0: line.x0 - half, y0: line.y0 - half, x1: line.x1 + half, y1: line.y1 + half };
  }
  return union(
    outline.shapes.flatMap(({ nodes: ns }) =>
      ns.map((a, k) => {
        const b = ns[(k + 1) % ns.length];
        // straight, as writeOutline draws it, when the
        // first handle is on a
        if (a.c1x === a.x && a.c1y === a.y) {
          return union([
            { x0: a.x, y0: a.y, x1: a.x, y1: a.y },
            { x0: b.x, y0: b.y, x1: b.x, y1: b.y },
          ]);
        }
        return segmentBox(a, b);
      }),
    ),
  );
}
