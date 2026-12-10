import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { CubicNode } from "../src/fit/cubics.ts";
import { type Curve, fitCurve } from "../src/fit/curve.ts";
import { dist, type Point } from "../src/math.ts";
import { CURVE_DEFAULTS, type CurveOptions, type OutlineOptions } from "../src/options.ts";
import { buildOutline, nodeRadii, type OutlineNode } from "../src/outline/outline.ts";
import { writeCurve, writeOutline } from "../src/write.ts";
import { frames, RECORDINGS } from "./recordings.ts";

type Options = Partial<CurveOptions & OutlineOptions>;

// what was laid down stays
function watcher(options: Options) {
  const nodes: CubicNode[] = [];
  const pieces: OutlineNode[][] = [];
  let finished = { to: 0, d: "" };
  return (curve: Curve) => {
    const ns = curve.nodes;
    assert.deepEqual(ns.slice(0, nodes.length), nodes, "a settled node moved");
    nodes.push(...structuredClone(ns.slice(nodes.length, curve.settled)));

    const now = buildOutline(curve, options).shapes;
    assert.deepEqual(
      now.slice(0, pieces.length).map((p) => p.nodes),
      pieces,
      "a finished piece changed",
    );
    // a piece ends at a corner, once its node settles
    const done = curve.settled === ns.length;
    for (const p of now.slice(pieces.length)) {
      if (p.to >= curve.settled || !(ns[p.to].corner || done)) break;
      pieces.push(structuredClone(p.nodes));
    }

    // the last settled segment's end is settled too
    const upTo = (to: number) => writeCurve({ ...curve, nodes: ns.slice(0, to + 1) });
    if (finished.to > 0) assert.equal(upTo(finished.to), finished.d, "the line moved");
    const to = Math.min(curve.settled, ns.length - 1);
    if (to > finished.to) finished = { to, d: upTo(to) };
  };
}

// A segment settles once its end's tangent is fixed: the
// sample after the end comes within windowMs, what
// that one reads within another, the points after those
// within a third, and their windows within a fourth.
// Arrival waits a frame, and retiming moves times back
// up to a frame.
const SETTLE_BY = 4 * CURVE_DEFAULTS.windowMs + 2 * CURVE_DEFAULTS.frameMs;

const wave = (points: Point[]) => points.map((p, i) => ({ ...p, p: 0.5 + 0.4 * Math.sin(i / 7) }));
const VARIANTS: Record<string, { points: (ps: Point[]) => Point[]; options: Options }> = {
  app: { points: (ps) => ps, options: {} },
  unsmoothed: { points: (ps) => ps, options: { windowPx: 0, streamline: 0 } },
  "full streamline": { points: (ps) => ps, options: { streamline: 1 } },
  "pen pressure": { points: wave, options: {} },
};

