import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveCurveOptions } from "../src/options.ts";

test("an option given as undefined takes its default", () => {
  const unset = { zoom: undefined, tolerancePx: undefined };
  assert.deepEqual(resolveCurveOptions(unset), resolveCurveOptions({}));
});

test("zero tolerance, zoom and clearance are refused", () => {
  assert.throws(() => resolveCurveOptions({ tolerancePx: 0 }), RangeError);
  assert.throws(() => resolveCurveOptions({ zoom: 0 }), RangeError);
  assert.throws(() => resolveCurveOptions({ clearancePx: 0 }), RangeError);
});
