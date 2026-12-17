import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fromScrawl, toScrawl } from "../src/scrawl.ts";
import type { Stroke, StrokeNode } from "../src/stroke.ts";

const START = 1764301234567.8;

// a rest, a corner and an end handle on its node
const nodes: StrokeNode[] = [
  { x: 12.5, y: -40.25, t: START, ix: 12.5, iy: -40.25, ox: 13, oy: -39.5 },
  { x: 14.25, y: -37.5, t: START + 16.7, ix: 13.5, iy: -38, ox: 15, oy: -37.75 },
  { x: 17.25, y: -36, t: START + 333.3, ix: 16, iy: -36.5, ox: 17.25, oy: -36 },
].map((n, k) => ({ ...n, dur: k === 1 ? 250.2 : 0, corner: k === 1 }));

const pen: Stroke = { id: 1, nodes, size: 8, color: "#000000", zoom: 1.25 };
const brush: Stroke = {
  id: 2,
  nodes,
  widths: [
    { at: 0, w: 0.25 },
    { at: 0.6123, w: 0.1 },
    {
      at: 1,
      w: 0.125,
      grow: [
        { t: 50, w: 0.125 },
        { t: 250, w: 1 },
      ],
    },
    { at: 2, w: 0 },
  ],
  size: 24,
  color: "#ff8800",
  zoom: 0.5,
};
const dot: Stroke = {
  id: 3,
  nodes: [{ x: 1, y: 2, t: START, dur: 80, ix: 1, iy: 2, ox: 1, oy: 2, corner: false }],
  widths: [{ at: 0, w: 0.5 }],
  size: 16,
  color: "#000000",
  texture: { size: 0.6, shift: 0.5, octaves: 5 },
  behind: true,
  zoom: 1,
};
// off the grid, so rounding could add up
const long = (zoom: number): Stroke => ({
  id: 4,
  nodes: Array.from({ length: 2000 }, (_, i) => {
    const x = i / 3 / zoom;
    const y = Math.sin(i) / 7 / zoom;
    const t = START + i * 16.66;
    return { x, y, t, dur: 0, ix: x - 0.1, iy: y, ox: x + 0.1, oy: y, corner: false };
  }),
  widths: Array.from({ length: 5000 }, (_, i) => ({ at: i / 2.6, w: 0.5 + Math.sin(i) / 3 })),
  size: 16 / zoom,
  color: "#000000",
  zoom,
});

// within half a step of what's saved
function close(got: Stroke[], want: Stroke[]) {
  assert.equal(got.length, want.length);
  got.forEach((a, i) => {
    const b = want[i];
    assert.deepEqual([a.size, a.color, a.zoom], [b.size, b.color, b.zoom]);
    assert.deepEqual(a.texture, b.texture);
    assert.equal(a.behind, b.behind);
    const px = 0.01 / b.zoom + 1e-6;
    assert.equal(a.nodes.length, b.nodes.length);
    a.nodes.forEach((n, j) => {
      const m = b.nodes[j];
      for (const key of ["x", "y", "ix", "iy", "ox", "oy"] as const) {
        assert.ok(Math.abs(n[key] - m[key]) <= px, `${key} of node ${j}`);
      }
      assert.ok(Math.abs(n.t - m.t) < 0.51, `t of node ${j}`);
      assert.ok(Math.abs(n.t + n.dur - m.t - m.dur) < 0.51, `dur of node ${j}`);
      assert.equal(n.corner, m.corner);
    });
    assert.equal(a.widths?.length, b.widths?.length);
    const part = 0.02 / (b.size * b.zoom) + 1e-6;
    a.widths?.forEach((p, j) => {
      const q = b.widths![j];
      assert.ok(Math.abs(p.at - q.at) < 0.00051, `place of width ${j}`);
      assert.ok(Math.abs(p.w - q.w) <= part, `width ${j}`);
      assert.equal(p.grow?.length, q.grow?.length);
      p.grow?.forEach((g, m) => {
        assert.ok(Math.abs(g.t - q.grow![m].t) < 0.51, `growth time of width ${j}`);
        assert.ok(Math.abs(g.w - q.grow![m].w) <= part, `growth of width ${j}`);
      });
    });
  });
}

describe("a saved drawing", () => {
  const drawing = [pen, brush, dot, brush, long(1), long(0.1), long(40), pen];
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

test("comments can be anywhere after the first line", () => {
  const [head, ...lines] = toScrawl([brush, pen]).trimEnd().split("\n");
  const note = "# drawn on a tablet, size 16";
  const text = [head, ...lines.flatMap((line) => [note, line]), note].join("\n");
  close(fromScrawl(text), [brush, pen]);
});

test("a file that isn't a drawing is refused, with the line", () => {
  const read = (...lines: string[]) => fromScrawl(["# scrawl 2", ...lines].join("\n"));
  const style = "# size=4 color=#000000 zoom=1";
  const node = "1,2,0,0,0,0,0";

  assert.throws(() => fromScrawl("# rawscrawl 1\n1,2,3"), /line 1.*starts with/);
  assert.throws(() => read("# size=0 color=#000000 zoom=1"), /line 2.*size/);
  assert.throws(() => read("# size=4 color=#000000"), /zoom/);
  assert.throws(() => read('# size=4 color="><script> zoom=1'), /color/);
  for (const texture of ["1,1", "1,1,1,1", "0,1,1", "1,-1,1", "1,1,1.5", "1,1,9", "a"]) {
    assert.throws(() => read(`${style} texture=${texture}`), /line 2/, texture);
  }
  assert.throws(() => read(`${style} layer=1`), /line 2.*layer/);
  assert.throws(() => read(node), /line 2.*above/);

  assert.throws(() => read(style, "hello"), /line 3.*numbers/);
  assert.throws(() => read(style, "1,2,0,0,0,0"), /handle numbers/);
  assert.throws(() => read(style, `${node},x`), /numbers/);
  assert.throws(() => read(style, `${node};1,1,-1,0,0,0,0`), /back in time/);
  assert.throws(() => read(style, `${node},-5`), /back in time/);

  assert.throws(() => read(style, "~0,1"), /line 3.*stroke above/);
  assert.throws(() => read(style, node, "~0,1", "~0,1"), /line 5.*stroke above/);
  assert.throws(() => read(style, node, "~"), /numbers/);
  assert.throws(() => read(style, node, "~0"), /pairs/);
  assert.throws(() => read(style, node, "~0,1,5"), /pairs/);
  assert.throws(() => read(style, node, "~0,0,-5,1"), /back in time/);
  assert.throws(() => read(style, node, "~0,1;0.5,0"), /past the last node/);
  assert.throws(() => read(style, `${node};${node}`, "~1,1;-0.5,0"), /back along/);
  assert.throws(() => read(style, node, "~0,1.5"), /from 0 to 1/);
  assert.throws(() => read(style, node, "~0,0.5,5,1"), /from 0 to 1/);
});
