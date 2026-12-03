import assert from "node:assert/strict";
import { test } from "node:test";
import { LineBrush } from "../src/brush/LineBrush.ts";
import { Ink } from "../src/Ink.ts";
import { fitPath, gridDigits } from "../src/svg.ts";
import { RECORDINGS } from "./recordings.ts";

test("the grid is a fifth of the tolerance or just finer", () => {
  for (const tolerance of [0.005, 0.05, 0.3, 0.5, 1, 7, 10, 40, 1000]) {
    const digits = gridDigits(tolerance);
    const step = 10 ** -digits;
    assert.ok(step <= tolerance / 5, `${tolerance}: step ${step}`);
    if (digits > 0) assert.ok(step * 10 > tolerance / 5, `${tolerance}: step ${step} too fine`);
  }
});

// reads "m x y c …", relative
function readPath(d: string): [number, number][] {
  assert.match(d, /^m[^a-z]+c[^a-z]+$/);
  const numbers = d.match(/-?(\d*\.\d+|\d+)/g)!.map(Number);
  let x = numbers[0];
  let y = numbers[1];
  const points: [number, number][] = [[x, y]];
  for (let i = 2; i < numbers.length; i += 6) {
    for (let k = 0; k < 6; k += 2) points.push([x + numbers[i + k], y + numbers[i + k + 1]]);
    x += numbers[i + 4];
    y += numbers[i + 5];
  }
  return points;
}

test("a path reads back within half a grid step", () => {
  for (const { name, zoom, strokes } of RECORDINGS) {
    for (const stroke of strokes) {
      const ink = new Ink(LineBrush, { zoom });
      for (const p of stroke) ink.update(p);
      ink.end();
      const nodes = ink.fit.nodes;
      if (nodes.length === 1) continue; // a dot
      const want = nodes.flatMap((a, i) => {
        const b = nodes[i + 1];
        const start = [a.x, a.y];
        return b === undefined ? [start] : [start, [a.c1x, a.c1y], [a.c2x, a.c2y]];
      });
      for (const digits of [0, 1, 3]) {
        const got = readPath(fitPath(nodes, digits));
        const half = 10 ** -digits / 2 + 1e-9;
        assert.equal(got.length, want.length, `${name}, ${digits} digits`);
        got.forEach(([x, y], i) => {
          const off = Math.max(Math.abs(x - want[i][0]), Math.abs(y - want[i][1]));
          assert.ok(off <= half, `${name}, ${digits} digits: point ${i} is ${off} off`);
        });
      }
    }
  }
});
