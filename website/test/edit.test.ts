import assert from "node:assert/strict";
import { test } from "node:test";
import { finalWidth } from "rescrawl";
import { pointAt, polyline } from "../src/bezier.ts";
import {
  bend,
  fromCubics,
  moveHandle,
  moveNodes,
  moveStrokes,
  remove,
  segmentOf,
  setCorner,
  split,
  straighten,
  toCubics,
} from "../src/edit.ts";
import type { Stroke, StrokeNode } from "../src/stroke.ts";

type XY = { x: number; y: number };

// an S over 0 to 300 wide
const S: StrokeNode[] = [
  { x: 0, y: 0, t: 0, ix: 0, iy: 0, ox: 40, oy: -60 },
  { x: 100, y: 0, t: 100, ix: 60, iy: 60, ox: 140, oy: -60 },
  { x: 200, y: 0, t: 200, ix: 160, iy: 60, ox: 240, oy: -60 },
  { x: 300, y: 0, t: 300, ix: 260, iy: 60, ox: 300, oy: 0 },
].map((n) => ({ ...n, dur: 0, corner: false }));

const stroke: Stroke = {
  id: 1,
  nodes: S,
  widths: [
    { at: 0, w: 0.2 },
    { at: 0.7, w: 0.3 },
    { at: 1.2, w: 0.9, grow: [{ t: 200, w: 1 }] },
    { at: 2, w: 0.4 },
    { at: 3, w: 0.1 },
  ],
  size: 16,
  color: "#000000",
  zoom: 1,
};

const line = (ns: StrokeNode[]): XY[] =>
  polyline(
    ns[0],
    ns.slice(1).map((_, k) => segmentOf(ns, k)),
    0.25,
  );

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
  const cubics = toCubics(S);
  assert.deepEqual(fromCubics(cubics), S);
  assert.deepEqual(toCubics(fromCubics(cubics)), cubics);
});

test("a split keeps the shape and adds a node", () => {
  const { nodes: ns } = split(stroke, 1, 0.3);
  assert.equal(ns.length, S.length + 1);
  assert.ok(Math.abs(ns[2].t - 130) < 1e-9);
  assert.ok(off(line(S), line(ns)) < 0.2);
  assert.ok(off(line(ns), line(S)) < 0.2);
});

// a rest can end after the next node's time
test("a split's node comes between its neighbors in time", () => {
  for (const dur of [50, 150]) {
    const nodes = S.map((n, k) => (k === 1 ? { ...n, dur } : n));
    const { nodes: ns } = split({ ...stroke, nodes }, 1, 0.5);
    assert.ok(ns[2].t >= ns[1].t + Math.min(dur, 100) && ns[2].t <= ns[3].t);
  }
});

// where each width is, and the width
const spots = ({ nodes, widths }: Stroke) =>
  widths!.map((p) => {
    const k = Math.min(nodes.length - 2, Math.floor(p.at));
    return { ...pointAt(segmentOf(nodes, k), p.at - k), w: finalWidth(p) };
  });

test("a split's widths stay in place", () => {
  for (const u of [0.1, 0.2, 0.3]) {
    const got = spots(split(stroke, 1, u));
    spots(stroke).forEach((p, i) => {
      assert.ok(Math.hypot(got[i].x - p.x, got[i].y - p.y) < 1e-9, `width ${i}`);
      assert.equal(got[i].w, p.w);
    });
  }
  const pen = { ...stroke, widths: undefined };
  assert.equal(split(pen, 1, 0.3).widths, undefined);
  assert.equal(remove(pen, [1]).widths, undefined);
});

test("removing a split's node restores the shape and widths", () => {
  const whole = remove(split(stroke, 1, 0.3), [2]);
  assert.equal(whole.nodes.length, S.length);
  assert.ok(off(line(S), line(whole.nodes)) < 0.2);
  const got = spots(whole);
  spots(stroke).forEach((p, i) => {
    assert.ok(Math.hypot(got[i].x - p.x, got[i].y - p.y) < 0.5, `width ${i}`);
    assert.equal(got[i].w, p.w);
  });
});

test("removing a run of split nodes restores the shape", () => {
  const { nodes: ns } = remove(split(split(stroke, 1, 0.6), 1, 0.5), [2, 3]);
  assert.equal(ns.length, S.length);
  assert.ok(off(line(S), line(ns)) < 0.2);
});

test("removing an end makes its neighbor the end", () => {
  const { nodes: ns, widths } = remove(stroke, [0]);
  assert.equal(ns.length, S.length - 1);
  assert.deepEqual([ns[0].ix, ns[0].iy], [ns[0].x, ns[0].y]);
  // between the widths at 0.7 and 1.2
  assert.equal(widths![0].at, 0);
  assert.ok(widths![0].w > 0.3 && widths![0].w < 1);
  assert.deepEqual(widths!.slice(1), [
    { at: 1.2 - 1, w: 0.9, grow: [{ t: 200, w: 1 }] },
    { at: 1, w: 0.4 },
    { at: 2, w: 0.1 },
  ]);
  const ends = remove(stroke, [0, 3]);
  const [, end] = ends.nodes;
  assert.deepEqual([end.ox, end.oy], [end.x, end.y]);
  assert.deepEqual(ends.widths![ends.widths!.length - 1], { at: 1, w: 0.4 });
  // two stay
  assert.equal(remove(stroke, [0, 1, 2]), stroke);
});

test("a straightened segment is a line, and a smooth end lines up with it", () => {
  const ns = straighten(S, 1);
  const a = ns[1];
  const b = ns[2];
  for (const p of polyline(ns[1], [segmentOf(ns, 1)], 1)) assert.ok(Math.abs(p.y) < 1e-9);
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
  assert.equal(ns[0], S[0]);
  assert.equal(ns[3], S[3]);
});

test("a bent segment's point follows the drag, its smooth ends staying smooth", () => {
  const before = pointAt(segmentOf(S, 1), 0.4);
  const ns = bend(S, 1, 0.4, 10, 20);
  const after = pointAt(segmentOf(ns, 1), 0.4);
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

test("moved strokes take their handles, the rest stay as they are", () => {
  const other = { ...stroke, id: 2 };
  const [a, b] = moveStrokes([stroke, other], [other], 3, -2);
  assert.equal(a, stroke);
  assert.deepEqual(
    b.nodes.map((n) => [n.x, n.y, n.ix, n.iy, n.ox, n.oy, n.t]),
    S.map((n) => [n.x + 3, n.y - 2, n.ix + 3, n.iy - 2, n.ox + 3, n.oy - 2, n.t]),
  );
  assert.equal(b.widths, stroke.widths);
});
