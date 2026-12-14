import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bend,
  flatten,
  fromCubics,
  moveHandle,
  moveNodes,
  moveStrokes,
  pointAt,
  remove,
  setCorner,
  split,
  straighten,
  toCubics,
} from "../src/edit.ts";
import type { EditNode, Stroke } from "../src/stroke.ts";

type XY = { x: number; y: number };

// an S over 0 to 300 wide
const S: EditNode[] = [
  { x: 0, y: 0, t: 0, ix: 0, iy: 0, ox: 40, oy: -60 },
  { x: 100, y: 0, t: 100, ix: 60, iy: 60, ox: 140, oy: -60 },
  { x: 200, y: 0, t: 200, ix: 160, iy: 60, ox: 240, oy: -60 },
  { x: 300, y: 0, t: 300, ix: 260, iy: 60, ox: 300, oy: 0 },
].map((n) => ({ ...n, corner: false, edited: false }));

const line = (ns: EditNode[]): XY[] => flatten(ns, 0, ns.length - 1, 0.25);

// the furthest a point of `a` is from `b`
function off(a: XY[], b: XY[]): number {
  let worst = 0;
  for (const p of a) {
    let best = Infinity;
    for (const q of b) best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y));
    worst = Math.max(worst, best);
  }
  return worst;
}

test("the fit's nodes come back as they were", () => {
  const cubics = toCubics(S, []);
  assert.deepEqual(toCubics(fromCubics(cubics), []), cubics);
});

test("a split keeps the shape and adds an edited node", () => {
  const ns = split(S, 1, 0.3);
  assert.equal(ns.length, S.length + 1);
  assert.ok(ns[2].edited);
  assert.ok(Math.abs(ns[2].t - 130) < 1e-9);
  assert.ok(off(line(S), line(ns)) < 0.2);
  assert.ok(off(line(ns), line(S)) < 0.2);
});

test("removing a split's node restores the shape", () => {
  const ns = remove(split(S, 1, 0.3), [2]);
  assert.equal(ns.length, S.length);
  assert.ok(off(line(S), line(ns)) < 0.2);
  assert.ok(ns[1].edited && ns[2].edited);
});

test("removing a run of split nodes restores the shape", () => {
  const ns = remove(split(split(S, 1, 0.6), 1, 0.5), [2, 3]);
  assert.equal(ns.length, S.length);
  assert.ok(off(line(S), line(ns)) < 0.2);
});

test("removing an end makes its neighbor the end", () => {
  const ns = remove(S, [0]);
  assert.equal(ns.length, S.length - 1);
  assert.deepEqual([ns[0].ix, ns[0].iy], [ns[0].x, ns[0].y]);
  const ends = remove(S, [0, 3]);
  assert.deepEqual([ends[1].ox, ends[1].oy], [ends[1].x, ends[1].y]);
  // two stay
  assert.equal(remove(S, [0, 1, 2]), S);
});

test("a straightened segment is a line, and a smooth end lines up with it", () => {
  const ns = straighten(S, 1);
  const a = ns[1];
  const b = ns[2];
  for (const p of flatten(ns, 1, 2, 1)) assert.ok(Math.abs(p.y) < 1e-9);
  // node 1 is smooth: its handle in turns to the line too
  assert.ok(Math.abs(a.iy) < 1e-9 && a.ix < a.x);
  assert.ok(Math.abs(b.oy) < 1e-9 && b.ox > b.x);
});

test("dragging a smooth node's handle turns the other, keeping its length", () => {
  const ns = moveHandle(S, 1, "out", { x: 130, y: 10 });
  const n = ns[1];
  const cross = (n.ox - n.x) * (n.iy - n.y) - (n.oy - n.y) * (n.ix - n.x);
  assert.ok(Math.abs(cross) < 1e-9);
  assert.ok(Math.abs(Math.hypot(n.ix - n.x, n.iy - n.y) - Math.hypot(40, 60)) < 1e-9);
  // a corner's stays, and a freed one's,
  // which makes it a corner
  const corner = moveHandle(setCorner(S, 1, true), 1, "out", { x: 130, y: 10 })[1];
  assert.deepEqual([corner.ix, corner.iy], [60, 60]);
  const freed = moveHandle(S, 1, "out", { x: 130, y: 10 }, true)[1];
  assert.deepEqual([freed.ix, freed.iy, freed.corner], [60, 60, true]);
});

test("moved nodes take their handles", () => {
  const ns = moveNodes(S, [1, 2], 5, -3);
  assert.deepEqual([ns[1].x, ns[1].y, ns[1].ox, ns[1].oy], [105, -3, 145, -63]);
  assert.ok(ns[2].edited && !ns[0].edited && !ns[3].edited);
  assert.deepEqual(ns[0], S[0]);
});

test("a bent segment's point follows the drag, its smooth ends staying smooth", () => {
  const before = pointAt(S[1], S[2], 0.4);
  const ns = bend(S, 1, 0.4, 10, 20);
  const after = pointAt(ns[1], ns[2], 0.4);
  assert.ok(Math.abs(after.x - before.x - 10) < 1e-9 && Math.abs(after.y - before.y - 20) < 1e-9);
  for (const n of [ns[1], ns[2]]) {
    const cross = (n.ox - n.x) * (n.iy - n.y) - (n.oy - n.y) * (n.ix - n.x);
    assert.ok(Math.abs(cross) < 1e-9);
  }
});

test("a smooth node's handles on it reach a third of the way to its neighbors", () => {
  const flat = S.map((n) => ({ ...n, ix: n.x, iy: n.y, ox: n.x, oy: n.y, corner: true }));
  const n = setCorner(flat, 1, false)[1];
  assert.deepEqual([n.ix, n.iy, n.ox, n.oy], [100 - 100 / 3, 0, 100 + 100 / 3, 0]);
});

test("moved strokes take their points and edited nodes, the rest stay as they are", () => {
  const line = (x: number): Stroke => ({
    points: [
      { x, y: 0, t: 0 },
      { x: x + 10, y: 5, t: 16 },
    ],
    zoom: 1,
    brush: "pen",
    size: 4,
    color: "#000000",
  });
  const kept = line(0);
  const [a, b, c] = moveStrokes([kept, { ...line(50), nodes: S }, line(100)], [1, 2], 3, -2);
  assert.equal(a, kept);
  assert.deepEqual(
    b.points.map((p) => [p.x, p.y, p.t]),
    [
      [53, -2, 0],
      [63, 3, 16],
    ],
  );
  assert.deepEqual(
    b.nodes!.map((n) => [n.x, n.y, n.ix, n.iy, n.ox, n.oy]),
    S.map((n) => [n.x + 3, n.y - 2, n.ix + 3, n.iy - 2, n.ox + 3, n.oy - 2]),
  );
  assert.equal(c.nodes, undefined);
  assert.equal(c.points[0].x, 103);
});
