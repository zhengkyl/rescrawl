import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fromScrawl, toScrawl } from "../src/scrawl.ts";
import type { Stroke } from "../src/stroke.ts";

const START = 1764301234567.8;
const pen: Stroke = {
  brush: "pen",
  size: 8,
  color: "#000000",
  zoom: 1.25,
  points: [
    { x: 12.5, y: -40.25, t: START },
    { x: 14.25, y: -37.5, t: START + 16.7 },
    { x: 17.25, y: -36, t: START + 33.3 },
  ],
};
const brush: Stroke = {
  brush: "brush",
  size: 24,
  color: "#ff8800",
  zoom: 0.5,
  points: [
    { x: 0, y: 0, t: START + 900, p: 0 },
    { x: 0.01, y: -0.01, t: START + 900.1, p: 0.001 },
    { x: 1, y: 1, t: START + 1000, p: 1 },
  ],
};
// off the grid, so rounding could add up
const long: Stroke = {
  ...pen,
  points: Array.from({ length: 2000 }, (_, i) => ({
    x: i / 3,
    y: Math.sin(i) / 7,
    t: START + i * 16.66,
  })),
};

function close(got: Stroke[], want: Stroke[]) {
  assert.equal(got.length, want.length);
  got.forEach(({ points, ...style }, i) => {
    const { points: wantPoints, ...wantStyle } = want[i];
    assert.deepEqual(style, wantStyle);
    assert.equal(points.length, wantPoints.length);
    points.forEach((p, j) => {
      const q = wantPoints[j];
      assert.ok(Math.abs(p.x - q.x) < 0.0051, `x of ${j}`);
      assert.ok(Math.abs(p.y - q.y) < 0.0051, `y of ${j}`);
      // adding up the steps is a little off too
      assert.ok(Math.abs(p.t - q.t) < 0.06, `t of ${j}`);
      assert.equal(p.p === undefined, q.p === undefined);
      if (q.p !== undefined) assert.ok(Math.abs(p.p! - q.p) < 0.00051, `p of ${j}`);
    });
  });
}

describe("a saved drawing", () => {
  const drawing = [pen, brush, brush, long, pen];
  test("reads back", () => close(fromScrawl(toScrawl(drawing)), drawing));
  test("saved again is the same text", () => {
    const text = toScrawl(drawing);
    assert.equal(toScrawl(fromScrawl(text)), text);
  });
  test("can be empty", () => {
    assert.deepEqual(fromScrawl(toScrawl([])), []);
    assert.deepEqual(fromScrawl(""), []);
  });
});

test("a file that isn't a drawing is refused, with the line", () => {
  assert.throws(() => fromScrawl("# scrawl 1\nhello"), /line 2/);
  assert.throws(() => fromScrawl("1,2"), /line 1/);
  assert.throws(() => fromScrawl("# size=0"), /size/);
  assert.throws(() => fromScrawl("# brush=crayon"), /brush/);
  assert.throws(() => fromScrawl('# color="><script>'), /color/);
});
