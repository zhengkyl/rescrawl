import { lengthOf } from "./bezier";
import { cached } from "./cached";
import { segmentOf, split } from "./edit";
import type { XY } from "./math";
import { fractalNoise } from "./noise";
import type { Stroke, StrokeNode } from "./stroke";

// Boiling lines: the finished drawing and a few copies
// with their lines bent a little, shown in turn, as if
// it was drawn again and again. The lines move and not
// their pixels, so their edges stay clean.

export const DRAWINGS = 3;
// in stroke sizes: the length of a bend, and the most
// between nodes, so a long segment bends along the way
const BEND = 4;
const STEP = 1.5;

// `amount`: the farthest a line moves, in stroke sizes
export function boiled(strokes: Stroke[], amount: number): Stroke[][] {
  const pliable = strokes.map(divided);
  const copies = Array.from({ length: DRAWINGS - 1 }, (_, k) => {
    const noise = fractalNoise(k + 1, 1);
    // the noise is 0 at whole numbers, which would hold
    // the same places still in each copy
    const off = (k + 1) / DRAWINGS;
    return pliable.map((s) => {
      const size = BEND * s.size;
      const most = 2 * amount * s.size;
      const bend = ({ x, y }: XY) => ({
        x: most * (noise(0, x / size + off, y / size + off) - 0.5),
        y: most * (noise(1, x / size + off, y / size + off) - 0.5),
      });
      return { ...s, nodes: s.nodes.map((n) => bent(n, bend)) };
    });
  });
  return [strokes, ...copies];
}

// in segments of at most STEP
const divided = cached((stroke: Stroke): Stroke => {
  const ns = stroke.nodes;
  let out = stroke;
  // from the end, so the segments before keep their place
  for (let k = ns.length - 2; k >= 0; k--) {
    const parts = Math.ceil(lengthOf(segmentOf(ns, k)) / (STEP * stroke.size));
    for (let left = parts; left > 1; left--) out = split(out, k, 1 - 1 / left);
  }
  return out;
});

// drawing px, to find how the bend changes at a point
const NEAR = 0.01;

// its handles turn and stretch as the bend does there,
// so a smooth node stays smooth
function bent(n: StrokeNode, bend: (p: XY) => XY): StrokeNode {
  const by = bend(n);
  const x = n.x + by.x;
  const y = n.y + by.y;
  const handle = (hx: number, hy: number): XY => {
    const length = Math.hypot(hx, hy);
    if (length === 0) return { x, y };
    const dx = (hx / length) * NEAR;
    const dy = (hy / length) * NEAR;
    const a = bend({ x: n.x - dx, y: n.y - dy });
    const b = bend({ x: n.x + dx, y: n.y + dy });
    const k = length / (2 * NEAR);
    return { x: x + hx + (b.x - a.x) * k, y: y + hy + (b.y - a.y) * k };
  };
  const into = handle(n.ix - n.x, n.iy - n.y);
  const out = handle(n.ox - n.x, n.oy - n.y);
  return { ...n, x, y, ix: into.x, iy: into.y, ox: out.x, oy: out.y };
}
