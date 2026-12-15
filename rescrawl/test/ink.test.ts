import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { CubicNode } from "../src/fit/cubics.ts";
import { type Curve, makeFitCurve } from "../src/fit/curve.ts";
import type { Sample } from "../src/fit/smooth.ts";
import { dist, type Point } from "../src/math.ts";
import { CURVE_DEFAULTS, type CurveOptions, OUTLINE_DEFAULTS } from "../src/options.ts";
import { makeOutlineCurve, type OutlineNode } from "../src/outline/outline.ts";
import { makeSpeedPressure } from "../src/outline/speed.ts";
import { makeWidths, radiusAlong, type Width } from "../src/outline/width.ts";
import { writeCurve, writeOutline } from "../src/write.ts";
import { startCurve } from "../src/live.ts";
import { frames, RECORDINGS } from "./recordings.ts";

const fit = makeFitCurve();
const press = makeSpeedPressure();
const widths = makeWidths();
const width = (curve: Curve) => radiusAlong(curve.nodes, widths(curve), OUTLINE_DEFAULTS.maxSize);
const brush = makeOutlineCurve();

// as the app draws it: a pen's own pressure, else
// from speed
const pressing = (pen: boolean) => (pen ? (curve: Curve) => curve : press);

// the node position at `s` along the samples, linear
// between them
function positionAt(samples: Sample[], s: number) {
  const i = samples.findIndex((sample) => sample.s >= s);
  if (i <= 0) return 0;
  const a = samples[i - 1];
  const b = samples[i];
  return a.at + ((b.at - a.at) * (s - a.s)) / (b.s - a.s);
}

