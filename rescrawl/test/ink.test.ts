import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { LineBrush } from "../src/brush/LineBrush.ts";
import type { OutlineNode } from "../src/brush/outline.ts";
import { OutlineBrush } from "../src/brush/OutlineBrush.ts";
import { pressureRadii } from "../src/brush/radius.ts";
import { Ink } from "../src/Ink.ts";
import { dist, type Point3 } from "../src/math.ts";
import { type InkOptions, resolveOptions } from "../src/options.ts";
import { frames, RECORDINGS } from "./recordings.ts";

function whole(points: Point3[], options: Partial<InkOptions>) {
  const ink = new Ink(OutlineBrush, options);
  for (const p of points) ink.update(p);
  const { paths } = ink.end();
  return { paths, fit: ink.fit, pieces: (ink.brush as OutlineBrush).outline.pieces };
}

const wave = (points: Point3[]) => points.map((p, i) => ({ ...p, p: 0.5 + 0.4 * Math.sin(i / 7) }));
const asIs = (points: Point3[]) => points;
const VARIANTS = {
  line: { brush: LineBrush, points: asIs, options: {} },
  outline: { brush: OutlineBrush, points: asIs, options: {} },
  "outline, unsmoothed": { brush: OutlineBrush, points: asIs, options: { smoothWindow: 0 } },
  "outline, pen pressure": { brush: OutlineBrush, points: wave, options: {} },
};

describe("drawn a frame at a time, laid ink never changes", () => {
  for (const [name, variant] of Object.entries(VARIANTS)) {
    for (const { name: file, zoom, strokes } of RECORDINGS) {
      test(`${name}: ${file}`, () => {
        for (const stroke of strokes) {
          const points = variant.points(stroke);
          const live = new Ink(variant.brush, { ...variant.options, zoom });
          const settled: string[] = [];
          const fs = frames(points);
          fs.forEach((frame, f) => {
            for (const p of frame) live.update(p);
            // on arrival, and held until the next frame
            const next = fs[f + 1]?.[0].t - 0.5;
            for (const t of f + 1 < fs.length ? [frame[0].t, next] : [frame[0].t]) {
              const { paths, settled: n } = live.draw(t);
              assert.deepEqual(paths.slice(0, settled.length), settled);
              settled.push(...paths.slice(settled.length, n));
            }
          });
          const drawn = live.end();
          assert.deepEqual(drawn.paths.slice(0, settled.length), settled);
          assert.equal(drawn.settled, drawn.paths.length, "paths left unsettled");
          if (drawn.paths.length > 3) assert.ok(settled.length > 0, "nothing settled early");

          const once = new Ink(variant.brush, { ...variant.options, zoom });
          for (const p of points) once.update(p);
          const { paths } = once.end();
          assert.deepEqual(live.fit, once.fit);
          // a line's splits depend on when they settled
          if (name !== "line") assert.deepEqual(drawn.paths, paths);
        }
      });
    }
  }
});

// no timestamps is one frame that never ends
test("untimed ink settles too", () => {
  for (const { name, zoom, strokes } of RECORDINGS) {
    for (const stroke of strokes) {
      const points = stroke.map((p) => ({ ...p, t: 0 }));
      const ink = new Ink(OutlineBrush, { zoom });
      const settled: string[] = [];
      for (const p of points) {
        ink.update(p);
        const { paths, settled: n } = ink.draw(0);
        assert.deepEqual(paths.slice(0, settled.length), settled, name);
        settled.push(...paths.slice(settled.length, n));
      }
      const { paths } = ink.end();
      assert.deepEqual(paths, whole(points, { zoom }).paths, name);
      if (paths.length > 10) assert.ok(settled.length > 0, `${name}: nothing settled`);
    }
  }
});

