import assert from "node:assert/strict";
import { test } from "node:test";
import { inPaintOrder, pauseOffsets, type Stroke } from "../src/stroke.ts";

// a dot held for 100 ms
const dot = (id: number, t: number, behind?: boolean): Stroke => ({
  id,
  nodes: [{ x: 0, y: 0, t, dur: 100, ix: 0, iy: 0, ox: 0, oy: 0, corner: false }],
  size: 8,
  color: "#000000",
  zoom: 1,
  behind,
});

test("a stroke drawn behind keeps its time", () => {
  const painted = inPaintOrder([
    dot(1, 1000),
    dot(2, 1200, true),
    dot(3, 5000),
    dot(4, 9000, true),
  ]);
  assert.deepEqual(
    painted.map((s) => s.id),
    [2, 4, 1, 3],
  );
  // 100 ms of drawing and 500 of pause after the last
  assert.deepEqual(pauseOffsets(painted, 500), [1000, 7600, 1000, 4200]);
});
