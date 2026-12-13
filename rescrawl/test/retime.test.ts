import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { retimeDuplicateTimestamps } from "../src/fit/retime.ts";
import { type Sample, toSmoothSamples } from "../src/fit/smooth.ts";
import { dist, type Point } from "../src/math.ts";
import { CURVE_DEFAULTS, resolveCurveOptions } from "../src/options.ts";
import { RECORDINGS } from "./recordings.ts";

// nothing smoothed, only exact repeats folded
const O = { ...resolveCurveOptions({}), window: 0, streamline: 0, frameMs: 16, clearance: 0 };

const line = (ts: number[]): Point[] => ts.map((t, i) => ({ x: i * 10, y: 0, t }));
const xt = (pts: Sample[]) => pts.map((p) => [p.x, +p.t.toFixed(1), +p.tLast.toFixed(1)]);
// every frame's end in reach by default
const run = (pts: Point[], o: typeof O = O, reach = Infinity) => {
  const { samples } = toSmoothSamples(pts, o);
  retimeDuplicateTimestamps(samples, o.frameMs, reach);
  return samples;
};

describe("retime", () => {
  test("leaves clean input alone, leaving each sample as it arrives", () => {
    const pts = line([0, 16, 32, 48]);
    assert.deepEqual(
      run(pts),
      pts.map((p) => ({
        x: p.x,
        y: p.y,
        s: p.x,
        t: p.t,
        tLast: p.t,
        stay: 0,
        blend: 0,
        p: 0.5,
        at: 0,
      })),
    );
  });

  test("spreads a frame's samples back over one period", () => {
    assert.deepEqual(xt(run(line([0, 16, 32, 32, 48]))), [
      [0, 0, 0],
      [10, 16, 16],
      [20, 24, 24],
      [30, 32, 32],
      [40, 48, 48],
    ]);
  });

  test("raises an early stamp to the one before it, sharing its frame", () => {
    assert.deepEqual(
      run(line([0, 16, 32, 24, 48])).map((p) => p.t),
      [0, 16, 24, 32, 48],
    );
  });

  // old samples never move
  test("a late stamp holds the ones after it, not the ones before", () => {
    assert.deepEqual(xt(run(line([0, 16, 32, 500, 48, 64]))), [
      [0, 0, 0],
      [10, 16, 16],
      [20, 32, 484],
      [30, 489.3, 489.3],
      [40, 494.7, 494.7],
      [50, 500, 500],
    ]);
  });

  test("a pause: the pen sat until one frame before the next sample", () => {
    assert.deepEqual(xt(run(line([0, 16, 32, 332, 348]))), [
      [0, 0, 0],
      [10, 16, 16],
      [20, 32, 316],
      [30, 332, 332],
      [40, 348, 348],
    ]);
  });

  test("a repeat in a frame is folded into the sample before it", () => {
    const pts = [
      { x: 0, y: 0, t: 0 },
      { x: 10, y: 0, t: 16 },
      { x: 10, y: 0, t: 16 },
      { x: 20, y: 0, t: 32 },
      { x: 20, y: 0, t: 32 },
    ];
    assert.deepEqual(xt(run(pts)), [
      [0, 0, 0],
      [10, 16, 16],
      [20, 32, 32],
    ]);
  });

  // the pointerup sample, and the live tip, are both this
  test("a later repeat at the end is the pen held there", () => {
    const pts = [
      { x: 0, y: 0, t: 0 },
      { x: 10, y: 0, t: 16 },
      { x: 10, y: 0, t: 400 },
    ];
    assert.deepEqual(xt(run(pts)), [
      [0, 0, 0],
      [10, 16, 400],
    ]);
  });

  test("a frame longer than the reach: each reach takes 1 - 1/e of the time left", () => {
    assert.deepEqual(xt(run(line([0, 16, 16, 16, 16, 16]), O, 10)), [
      [0, 0, 0],
      [10, 10.1, 10.1],
      [20, 13.8, 13.8],
      [30, 15.2, 15.2],
      // the end in reach: what's left goes evenly
      [40, 15.6, 15.6],
      [50, 16, 16],
    ]);
    // its end out of reach changes nothing before it
    const longer = run(line([0, 16, 16, 16, 16, 16, 16, 16, 16]), O, 10);
    assert.deepEqual(
      xt(longer).slice(0, 4),
      xt(run(line([0, 16, 16, 16, 16, 16]), O, 10)).slice(0, 4),
    );
  });

  test("a sample within the clearance of the last kept is folded in: first kept", () => {
    const pts = [
      { x: 0, y: 0, t: 0 },
      { x: 1, y: 0, t: 16 },
      { x: 5, y: 0, t: 32 },
      { x: 5.5, y: 0, t: 48 },
      { x: 10, y: 0, t: 64 },
    ];
    assert.deepEqual(xt(run(pts, { ...O, clearance: 1.5 })), [
      [0, 0, 16],
      [5, 32, 48],
      [10, 64, 64],
    ]);
  });

  // a point may move by one period of spreading
  // and by one of a stamp that ran backwards
  test("recorded strokes", () => {
    for (const { name, zoom, strokes } of RECORDINGS) {
      const o = resolveCurveOptions({ zoom, windowPx: 0, streamline: 0 });
      for (const raw of strokes) {
        // the reach at the default window
        const out = run(raw, o, (2 * CURVE_DEFAULTS.windowPx) / zoom);
        out.forEach((s, i) => {
          assert.ok(s.tLast >= s.t, `${name}: left before arriving at ${i}`);
          if (i === 0) return;
          assert.ok(dist(s, out[i - 1]) > o.clearance, `${name}: within the clearance at ${i}`);
          assert.ok(s.t > out[i - 1].tLast, `${name}: no time to move into ${i}`);
        });
        // every point is kept, in order
        // or within the clearance of the last one kept
        let kept = -1;
        raw.forEach((p, i) => {
          const next = out[kept + 1];
          if (next != null && next.x === p.x && next.y === p.y) {
            kept++;
            const moved = Math.abs(next.t - p.t);
            assert.ok(moved <= 2 * o.frameMs, `${name}: ${i} moved ${moved} ms`);
          } else {
            assert.ok(kept >= 0 && dist(out[kept], p) <= o.clearance, `${name}: ${i} lost`);
          }
        });
        assert.equal(kept, out.length - 1, `${name}: extra samples`);
      }
    }
  });
});