// what was laid down stays: the line, and its width,
// which may grow but not thin
function watcher(pressed: (curve: Curve) => Curve) {
  const nodes: CubicNode[] = [];
  let laidWidth: Width | undefined;
  let finished = { to: 0, d: "" };
  return (curve: Curve) => {
    const ns = curve.nodes;
    assert.deepEqual(ns.slice(0, nodes.length), nodes, "a settled node moved");
    // settled last time too
    const laid = nodes.length;
    nodes.push(...structuredClone(ns.slice(nodes.length, curve.settled)));

    const now = width(pressed(curve));
    // A sample at the tip still sliding forward takes
    // back some of the width it spread, which falls 0.5
    // a px, so reaches two of its radii behind.
    const ss = curve.samples;
    const drawing = positionAt(ss, ss[ss.length - 1].s - 2 * now.at(ns.length - 1, 0).r);
    for (let k = 0; laidWidth != null && k + 1 < laid; k++) {
      for (const u of [0, 0.25, 0.5, 0.75, 1]) {
        if (k + u >= drawing) continue;
        const thinned = laidWidth.at(k, u).r - now.at(k, u).r;
        assert.ok(thinned <= curve.tolerance, `laid ink thinned ${thinned} at ${k + u}`);
      }
    }
    laidWidth = now;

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
const VARIANTS: Record<
  string,
  { points: (ps: Point[]) => Point[]; options: Partial<CurveOptions>; pen?: boolean }
> = {
  app: { points: (ps) => ps, options: {} },
  unsmoothed: { points: (ps) => ps, options: { windowPx: 0, streamline: 0 } },
  "full streamline": { points: (ps) => ps, options: { streamline: 1 } },
  "pen pressure": { points: wave, options: {}, pen: true },
};

describe("drawn a frame at a time, ink settles in time and then never changes", () => {
  for (const [name, variant] of Object.entries(VARIANTS)) {
    for (const { name: file, zoom, pointer, strokes } of RECORDINGS) {
      test(`${name}: ${file}`, () => {
        const fitter = makeFitCurve({ ...variant.options, zoom });
        const pressed = pressing(variant.pen ?? pointer === "pen");
        for (const stroke of strokes) {
          const points = variant.points(stroke);
          const watch = watcher(pressed);
          let curve: Curve | undefined;
          const seen: Point[] = [];
          const fs = frames(points);
          fs.forEach((frame, f) => {
            seen.push(...frame);
            // on arrival, and held until the next frame
            const times = f + 1 < fs.length ? [frame[0].t, fs[f + 1][0].t - 0.5] : [frame[0].t];
            for (const now of times) {
              curve = fitter(seen, now, curve);
              watch(curve);
              const { nodes: ns, settled } = curve;
              if (settled < ns.length - 1) {
                const waited = now - ns[settled + 1].tStart;
                assert.ok(waited <= SETTLE_BY, `unsettled ${waited} ms after the pen reached it`);
              }
            }
            // the last result only saves time
            const now = times[times.length - 1];
            if (f % 25 === 0) assert.deepEqual(fitter(seen, now), curve);
          });
          curve = fitter(points, undefined, curve);
          watch(curve);
          const once = fitter(points);
          assert.deepEqual(curve, once);
          assert.equal(curve.settled, curve.nodes.length, "nodes left unsettled");
        }
      });
    }
  }
});

// no timestamps is one frame that never ends
test("untimed ink settles too", () => {
  for (const { name, zoom, pointer, strokes } of RECORDINGS) {
    const fitter = makeFitCurve({ zoom });
    for (const stroke of strokes) {
      const points = stroke.map((p) => ({ ...p, t: 0 }));
      const watch = watcher(pressing(pointer === "pen"));
      let curve: Curve | undefined;
      let early = 0;
      for (let n = 1; n <= points.length; n++) {
        curve = fitter(points.slice(0, n), 0, curve);
        watch(curve);
        early = curve.settled;
      }
      curve = fitter(points, undefined, curve);
      watch(curve);
      assert.deepEqual(curve, fitter(points), name);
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
      const curve = makeFitCurve({ zoom })(stroke, now);
      assert.equal(curve.settled, curve.nodes.length - 1, name);
    }
  }
});

test("every coordinate is finite", () => {
  for (const { name, zoom, pointer, strokes } of RECORDINGS) {
    const pressed = pressing(pointer === "pen");
    for (const stroke of strokes) {
      const curve = makeFitCurve({ zoom })(stroke);
      const shapes = brush(pressed(curve)).shapes.flatMap((s) => s.nodes);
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
  const shape = (points: Point[], zoom: number, size: number, pen: boolean) =>
    makeOutlineCurve({ minSize: size / 8, maxSize: size })(
      pressing(pen)(makeFitCurve({ zoom })(points)),
    ).shapes.flatMap((s) => s.nodes);
  for (const { name, zoom, pointer, strokes } of RECORDINGS) {
    const pen = pointer === "pen";
    for (const stroke of strokes) {
      const one = shape(stroke, zoom, 16, pen);
      const two = shape(
        stroke.map((p) => ({ ...p, x: p.x * k, y: p.y * k })),
        zoom / k,
        16 * k,
        pen,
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
  const brush4to16 = makeOutlineCurve({ minSize: 4, maxSize: 16 });
  const height = (curve: Curve) => {
    const ys = brush4to16(curve).shapes.flatMap((s) => s.nodes.map((n) => n.y));
    return Math.max(...ys) - Math.min(...ys);
  };
  const at = (p: number) => points.map((q) => ({ ...q, p }));

  test("sets the width when the points carry it", () => {
    assert.ok(Math.abs(height(fit(at(1))) - 16) < 0.5);
    assert.ok(Math.abs(height(fit(at(0))) - 4) < 0.5);
    // without it, 0.5
    assert.ok(Math.abs(height(fit(points)) - 10) < 0.5);
  });
  test("pressure from speed replaces it", () => {
    const fromSpeed = height(press(fit(points)));
    assert.equal(height(press(fit(at(0)))), fromSpeed);
    assert.equal(height(press(fit(at(1)))), fromSpeed);
  });
});

// thinned to keep fewer points
test("thinned widths draw within their tolerance", () => {
  const size = OUTLINE_DEFAULTS.maxSize;
  for (const { name, zoom, pointer, strokes } of RECORDINGS) {
    const tolerance = 0.1 / zoom;
    for (const stroke of strokes) {
      const curve = pressing(pointer === "pen")(makeFitCurve({ zoom })(stroke));
      const all = widths(curve);
      const some = widths(curve, tolerance);
      assert.ok(some.length <= all.length);
      const want = radiusAlong(curve.nodes, all, size);
      const got = radiusAlong(curve.nodes, some, size);
      for (let k = 0; k + 1 < curve.nodes.length; k++) {
        for (const u of [0, 0.25, 0.5, 0.75, 1]) {
          const off = 2 * Math.abs(got.at(k, u).r - want.at(k, u).r);
          assert.ok(off <= tolerance + 1e-9, `${name}: ${off} px off at ${k + u}`);
        }
      }
    }
  }
});

test("the outline joins every piece", () => {
  const { strokes } = RECORDINGS[0];
  for (const stroke of strokes) {
    const outline = brush(fit(stroke));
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
  const brush16 = makeOutlineCurve({ maxSize: 16 });
  const pieces = (points: Point[], cutWidth?: number) =>
    brush16(fit(points), cutWidth).shapes.length;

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

describe("live curve", () => {
  test("ends as the finished stroke draws", () => {
    for (const { name, zoom, pointer, strokes } of RECORDINGS) {
      const fit = makeFitCurve({ zoom });
      const outline = makeOutlineCurve({}, pointer === "pen" ? undefined : {});
      for (const stroke of strokes) {
        const live = startCurve(fit, outline);
        const seen: Point[] = [];
        for (const frame of frames(stroke)) {
          seen.push(...frame);
          live.draw(seen, frame[0].t);
        }
        const done = live.end(seen);
        const curve = fit(stroke);
        assert.deepEqual(done.curve, curve, name);
        assert.deepEqual(done.outline, outline(curve), name);
      }
    }
  });
  test("stays ended", () => {
    const live = startCurve(makeFitCurve());
    const done = live.end([{ x: 0, y: 0, t: 0 }]);
    assert.equal(
      live.draw(
        [
          { x: 0, y: 0, t: 0 },
          { x: 1, y: 0, t: 16 },
        ],
        16,
      ),
      done,
    );
    assert.equal("outline" in done, false);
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
  for (const { name, zoom, pointer, strokes } of RECORDINGS) {
    const pressed = pressing(pointer === "pen");
    for (const stroke of strokes) {
      const curve = pressed(makeFitCurve({ zoom })(stroke));
      const w = width(curve);
      const polygons = brush(curve).shapes.map((s) => flatten(s.nodes));
      curve.nodes.forEach((node, n) => {
        const { r } = w.at(n, 0);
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