test("every coordinate is finite", () => {
  for (const { name, zoom, strokes } of RECORDINGS) {
    for (const stroke of strokes) {
      const { fit, pieces } = whole(stroke, { zoom });
      for (const node of [...fit.nodes, ...fit.samples, ...pieces.flat()]) {
        for (const [key, v] of Object.entries(node)) {
          if (typeof v === "number") assert.ok(Number.isFinite(v), `${name}: ${key} is ${v}`);
        }
      }
    }
  }
});

// the same motion at another zoom
test("zoom doesn't change the ink on screen", () => {
  const k = 2;
  for (const { name, zoom, strokes } of RECORDINGS) {
    for (const stroke of strokes) {
      const one = whole(stroke, { zoom, width: 16 }).pieces.flat();
      const two = whole(
        stroke.map((p) => ({ ...p, x: p.x * k, y: p.y * k })),
        { zoom: zoom / k, width: 16 * k },
      ).pieces.flat();
      assert.equal(two.length, one.length, name);
      one.forEach((a, i) => {
        const off = dist({ x: a.x * k, y: a.y * k }, two[i]);
        assert.ok(off < 1e-9, `${name}: node ${i} is ${off} px off`);
      });
    }
  }
});

describe("pen pressure", () => {
  const line: Point3[] = Array.from({ length: 20 }, (_, i) => ({ x: i * 10, y: 0, t: i * 16 }));
  const height = (points: Point3[], options: Partial<InkOptions>) => {
    const ys = whole(points, options).pieces.flat();
    return Math.max(...ys.map((n) => n.y)) - Math.min(...ys.map((n) => n.y));
  };
  const at = (p: number) => line.map((q) => ({ ...q, p }));

  test("sets the width when the points carry it", () => {
    // the width lags, so a stroke starts thin
    assert.ok(Math.abs(height(at(1), { width: 16, thinnest: 0.25 }) - 16) < 0.5);
    assert.ok(Math.abs(height(at(0), { width: 16, thinnest: 0.25 }) - 4) < 0.5);
  });
  test('"speed" ignores it', () => {
    assert.equal(height(at(0), { pressure: "speed" }), height(line, {}));
    assert.equal(height(at(1), { pressure: "speed" }), height(line, {}));
  });
});

type Polygon = { x: number; y: number }[];

function flatten(piece: OutlineNode[]): Polygon {
  return piece.flatMap((a, i) => {
    const b = piece[(i + 1) % piece.length];
    const n = Math.max(3, Math.ceil(dist(a, b) + 1));
    return Array.from({ length: n }, (_, j) => {
      const u = j / n;
      const v = 1 - u;
      const [k0, k1, k2, k3] = [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u];
      return {
        x: k0 * a.x + k1 * a.c1x + k2 * a.c2x + k3 * b.x,
        y: k0 * a.y + k1 * a.c1y + k2 * a.c2y + k3 * b.y,
      };
    });
  });
}

// nonzero, as the app fills it
function contains(polygons: Polygon[], x: number, y: number): boolean {
  let winding = 0;
  for (const polygon of polygons) {
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];
      if (a.y <= y === b.y <= y) continue;
      const side = (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y);
      if (a.y <= y && side > 0) winding++;
      if (a.y > y && side < 0) winding--;
    }
  }
  return winding !== 0;
}

const RIM = 16;
test("the outline covers the disc at every node", () => {
  for (const { name, zoom, strokes } of RECORDINGS) {
    const o = resolveOptions({ zoom });
    for (const stroke of strokes) {
      const { fit, pieces } = whole(stroke, { zoom });
      const radii = pressureRadii(fit.samples, o);
      const polygons = pieces.map(flatten);
      fit.nodes.forEach((node, n) => {
        const r = radii[fit.samples.findIndex((s) => s.at === n)];
        for (let k = 0; k < RIM; k++) {
          const a = (2 * Math.PI * k) / RIM;
          // just inside, the rim could round either way
          const x = node.x + Math.cos(a) * r * 0.95;
          const y = node.y + Math.sin(a) * r * 0.95;
          assert.ok(contains(polygons, x, y), `${name}: node ${n} at ${a} rad`);
        }
      });
    }
  }
});
