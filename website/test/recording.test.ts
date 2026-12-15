import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readRecordings, type Recording, writeRecordings } from "../src/recording.ts";

const START = 1764301234567.8;
const pen: Recording = {
  brush: "pen",
  size: 8,
  color: "#000000",
  zoom: 1.25,
  pointer: "pen",
  dpr: 1.3636363636363635,
  knobs: { windowPx: 12, sizeCurve: "soft" },
  points: [
    { x: 12.5, y: -40.25, t: START },
    { x: 14.25, y: -37.5, t: START + 16.7 },
    { x: 17.25, y: -36, t: START + 33.3 },
  ],
};
const brush: Recording = {
  brush: "brush",
  size: 24,
  color: "#ff8800",
  zoom: 0.5,
  knobs: { windowPx: 4 },
  points: [
    { x: 0, y: 0, t: START + 900, p: 0 },
    { x: 0.01, y: -0.01, t: START + 900.1, p: 0.001 },
    { x: 1, y: 1, t: START + 1000, p: 1 },
  ],
};
// a corner, an end handle on its node, and one edited
const edited: Recording = {
  ...pen,
  nodes: [
    { x: 12.5, y: -40.25, t: START, ix: 12.5, iy: -40.25, ox: 13, oy: -39.5 },
    { x: 14.25, y: -37.5, t: START + 16.7, ix: 13.5, iy: -38, ox: 15, oy: -37.75 },
    { x: 17.25, y: -36, t: START + 33.3, ix: 16, iy: -36.5, ox: 17.25, oy: -36 },
  ].map((n, k) => ({ ...n, corner: k === 1, edited: k === 2 })),
};
// off the grid, so rounding could add up
const long: Recording = {
  ...pen,
  points: Array.from({ length: 2000 }, (_, i) => ({
    x: i / 3,
    y: Math.sin(i) / 7,
    t: START + i * 16.66,
  })),
};

function close(got: Recording[], want: Recording[]) {
  assert.equal(got.length, want.length);
  got.forEach(({ points, nodes, ...style }, i) => {
    const { points: wantPoints, nodes: wantNodes, ...wantStyle } = want[i];
    assert.deepEqual(style, wantStyle);
    assert.equal(nodes?.length, wantNodes?.length);
    nodes?.forEach((n, j) => {
      const m = wantNodes![j];
      for (const key of ["x", "y", "ix", "iy", "ox", "oy"] as const) {
        assert.ok(Math.abs(n[key] - m[key]) < 0.0051, `${key} of node ${j}`);
      }
      assert.ok(Math.abs(n.t - m.t) < 0.06, `t of node ${j}`);
      assert.equal(n.corner, m.corner);
      assert.equal(n.edited, m.edited);
    });
    assert.equal(points.length, wantPoints.length);
    points.forEach((p, j) => {
      const q = wantPoints[j];
      assert.ok(Math.abs(p.x - q.x) < 0.0051, `x of ${j}`);
      assert.ok(Math.abs(p.y - q.y) < 0.0051, `y of ${j}`);
      // adding up the steps is a little off too
      assert.ok(Math.abs(p.t - q.t) < 0.06, `t of ${j}`);
      assert.equal(p.p == null, q.p == null);
      if (q.p != null) assert.ok(Math.abs(p.p! - q.p) < 0.00051, `p of ${j}`);
    });
  });
}

const read = (text: string) => readRecordings(`# rawscrawl 1\n${text}`);

describe("saved recordings", () => {
  // the brush strokes' input is unknown
  const recordings = [pen, brush, edited, brush, long, pen];
  test("reads back", () => close(readRecordings(writeRecordings(recordings)), recordings));
  test("saved again is the same text", () => {
    const text = writeRecordings(recordings);
    assert.equal(writeRecordings(readRecordings(text)), text);
  });
  test("can be empty", () => {
    assert.deepEqual(readRecordings(writeRecordings([])), []);
    assert.deepEqual(readRecordings(""), []);
  });
});

test("the input holds until the next directive line", () => {
  const text = "# pointer=pen dpr=2\n1,2,3\n# a comment\n1,2,3\n# size=4\n1,2,3";
  const [a, b, c] = read(text);
  assert.equal(a.pointer, "pen");
  assert.equal(b.dpr, 2);
  assert.equal(c.pointer, undefined);
  assert.equal(c.dpr, undefined);
});

test("a file that isn't a recording is refused, with the line", () => {
  assert.throws(() => readRecordings("# scrawl 2\n1,2,3"), /line 1.*starts with/);
  assert.throws(() => read("# knobs {"), /knobs/);
  assert.throws(() => read("hello"), /line 2/);
  assert.throws(() => read("1,2"), /line 2/);
  assert.throws(() => read("# size=0"), /size/);
  assert.throws(() => read("# dpr=0"), /dpr/);
  assert.throws(() => read("1,2,3,0.5;0,0,16,4096"), /pressure/);
  assert.throws(() => read("# brush=crayon"), /brush/);
  assert.throws(() => read('# color="><script>'), /color/);
});

test("a curve line is refused without a stroke above, or with a bad node", () => {
  const node = "1,2,0,0,0,0,0";
  assert.throws(() => read(`~${node}`), /line 2.*stroke above/);
  assert.throws(() => read(`1,2,3\n~${node}\n~${node}`), /line 4.*stroke above/);
  assert.throws(() => read("1,2,3\n~1,2,0,0,0,0"), /handle numbers/);
  assert.throws(() => read("1,2,3\n~"), /handle numbers/);
  assert.throws(() => read(`1,2,3\n~${node};1,1,-1,0,0,0,0`), /back in time/);
  assert.throws(() => read(`1,2,3\n~${node},x`), /flags/);
});

test("notes are comments, even with an =", () => {
  const text = writeRecordings([pen], ["a=b", "UA/1.0"]);
  assert.deepEqual(text.split("\n").slice(1, 3), ["# a b", "# UA/1.0"]);
  close(readRecordings(text), [pen]);
});