describe("drawn a frame at a time, ink settles in time and then never changes", () => {
  for (const [name, variant] of Object.entries(VARIANTS)) {
    for (const { name: file, zoom, strokes } of RECORDINGS) {
      test(`${name}: ${file}`, () => {
        const options = { ...variant.options, zoom };
        for (const stroke of strokes) {
          const points = variant.points(stroke);
          const watch = watcher(options);
          let curve: Curve | undefined;
          const seen: Point[] = [];
          const fs = frames(points);
          fs.forEach((frame, f) => {
            seen.push(...frame);
            // on arrival, and held until the next frame
            const times = f + 1 < fs.length ? [frame[0].t, fs[f + 1][0].t - 0.5] : [frame[0].t];
            for (const now of times) {
              curve = fitCurve(seen, { ...options, now }, curve);
              watch(curve);
              const { nodes: ns, settled } = curve;
              if (settled < ns.length - 1) {
                const waited = now - ns[settled + 1].tStart;
                assert.ok(waited <= SETTLE_BY, `unsettled ${waited} ms after the pen reached it`);
              }
            }
            // the last result only saves time
            const now = times[times.length - 1];
            if (f % 25 === 0) assert.deepEqual(fitCurve(seen, { ...options, now }), curve);
          });
          curve = fitCurve(points, options, curve);
          watch(curve);
          const once = fitCurve(points, options);
          assert.deepEqual(curve, once);
          assert.equal(curve.settled, curve.nodes.length, "nodes left unsettled");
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
      const watch = watcher({ zoom });
      let curve: Curve | undefined;
      let early = 0;
      for (let n = 1; n <= points.length; n++) {
        curve = fitCurve(points.slice(0, n), { zoom, now: 0 }, curve);
        watch(curve);
        early = curve.settled;
      }
      curve = fitCurve(points, { zoom }, curve);
      watch(curve);
      assert.deepEqual(curve, fitCurve(points, { zoom }), name);
      if (curve.nodes.length > 10) assert.ok(early > 0, `${name}: nothing settled`);
    }
  }
});

// the line waits on no input that comes later
test("a pause settles every segment", () => {
  const wait = CURVE_DEFAULTS.windowMs + CURVE_DEFAULTS.frameMs + 1;
  for (const { name, zoom, strokes } of RECORDINGS) {
    for (const stroke of strokes) {
      const now = Math.max(...stroke.map((p) => p.t)) + wait;
      const curve = fitCurve(stroke, { zoom, now });
      assert.equal(curve.settled, curve.nodes.length - 1, name);
    }
  }
});

test("every coordinate is finite", () => {
  for (const { name, zoom, strokes } of RECORDINGS) {
    for (const stroke of strokes) {
      const curve = fitCurve(stroke, { zoom });
      const shapes = buildOutline(curve).shapes.flatMap((s) => s.nodes);
      for (const node of [...curve.nodes, ...curve.samples, ...shapes]) {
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
  const shape = (points: Point[], zoom: number, width: number) =>
    buildOutline(fitCurve(points, { zoom }), { width }).shapes.flatMap((s) => s.nodes);
  for (const { name, zoom, strokes } of RECORDINGS) {
    for (const stroke of strokes) {
      const one = shape(stroke, zoom, 16);
      const two = shape(
        stroke.map((p) => ({ ...p, x: p.x * k, y: p.y * k })),
        zoom / k,
        16 * k,
      );
      assert.equal(two.length, one.length, name);
      one.forEach((a, i) => {
        const off = dist({ x: a.x * k, y: a.y * k }, two[i]);
        assert.ok(off < 1e-9, `${name}: node ${i} is ${off} px off`);
      });
    }
  }
});

describe("pen pressure", () => {
  const points: Point[] = Array.from({ length: 20 }, (_, i) => ({ x: i * 10, y: 0, t: i * 16 }));
  const height = (points: Point[], options: Options) => {
    const ys = buildOutline(fitCurve(points), options).shapes.flatMap((s) =>
      s.nodes.map((n) => n.y),
    );
    return Math.max(...ys) - Math.min(...ys);
  };
  const at = (p: number) => points.map((q) => ({ ...q, p }));

  test("sets the width when the points carry it", () => {
    // the width lags, so a stroke starts thin
    assert.ok(Math.abs(height(at(1), { width: 16, thinnest: 0.25 }) - 16) < 0.5);
    assert.ok(Math.abs(height(at(0), { width: 16, thinnest: 0.25 }) - 4) < 0.5);
  });
  test('"speed" ignores it', () => {
    assert.equal(height(at(0), { pressure: "speed" }), height(points, {}));
    assert.equal(height(at(1), { pressure: "speed" }), height(points, {}));
  });
});

test("the outline joins every piece", () => {
  const { strokes } = RECORDINGS[0];
  for (const stroke of strokes) {
    const curve = fitCurve(stroke);
    const outline = buildOutline(curve);
    assert.equal(writeOutline(outline).match(/M/g)?.length, outline.shapes.length);
  }
});

describe("pieces", () => {
  // 50 points a turn, 16 ms apart
  const circle = (turns: number): Point[] =>
    Array.from({ length: Math.round(turns * 50) }, (_, i) => {
      const a = (i / 50) * 2 * Math.PI;
      return { x: 64 * Math.cos(a), y: 64 * Math.sin(a), t: i * 16 };
    });
  const pieces = (points: Point[], cutWidth?: number) =>
    buildOutline(fitCurve(points), { width: 16 }, cutWidth).shapes.length;

  test("a smooth stroke is one piece", () => {
    assert.equal(pieces(circle(0.9), 16), 1);
  });
  test("coming back over itself starts a new one", () => {
    assert.ok(pieces(circle(2), 16) >= 2);
  });
  test("without a cut width, only corners cut", () => {
    assert.equal(pieces(circle(2)), 1);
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
const todo = "where the radius changes faster than the curve, the sides cut into the bigger disc";
test("the outline covers the disc at every node", { todo }, () => {
  for (const { name, zoom, strokes } of RECORDINGS) {
    for (const stroke of strokes) {
      const curve = fitCurve(stroke, { zoom });
      const radii = nodeRadii(curve, {});
      const polygons = buildOutline(curve).shapes.map((s) => flatten(s.nodes));
      curve.nodes.forEach((node, n) => {
        for (let k = 0; k < RIM; k++) {
          const a = (2 * Math.PI * k) / RIM;
          // just inside, the rim could round either way
          const x = node.x + Math.cos(a) * radii[n] * 0.95;
          const y = node.y + Math.sin(a) * radii[n] * 0.95;
          assert.ok(contains(polygons, x, y), `${name}: node ${n} at ${a} rad`);
        }
      });
    }
  }
});
