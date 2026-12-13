import assert from "node:assert/strict";
import { test } from "node:test";
import { makeFitCurve } from "../src/fit/curve.ts";
import { resolveCurveOptions } from "../src/options.ts";
import { makeOutlineCurve } from "../src/outline/outline.ts";
import { makeSpeedPressure } from "../src/outline/speed.ts";

test("an option given as undefined takes its default", () => {
  const unset = { zoom: undefined, tolerancePx: undefined };
  assert.deepEqual(resolveCurveOptions(unset), resolveCurveOptions({}));
});

// when made, before any points
test("zero tolerance, zoom and clearance are refused", () => {
  assert.throws(() => makeFitCurve({ tolerancePx: 0 }), RangeError);
  assert.throws(() => makeFitCurve({ zoom: 0 }), RangeError);
  assert.throws(() => makeFitCurve({ clearancePx: 0 }), RangeError);
});

test("a brush the width math can't use is refused", () => {
  assert.throws(() => makeOutlineCurve({ spread: -1 }), RangeError);
  assert.throws(() => makeOutlineCurve({ pooling: -0.1 }), RangeError);
  assert.throws(() => makeOutlineCurve({ pooling: 1.1 }), RangeError);
  // at once, and constant width
  assert.doesNotThrow(() => makeOutlineCurve({ spread: 0, pooling: 1, minSize: 8, maxSize: 8 }));
});

test("speeds the pressure math can't use are refused", () => {
  assert.throws(() => makeSpeedPressure({ minSpeed: 1, maxSpeed: 1 }), RangeError);
  // reversed, faster is heavier
  assert.doesNotThrow(() => makeSpeedPressure({ minSpeed: 1, maxSpeed: 0 }));
});
