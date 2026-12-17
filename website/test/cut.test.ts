import assert from "node:assert/strict";
import { test } from "node:test";
import { finalWidth, makeFitCurve, makeWidths, type Point } from "rescrawl";
import { cutAt, cutFrom, replayOf, widthAt } from "../src/cut.ts";

// right, a 400 ms rest at x = 200, and right again
const points: Point[] = [];
for (let i = 0; i <= 25; i++) points.push({ x: i * 8, y: Math.sin(i / 4) * 20, t: i * 16 });
const rested = points[points.length - 1];
for (let i = 1; i <= 25; i++) {
  points.push({ x: 200 + i * 8, y: rested.y, t: rested.t + 400 + i * 16 });
}
const curve = makeFitCurve()(points);
const widths = makeWidths({ minSize: 4, maxSize: 16, pooling: 1.5 }, {})(curve, 0.1);
const line = replayOf(curve.nodes, widths);
const start = curve.nodes[0].tStart;
const end = curve.nodes[curve.nodes.length - 1].tEnd;
const tip = (time: number) => {
  const cut = cutAt(line, time);
  return { node: cut.nodes[cut.nodes.length - 1], width: cut.widths![cut.widths!.length - 1] };
};

test("cut at its end, a stroke is the finished one", () => {
  const cut = cutAt(line, end);
  assert.equal(cut.nodes.length, curve.nodes.length);
  cut.nodes.forEach((n, k) => {
    assert.ok(Math.hypot(n.x - curve.nodes[k].x, n.y - curve.nodes[k].y) < 0.001, `node ${k}`);
  });
  assert.deepEqual(cut.widths!.map(finalWidth), widths.map(finalWidth));
});

test("every cut ends at the tip, its places in order", () => {
  let x = -Infinity;
  for (let time = start; time <= end; time += 5) {
    const cut = cutAt(line, time);
    const at = cut.widths!.map((p) => p.at);
    assert.ok(at[0] >= 0 && at[at.length - 1] <= cut.nodes.length - 1, `${time} ms`);
    at.forEach((v, i) => assert.ok(i === 0 || v >= at[i - 1], `${time} ms`));
    for (const p of cut.widths!) assert.ok(finalWidth(p) >= 0 && finalWidth(p) <= 1);
    const { node } = tip(time);
    assert.ok(node.x >= x, `the tip went back at ${time} ms`);
    x = node.x;
  }
});

test("a pool grows while the pen rests, then stays", () => {
  const pool = widths.find((p) => p.grow != null && p.grow[p.grow.length - 1].t > 300)!;
  assert.ok(finalWidth(pool) > pool.w);
  const node = curve.nodes[Math.round(pool.at)];
  const during = [0.2, 0.5, 0.8].map(
    (u) => tip(node.tStart + (node.tEnd - node.tStart) * u).width.w,
  );
  assert.ok(pool.w <= during[0] && during[0] < during[1] && during[1] < during[2]);
  assert.ok(during[2] < finalWidth(pool));
  const after = cutAt(line, node.tEnd + 100).widths!;
  assert.ok(after.some((p) => finalWidth(p) === finalWidth(pool)));
});

test("what's left of an erased stroke starts where the pen was", () => {
  const total = line.arcs[line.arcs.length - 1];
  const last = curve.nodes[curve.nodes.length - 1];
  for (let s = 0; s < total; s += 3) {
    const rest = cutFrom(line, s);
    const at = rest.widths!.map((p) => p.at);
    assert.equal(at[0], 0, `${s} px`);
    assert.ok(at[at.length - 1] <= rest.nodes.length - 1, `${s} px`);
    at.forEach((v, i) => assert.ok(i === 0 || v >= at[i - 1], `${s} px`));
    assert.equal(rest.widths![0].w, widthAt(widths, line.spots, s));
    assert.equal(rest.nodes[rest.nodes.length - 1], last);
    const { arcs } = replayOf(rest.nodes);
    assert.ok(Math.abs(arcs[arcs.length - 1] - (total - s)) < 0.1, `${s} px`);
  }
});

test("a line of one width is cut without widths", () => {
  assert.equal(cutAt(replayOf(curve.nodes), (start + end) / 2).widths, undefined);
});

test("a dot grows in place", () => {
  const dot = makeFitCurve()([
    { x: 5, y: 5, t: 0 },
    { x: 5, y: 5, t: 500 },
  ]);
  const at = replayOf(dot.nodes, makeWidths({ pooling: 1.5 })(dot));
  const [early, late] = [100, 400].map((time) => cutAt(at, time));
  assert.deepEqual(early.nodes, dot.nodes);
  assert.ok(finalWidth(early.widths![0]) < finalWidth(late.widths![0]));
});
